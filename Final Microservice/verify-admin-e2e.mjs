// Drive the admin login UI end-to-end against the running dev server.
// Uses Playwright (downloaded via npx). Prints every network response
// touching /auth/admin/login and captures three frames so a reviewer can
// see the flow: empty form, error for non-admin, success on /dashboard.

import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const OUT = process.env.OUT || 'C:/Users/2484924/AppData/Local/Temp/verify-admin';
mkdirSync(OUT, { recursive: true });

const UI = process.env.UI || 'http://127.0.0.1:4200';
const ADMIN_EMAIL = 'verify-admin@test.local';
const OWNER_EMAIL = 'verify-owner@test.local';
const PASSWORD    = 'TestPass123!';

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
const page = await ctx.newPage();

page.on('response', async (r) => {
  const u = r.url();
  if (u.includes('/auth/admin/login') || u.includes('/auth/login')) {
    let body = '';
    try { body = (await r.text()).slice(0, 200); } catch {}
    console.log(`[xhr] ${r.status()} ${r.request().method()} ${u} → ${body}`);
  }
});

async function snap(name) {
  const path = `${OUT}/${name}.png`;
  await page.screenshot({ path, fullPage: false });
  console.log(`[snap] ${path}`);
}

console.log('=== 1) Load /admin/login ===');
await page.goto(`${UI}/admin/login`, { waitUntil: 'networkidle' });
await snap('1-empty-form');
console.log('  title:', await page.title());
console.log('  heading visible:', await page.getByText('Admin Console').isVisible());

console.log('\n=== 2) Submit non-admin creds — expect inline error ===');
await page.fill('input[type=email]', OWNER_EMAIL);
await page.fill('input[type=password]', PASSWORD);
await Promise.all([
  page.waitForResponse(r => r.url().includes('/auth/admin/login')),
  page.click('button[type=submit]')
]);
await page.waitForTimeout(400);
const errText = await page.locator('.text-brand-300, [class*="error"]').first().innerText().catch(() => '');
console.log('  url after submit:', page.url());
console.log('  inline error text:', JSON.stringify(errText));
await snap('2-non-admin-error');

console.log('\n=== 3) Submit valid admin creds — expect navigate to /dashboard ===');
await page.fill('input[type=email]', '');
await page.fill('input[type=email]', ADMIN_EMAIL);
await page.fill('input[type=password]', '');
await page.fill('input[type=password]', PASSWORD);
await Promise.all([
  page.waitForResponse(r => r.url().includes('/auth/admin/login') && r.status() === 200),
  page.click('button[type=submit]')
]);
// Wait for the SPA to actually route.
await page.waitForURL(/\/dashboard$/, { timeout: 10000 });
await page.waitForLoadState('networkidle');
console.log('  url after success:', page.url());
const adminBadge = page.locator('text=Admin').first();
const badgeVisible = await adminBadge.isVisible().catch(() => false);
console.log('  Admin badge visible:', badgeVisible);
const role = await page.evaluate(() => {
  const raw = localStorage.getItem('sc.auth');
  return raw ? JSON.parse(raw).role : null;
});
console.log('  stored role:', role);
await snap('3-dashboard-as-admin');

await browser.close();
console.log('\nDONE');
