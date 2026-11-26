/* Browser check for the full stack (React + Express + MongoDB).
   Needs: the API running (npm run server), the React dev server running (npm run dev), a freshly seeded database (npm run seed),
   and Playwright (npm i -D playwright). Run: node e2e/browser-check.cjs
   Set BASE if the app is not at http://localhost:5173/ and SHOTS to save screenshots. */
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BASE = process.env.BASE || 'http://localhost:5173/';
const SHOTS = process.env.SHOTS || '';
let pass = 0, fail = 0;
const check = (name, ok, extra) => { (ok ? pass++ : fail++); console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok || !extra ? '' : '  -> ' + extra)); };

async function login(page, email, password) {
  await page.goto(BASE + '#/login');
  await page.fill('#loginEmail', email);
  await page.fill('#loginPass', password);
  await page.click('button[type=submit]:has-text("Login")');
  await page.waitForSelector('.sidebar', { timeout: 8000 });
}
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true }); } };

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const newPage = async () => {
    const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 850 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/401|403|404|409|410|400/.test(m.text())) errors.push(m.text()); });
    page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'Document is unclear' : undefined));
    return page;
  };

  /* ---------- Riya (User) ---------- */
  let page = await newPage();
  await page.goto(BASE + '#/login');
  await page.fill('#loginEmail', 'user@vaultsync.com');
  await page.fill('#loginPass', 'wrong-password');
  await page.click('button[type=submit]:has-text("Login")');
  await page.waitForSelector('.error-text:has-text("Invalid email or password")');
  check('wrong password shows the server error', true);

  await login(page, 'user@vaultsync.com', 'user123');
  check('Riya reaches the dashboard', (await page.textContent('.welcome h2')).includes('Riya'));
  check('dashboard shows at most 3 announcements', (await page.locator('#dashboardAnnouncements .ann-item').count()) === 3);
  check('User has no User Management link', (await page.locator('.nav a:has-text("User Management")').count()) === 0);
  await shot(page, '01-user-dashboard');

  await page.reload();
  await page.waitForSelector('.sidebar');
  check('login survives a page reload (JWT kept)', (await page.textContent('.sidebar-foot .who')).includes('Riya'));

  await page.goto(BASE + '#/users');
  await page.waitForSelector('.welcome, .sidebar');
  check('User opening #/users is sent back to the dashboard', page.url().endsWith('#/dashboard'));

  await page.goto(BASE + '#/documents');
  await page.waitForSelector('tbody tr');
  check('vault lists only Riya\'s 4 documents', (await page.locator('tbody tr').count()) === 4);
  await page.fill('input[placeholder^="Search by file"]', 'fee');
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 1);
  check('search filters through the API', (await page.textContent('tbody tr')).includes('Fee-Receipt'));
  await page.fill('input[placeholder^="Search by file"]', '');
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 4);

  // upload with progress
  const tmp = path.join(os.tmpdir(), 'Marksheet-Sem6.pdf');
  fs.writeFileSync(tmp, '%PDF-1.4 e2e upload');
  await page.click('button:has-text("+ Upload")');
  await page.setInputFiles('#upFiles', tmp);
  await page.selectOption('#upFolder', 'Academics');
  await page.fill('#upTags', 'e2e, marksheet');
  await page.click('.modal button[type=submit]');
  await page.waitForSelector('tbody tr:has-text("Marksheet-Sem6.pdf")');
  check('uploaded file appears in the vault', true);
  check('upload toast confirms', (await page.textContent('.toast')).includes('uploaded'));

  // unsupported file is refused
  const bad = path.join(os.tmpdir(), 'virus.exe');
  fs.writeFileSync(bad, 'MZ');
  await page.click('button:has-text("+ Upload")');
  await page.setInputFiles('#upFiles', bad);
  await page.click('.modal button[type=submit]');
  await page.waitForSelector('.field-error');
  check('unsupported file type shows a field error', (await page.textContent('.field-error')).includes('PDF'));
  await page.click('.modal button:has-text("Cancel")');

  // real download
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('tbody tr:has-text("Marksheet-Sem6.pdf") button:has-text("Download")').click()
  ]);
  check('download returns the real file name', dl.suggestedFilename() === 'Marksheet-Sem6.pdf', dl.suggestedFilename());
  const saved = await dl.path();
  check('downloaded file has the uploaded content', fs.readFileSync(saved, 'utf8') === '%PDF-1.4 e2e upload');

  // new version
  await page.locator('tbody tr:has-text("Marksheet-Sem6.pdf") button:has-text("Versions")').click();
  fs.writeFileSync(tmp, '%PDF-1.4 e2e upload second');
  await page.setInputFiles('.modal input[type=file]', tmp);
  await page.fill('.modal input[placeholder^="What changed"]', 'second version');
  await page.click('.modal button:has-text("Upload new version")');
  await page.waitForSelector('.modal tr:has-text("v2")');
  check('new version is listed as v2 (current)', (await page.textContent('.modal tr:has-text("v2")')).includes('Current'));
  await page.keyboard.press('Escape');

  // share link
  await page.locator('tbody tr:has-text("Marksheet-Sem6.pdf") button:has-text("Share")').click();
  await page.fill('#shPass', 'e2e-pass');
  await page.fill('#shMax', '2');
  await page.click('.modal button:has-text("Create link")');
  await page.waitForSelector('.link-box input');
  const link = await page.inputValue('.link-box input');
  check('share link is created', /#\/share\/[\w-]+$/.test(link), link);
  await page.keyboard.press('Escape');
  await shot(page, '02-vault');

  // guest opens the share link
  const guest = await newPage();
  await guest.goto(link);
  await guest.waitForSelector('h2:has-text("Password required")');
  await guest.fill('input[type=password]', 'nope');
  await guest.click('button:has-text("Unlock")');
  await guest.waitForSelector('.error-text:has-text("Incorrect password")');
  check('guest: wrong link password is refused', true);
  await guest.fill('input[type=password]', 'e2e-pass');
  await guest.click('button:has-text("Unlock")');
  await guest.waitForSelector('.share-meta');
  check('guest: correct password opens the document', (await guest.textContent('.share-card h2')).includes('Marksheet'));
  const [gdl] = await Promise.all([guest.waitForEvent('download'), guest.click('button:has-text("Download")')]);
  check('guest: download works', gdl.suggestedFilename() === 'Marksheet-Sem6.pdf');
  await guest.waitForFunction(() => document.body.textContent.includes('1 of 2'));
  check('guest: downloads left counter updates', true);
  await guest.goto(BASE + '#/share/secure5678xy');
  await guest.waitForSelector('h2:has-text("Password required")');
  await guest.goto(BASE + '#/share/does-not-exist');
  await guest.waitForSelector('h2:has-text("Link not found")');
  check('guest: unknown link shows "Link not found"', true);
  await guest.context().close();

  // request submission
  await page.goto(BASE + '#/requests');
  await page.waitForSelector('tbody tr');
  const row = page.locator('tbody tr:has-text("Bonafide")');
  check('request list shows Riya\'s assigned requests', (await page.locator('tbody tr').count()) === 2);
  await row.locator('button:has-text("Submit")').click();
  await page.waitForSelector('#subDoc');
  await page.click('.modal button[type=submit]');
  await page.waitForSelector('tbody tr:has-text("Bonafide") .badge:has-text("Awaiting review")');
  check('submission shows Awaiting review', true);
  await page.goto(BASE + '#/shared');
  await page.waitForSelector('tbody tr');
  check('Shared Links lists the links Riya created', (await page.locator('tbody tr').count()) >= 3);
  await page.goto(BASE + '#/activity');
  await page.waitForSelector('tbody tr');
  check('Activity shows personal trail incl. the share events', (await page.textContent('tbody')).includes('Share'));

  /* ---------- Manager ---------- */
  const mgr = await newPage();
  await login(mgr, 'manager@vaultsync.com', 'manager123');
  await mgr.goto(BASE + '#/requests');
  await mgr.waitForSelector('tbody tr');
  check('Manager sees only requests they created (2)', (await mgr.locator('tbody tr').count()) === 2, String(await mgr.locator('tbody tr').count()));
  await mgr.goto(BASE + '#/announcements');
  await mgr.waitForSelector('.ann-item');
  check('Manager sees announcements without Create button', (await mgr.locator('button:has-text("Create Announcement")').count()) === 0);
  check('Manager does not see the expired announcement', (await mgr.locator('.ann-item:has-text("Orientation week")').count()) === 0);

  /* ---------- Admin ---------- */
  const adm = await newPage();
  await login(adm, 'admin@vaultsync.com', 'admin123');
  await adm.goto(BASE + '#/requests');
  await adm.waitForSelector('tbody tr');
  const adminRows = await adm.locator('tbody tr').count();
  check('Admin sees progress of all requests (3)', adminRows === 3, String(adminRows));
  await adm.locator('tbody tr:has-text("Submit Fee Receipt")').locator('button').click();
  await adm.waitForSelector('.modal table');
  check('Admin sees progress only (no review buttons) for another person\'s request', (await adm.locator('.modal button:has-text("Approve")').count()) === 0);
  await adm.keyboard.press('Escape');

  // Admin creates an announcement
  await adm.goto(BASE + '#/announcements');
  await adm.waitForSelector('.ann-item');
  check('Admin sees the expired announcement', (await adm.locator('.ann-item.expired').count()) === 1);
  await adm.click('button:has-text("Create Announcement")');
  await adm.fill('#annTitle', 'ab');
  await adm.fill('#annMessage', 'abc');
  await adm.click('.modal button[type=submit]');
  await adm.waitForSelector('.field-error');
  check('server validation errors show per field', (await adm.locator('.field-error').count()) >= 2);
  await adm.fill('#annTitle', 'Library closed on Friday');
  await adm.fill('#annMessage', 'The central library is closed on Friday for stock-taking.');
  await adm.check('#annImportant');
  await adm.click('.modal button[type=submit]');
  await adm.waitForSelector('.ann-item:has-text("Library closed on Friday")');
  check('Admin published an announcement', true);
  await adm.goto(BASE + '#/users');
  await adm.waitForSelector('tbody tr');
  check('Admin sees User Management with the 4+ members', (await adm.locator('tbody tr').count()) >= 4);
  await shot(adm, '03-admin-users');

  // Riya sees it on the dashboard; Manager reviews Riya's submission
  await page.goto(BASE + '#/dashboard');
  await page.waitForSelector('#dashboardAnnouncements .ann-item');
  check('Riya sees the new announcement first on her dashboard', (await page.locator('#dashboardAnnouncements .ann-item').first().textContent()).includes('Library closed'));
  await shot(page, '04-user-dashboard-after');
  await mgr.goto(BASE + '#/requests');
  await mgr.waitForSelector('tbody tr');
  await mgr.locator('tbody tr:has-text("Submit Fee Receipt") button').click();
  await mgr.waitForSelector('.modal tr:has-text("Riya")');
  const [rdl] = await Promise.all([mgr.waitForEvent('download'), mgr.locator('.modal tr:has-text("Riya") button:has-text("Download")').click()]);
  check('reviewer can download the submitted document', rdl.suggestedFilename().includes('Fee-Receipt'));
  await mgr.locator('.modal tr:has-text("Riya") button:has-text("Reject")').click();
  await mgr.waitForSelector('.modal tr:has-text("Riya") .badge:has-text("Rejected")');
  check('reject asks for a reason and updates the status', true);
  await page.goto(BASE + '#/requests');
  await page.waitForSelector('tbody tr:has-text("Submit Fee Receipt") .badge:has-text("Rejected")');
  check('Riya sees the rejection and the reason', (await page.textContent('tbody tr:has-text("Submit Fee Receipt")')).includes('Document is unclear'));
  await page.goto(BASE + '#/activity');
  await page.waitForSelector('tbody tr');
  check('Riya\'s activity shows the reviewer download of her document', (await page.textContent('tbody')).includes('Reviewer Download'));
  await shot(page, '05-user-activity');

  // logout
  await page.click('.sidebar-foot button:has-text("Log out")');
  await page.waitForSelector('#loginEmail');
  check('logout returns to the login page', page.url().includes('#/login'));
  await page.goto(BASE + '#/documents');
  await page.waitForSelector('#loginEmail');
  check('after logout, protected pages redirect to login', true);

  check('no unexpected console or page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('CRASH', e.message); process.exit(2); });
