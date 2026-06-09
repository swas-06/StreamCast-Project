// CDP-driven end-to-end test against the running dev server.
// Drives the admin login flow through a real Chromium tab — same path a
// human would take — and asserts: (a) /admin/login renders, (b) non-admin
// submission shows the server's rejection message inline, (c) admin
// submission navigates to /dashboard and the shell renders the Admin badge.

const PORT = 9223;
const UI = 'http://localhost:4200';
const ADMIN_EMAIL = 'verify-admin@test.local';
const OWNER_EMAIL = 'verify-owner@test.local';
const PASSWORD = 'TestPass123!';
const OUT = 'C:/Users/2484924/AppData/Local/Temp/verify-admin';

import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
mkdirSync(OUT, { recursive: true });

const chromeBin = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const tempProfile = 'C:\\Users\\2484924\\AppData\\Local\\Temp\\verify-cdp-profile';
mkdirSync(tempProfile, { recursive: true });

console.log('[chrome] starting headless on port', PORT);
const chrome = spawn(chromeBin, [
  '--headless=new',
  '--disable-gpu',
  '--no-sandbox',
  '--hide-scrollbars',
  `--user-data-dir=${tempProfile}`,
  `--remote-debugging-port=${PORT}`,
  '--window-size=1280,860',
  'about:blank'
], { stdio: 'ignore', detached: false });

let dbg;
for (let i = 0; i < 30; i++) {
  await sleep(500);
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/json/version`);
    if (r.ok) { dbg = await r.json(); break; }
  } catch {}
}
if (!dbg) { console.error('chrome devtools never came up'); chrome.kill(); process.exit(1); }
console.log('[chrome] up:', dbg.Browser);

const tabsRes = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' });
const tab = await tabsRes.json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise(res => ws.addEventListener('open', res, { once: true }));

let nextId = 0;
const pending = new Map();
const xhrLog = [];
const reqMatchers = []; // [{predicate, resolve}]

ws.addEventListener('message', async ev => {
  const msg = JSON.parse(ev.data);
  if (msg.id != null && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
    return;
  }
  if (msg.method === 'Network.responseReceived') {
    const r = msg.params.response;
    if (r.url.includes('/auth/')) {
      const entry = { url: r.url, status: r.status, reqId: msg.params.requestId, body: null };
      xhrLog.push(entry);
    }
  } else if (msg.method === 'Network.loadingFinished') {
    const hit = xhrLog.find(x => x.reqId === msg.params.requestId);
    if (hit && hit.body == null) {
      const r = await send('Network.getResponseBody', { requestId: hit.reqId }).catch(() => null);
      if (r?.result?.body != null) {
        hit.body = (r.result.body || '').slice(0, 400);
      } else {
        hit.body = '<no body>';
      }
      // Notify any waiters
      for (let i = reqMatchers.length - 1; i >= 0; i--) {
        if (reqMatchers[i].predicate(hit)) {
          reqMatchers[i].resolve(hit);
          reqMatchers.splice(i, 1);
        }
      }
    }
  }
});

function send(method, params = {}) {
  const id = ++nextId;
  return new Promise(resolve => {
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

function waitForXhr(predicate, timeoutMs = 15000) {
  // Check already-seen first
  const seen = xhrLog.find(predicate);
  if (seen && seen.body != null) return Promise.resolve(seen);
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('waitForXhr timeout')), timeoutMs);
    reqMatchers.push({
      predicate: e => { if (predicate(e)) { clearTimeout(t); return true; } return false; },
      resolve
    });
  });
}

await send('Network.enable');
await send('Page.enable');
await send('Runtime.enable');

async function eval_(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
  return r.result?.result?.value;
}
async function snap(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  if (r.result?.data) {
    const file = `${OUT}/${name}.png`;
    writeFileSync(file, Buffer.from(r.result.data, 'base64'));
    console.log('[snap]', file);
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

let pass = 0, fail = 0;
function check(label, ok, extra = '') {
  if (ok) { console.log(`  ✅ ${label}${extra ? ' — ' + extra : ''}`); pass++; }
  else    { console.log(`  ❌ ${label}${extra ? ' — ' + extra : ''}`); fail++; }
}

try {
  console.log('\n=== 1) Load /admin/login ===');
  await navigate(`${UI}/admin/login`);
  check('page title === "Streamcast Console"', (await eval_('document.title')) === 'Streamcast Console');
  check('Admin Console heading rendered', await eval_('document.body.innerText.includes("Admin Console")'));
  check('Privileged badge present', await eval_('document.body.innerText.includes("Privileged") || document.body.innerText.includes("PRIVILEGED")'));
  check('"Standard sign in" cross-link present', await eval_('document.body.innerText.includes("Standard sign in")'));
  await snap('1-empty-form');

  console.log('\n=== 2) Submit non-admin creds → expect inline rejection, no navigation ===');
  await eval_(`(()=>{
    const e=document.querySelector('input[type=email]');
    const p=document.querySelector('input[type=password]');
    e.value='${OWNER_EMAIL}'; e.dispatchEvent(new Event('input',{bubbles:true}));
    p.value='${PASSWORD}';    p.dispatchEvent(new Event('input',{bubbles:true}));
    document.querySelector('button[type=submit]').click();
  })()`);
  const r2 = await waitForXhr(x => x.url.endsWith('/auth/admin/login'), 15000);
  console.log(`  [xhr] ${r2.status} ${r2.url} → ${r2.body}`);
  await sleep(700); // let Angular render the error div
  const path2 = await eval_('location.pathname');
  const errText2 = await eval_(`(()=>{const el=[...document.querySelectorAll('div')].find(d=>d.className.includes('text-brand-300')); return el? el.innerText.trim() : '';})()`);
  console.log(`  url after submit: ${path2}`);
  console.log(`  error div text: ${JSON.stringify(errText2)}`);
  check('non-admin response status === 400', r2.status === 400, `got ${r2.status}`);
  check('non-admin response body says "not authorised"', /not authorised/i.test(r2.body || ''));
  check('stayed on /admin/login', path2 === '/admin/login');
  check('inline error matches server message', /this account is not authorised/i.test(errText2));
  await snap('2-non-admin-error');

  console.log('\n=== 3) Submit valid admin creds → expect navigate to /dashboard with Admin badge ===');
  await eval_(`(()=>{
    const e=document.querySelector('input[type=email]');
    const p=document.querySelector('input[type=password]');
    e.value=''; e.dispatchEvent(new Event('input',{bubbles:true}));
    p.value=''; p.dispatchEvent(new Event('input',{bubbles:true}));
    e.value='${ADMIN_EMAIL}'; e.dispatchEvent(new Event('input',{bubbles:true}));
    p.value='${PASSWORD}';    p.dispatchEvent(new Event('input',{bubbles:true}));
    document.querySelector('button[type=submit]').click();
  })()`);
  const r3 = await waitForXhr(x => x !== r2 && x.url.endsWith('/auth/admin/login'), 15000);
  console.log(`  [xhr] ${r3.status} ${r3.url} → ${r3.body?.slice(0,150)}…`);
  // Wait for navigation to /dashboard
  let finalPath = '';
  for (let i = 0; i < 40; i++) {
    await sleep(300);
    finalPath = await eval_('location.pathname');
    if (finalPath === '/dashboard') break;
  }
  await sleep(1200); // let shell + dashboard render
  const storedRole = await eval_('JSON.parse(localStorage.getItem("sc.auth")||"{}").role');
  const adminBadgeVisible = await eval_(`(()=>{
    const m=[...document.querySelectorAll('span')].find(e => e.textContent.trim()==='Admin');
    return m ? !!m.offsetParent : false;
  })()`);
  const adminConsoleText = await eval_('document.body.innerText.includes("Admin Console")');
  const dashboardModules = await eval_('document.body.innerText.includes("Modules")');
  console.log(`  final path: ${finalPath}`);
  console.log(`  stored role: ${storedRole}`);
  console.log(`  Admin badge visible: ${adminBadgeVisible}`);
  console.log(`  "Admin Console" breadcrumb visible: ${adminConsoleText}`);
  console.log(`  dashboard Modules section rendered: ${dashboardModules}`);
  check('admin response status === 200', r3.status === 200);
  check('admin response body has "ADMIN" role', /\"role\"\\s*:\\s*\"ADMIN\"|\\"role\\":\\"ADMIN\\"/.test(r3.body || '') || (r3.body || '').includes('"role":"ADMIN"'));
  check('navigated to /dashboard', finalPath === '/dashboard');
  check('localStorage role === ADMIN', storedRole === 'ADMIN');
  check('shell renders "Admin Console" breadcrumb', adminConsoleText);
  check('Admin chip visible in shell', adminBadgeVisible);
  await snap('3-dashboard-as-admin');

  console.log('\n=== XHR trace ===');
  for (const x of xhrLog) console.log(`  ${x.status} ${x.url}`);
  console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
  if (fail > 0) process.exitCode = 1;
} finally {
  ws.close();
  chrome.kill();
}
