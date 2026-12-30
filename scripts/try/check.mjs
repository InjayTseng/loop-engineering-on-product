// The trial product's build check: the page has its headline, its timer and its main button, and its scripts parse.
import fs from 'node:fs';
import vm from 'node:vm';
const html = fs.readFileSync('index.html', 'utf8');
const missing = ['<h1>Pomello</h1>', 'id="time"', 'id="start"'].filter((s) => !html.includes(s));
const errors = [];
for (const [, js] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) try { new vm.Script(js); } catch (e) { errors.push(String(e)); }
const ok = !missing.length && !errors.length;
console.log(JSON.stringify({ ok, missing, errors }));
process.exit(ok ? 0 : 1);
