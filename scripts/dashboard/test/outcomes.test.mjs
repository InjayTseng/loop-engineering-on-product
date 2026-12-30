// outcomes.test.mjs — made / merged / reverted from git; "moved" only from a person's record.
// Usage: node scripts/dashboard/test/outcomes.test.mjs      (exit 0 = all pass; needs git)
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { brief, outcomes } from "../../outcomes.mjs";
import { buildState } from "../state.mjs";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
let fail = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fail = 1;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `\n       got:  ${JSON.stringify(got)}\n       want: ${JSON.stringify(want)}`}`); };
const d = mkdtempSync(join(tmpdir(), "loop-out-"));
let when = Date.now() - 30 * 86400e3;
const git = (...a) => { when += 60e3; const t = new Date(when).toISOString();
  return execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...a], { cwd: d, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, GIT_AUTHOR_DATE: t, GIT_COMMITTER_DATE: t } }).trim(); };
const put = (f, s) => { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), s); };
const change = (n, cat, metric) => { put(`f${n}.txt`, String(n)); put(`PRPs/${n}.md`, `- Expected metric: ${metric}\n`); git("add", "-A"); git("commit", "-qm", `loop(${cat}): Change ${n} — moves x`); return git("rev-parse", "HEAD"); };
const cli = (args, env = {}) => { const e = { ...process.env, ...env }; if (!("LOOP_NO_PUSH" in env)) delete e.LOOP_NO_PUSH; const r = spawnSync("node", ["scripts/outcomes.mjs", ...args], { cwd: d, encoding: "utf8", env: e }); return [r.status, (r.stdout + r.stderr).trim()]; };

cpSync(join(SRC, "scripts/outcomes.mjs"), join(d, "scripts/outcomes.mjs")); cpSync(join(SRC, "scripts/dashboard/review.mjs"), join(d, "scripts/dashboard/review.mjs")); cpSync(join(SRC, "scripts/eval/label-outcomes.mjs"), join(d, "scripts/eval/label-outcomes.mjs"));
git("init", "-q"); git("symbolic-ref", "HEAD", "refs/heads/main"); put("loop.config.env", 'DEPLOY_BRANCH="main"\nLOOP_BRANCH="loop"\n'); git("add", "-A"); git("commit", "-qm", "init"); git("checkout", "-q", "-b", "loop");
const a = change(1, "activation", "signups, up"), b = change(2, "retention", "return visits, up"), c = change(3, "maintenance", "none");
git("checkout", "-q", "main"); git("merge", "-q", "--no-ff", "-m", "merge", "loop"); git("revert", "--no-edit", b); git("checkout", "-q", "loop");
const p = change(4, "activation", "shares, up");

console.log("### from git alone");
{ const o = outcomes(d), by = Object.fromEntries(o.changes.map((x) => [x.commit, x]));
  eq("made, merged, reverted; nothing counts as moved", [o.totals.made, o.totals.merged, o.totals.reverted, o.totals.measured, o.totals.moved], [4, 3, 1, 0, 0]);
  eq("due: on live for a week, with a metric, not reverted", o.changes.filter((x) => x.due).map((x) => x.commit), [a]);
  eq("not due right after the merge", outcomes(d, Date.parse(by[a].mergedAt) + 86400e3).totals.due, 0);
  eq("the brief says nothing is known", /measured=0/.test(brief(d)) && /do not read shipped or merged as useful/.test(brief(d)), true); }

console.log("### record: a person, real numbers, a change users have seen");
const full = ["--before", "10%", "--after", "14%", "--source", "GA4", "--period", "2026-01-01..14"];
eq("an agent of the loop is refused", cli(["record", a, "--result", "moved", ...full], { LOOP_NO_PUSH: "1" })[0], 1);
eq("no figures, no result", /needs --before, --after, --source, --period/.test(cli(["record", a, "--result", "moved"])[1]), true);
eq("a change that is not live", /not on the live branch/.test(cli(["record", p, "--result", "moved", ...full])[1]), true);
eq("an unknown commit, an unknown result", [cli(["record", "main", "--result", "moved", ...full])[0], cli(["record", a, "--result", "great", ...full])[0]], [1, 1]);
eq("nothing was written by any of these", outcomes(d).totals.measured, 0);
eq("unclear needs only a reason", cli(["record", a, "--result", "unclear", "--note", "too few visits"])[0], 0);
eq("a later record replaces it", [cli(["record", a.slice(0, 8), "--result", "moved", ...full])[0], outcomes(d).totals.unclear, outcomes(d).totals.moved, outcomes(d).totals.due], [0, 0, 1, 0]);
eq("both records are kept in the file", readFileSync(join(d, "product/outcomes.jsonl"), "utf8").trim().split("\n").length, 2);
eq("the brief names it, with its figures", /- MOVED \[activation\] Change 1 \| aimed at: signups, up \| 10% → 14%; GA4; 2026-01-01..14/.test(brief(d)) && /By category: activation: 1 measured, 1 moved/.test(brief(d)) && /REVERTED \[retention\] Change 2/.test(brief(d)), true);
eq("the dashboard reads the same", buildState(d).outcomes.totals.moved, 1);
git("checkout", "-q", "main"); git("branch", "-qD", "loop"); git("checkout", "-q", "-b", "loop");
put("product/outcomes.jsonl", `{"commit":"${"1".repeat(40)}","title":"Old one","category":"a","result":"flat"}\nnot json\n{"commit":"x","result":"amazing"}\n`);
eq("a measured change outlives its branch; bad lines are ignored", [outcomes(d).totals.flat, outcomes(d).totals.measured], [1, 1]);
rmSync(d, { recursive: true, force: true });
console.log(fail ? "OUTCOME TESTS FAILED" : "ALL OUTCOME TESTS PASSED");
process.exit(fail);
