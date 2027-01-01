#!/usr/bin/env node
// Builds the staff web app for one environment.
//   node scripts/build-site.mjs --env production --out dist
// Why: the source files carry the STAGING project address and publishable key. A production build must talk only to the
// production project and must not publish the rest of the repository (SQL, tests, the old browser-local preview).
// Cloudflare Pages production settings: build command `node scripts/build-site.mjs --env production --out dist`, output directory `dist`.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {releaseIdentity} from './release-identity.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STAGING = JSON.parse(fs.readFileSync(path.join(root, 'environments/staging.json'), 'utf8'));
// verify.html is the public page behind the QR on an official letter. It needs no sign-in and shares no code with the staff app.
// letter.html opens a restricted link to one letter, with an access code. Also outside the staff app.
const ENTRY = ['staff-pilot.html', 'verify.html', 'letter.html'];
// Files that are loaded by name from code but are not found by following imports.
const EXTRA = ['_headers', 'vendor/pdfmake-LICENSE.txt', 'vendor/Roboto-LICENSE.txt', 'vendor/pdfjs-4.10.38/LICENSE.txt',
  // Fonts the PDF reader asks for by name when a PDF does not carry its own.
  ...fs.readdirSync(path.join(root, 'vendor/pdfjs-4.10.38/standard_fonts')).map(f => 'vendor/pdfjs-4.10.38/standard_fonts/' + f)];
// The installed-app description: each environment is its own app, opening its own staff page.
const APP_MANIFEST = 'staff-app.webmanifest';
const TEXT = /\.(html|js|mjs|css|json|csv|txt)$/i;
const FOLLOW = /\.(html|js|mjs|css)$/i;
const REF = /['"`(=]\s*((?:\.{1,2}\/|\/)?[A-Za-z0-9_\-./]+\.(?:mjs|js|css|png|webp|svg|ico|json|csv|xlsx|html))(?:\?[^'"`)\s]*)?['"`)]/g;

export function parseArgs(argv) {
  const a = {env: '', out: 'dist', file: ''};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--env') a.env = argv[++i];
    else if (argv[i] === '--out') a.out = argv[++i];
    else if (argv[i] === '--env-file') a.file = argv[++i];
  }
  return a;
}

export function loadEnvironment(name, file = '') {
  if (!['staging', 'production'].includes(name)) throw new Error('Use --env staging or --env production.');
  const cfg = JSON.parse(fs.readFileSync(file || path.join(root, 'environments', name + '.json'), 'utf8'));
  if (cfg.name !== name) throw new Error(`Environment file says "${cfg.name}", not "${name}".`);
  if (!/^[a-z0-9]{20}$/.test(cfg.project_ref || '')) throw new Error('project_ref must be the 20-character Supabase project reference. Fill in environments/' + name + '.json first.');
  if (!/^sb_publishable_[A-Za-z0-9_\-]{20,}$/.test(cfg.publishable_key || '')) throw new Error('publishable_key must be the project\'s publishable key (sb_publishable_...). Fill in environments/' + name + '.json first.');
  if (name === 'production' && (cfg.project_ref === STAGING.project_ref || cfg.publishable_key === STAGING.publishable_key)) {
    throw new Error('The production environment points at the staging project. Refusing to build.');
  }
  return cfg;
}

export function reachable(entry = ENTRY) {
  // Fail closed: if the approved staff entry page is missing, stop instead of publishing an almost empty site.
  const missing = entry.filter(rel => { const abs = path.join(root, rel); return !fs.existsSync(abs) || !fs.statSync(abs).isFile(); });
  if (missing.length) throw new Error('The staff app entry page is missing: ' + missing.join(', ') + '. Refusing to build.');
  const seen = new Set(), queue = [...entry];
  while (queue.length) {
    const rel = queue.pop();
    if (seen.has(rel)) continue;
    const abs = path.join(root, rel);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;
    seen.add(rel);
    if (!FOLLOW.test(rel)) continue;
    const text = fs.readFileSync(abs, 'utf8');
    for (const m of text.matchAll(REF)) {
      const ref = m[1];
      const target = ref.startsWith('/') ? ref.slice(1) : path.posix.normalize(path.posix.join(path.posix.dirname(rel), ref));
      if (target.startsWith('..') || target.includes('node_modules')) continue;
      if (fs.existsSync(path.join(root, target))) queue.push(target);
    }
  }
  for (const f of EXTRA) if (fs.existsSync(path.join(root, f))) seen.add(f);
  return [...seen].sort();
}

// Canonicalize executable asset URLs across the whole reachable module graph; different hand-written
// query strings for the same file must not create separate JavaScript module instances.
// Only local files included in this build are rewritten. External URLs and non-executable data are untouched.
export function stampModuleReferences(source, rel, files, commit) {
  return source.replace(/(["'`])((?:\.{1,2}\/|\/)?[A-Za-z0-9_\-./]+\.(?:mjs|js|css))(?:\?[^"'\x60\s]*)?\1/g,
    (whole,quote,ref)=>{
      const resolved=ref.startsWith('/')?ref.slice(1):path.posix.normalize(path.posix.join(path.posix.dirname(rel),ref));
      if(!files.has(resolved))return whole;
      return quote+ref+'?release='+commit+quote;
    });
}

// How long a browser may keep a page file (code and styles only; the pages themselves, release-info.json and every server
// answer are never kept). Each file is requested as "name?release=<commit>", so a new release asks for new addresses and
// nothing from the previous one is used. Within a release a kept copy opens at once and, after five minutes, is checked
// again in the background: a wrong copy taken while a release was going out is replaced by itself.
export const PAGE_FILE_CACHE = 'private, max-age=300, stale-while-revalidate=604800';
const PAGE_FILE = /\.(?:mjs|js|css)$/;

// The source _headers stores nothing, because source files have no release in their address. A build has, so it gets the
// rule above. Cloudflare joins the values when two rules set the same header on one address, so the general rules come
// first and every later rule that sets Cache-Control takes the earlier value off with "! Cache-Control".
export function builtHeaders(source, staffPath) {
  const blocks = source.split(/\n\s*\n/).map(b => b.trim()).filter(Boolean).map(b => {
    const [url, ...lines] = b.split('\n');
    return {url: url.trim(), lines: lines.map(l => l.trim()).filter(Boolean)};
  });
  const staff = blocks.find(b => b.url === '/staff-pilot*');
  if (!staff) throw new Error('_headers has no rule for the staff page. Refusing to build.');
  const isCache = l => l.startsWith('Cache-Control:');
  const show = (url, lines) => [url, ...lines.map(l => '  ' + l)].join('\n');
  const own = lines => lines.flatMap(l => isCache(l) ? ['! Cache-Control', l] : [l]);
  const out = ['/*.mjs', '/*.js', '/*.css'].map(url => show(url, ['Cache-Control: ' + PAGE_FILE_CACHE]));
  for (const b of blocks) {
    if (b === staff) continue;
    // A rule that only says "do not store this one page file" is what the general rule replaces.
    if (PAGE_FILE.test(b.url) && b.lines.length === 1 && b.lines[0] === 'Cache-Control: no-store') continue;
    out.push(show(b.url, own(b.lines)));
  }
  // The page itself is never kept, under any of its addresses: a reload after a release must show the new page.
  // /staff-pilot* also covers the page's own scripts, so only its other headers stay on the pattern.
  if (staffPath !== '/staff-pilot') out.push(show(staffPath, own(staff.lines)), show(staffPath + '.html', own(staff.lines)));
  out.push(show(staff.url, staff.lines.filter(l => !isCache(l))));
  if (staffPath === '/staff-pilot') for (const url of [staffPath, staffPath + '.html']) out.push(show(url, own(staff.lines.filter(isCache))));
  out.push(show('/release-info.json', ['Cache-Control: no-store']));
  return out.join('\n\n') + '\n';
}

export function build({env, out, file = '', commit}) {
  const cfg = loadEnvironment(env, file);
  const production = env === 'production';
  const release = releaseIdentity({environment:env,commit});
  const staffPath = production ? '/staff' : '/staff-pilot';
  const dist = path.resolve(root, out);
  if (dist === root || !dist.startsWith(root + path.sep)) throw new Error('The output directory must be a new folder inside the repository.');
  const files = reachable(); // checked before anything is deleted
  fs.rmSync(dist, {recursive: true, force: true});
  const published = [];
  const reachableFiles = new Set(files);
  for (const rel of files) {
    const publicFile = rel === 'staff-pilot.html' ? staffPath.slice(1) + '.html' : rel;
    const to = path.join(dist, publicFile);
    published.push(publicFile);
    fs.mkdirSync(path.dirname(to), {recursive: true});
    if (TEXT.test(rel) || rel === '_headers') {
      let t = fs.readFileSync(path.join(root, rel), 'utf8');
      t = t.split(STAGING.project_ref).join(cfg.project_ref).split(STAGING.publishable_key).join(cfg.publishable_key);
      if (rel === 'staff-pilot.html') {
        t=t.replace(/data-build="[^"]+"/,`data-build="${release.build}" data-release-commit="${release.commit}"`);
      }
      if (FOLLOW.test(rel)) t=stampModuleReferences(t,rel,reachableFiles,release.commit);
      if (rel === '_headers') t = builtHeaders(t, staffPath);
      if (production && rel === 'staff-pilot.html') {
        t = t.replace(' data-test-site>', '>'); // the small Test mark belongs to the test system only
      }
      if (production && rel === 'staff-communication-qr.mjs') {
        t = t.replace("new URL('/staff-pilot',origin)", `new URL('${staffPath}',origin)`);
      }
      fs.writeFileSync(to, t);
    } else fs.copyFileSync(path.join(root, rel), to);
  }
  // Icons are named only inside the manifest, so they are copied from there.
  const manifest = JSON.parse(fs.readFileSync(path.join(root, APP_MANIFEST), 'utf8'));
  if (production) Object.assign(manifest, {id: staffPath, name: 'PCL Nexus', short_name: 'PCL Nexus', start_url: staffPath, scope: staffPath});
  fs.mkdirSync(path.join(dist, 'assets'), {recursive: true});
  for (const icon of manifest.icons) fs.copyFileSync(path.join(root, icon.src), path.join(dist, icon.src));
  fs.writeFileSync(path.join(dist, APP_MANIFEST), JSON.stringify(manifest, null, 2) + '\n');
  fs.writeFileSync(path.join(dist,'release-info.json'),JSON.stringify(release)+'\n');
  fs.writeFileSync(path.join(dist, '_redirects'), `/ ${staffPath} 302\n`);
  if (production) {
    // Return a real 404 for the retired route and other unknown paths.
    fs.writeFileSync(path.join(dist, '404.html'), `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Page not found · PCL Nexus</title><main><h1>Page not found</h1>
<p><a href="${staffPath}">Open the PCL Nexus staff workspace</a></p></main></html>\n`);
    const bad = [];
    for (const rel of [...published, '_redirects', '404.html']) {
      if (!TEXT.test(rel) && rel !== '_headers' && rel !== '_redirects') continue;
      const t = fs.readFileSync(path.join(dist, rel), 'utf8');
      if (t.includes(STAGING.project_ref) || t.includes(STAGING.publishable_key)) bad.push(rel);
    }
    if (bad.length) { fs.rmSync(dist, {recursive: true, force: true}); throw new Error('Staging references remain in: ' + bad.join(', ')); }
  }
  return {env, out: dist, files: files.length, project_ref: cfg.project_ref, release};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const a = parseArgs(process.argv.slice(2));
    const r = build({env: a.env, out: a.out, file: a.file});
    console.log(`Built ${r.files} files for ${r.env} (project ${r.project_ref}) into ${path.relative(root, r.out)}`);
  } catch (e) { console.error('Build failed: ' + e.message); process.exit(1); }
}
