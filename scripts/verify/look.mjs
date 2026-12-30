#!/usr/bin/env node
// look.mjs — open a dashboard in headless Chrome the morning after the sample run and count what a person can see.
//   node scripts/verify/look.mjs <url> <evidence dir>
// Twelve facts: for each of the three changes the sample run makes, its title, the metric it should move, the claim
// that was checked, and a picture of the result. Counted first as the page opens, then again after opening every round.
// Last line: "N of 12 facts visible as the page opens, M after opening every round".
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [url, out] = process.argv.slice(2);
const FACTS = [
  ['Offer a 5-minute first session', 'share of first visits that start a timer', 'sets the timer to 05:00 and starts it'],
  ['Say what happens after the session', 'share of started sessions that finish', 'One task. Then a 5-minute break.'],
  ["Count today's finished sessions", 'share of visitors who come back the next day', 'shows how many were finished today'],
];
const bin = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium'].find((p) => fs.existsSync(p));
if (!bin) { console.log('Google Chrome is not installed'); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-look-'));
const chrome = spawn(bin, ['--headless', '--disable-gpu', '--no-first-run', '--hide-scrollbars', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore' });
let code = 1;
try {
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 150 && !fs.existsSync(portFile); i++) await sleep(100);
  await sleep(100);
  const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
  const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const open = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (open.has(d.id)) { open.get(d.id)(d.result); open.delete(d.id); } };
  const send = (method, params = {}) => new Promise((r) => { open.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.value;
  const picture = async (name, full) => fs.writeFileSync(path.join(out, name), Buffer.from((await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: full })).data, 'base64'));
  // innerText leaves out hidden elements; CSS may change the case, so compare in lower case
  const see = `({ text: document.body.innerText.toLowerCase(), pictures: [...document.images].filter((i) => i.naturalWidth > 0 && i.checkVisibility()).map((i) => i.src) })`;
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url });
  let v; for (let i = 0; i < 100; i++) { await sleep(100); v = await js(see); if (v?.text.includes('round')) break; }
  await sleep(1000);
  const score = (texts, pictures) => {
    const all = texts.join('\n').toLowerCase();
    return FACTS.flat().filter((f) => all.includes(f.toLowerCase())).length + Math.min(3, new Set(pictures).size);
  };
  v = await js(see); fs.writeFileSync(path.join(out, 'page.txt'), `${v.text}\n\npictures:\n${v.pictures.join('\n')}\n`);
  await picture('page.png', true);
  const first = score([v.text], v.pictures), texts = [v.text], pictures = [...v.pictures];
  const rounds = await js(`[...new Set([...document.querySelectorAll('[data-round]')].map((e) => e.dataset.round))]`);
  for (const n of rounds) {
    await js(`document.querySelector('[data-round="${n}"]').click()`); await sleep(300);
    v = await js(see); texts.push(v.text); pictures.push(...v.pictures);
    if (n === '1') await picture('round-1.png', false);
    await js(`document.querySelectorAll('dialog[open]').forEach((d) => d.close())`);
  }
  fs.writeFileSync(path.join(out, 'after-opening-rounds.txt'), texts.join('\n\n-----\n\n'));
  console.log(`${first} of 12 facts visible as the page opens, ${score(texts, pictures)} after opening every round`);
  code = 0; ws.close();
} catch (e) { console.log(String(e?.message || e)); }
chrome.kill(); await new Promise((r) => { if (chrome.exitCode !== null || chrome.signalCode) r(); else chrome.on('exit', r); });
try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Chrome may still be writing; it is a temp folder */ }
process.exit(code);
