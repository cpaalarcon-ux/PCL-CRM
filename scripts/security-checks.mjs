#!/usr/bin/env node
// Security checks for every pull request into main and every push to main.
// 1. No credential-shaped text in tracked files (private keys, Supabase secret keys, GitHub/AWS/Slack/Anthropic tokens).
// 2. Workflow hygiene: every workflow declares its permissions, none uses pull_request_target, and the deploy
//    workflows use only GitHub-owned actions (actions/*) or this repository's own files.
// Usage: node scripts/security-checks.mjs            (exit code 1 on any finding)
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const SECRET_PATTERNS = [
  ['private key', /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/],
  ['Supabase secret key', /\bsb_secret_[A-Za-z0-9_-]{16,}/],
  ['GitHub token', /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{40,}/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['Anthropic key', /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ['Supabase service-role key', /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]*c2VydmljZV9yb2xl[A-Za-z0-9_-]*\.[A-Za-z0-9_-]{10,}/],
  ['Cloudflare Pages deploy hook', /api\.cloudflare\.com\/client\/v4\/pages\/webhooks\/deploy_hooks\/[0-9a-f-]{20,}/],
];
const BINARY = /\.(png|jpe?g|gif|webp|ico|pdf|xlsx|xls|docx|zip|gz|woff2?|ttf|mp4|wasm)$/i;
// Deploy workflows hold production or staging credentials, so they may only run GitHub-owned or local actions.
export const DEPLOY_WORKFLOWS = ['staging-backend-deploy.yml', 'production-backend-deploy.yml', 'release-orchestration.yml', 'production-verification.yml'];

export function scanText(rel, text) {
  const found = [];
  for (const [name, re] of SECRET_PATTERNS) if (re.test(text)) found.push(`${rel}: looks like a ${name}`);
  return found;
}

export function checkWorkflow(file, text) {
  const out = [];
  if (!/^permissions:/m.test(text)) out.push(`${file}: declare top-level permissions (read-only by default)`);
  if (/\bpull_request_target\b/.test(text)) out.push(`${file}: pull_request_target runs untrusted code with secrets; use pull_request`);
  if (/permissions:\s*write-all/.test(text)) out.push(`${file}: write-all permissions are not allowed`);
  if (DEPLOY_WORKFLOWS.includes(file)) {
    for (const m of text.matchAll(/^\s*(?:-\s*)?uses:\s*([^\s#]+)/gm)) {
      const u = m[1];
      if (!u.startsWith('actions/') && !u.startsWith('./')) out.push(`${file}: ${u} is not a GitHub-owned action`);
    }
  }
  return out;
}

export function runChecks(dir = root) {
  const findings = [];
  const files = execFileSync('git', ['ls-files', '-z'], {cwd: dir, encoding: 'utf8'}).split('\0').filter(Boolean);
  for (const rel of files) {
    if (BINARY.test(rel) || /(^|\/)package-lock\.json$/.test(rel) || rel === 'scripts/security-checks.mjs' || rel === 'tests/security_checks.test.mjs') continue;
    const abs = path.join(dir, rel);
    let st; try { st = fs.statSync(abs); } catch { continue; }
    if (!st.isFile() || st.size > 5_000_000) continue;
    findings.push(...scanText(rel, fs.readFileSync(abs, 'utf8')));
  }
  const wfDir = path.join(dir, '.github/workflows');
  for (const f of fs.readdirSync(wfDir).filter(f => /\.ya?ml$/.test(f)).sort()) {
    findings.push(...checkWorkflow(f, fs.readFileSync(path.join(wfDir, f), 'utf8')));
  }
  return {files: files.length, findings};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const {files, findings} = runChecks();
  const lines = [`### Security checks`, `- Files scanned: ${files}`, findings.length ? `- Findings: ${findings.length}` : '- No findings'];
  for (const f of findings) { lines.push(`  - ${f}`); console.log(`::error::${f}`); }
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
  console.log(lines.join('\n'));
  process.exit(findings.length ? 1 : 0);
}
