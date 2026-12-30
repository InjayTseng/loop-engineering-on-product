// The trial product's build check: the page has its headline, its timer and its main button, and its scripts parse.
// With a file name it also takes a picture, if Google Chrome is installed. A missing picture is not a failure.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import vm from 'node:vm';
const html = fs.readFileSync('index.html', 'utf8');
const missing = ['<h1>Pomello</h1>', 'id="time"', 'id="start"'].filter((s) => !html.includes(s));
const errors = [];
for (const [, js] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) try { new vm.Script(js); } catch (e) { errors.push(String(e)); }
const out = process.argv[2];
if (out) {
  const chrome = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find((p) => fs.existsSync(p));
  const profile = fs.mkdtempSync(`${out}.profile-`);
  if (chrome) try {
    execFileSync(chrome, ['--headless', '--disable-gpu', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${profile}`, '--window-size=500,660', `--screenshot=${out}`, `file://${process.cwd()}/index.html`], { stdio: 'ignore', timeout: 15000 });
  } catch { /* no picture */ }
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
}
const ok = !missing.length && !errors.length;
console.log(JSON.stringify({ ok, missing, errors }));
process.exit(ok ? 0 : 1);
