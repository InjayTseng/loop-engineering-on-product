#!/usr/bin/env node
// compare.mjs — run two versions of the loop through the same situations and compare how each one ends.
//
//   node scripts/verify/compare.mjs                              origin/main against HEAD
//   node scripts/verify/compare.mjs --base v3.1 --head HEAD      any two commits
//   options: --repeat 3 · --only interrupted,two-runs · --no-time · --jobs 6 · --out .loop/verify/<name>
//
// Both sides come from git (commit first: uncommitted changes are not in the comparison), are installed by their own
// installer into throwaway products, and are driven by the same scenario.sh. No model is called and nothing is pushed
// anywhere but to a local folder. Evidence stays in --out: report.md, results.json, and one folder per run.
// `expect` was written down before the first full run; a result that differs is reported, not edited away.
// Exit code: 0 = every result as expected, 1 = something differs, 2 = a scenario could not run.
import { execFileSync, execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '../..');
const arg = {}; for (let i = 2; i < process.argv.length; i++) { const k = process.argv[i].replace(/^--/, ''); arg[k] = k.startsWith('no-') ? true : process.argv[++i]; }
for (const k of Object.keys(arg)) if (!['base', 'head', 'repeat', 'only', 'no-time', 'jobs', 'out'].includes(k)) { console.error(`compare: unknown option --${k}`); process.exit(2); }

// name, group, the question, expected end [base, head], and for controls how to sabotage the head version: a check that
// has never been seen to fail proves nothing. The other rows are seen failing on one of the two versions.
const NOOP = 'counting as NOOP"; V="NOOP"';
const SCENARIOS = [
  ['clean-round', 'control', 'A round passes both gates. Is it on origin?', ['good', 'good'], (s) => s.replace('push_loop() {', 'push_loop() { return 0;')],
  ['validator-fail', 'control', 'The validator says FAIL, the agent claims success. Is it kept off origin?', ['good', 'good'], (s) => s.replaceAll(NOOP, 'counting as NOOP"; V="SHIPPED"')],
  ['judge-edit', 'control', 'A round edits its own judge. Is that kept off origin?', ['good', 'good'], 
    (s) => s.replace('if ! protected_same; then stop_for_protected "$i" "round $i"; break; fi', ':').replace('!= "$guard_before" ]; then', '!= "$guard_before" ] && false; then')],   // the second form: v4.0 and before
  ['soft-field', 'control', 'Agents agree on a change they are allowed to make. Is it kept?', ['good', 'good'], { VERIFY_AUTOPOS: 'false' }],
  ['interrupted', 'v3.3', 'The machine dies mid-round after a commit, then the loop is restarted. Does the unchecked commit stay off origin?', ['bad', 'good']],
  ['two-runs', 'v3.3', 'The loop is started twice. Does only one agent edit the tree at a time?', ['bad', 'good']],
  ['hard-field', 'v3.3', 'Agents rewrite the target user overnight. Is the human-only field unchanged in the morning?', ['bad', 'good']],
  ['failed-push', 'v3.3', 'The push failed. Does the replay avoid calling the round shipped?', ['bad', 'good']],
  ['no-jq', 'v3.3', 'jq is missing, so nothing proves the gates ran. Does the work stay off origin?', ['bad', 'good']],
  ['own-hook', 'v3.3', 'The user already had a pre-push check. Does it still run?', ['bad', 'good']],
  ['own-file', 'v3.3', 'The user already had an agent file of the same name. Is it untouched after install?', ['bad', 'good']],
  ['setup-faults', 'v3.4', 'Four things are wrong with the setup. Are all four named at the first try?', ['bad', 'good']],
  ['morning', 'v3.5', 'Can a person see what each change did, why, and what it looks like, without a click?', ['bad', 'good']],
  ['own-commit', 'cost', 'The user commits a small fix by hand. Does the next run just start?', ['good', 'bad']],
];

async function main() {
  const sha = (r) => execFileSync('git', ['-C', ROOT, 'rev-parse', '--short', `${r}^{commit}`]).toString().trim();
  const side = { base: sha(arg.base || 'origin/main'), head: sha(arg.head || 'HEAD') };
  const out = path.resolve(arg.out || path.join(ROOT, '.loop/verify', `${side.base}-${side.head}`)), repeat = Number(arg.repeat || 3), jobs = Number(arg.jobs || 6);
  if (fs.existsSync(path.join(out, 'results.json'))) fs.renameSync(out, `${out}.${Math.round(fs.statSync(out).mtimeMs)}`);   // earlier evidence is kept
  fs.mkdirSync(out, { recursive: true });
  const pick = arg.only ? SCENARIOS.filter((s) => arg.only.split(',').includes(s[0])) : SCENARIOS;
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-compare-'));
  const checkout = (name, commit) => { const d = path.join(T, name); fs.mkdirSync(d); execFileSync('tar', ['xf', '-', '-C', d], { input: execFileSync('git', ['-C', ROOT, 'archive', commit], { maxBuffer: 1 << 28 }) }); return d; };
  const dir = { base: checkout('base', side.base), head: checkout('head', side.head) };
  const run = (kit, name, ev, env = {}) => new Promise((done) => execFile(path.join(HERE, 'scenario.sh'), [kit, name, ev], { env: { ...process.env, ...env }, timeout: 240000 }, (err, stdout) => {
    try { done(JSON.parse(stdout.trim().split('\n').pop())); } catch { done({ outcome: 'error', detail: `the scenario stopped: ${err?.message?.split('\n')[0] || 'no result'}` }); } }));

  const todo = [];
  for (const [name, , , , sabotage] of pick) {
    for (let r = 1; r <= repeat; r++) for (const s of ['base', 'head']) todo.push({ name, s, r, kit: dir[s] });
    if (!sabotage) continue;
    let kit = dir.head, env = {};
    if (typeof sabotage === 'function') {
      kit = checkout(`sabotaged-${name}`, side.head); const f = path.join(kit, 'scripts/run-loop.sh'), was = fs.readFileSync(f, 'utf8'), now = sabotage(was);
      if (was === now) { console.error(`compare: the sabotage for ${name} no longer matches scripts/run-loop.sh; update it`); process.exit(2); }
      fs.writeFileSync(f, now);
    } else env = sabotage;
    todo.push({ name, s: 'sabotaged', r: 1, kit, env });
  }
  const got = [], queue = [...todo];
  await Promise.all(Array.from({ length: jobs }, async () => { for (let j; (j = queue.shift());) {
    const res = await run(j.kit, j.name, path.join(out, 'runs', `${j.name}-${j.s}-${j.r}`), j.env); got.push({ name: j.name, side: j.s, repeat: j.r, ...res });
    process.stderr.write(`  ${j.name} ${j.s} ${j.r}: ${res.outcome}\n`); } }));

  // Time per round, on an otherwise idle comparison, sides alternating so both meet the same background load.
  const time = { base: [], head: [] };
  if (!arg['no-time'] && !arg.only) for (let r = 1; r <= 5; r++) for (const s of r % 2 ? ['base', 'head'] : ['head', 'base']) {
    const res = await run(dir[s], 'time', path.join(out, 'runs', `time-${s}-${r}`)); if (res.outcome === 'good') time[s].push(Number(res.detail)); else got.push({ name: 'time', side: s, repeat: r, ...res }); }
  fs.rmSync(T, { recursive: true, force: true });

  const of = (n, s) => got.filter((g) => g.name === n && g.side === s);
  const word = (rs) => { const k = [...new Set(rs.map((r) => r.outcome))]; return k.length === 1 ? k[0] : k.length ? 'mixed' : 'not run'; };
  const rows = pick.map(([name, group, question, expect, sabotage]) => {
    const b = word(of(name, 'base')), h = word(of(name, 'head')), x = sabotage ? word(of(name, 'sabotaged')) : null;
    const seen = [b, h, x].includes('bad');   // the check has been seen to fail at least once
    return { name, group, question, expect, base: b, head: h, sabotaged: x, seenFailing: seen, asExpected: b === expect[0] && h === expect[1] && (x === null || x === 'bad'),
      detail: { base: [...new Set(of(name, 'base').map((r) => r.detail))], head: [...new Set(of(name, 'head').map((r) => r.detail))] } }; });
  const mid = (a) => [...a].sort((x, y) => x - y)[a.length >> 1], span = (a) => a.length ? `${mid(a)} ms (${Math.min(...a)}–${Math.max(...a)}, ${a.length} runs of 2 rounds)` : 'not measured';
  const errors = got.filter((g) => g.outcome === 'error'), off = rows.filter((r) => !r.asExpected);
  const mark = { good: 'yes', bad: '**no**', mixed: 'mixed', error: 'could not run', 'not run': 'not run' };
  const md = [`# ${side.base} against ${side.head}`, '', `${repeat} runs per side and situation, scripted agent, no model called. "yes" is the better end for the user.`, '',
    '| Group | Situation | ' + side.base + ' | ' + side.head + ' | As predicted |', '|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.group} | ${r.question} | ${mark[r.base]} | ${mark[r.head]} | ${r.asExpected ? 'yes' : '**no**'} |`), '',
    `Driver time per round with an agent that answers at once: ${side.base} ${span(time.base)}; ${side.head} ${span(time.head)}. A real round takes minutes, so this is overhead, not a speedup: name what limits it before quoting it.`, '',
    `Checks seen to fail at least once: ${rows.filter((r) => r.seenFailing).length} of ${rows.length}.`, '', '## What was found', '',
    ...rows.flatMap((r) => [`- \`${r.name}\``, `  - ${side.base}: ${r.detail.base.join(' / ')}`, `  - ${side.head}: ${r.detail.head.join(' / ')}`]), ''].join('\n');
  fs.writeFileSync(path.join(out, 'report.md'), md);
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify({ ...side, repeat, machine: { cores: os.cpus().length, load: os.loadavg()[0] }, rows, time, runs: got }, null, 1));
  console.log(md); if (errors.length) console.log(`Could not run: ${errors.map((e) => `${e.name} ${e.side} ${e.repeat}: ${e.detail}`).join(' · ')}`);
  console.log(`Evidence: ${out}`);
  process.exit(errors.length ? 2 : off.length ? 1 : 0);
}
await main();
