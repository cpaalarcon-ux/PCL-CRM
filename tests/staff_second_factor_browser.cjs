// Two-step sign-in on the real sign-in page: the code step, a lost phone, and setting up a new one. Fictional data only.
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(require.resolve('playwright', { paths: [process.env.PCL_BROWSER_MODULES || process.cwd()] }));

const root = path.resolve(__dirname, '..');
const siteRoot = process.env.PCL_SITE_ROOT ? path.resolve(process.env.PCL_SITE_ROOT) : root;
const shots = process.env.PCL_SCREENSHOTS;
const types = { '.js': 'application/javascript', '.mjs': 'application/javascript', '.css': 'text/css', '.html': 'text/html' };
const server = http.createServer((req, res) => {
  let file = path.join(siteRoot, decodeURIComponent(req.url.split('?')[0]));
  if (!path.extname(file)) file += '.html';
  if (!file.startsWith(siteRoot) || !fs.existsSync(file)) return res.writeHead(404).end();
  res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
  res.end(fs.readFileSync(file));
});
const session = token => ({ access_token: token, refresh_token: 'fictional-refresh', session_id: 'fictional-session', expires_at: Date.now() / 1000 + 3600 });

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({
    ...(process.env.PCL_BROWSER_EXECUTABLE ? { executablePath: process.env.PCL_BROWSER_EXECUTABLE } : {}),
    headless: true, args: ['--no-sandbox']
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 1000 }, deviceScaleFactor: shots ? 2 : 1 });
    const errors = [], landings = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (/Content Security Policy/i.test(message.text())) errors.push(message.text()); });
    const replies = {
      release_info: () => ({ build: '', commit: null }),
      login: () => ({ ...session('password-only'), second_factor: { step: 'code' } }),
      second_factor_recover: () => ({ second_factor: { step: 'enrol' } }),
      second_factor_start: () => ({ secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', uri: 'otpauth://totp/PCL%20Nexus%3Afictional?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=PCL%20Nexus&algorithm=SHA1&digits=6&period=30' }),
      second_factor_verify: p => p.code === '123456'
        ? { ...session('confirmed'), recovery_codes: Array.from({ length: 10 }, (_, i) => `ABCD-EFGH-JKLM-NPQ${i % 8 + 2}`) }
        : { status: 400, error: 'That code did not match. Enter the newest code.' }
    };
    await page.route('**/staff-pilot.mjs*', route => route.abort());
    await page.route('https://yfjiculexbzpkvtapudk.supabase.co/**', async route => {
      const payload = route.request().postDataJSON() || {}, auth = route.request().headers().authorization;
      const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
      if (payload.action.startsWith('second_factor_')) assert.equal(auth, 'Bearer password-only');
      if (payload.action === 'workspace_landing') {
        landings.push(auth);
        return route.fulfill({ headers, json: { me: { staff_id: 'fictional', login_id: 'fictional', full_name: 'Fictional Partner', category_code: 'PARTNER', allowed_areas: ['projects'] }, firms: [], firm_id: null, my_work: null } });
      }
      const { status = 200, ...json } = replies[payload.action]?.(payload) || {};
      return route.fulfill({ status, headers, json });
    });
    const shot = async name => { if (shots) await page.screenshot({ path: path.join(shots, name + '.png') }); };
    const saved = () => page.evaluate(() => localStorage.getItem('pcl-staff-session-v2'));

    await page.goto(`http://127.0.0.1:${server.address().port}/staff-pilot`);
    await page.waitForFunction(() => !document.querySelector('#loginForm button[type="submit"]').disabled);
    await page.fill('#loginForm [name="login_id"]', 'fictional');
    await page.fill('#loginForm [name="password"]', 'fictional-password');
    await page.click('#loginForm button[type="submit"]');
    await page.getByRole('heading', { name: 'Enter your sign-in code' }).waitFor();
    assert.equal(await page.locator('#loginForm').isVisible(), false);
    assert.equal(await saved(), null, 'a password alone saves no session');
    await shot('1-code');
    await page.fill('#secondFactor [name="code"]', '000000');
    await page.click('#secondFactor button[type="submit"]');
    await page.getByText('That code did not match.', { exact: false }).waitFor();
    await page.getByRole('button', { name: 'I don’t have my phone' }).click();
    await page.fill('#secondFactor [name="recovery_code"]', 'ABCD-EFGH-JKLM-NPQR');
    await shot('2-recovery');
    await page.click('#secondFactor button[type="submit"]');
    await page.locator('.second-factor-qr svg').waitFor();
    await shot('3-setup');
    await page.fill('#secondFactor [name="code"]', '123456');
    await page.click('#secondFactor button[type="submit"]');
    await page.getByRole('heading', { name: 'Recovery codes' }).waitFor();
    const proceed = page.locator('[data-codes-done]');
    assert.equal(await proceed.isDisabled(), true);
    assert.equal(await saved(), null);
    assert.deepEqual(landings, [], 'the workspace has not been requested yet');
    await page.check('[data-codes-saved]');
    await shot('4-codes');
    await proceed.click();
    await page.locator('#workspace').waitFor({ state: 'visible' });
    assert.ok(landings.length && landings.every(auth => auth === 'Bearer confirmed'));
    assert.equal(JSON.parse(await saved()).access_token, 'confirmed');
    assert.equal((await page.content()).includes('ABCD-EFGH'), false, 'recovery codes are gone from the page');
    assert.deepEqual(errors, []);
    console.log('PASS Chromium: the workspace opens only after the phone code, and a lost phone leads to a new setup.');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
