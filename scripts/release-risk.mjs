#!/usr/bin/env node
// Release risk assessment. Classifies a set of changes as "routine" or "high".
// High-risk releases (financial calculations, tax rates, payroll, database migrations, authentication and access
// permissions, and the release machinery itself) must be approved by a Partner or authorised administrator on the
// protected "production" environment. Only routine releases may use "production-routine", and only when the
// repository variable AUTO_PRODUCTION_ROUTINE is "true".
// The rules are deliberately cautious: when in doubt a change is high risk.
//
// Usage: node scripts/release-risk.mjs --base <commit> --head <commit>
//   With no usable base (for example no earlier production deployment) the release is high risk.
//   Writes risk=, reasons= and environment= to $GITHUB_OUTPUT and a table to $GITHUB_STEP_SUMMARY when set.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

// Path rules apply to every changed file.
export const PATH_RULES = [
  ['database migration', /^supabase\/migrations\//],
  ['release or deployment machinery', /^(\.github\/|scripts\/(build-site|production-|verify-change-desk|release-|security-checks|hosted-|published-staging-|candidate-integrity|staging-admission|pr627-staging|seed-pr627-staging)|environments\/|_headers$|_redirects$|wrangler\.)/],
  ['release control policy', /^(AGENTS\.md|RELEASE_PIPELINE\.md|docs\/development-testing-release-framework\.md|docs\/release-acceptance-record\.md|docs\/release-incident-and-recovery-runbook\.md)$/],
  ['workspace architecture and performance', /^(staff-(pilot|pilot-boot|pilot-landing|workspace-v6|workspace-navigation|workspace-read-policy|workspace-timing|section-data|area-loader|read-routing|global-messenger)\.(mjs|js)|supabase\/functions\/[^/]+\/(snapshot|workspace|suite)-[^/]+)$/],
  ['governance, audit and compliance', /(kyc|aml|compliance|audit[-_]|approval|maker[-_]?checker)/i],
  ['backend function settings', /^supabase\/(config\.toml|functions\/[^/]+\/(deno\.json|import_map\.json|release\.json))$/],
  ['financial calculations', /(financ|invoice|billing|ledger|journal|posting|depreciat|capital[-_ ]?allow|wear[-_ ]?and[-_ ]?tear|trial[-_ ]?balance|opening[-_ ]?tb|statutory|cash[-_ ]?flow)/i],
  ['tax', /(tax|vat|itax|etims|withholding|wht|instal+ment|turnover|kra|rate[-_ ]?register)/i],
  ['payroll', /(payroll|paye|p9|nssf|nhif|shif|housing[-_ ]?levy|salar)/i],
  ['authentication and access', /(auth|login|password|session|permission|access|rights|role|rls|policy|recovery|mfa|otp)/i],
];
// Content rules apply to the changed lines of backend and shared logic files, where one large file holds many areas.
export const CONTENT_SCOPE = /^(supabase\/|[^/]+\.(mjs|js|cjs|ts)$|lib\/|src\/)/;
export const CONTENT_RULES = [
  ['database schema or data change', /\b(create|alter|drop|truncate)\s+(table|function|policy|trigger|view|index|schema|type)\b|\bgrant\s|\brevoke\s|\bdelete\s+from\b|\bupdate\s+erp_private\./i],
  ['tax', /\b(vat|paye|withholding|wht|instal+ment[_ ]?tax|tax[_ ]?rate|income[_ ]?tax|turnover[_ ]?tax|excise|etims|itax)\b/i],
  ['payroll', /\b(payroll|nssf|shif|nhif|housing[_ ]?levy|gross[_ ]?pay|net[_ ]?pay|p9)\b/i],
  ['financial calculations', /\b(debit|credit|ledger|journal|depreciation|amortis|posting|trial[_ ]?balance|round\(|toFixed\()/i],
  ['authentication and access', /\b(password|access_token|jwt|category_code|PARTNER|MANAGER|deny\(|leader\(|staffAdmin\(|allowed[_ ]?origins|service_role|auth\.)/],
];

export function assessRisk({files = [], lines = {}, base = 'x'} = {}) {
  const reasons = new Map();
  const add = (why, file) => { if (!reasons.has(why)) reasons.set(why, []); const l = reasons.get(why); if (l.length < 5 && !l.includes(file)) l.push(file); };
  if (!base) add('no earlier production release to compare with', '(whole repository)');
  for (const file of files) {
    for (const [why, re] of PATH_RULES) if (re.test(file)) add(why, file);
    if (CONTENT_SCOPE.test(file)) {
      for (const line of lines[file] || []) for (const [why, re] of CONTENT_RULES) if (re.test(line)) add(why, file);
    }
  }
  return {risk: reasons.size ? 'high' : 'routine', reasons: [...reasons].map(([why, where]) => ({why, where}))};
}

export function chooseEnvironment(risk, autoRoutine) {
  return risk === 'routine' && String(autoRoutine).trim() === 'true' ? 'production-routine' : 'production';
}

function git(args, cwd) { return execFileSync('git', args, {cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024}); }

export function readChanges(base, head, cwd = process.cwd()) {
  if (!base) return {files: [], lines: {}, base: ''};
  try { git(['cat-file', '-e', base + '^{commit}'], cwd); } catch { return {files: [], lines: {}, base: ''}; }
  const files = git(['diff', '--name-only', '--no-renames', base, head], cwd).split('\n').filter(Boolean);
  const lines = {};
  let current = null;
  for (const l of git(['diff', '-U0', '--no-renames', base, head], cwd).split('\n')) {
    if (l.startsWith('+++ ')) { current = l.slice(4).replace(/^b\//, ''); continue; }
    if (l.startsWith('--- ')) { const a = l.slice(4).replace(/^a\//, ''); current = a === '/dev/null' ? null : a; continue; }
    if (current && current !== '/dev/null' && /^[+-]/.test(l)) (lines[current] ||= []).push(l.slice(1));
  }
  return {files, lines, base};
}

function arg(name) { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] || '' : ''; }

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const base = arg('--base'), head = arg('--head') || 'HEAD';
  const changes = readChanges(base, head);
  const result = assessRisk(changes);
  const environment = chooseEnvironment(result.risk, process.env.AUTO_PRODUCTION_ROUTINE);
  const summary = [
    `### Release risk assessment`,
    `- Range: \`${changes.base ? changes.base.slice(0, 12) : 'none'}\` → \`${head.slice(0, 12)}\` (${changes.files.length} files)`,
    `- Risk: **${result.risk}**`,
    `- Production environment: \`${environment}\`${environment === 'production' ? ' (Partner or authorised administrator approval required)' : ' (automatic)'}`,
    ...result.reasons.map(r => `  - ${r.why}: ${r.where.map(w => '`' + w + '`').join(', ')}`),
  ].join('\n');
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT,
    `risk=${result.risk}\nenvironment=${environment}\nreasons=${result.reasons.map(r => r.why).join('; ') || 'none'}\n`);
}
