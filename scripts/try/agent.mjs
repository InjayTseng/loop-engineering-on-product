#!/usr/bin/env node
// agent.mjs — a scripted stand-in for the `claude` CLI, used only by scripts/try.sh. There is no AI here: every
// idea, verdict and change below was written in advance. The driver, its checks, the commits, the pushes and the
// dashboard around it are the real ones.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const prompt = process.argv.slice(2).join(' ');
const pace = Number(process.env.TRY_PACE ?? 1.5) * 1000;
const round = Number(process.env.LOOP_ROUND || 0);
const stream = process.argv.includes('stream-json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const git = (...a) => execFileSync('git', ['-c', 'user.name=Scripted trial', '-c', 'user.email=trial@example.invalid', ...a], { stdio: ['ignore', 'pipe', 'ignore'] }).toString();
const out = (o) => stream && console.log(JSON.stringify(o));
async function step(node, note) { execFileSync('scripts/loop-event.sh', ['step', node, note]); await sleep(pace); }
function gate(agentType, prompt, report) {
  out({ type: 'user', tool_use_result: { status: 'completed', agentType, prompt, content: [{ type: 'text', text: report }] } });
}
function reply(text) {
  if (stream) out({ type: 'result', subtype: 'success', session_id: `trial-${process.pid}`, result: text, total_cost_usd: 0, duration_ms: 0, num_turns: 1, usage: {} });
  else console.log(text);
}
function ledger(status, idea, why) { fs.appendFileSync('.claude/tasks/_idea_ledger.md', `- [${status}] ${idea}: ${why}\n`); }

const ROUNDS = {
  1: { category: 'activation', step: 'landing→start', title: 'Offer a 5-minute first session', slug: 'five-minute-start',
    claim: 'A "Try 5 minutes" button under Start sets the timer to 05:00 and starts it.', metric: 'share of first visits that start a timer, up', rejects: [],
    edits: [['<!-- first-run -->', '<p><button class="quiet" id="five">Try 5 minutes</button></p>'],
      ['<!-- script -->', "<script>document.getElementById('five').onclick = () => { left = 5 * 60; show(); run(); };</script>\n<!-- script -->"]] },
  2: { category: 'engagement', step: 'start→finish', title: 'Say what happens after the session', slug: 'what-comes-next',
    claim: 'Under the buttons, the page says: "One task. Then a 5-minute break."', metric: 'share of started sessions that finish, up',
    rejects: [['Show "12,480 people are focusing now"', 'the number would be invented; this product may not fake signals. REDIRECT: use something true about this session']],
    edits: [['<!-- finish -->', '<p>One task. Then a 5-minute break.</p>']] },
  3: { category: 'retention', step: 'finish→return', title: "Count today's finished sessions", slug: 'today-count',
    claim: 'After a session ends, the page shows how many were finished today, and still does after a reload.', metric: 'share of visitors who come back the next day, up', rejects: [],
    edits: [['<!-- history -->', '<p id="today">Finished today: 0</p>'],
      ['<!-- script -->', `<script>
  const key = 'pomello-' + new Date().toDateString(), today = () => { document.getElementById('today').textContent = 'Finished today: ' + (localStorage.getItem(key) || 0); };
  document.addEventListener('finished', () => { localStorage.setItem(key, Number(localStorage.getItem(key) || 0) + 1); today(); });
  today();
</script>
<!-- script -->`]] },
  4: { rejects: [['Add six colour themes', 'pleasant, but no step of the funnel depends on it. REDIRECT: a reason to return'],
    ['Daily streak badge', "repeats round 3's idea under another name. REDIRECT: a different stage"], ['Confetti when a session ends', 'a second reward on the same moment. REDIRECT: a different stage']] },
  5: { rejects: [['Email reminder at 9 a.m.', 'needs accounts, which are a non-goal'], ['Share your focus card', 'nobody has asked to share, and nothing measures it'],
    ['A paid plan with more timers', 'the free timer has no returning users yet']] },
};

if (/state-auditor/.test(prompt)) { execFileSync('node', ['check.mjs', process.env.TRY_SHOT || '']); await sleep(pace); gate('state-auditor', 'audit the product', 'AUDIT: GAPS — no reason to finish or to return'); reply('AUDIT: GAPS — no reason to finish or to return'); process.exit(0); }
if (/trajectory-monitor/.test(prompt)) { await sleep(pace); gate('trajectory-monitor', 'last commits', 'TRAJ: CONTINUE — three different stages'); reply('TRAJ: CONTINUE — three different stages'); process.exit(0); }

const r = ROUNDS[round];
if (!r) { reply('LOOP_RESULT: NOOP | rejects=0'); process.exit(0); }
await step('C', 'read the product as it is today');
for (const [idea, why] of r.rejects) {
  await step('R', `idea: ${idea}`); await step('F', `value gate: ${idea}`);
  gate('value-critic', idea, `VALUE: REJECT — ${why}`); ledger('REJECTED', idea, why);
}
if (!r.title) { reply(`LOOP_RESULT: REJECTED | rejects=${r.rejects.length}`); process.exit(0); }
await step('R', `idea: ${r.title}`); await step('F', `value gate: ${r.title}`);
gate('value-critic', r.title, `VALUE: ACCEPT — impact=4 novelty=4 effort_fit=5`);
await step('S', `write the spec: ${r.title}`);
const prp = `PRPs/round-${round}-${r.slug}.md`;
fs.mkdirSync('PRPs', { recursive: true });
fs.writeFileSync(prp, `# ${r.title}\n\n- Funnel step: ${r.step}\n- Expected metric: ${r.metric}, read in the page's own analytics (sample)\n- Validator CLAIM: ${r.claim}\n- Not verified: a real phone, and whether anyone uses it\n`);
await step('D', r.title);
let html = fs.readFileSync('index.html', 'utf8');
for (const [from, to] of r.edits) { if (!html.includes(from)) throw new Error(`trial: ${from} not found`); html = html.replace(from, () => to); }
fs.writeFileSync('index.html', html);
await step('B', 'run the build check');
execFileSync('node', ['check.mjs', process.env.TRY_SHOT || '']);
await step('V', `check the claim: ${r.claim}`);
gate('validator', `CLAIM: ${r.claim}`, `VERDICT: PASS\nCLAIM: ${r.claim}\nEVIDENCE: scripted trial; the build check passed on the changed page`);
ledger('COMPLETED', r.title, `round ${round}`);
await step('Y', 'commit');
git('add', 'index.html', prp, '.claude/tasks/_idea_ledger.md');
git('commit', '-qm', `loop(${r.category}): ${r.title} — moves ${r.step}`);
reply(`LOOP_RESULT: SHIPPED | category=${r.category} | step=${r.step} | rejects=${r.rejects.length}`);
