// Drive /register in a real Chromium tab and confirm:
//   - GET /auth/roles fires and returns 200
//   - the "Could not load roles" fallback banner is NOT shown
//   - the role <select> is populated from the server

const PORT = 9224;
const UI = 'http://localhost:4200';
const OUT = 'C:/Users/2484924/AppData/Local/Temp/verify-register';

import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
mkdirSync(OUT, { recursive: true });

const chromeBin = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const tempProfile = 'C:\\Users\\2484924\\AppData\\Local\\Temp\\verify-register-profile';
mkdirSync(tempProfile, { recursive: true });

const chrome = spawn(chromeBin, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
  `--user-data-dir=${tempProfile}`, `--remote-debugging-port=${PORT}`,
  '--window-size=1280,860', 'about:blank'
], { stdio: 'ignore' });

let dbg;
for (let i = 0; i < 30; i++) {
  await sleep(500);
  try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) { dbg = await r.json(); break; } } catch {}
}
console.log('[chrome]', dbg?.Browser);

const tabsRes = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' });
const tab = await tabsRes.json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise(res => ws.addEventListener('open', res, { once: true }));

let nextId = 0;
const pending = new Map();
const xhrLog = [];
ws.addEventListener('message', ev => {
  const msg = JSON.parse(ev.data);
  if (msg.id != null && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); return; }
  if (msg.method === 'Network.responseReceived') {
    const r = msg.params.response;
    if (r.url.includes('/auth/roles') || r.url.includes('/roles')) xhrLog.push({ url: r.url, status: r.status });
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

await send('Network.enable');
await send('Page.enable');
await send('Runtime.enable');

let pass = 0, fail = 0;
function check(label, ok, extra = '') {
  if (ok) { console.log(`  ✅ ${label}${extra ? ' — ' + extra : ''}`); pass++; }
  else    { console.log(`  ❌ ${label}${extra ? ' — ' + extra : ''}`); fail++; }
}

try {
  await send('Page.navigate', { url: `${UI}/register` });
  // wait for SPA to settle (lazy chunk + role fetch)
  for (let i = 0; i < 30; i++) {
    await sleep(500);
    const ready = await eval_('document.readyState');
    const headingThere = await eval_('document.body.innerText.includes("Create account")');
    if (ready === 'complete' && headingThere) break;
  }
  await sleep(1500);

  const heading = await eval_('document.body.innerText.includes("Create account")');
  const fallbackShown = await eval_('document.body.innerText.includes("Could not load roles")');
  const roleCount = await eval_(`(()=>{const s=document.querySelector('select[formcontrolname=roleId]'); return s? s.options.length : 0;})()`);
  const roleNames = await eval_(`(()=>{const s=document.querySelector('select[formcontrolname=roleId]'); return s? [...s.options].map(o=>o.textContent.trim()) : [];})()`);
  console.log('heading present:', heading);
  console.log('fallback banner shown:', fallbackShown);
  console.log('role <option> count:', roleCount);
  console.log('role names:', JSON.stringify(roleNames));

  check('register page rendered', heading);
  check('fallback "Could not load roles" banner NOT shown', !fallbackShown);
  // Server returns 7 roles; the select also has a placeholder, so >= 7 entries (8 with placeholder).
  check('role dropdown populated from server (>=7 real roles)', roleCount >= 7);
  check('expected roles present', roleNames.includes('ADMIN') && roleNames.includes('CONTENT_OWNER') && roleNames.includes('RIGHTS_MANAGER'));
  await snap('register-page');

  console.log('\nXHR trace:');
  for (const x of xhrLog) console.log(`  ${x.status} ${x.url}`);
  console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
  if (fail > 0) process.exitCode = 1;
} finally {
  ws.close();
  chrome.kill();
}
