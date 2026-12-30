// review.test.mjs — the morning review: what waits for a human, what it cost, and which state the page is in.
// Usage: node scripts/dashboard/test/review.test.mjs      (exit 0 = all pass; needs git)
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { decision, evidenceLine, githubRepo, prpFacts } from "../review.mjs";
import { buildState } from "../state.mjs";

let fail = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fail = 1;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `\n       got:  ${JSON.stringify(got)}\n       want: ${JSON.stringify(want)}`}`);
};
const d = mkdtempSync(join(tmpdir(), "loop-review-"));
const git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...a], { cwd: d, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const put = (f, s) => { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), s); };
const lines = (...o) => o.map((x) => JSON.stringify(x)).join("\n") + "\n";

git("init", "-q"); git("symbolic-ref", "HEAD", "refs/heads/main");
put("loop.config.env", 'DEPLOY_BRANCH="main"\nLOOP_BRANCH="loop"\n'); put(".gitignore", ".loop/\n"); put("a.txt", "0"); git("add", "-A"); git("commit", "-qm", "init");
git("remote", "add", "origin", "https://user:s3cret@github.com/acme/shop.git"); git("update-ref", "refs/remotes/origin/main", "HEAD");
git("checkout", "-q", "-b", "loop");
const base = git("rev-parse", "--short", "HEAD");
put("a.txt", "1"); put("PRPs/one.md", "- Validator CLAIM: The page says one.\n- **Expected metric:** signups, up\n"); git("add", "-A"); git("commit", "-qm", "loop(activation): Say one — moves landing");
const c1 = git("rev-parse", "--short", "HEAD"); git("update-ref", "refs/remotes/origin/loop", "HEAD");
put("a.txt", "2"); put("PRPs/two.md", "- Validator CLAIM: [one observable sentence]\n"); git("add", "-A"); git("commit", "-qm", "loop(retention): Say two — moves return");
const c2 = git("rev-parse", "--short", "HEAD");

const run = "20260101T000000-1";
const events = (...tail) => put(".loop/events.jsonl", lines(
  { ts: "2026-01-01T00:00:00Z", type: "run_start", run, n: 5, branch: "loop" }, { type: "audit_start", round: 0 }, { type: "audit", round: 0, verdict: "GAPS" },
  { ts: "2026-01-01T00:01:00Z", type: "round_start", round: 1 }, { type: "round_end", round: 1, verdict: "SHIPPED", rejects: 2, base, commit: c1, subject: "loop(activation): Say one — moves landing", step: "landing" },
  { ts: "2026-01-01T00:02:00Z", type: "round_start", round: 2 }, { type: "round_end", round: 2, verdict: "PUSH_FAILED", rejects: 0, base: c1, commit: c2, subject: "loop(retention): Say two — moves return", step: "return" }, ...tail));
const plateau = "value plateau — rejection rate high";
const parked = (reason) => { events({ ts: "2026-01-01T00:03:00Z", type: "park", reason }); put(".loop/state", `WAITING_FOR_P: ${reason}\n`); return buildState(d); };
put(".loop/gates.jsonl", lines(
  { run: "older", round: 1, kind: "round", agent: "validator", verdict: { token: "FAIL" }, report: "" },
  { run, round: 1, kind: "round", agent: "validator", verdict: { token: "FAIL" }, report: "VERDICT: FAIL" },
  { run, round: 1, kind: "round", agent: "validator", verdict: { token: "PASS" }, report: "VERDICT: PASS\nEVIDENCE: saw one" }));
put(".loop/usage.jsonl", lines({ run: "older", kind: "round", cost_usd: 99 }, { run, kind: "audit", cost_usd: 0.5 }, { run, kind: "round", cost_usd: null }));
put(`.loop/shots/${run}-r000.png`, "png0"); put(`.loop/shots/${run}-r001.png`, "png1");

console.log("### a run that ran out of ideas, with changes to review");
{
  const s = parked(plateau), [a, b] = s.review.changes;
  eq("results first", [s.mode, s.review.waiting], ["review", 2]);
  eq("title, claim and metric from the commit and its PRP", [a.title, a.claim, a.metric], ["Say one", "The page says one.", "signups, up"]);
  eq("an unfilled template line is not a claim or a metric", [b.claim, b.metric], ["", ""]);
  eq("the last validator verdict of this run counts", [a.check.verdict, a.check.evidence, b.check.verdict], ["PASS", "saw one", ""]);
  eq("before and after pictures; none for a round without one", [a.before, a.after, b.before, b.after], [`${run}-r000.png`, `${run}-r001.png`, "", ""]);
  eq("diff link for a pushed commit, without the remote's credentials", a.url, `https://github.com/acme/shop/compare/${base}...${c1}`);
  eq("no link for a commit that is only here", [b.pushed, b.url, s.review.unpushedCount], [false, "", 1]);
  eq("nothing sent to the page holds the remote's password", JSON.stringify(s).includes("s3cret"), false);
  eq("cost: known part, and how many calls have none (one null, one never recorded)", s.review.cost, { usd: 0.5, calls: 3, missing: 2 });
  eq("the direction question is there too", [s.turn.kind, s.turn.command, s.turn.reason], ["positioning", "/position", plateau]);
}
console.log("### which state the page is in");
eq("a safety stop comes before the results", [parked("1 unreviewed local commit(s) on loop").mode, buildState(d).turn.kind], ["turn", "commits"]);
events({ ts: "2026-01-01T00:03:00Z", type: "done", rounds: 2 }); rmSync(join(d, ".loop/state"));
eq("a finished run", [buildState(d).mode, buildState(d).review.next.command], ["review", "scripts/run-loop.sh"]);
events({ ts: "2026-01-01T00:03:00Z", type: "stop", reason: "usage limit: resets 3am" });
eq("a usage limit says start again", [buildState(d).mode, /after the reset/.test(buildState(d).review.next.text)], ["review", true]);
events({ ts: "2026-01-01T00:03:00Z", type: "round_start", round: 3 }); put(".loop/run.pid", `${process.pid}\n`);
{ const s = buildState(d); eq("running; the open call is not missing data", [s.mode, s.review.cost.calls, s.review.cost.missing], ["running", 3, 2]); }
rmSync(join(d, ".loop/run.pid"));
git("branch", "-f", "main", "loop");
eq("on the local live branch only: still not on the remote", [parked(plateau).review.unpushedCount, parked(plateau).review.changes.map((c) => c.pushed)], [1, [true, false]]);
git("branch", "-f", "main", base);
git("update-ref", "refs/remotes/origin/main", c1);
{ const s = parked(plateau); eq("one of two merged", [s.review.waiting, s.review.changes.map((c) => c.waiting)], [1, [false, true]]); }
git("checkout", "-q", "main"); git("merge", "-q", "--squash", "loop"); git("commit", "-qm", "squash"); git("checkout", "-q", "loop");
eq("everything on the live branch (squashed): only the decision is left", [parked(plateau).review.waiting, parked(plateau).mode], [0, "turn"]);

console.log("### decisions and small parsers");
eq("each kind of stop asks its own question", ["round 2 left the loop branch (now on 'x')", "protected files changed around an interrupted round (a)", "round 1 changed protected paths (a)", "the state audit @ round 0 changed protected paths (a)", "protected files changed since before the state audit @ round 0 of run x (a)", "round 1 claimed SHIPPED but recorded no gate hand-backs", `${plateau} — autonomous positioning was refused: it changed`, plateau]
  .map((r) => decision(r).kind), ["branch", "protected", "protected", "protected", "protected", "gates", "positioning", "positioning"]);
eq("GitHub remotes", ["git@github.com:a/b.git", "https://github.com/a/b", "ssh://git@github.com/a/b.git", "https://tok@github.com/a/b.git", "https://github.com.evil.example/a/b", "/tmp/origin.git"].map(githubRepo), ["a/b", "a/b", "a/b", "a/b", "", ""]);
eq("evidence: a Markdown report shows how the claim was checked, not the build command", evidenceLine('VERDICT: PASS\n\nEVIDENCE:\n- **Build gate:** `x` exited 0.\n- **Method:** I drove `index.html` in Chrome.\n\nSCORECARD: 1:Pass'), "Method: I drove index.html in Chrome.");
eq("evidence: only a build line, one plain line, none", [evidenceLine("EVIDENCE:\n- **Gate:** ok"), evidenceLine("EVIDENCE: saw one\nBLOCKERS: x"), evidenceLine("VERDICT: PASS")], ["Gate: ok", "saw one", ""]);
eq("no PRP", prpFacts(""), { claim: "", metric: "", notVerified: "", differs: "", removes: "", category: "" });

console.log("### server: pictures");
{
  const port = 4900 + Math.floor(Math.random() * 90);
  const srv = spawn("node", [join(dirname(fileURLToPath(import.meta.url)), "../serve.mjs"), "--port", String(port), "--root", d], { stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((r) => srv.stdout.once("data", r));
  const get = async (n) => { const r = await fetch(`http://127.0.0.1:${port}/api/shot?name=${encodeURIComponent(n)}`); return [r.status, r.headers.get("content-type").split(";")[0]]; };
  eq("a kept picture", await get(`${run}-r001.png`), [200, "image/png"]);
  eq("nothing else", [(await get("../events.jsonl"))[0], (await get("../../a-r001.png"))[0], (await get("x-r009.png"))[0]], [403, 403, 404]);
  srv.kill();
}
rmSync(d, { recursive: true, force: true });
console.log(fail ? "REVIEW TESTS FAILED" : "ALL REVIEW TESTS PASSED");
process.exit(fail);
