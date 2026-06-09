// End-to-end CDP-driven verification:
//   (A) Admin approval flow — pending login blocked, admin approves via UI, login succeeds
//   (B) Notification bell — admin is logged in, we POST a contract via API,
//       wait ~35 s for the 30-s poll, observe bell badge + dropdown entry.

const PORT = 9223;
const UI = 'http://localhost:4200';
const GW = 'http://localhost:8082';
const ADMIN_EMAIL = 'verify-admin@test.local';
const PENDING_EMAIL = 'verify-pending@test.local';
const PASSWORD = 'TestPass123!';
const OUT = 'C:/Users/2484924/AppData/Local/Temp/verify-approve-bell';

import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
mkdirSync(OUT, { recursive: true });

const chromeBin = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const tempProfile = 'C:\\Users\\2484924\\AppData\\Local\\Temp\\verify-cdp-profile2';
mkdirSync(tempProfile, { recursive: true });

console.log('[chrome] launching');
const chrome = spawn(chromeBin, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
  `--user-data-dir=${tempProfile}`, `--remote-debugging-port=${PORT}`,
  '--window-size=1400,900', 'about:blank'
], { stdio: 'ignore' });

let dbg;
for (let i = 0; i < 30; i++) {
  await sleep(500);
  try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) { dbg = await r.json(); break; } } catch {}
}
if (!dbg) { console.error('chrome devtools never came up'); chrome.kill(); process.exit(1); }
console.log('[chrome]', dbg.Browser);

const tabsRes = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' });
const tab = await tabsRes.json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise(res => ws.addEventListener('open', res, { once: true }));

let nextId = 0;
const pending = new Map();
const xhrLog = [];
ws.addEventListener('message', async ev => {
  const msg = JSON.parse(ev.data);
  if (msg.id != null && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); return; }
  if (msg.method === 'Network.responseReceived') {
    const r = msg.params.response;
    if (r.url.includes('/auth/') || r.url.includes('/users/') || r.url.includes('/contracts') || r.url.includes('/api/schedules')) {
      xhrLog.push({ url: r.url, status: r.status, method: msg.params.type, ts: Date.now() });
    }
  }
});
function send(method, params = {}) {
  const id = ++nextId;
  return new Promise(resolve => { pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
}
async function eval_(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
  return r.result?.result?.value;
}
async function snap(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  if (r.result?.data) {
    const f = `${OUT}/${name}.png`;
    writeFileSync(f, Buffer.from(r.result.data, 'base64'));
    console.log('[snap]', f);
  }
}
async function navigate(url) {
  await send('Page.navigate', { url });
  for (let i = 0; i < 40; i++) {
    await sleep(250);
    if ((await eval_('document.readyState')) === 'complete') break;
  }
  await sleep(800);
}

await send('Network.enable');
await send('Page.enable');
await send('Runtime.enable');

let pass = 0, fail = 0;
function check(label, ok, extra = '') {
  if (ok) { console.log(`  ✅ ${label}${extra ? ' — ' + extra : ''}`); pass++; }
  else    { console.log(`  ❌ ${label}${extra ? ' — ' + extra : ''}`); fail++; }
}

try {
  // ============================================================
  // PART A — admin approval flow
  // ============================================================
  console.log('\n=== A1) /register page wording ===');
  await navigate(`${UI}/register`);
  const regText = await eval_('document.body.innerText');
  check('register page renders', regText.includes('Create account'));
  // The success copy only appears AFTER submitting. Probe the source instead via a quick request body.
  await snap('A1-register');

  console.log('\n=== A2) /login submit as pending user → expect approval message ===');
  await navigate(`${UI}/login`);
  await eval_(`(()=>{const e=document.querySelector('input[type=email]');const p=document.querySelector('input[type=password]');
    e.value='${PENDING_EMAIL}';e.dispatchEvent(new Event('input',{bubbles:true}));
    p.value='${PASSWORD}';   p.dispatchEvent(new Event('input',{bubbles:true}));
    document.querySelector('button[type=submit]').click();})()`);
  await sleep(2000);
  const loginErr = await eval_(`(()=>{const el=[...document.querySelectorAll('div')].find(d=>d.className.includes('text-brand-300')); return el? el.innerText.trim() : '';})()`);
  console.log(`  inline error: ${JSON.stringify(loginErr)}`);
  console.log(`  url: ${await eval_('location.pathname')}`);
  check('login shows "pending admin approval" message', /pending admin approval/i.test(loginErr));
  check('stayed on /login', (await eval_('location.pathname')) === '/login');
  await snap('A2-pending-blocked');

  console.log('\n=== A3) /admin/login submit as admin → /dashboard ===');
  await navigate(`${UI}/admin/login`);
  await eval_(`(()=>{const e=document.querySelector('input[type=email]');const p=document.querySelector('input[type=password]');
    e.value='${ADMIN_EMAIL}';e.dispatchEvent(new Event('input',{bubbles:true}));
    p.value='${PASSWORD}';   p.dispatchEvent(new Event('input',{bubbles:true}));
    document.querySelector('button[type=submit]').click();})()`);
  for (let i = 0; i < 30; i++) { await sleep(300); if ((await eval_('location.pathname')) === '/dashboard') break; }
  await sleep(1500);
  const path = await eval_('location.pathname');
  const role = await eval_('JSON.parse(localStorage.getItem("sc.auth")||"{}").role');
  check('admin landed on /dashboard', path === '/dashboard');
  check('stored role === ADMIN', role === 'ADMIN');
  await snap('A3-dashboard');

  console.log('\n=== A4) /users page shows pending user with Approve button ===');
  await navigate(`${UI}/users`);
  await sleep(1500);
  const hasPendingRow = await eval_(`document.body.innerText.includes('verify-pending@test.local')`);
  const hasStatusCol = await eval_(`document.body.innerText.includes('Pending') && document.body.innerText.includes('Approved')`);
  const pendingBtn = await eval_(`(()=>{const btns=[...document.querySelectorAll('button')]; return btns.some(b=>b.innerText.includes('Approve'));})()`);
  const filterBtn = await eval_(`(()=>{const btns=[...document.querySelectorAll('button')]; return btns.some(b=>b.innerText.includes('Pending only') || b.innerText.includes('Show all'));})()`);
  check('users page lists verify-pending', hasPendingRow);
  check('Status column shows Pending + Approved chips', hasStatusCol);
  check('Approve action button present', pendingBtn);
  check('Pending-only filter button present', filterBtn);
  await snap('A4-users-page');

  console.log('\n=== A5) Click Approve on the pending row ===');
  await eval_(`(()=>{
    const row=[...document.querySelectorAll('tr')].find(r=>r.innerText.includes('verify-pending@test.local'));
    if(!row) return false;
    const btn=[...row.querySelectorAll('button')].find(b=>b.innerText.includes('Approve'));
    btn.click(); return true;
  })()`);
  await sleep(2500); // wait for snackbar + refresh
  const afterApprove = await eval_(`(()=>{
    const row=[...document.querySelectorAll('tr')].find(r=>r.innerText.includes('verify-pending@test.local'));
    return row ? row.innerText : '';
  })()`);
  console.log(`  pending row text after approve: ${JSON.stringify(afterApprove)}`);
  check('pending row now shows Approved chip', /Approved/.test(afterApprove));
  await snap('A5-after-approve');

  console.log('\n=== A6) Pending user logs in successfully through gateway ===');
  // We do this server-side because the SPA is currently authenticated as admin.
  const loginResp = await fetch(`${GW}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: PENDING_EMAIL, password: PASSWORD })
  });
  const loginBody = await loginResp.json();
  console.log(`  status=${loginResp.status}  role=${loginBody.user?.role}  approved=${loginBody.user?.approved}`);
  check('pending user can now log in (HTTP 200)', loginResp.status === 200);
  check('login response approved=true', loginBody.user?.approved === true);

  // ============================================================
  // PART B — notification bell
  // ============================================================
  console.log('\n=== B1) Admin dashboard shows the bell icon ===');
  await navigate(`${UI}/dashboard`);
  await sleep(1500);
  const bellPresent = await eval_(`(()=>{
    const icons=[...document.querySelectorAll('mat-icon')];
    return icons.some(i=>i.textContent.trim()==='notifications');
  })()`);
  check('notification bell icon rendered in shell header', bellPresent);
  await snap('B1-dashboard-with-bell');

  console.log('\n=== B2) Snapshot initial unread count (likely 0) ===');
  const initialBadge = await eval_(`(()=>{
    const btn=[...document.querySelectorAll('button')].find(b=>{
      const i=b.querySelector('mat-icon'); return i && i.textContent.trim()==='notifications';
    });
    if(!btn) return null;
    const span=btn.querySelector('span');
    return span ? span.innerText.trim() : '0';
  })()`);
  console.log(`  initial badge content: ${JSON.stringify(initialBadge)}`);

  console.log('\n=== B3) POST a new contract through gateway (with admin JWT) ===');
  const adminJwt = await eval_(`JSON.parse(localStorage.getItem("sc.auth")||"{}").token`);
  const newContract = {
    titleId: 1, territoryListJson: 'IN,US', startDate: '2026-06-01', endDate: '2026-12-31',
    exclusivityFlag: false, termsSummary: 'verify-bell test contract', status: 'ACTIVE'
  };
  const cResp = await fetch(`${GW}/contracts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminJwt}` },
    body: JSON.stringify(newContract)
  });
  const cBody = await cResp.text();
  console.log(`  contract POST status=${cResp.status}  body[0..200]: ${cBody.slice(0, 200)}`);
  check('contract POST returns 2xx', cResp.status >= 200 && cResp.status < 300);

  console.log('\n=== B4) Wait ~35s for the next NotificationsService poll ===');
  for (let s = 5; s <= 40; s += 5) { await sleep(5000); process.stdout.write(`  …${s}s `); }
  console.log();

  const badgeAfter = await eval_(`(()=>{
    const btn=[...document.querySelectorAll('button')].find(b=>{
      const i=b.querySelector('mat-icon'); return i && i.textContent.trim()==='notifications';
    });
    if(!btn) return null;
    const span=btn.querySelector('span');
    return span ? span.innerText.trim() : '0';
  })()`);
  console.log(`  badge content after poll: ${JSON.stringify(badgeAfter)}`);
  check('bell badge appeared after contract creation', /^\d+$/.test(badgeAfter || '') && Number(badgeAfter) >= 1);

  console.log('\n=== B5) Open the bell dropdown and confirm the new contract is listed ===');
  await eval_(`(()=>{
    const btn=[...document.querySelectorAll('button')].find(b=>{
      const i=b.querySelector('mat-icon'); return i && i.textContent.trim()==='notifications';
    });
    btn.click();
  })()`);
  await sleep(800);
  const dropdownText = await eval_(`document.body.innerText`);
  const showsContract = /new contract/i.test(dropdownText);
  console.log(`  dropdown body contains "New contract": ${showsContract}`);
  check('dropdown contains "New contract" entry', showsContract);
  await snap('B5-bell-dropdown');

  console.log('\n=== B6) After opening, badge should clear (mark-all-seen on open) ===');
  await sleep(400);
  // Close menu by clicking elsewhere
  await eval_(`document.body.click()`);
  await sleep(500);
  const badgeAfterOpen = await eval_(`(()=>{
    const btn=[...document.querySelectorAll('button')].find(b=>{
      const i=b.querySelector('mat-icon'); return i && i.textContent.trim()==='notifications';
    });
    if(!btn) return null;
    const span=btn.querySelector('span');
    return span ? span.innerText.trim() : '';
  })()`);
  console.log(`  badge content after open: ${JSON.stringify(badgeAfterOpen)}`);
  check('badge cleared after opening menu (markAllSeen)', !badgeAfterOpen || badgeAfterOpen === '');

  console.log('\n=== XHR trace ===');
  for (const x of xhrLog) console.log(`  ${x.status} ${x.url}`);
  console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
  if (fail > 0) process.exitCode = 1;
} finally {
  ws.close();
  chrome.kill();
}
