// review.mjs — what a human needs after (or instead of) a run: the decision that blocks it, and the changes that
// wait for review. Used by state.mjs. Reads files and local git only; it never fetches, so "on GitHub" means
// "as of the last push or fetch from this machine".
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p) => { try { return readFileSync(p, "utf8"); } catch { return ""; } };
const git = (root, ...a) => { try { return execFileSync("git", a, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; } };
const jsonl = (p) => read(p).split("\n").flatMap((l) => { try { return l.trim() ? [JSON.parse(l)] : []; } catch { return []; } });
const pad = (n) => String(n).padStart(3, "0");

// owner/repo only: a remote URL can carry a token
export function githubRepo(url) {
  const m = String(url).trim().match(/^(?:https?:\/\/(?:[^@/]+@)?github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/);
  return m ? `${m[1]}/${m[2]}` : "";
}

// The lines a PRP states about its own bet. Template placeholders ("[...]", "<...>") count as not stated.
export function prpFacts(text) {
  const field = (re) => {
    const m = text.match(re); const v = m ? m[1].replace(/[*`]/g, "").trim() : "";
    return /^[[<].*[\]>]$/.test(v) ? "" : v.slice(0, 400);
  };
  const named = (k) => field(new RegExp(`^\\s*(?:[-*]\\s*)?(?:\\*\\*)?${k}(?:\\*\\*)?\\s*:(?:\\*\\*)?\\s*(.+)$`, "im"));
  return { claim: field(/^\s*(?:[-*]\s*)?(?:\*\*)?(?:Validator )?CLAIM(?:\*\*)?\s*:(?:\*\*)?\s*(.+)$/im),
    metric: named("Expected metric"), notVerified: named("Not verified"), differs: named("Differs from"), removes: named("Removes"),
    category: (text.match(/\bcategory\s*:[\s*`]*([\w-]+)/i) || [])[1] || "" };
}

// One line on how the claim was checked. Real reports are Markdown lists that open with the build command, which says
// nothing about the claim: take the first point after it.
export function evidenceLine(report) {
  const body = ((report.match(/^\s*EVIDENCE:([\s\S]*?)(?=^\s*(?:SCORECARD|BLOCKERS|NICE_TO_HAVE):|(?![\s\S]))/m) || [])[1] || "").trim();
  const points = body.split("\n").filter((l) => /^[-*]\s+\S/.test(l)).map((l) => l.replace(/^[-*]\s+/, "").replace(/\*\*|`/g, "").trim());
  const line = points.find((l) => !/^(build|gate|correctness)\b[^:]{0,20}:/i.test(l)) || points[0] || body.split("\n")[0].replace(/\*\*|`/g, "");
  return line.length > 300 ? `${line.slice(0, 297)}…` : line;
}

const facts = new Map();   // commits never change
function commitFacts(root, base, commit) {
  const key = `${root}\0${base}\0${commit}`;
  if (!facts.has(key)) {
    const names = git(root, "diff", "--name-only", base || `${commit}^`, commit).split("\n").filter(Boolean);
    const prp = names.find((f) => /^PRPs\/[^/]+\.md$/.test(f));
    facts.set(key, { full: git(root, "rev-parse", "-q", "--verify", `${commit}^{commit}`), prp,
      files: names.filter((f) => !/^(PRPs|research|\.claude|product)\//.test(f)), ...prpFacts(prp ? git(root, "show", `${commit}:${prp}`) : "") });
  }
  return facts.get(key);
}

// What is on record about the change one round made: its spec's own words, and the validator's verdict in that run.
const gatesOf = (root, runId, cfg) => jsonl(join(root, ".loop/gates.jsonl")).filter((g) => runId && g.run === runId && ["round", "reval"].includes(g.kind) && g.agent === (cfg.GATE_VALIDATOR_AGENT || "validator"));
function onRecord(r, f, gates) {
  const g = gates.filter((x) => x.round === r.n).at(-1);
  return { commit: r.commit, title: (r.subject || "").replace(/^loop\([^)]*\):\s*/, "").replace(/\s+—\s+moves .*$/, "") || r.commit,
    claim: f.claim, metric: f.metric, notVerified: f.notVerified, check: { verdict: g?.verdict?.token || "", evidence: evidenceLine(g?.report || "") } };
}
// The changes of every run on record, oldest first. runs: [{ runId, rounds }]
export function allChanges(root, runs, cfg) {
  return runs.flatMap(({ runId, rounds }) => { const gates = gatesOf(root, runId, cfg); return rounds.filter((r) => r.commit).map((r) => onRecord(r, commitFacts(root, r.base, r.commit), gates)); });
}

// Cost of one run. A call without a figure is counted and shown, never treated as free.
export function runCost(root, runId, events, live) {
  const start = events.find((e) => e.type === "run_start")?.ts || "";
  const rows = jsonl(join(root, ".loop/usage.jsonl")).filter((u) => (runId ? u.run === runId : start && u.ts >= start));
  const known = rows.filter((u) => typeof u.cost_usd === "number");
  // every call the driver announced; the one still running has no figure yet
  const announced = events.filter((e) => ["round_start", "audit_start", "traj_start", "position_start", "reval_start"].includes(e.type)).length - (live ? 1 : 0);
  const calls = Math.max(rows.length, announced, 0);
  return { usd: known.reduce((a, u) => a + u.cost_usd, 0), calls, missing: calls - known.length };
}

// Why the run is waiting, as a decision: what to decide, what it is based on, what to do about it.
export function decision(reason, loop = "loop") {
  const r = reason || "";
  const is = (re) => re.test(r);
  if (is(/left the loop branch|could not move its commits off/i)) return { kind: "branch", title: "Inspect the branch", decision: "Which commits belong on the loop branch?",
    suggestion: "Nothing was pushed. Look at where the commits are, put them where they belong, then restart the driver.", command: "git log --oneline --all --graph -20" };
  if (is(/unreviewed local commit/i)) return { kind: "commits", title: "Review local commits", decision: "Keep these commits, or set them aside?",
    suggestion: "Read them first. To keep them, run scripts/run-loop.sh --accept-local. To set them aside, use the command printed at the end of .loop/loop.log.", command: `git log -p refs/heads/${loop} --not --remotes=origin` };
  if (is(/protected files changed|changed protected/i)) return { kind: "protected", title: "Review protected files", decision: "Did you make this change to the loop's own rules, or did an agent?",
    suggestion: "An agent may not edit its own judges or settings. Undo the change if it is not yours, then restart the driver. To keep it, run scripts/run-loop.sh --accept-local first.", command: "git status && git diff" };
  if (is(/no gate hand-backs/i)) return { kind: "gates", title: "Check missing reviews", decision: "Were the reviews skipped, or only not recorded?",
    suggestion: "Open the round's log. If the reviews ran, the Claude CLI's output format may have changed; do not run a night until they are recorded.", command: "scripts/doctor.sh" };
  if (is(/autonomous positioning was refused/i)) return { kind: "positioning", title: "Review the proposed direction", decision: "Should any of the refused change to the positioning be made?",
    suggestion: "The attempted change was undone and kept as a diff in .loop/. If you want part of it, make it yourself with /position.", command: "/position" };
  return { kind: "positioning", title: "Review positioning", decision: "What should the loop work on next?",
    suggestion: "Good ideas in the current direction are running out. Read what was turned down, then choose the next direction with /position and restart the driver.", command: "/position" };
}

// What to do after a run that did not park.
function nextAfter(status, stopReason) {
  const r = stopReason || "";
  if (/usage limit/i.test(r)) return { text: "The run stopped at a Claude usage limit. Start it again after the reset; an unfinished round is picked up.", command: "scripts/run-loop.sh" };
  if (/push failed/i.test(r)) return { text: "Pushing kept failing. Check the remote and your credentials; the checked commits are pushed at the next start.", command: "scripts/doctor.sh" };
  if (/structural/i.test(r)) return { text: "Several rounds in a row did not get through the build or the checks. Fix the build check before the next night.", command: "scripts/doctor.sh --build" };
  if (status === "done") return { text: "The run used all its rounds and still found ideas. The same direction can run again.", command: "scripts/run-loop.sh" };
  return { text: r ? `The run stopped: ${r}` : "The driver ended without a final report. Check the last round before you start it again.", command: "scripts/doctor.sh" };
}

export function buildReview(root, { run, runId, events, rounds, cfg, ideas }) {
  const loop = run.branch || "loop", live = cfg.DEPLOY_BRANCH || "main";
  const exists = (ref) => Boolean(git(root, "rev-parse", "-q", "--verify", `${ref}^{commit}`));
  const liveRefs = [`refs/remotes/origin/${live}`, `refs/heads/${live}`].filter(exists), loopRef = `refs/heads/${loop}`, remote = `refs/remotes/origin/${loop}`;
  const list = (...a) => new Set(git(root, "rev-list", ...a).split("\n").filter(Boolean));
  // On live: reachable from it, or the live branch already has the same files (a squash merge of everything).
  const same = liveRefs.some((ref) => git(root, "rev-parse", `${ref}^{tree}`) === git(root, "rev-parse", `${loopRef}^{tree}`));
  const waiting = same || !liveRefs.length ? new Set() : list(loopRef, ...liveRefs.map((r) => `^${r}`));
  // Not on the remote: only origin's branches say so. The local live branch may be ahead of origin.
  const local = exists(loopRef) ? list(loopRef, ...[remote, `refs/remotes/origin/${live}`].filter(exists).map((r) => `^${r}`)) : new Set();
  const repo = githubRepo(git(root, "remote", "get-url", "origin"));

  const gates = gatesOf(root, runId, cfg);
  const shot = (n) => { const f = `${runId}-r${pad(n)}.png`; return runId && existsSync(join(root, ".loop/shots", f)) ? f : ""; };
  const same2 = (a, b) => { try { return readFileSync(join(root, ".loop/shots", a)).equals(readFileSync(join(root, ".loop/shots", b))); } catch { return false; } };
  let before = shot(0);
  const changes = [];
  for (const r of rounds) {
    if (!r.commit) continue;
    const f = commitFacts(root, r.base, r.commit), after = shot(r.n);
    const pushed = Boolean(f.full) && !local.has(f.full);
    changes.push({
      ...onRecord(r, f, gates), round: r.n, verdict: r.verdict, category: r.category || "", step: r.step || "",
      prp: f.prp || "", files: f.files.slice(0, 8), fileCount: f.files.length,
      before: after ? before : "", after, samePicture: Boolean(after && before && same2(before, after)),
      found: Boolean(f.full), waiting: waiting.has(f.full), pushed,
      url: repo && pushed ? (r.base ? `https://github.com/${repo}/compare/${r.base}...${r.commit}` : `https://github.com/${repo}/commit/${r.commit}`) : "",
      show: `git diff ${r.base || `${r.commit}^`} ${r.commit}`,
    });
    if (after) before = after;
  }
  const turned = rounds.reduce((a, r) => a + (r.rejects || 0), 0);
  const parked = run.status === "parked";
  return {
    changes, waiting: changes.filter((c) => c.waiting).length,
    older: [...waiting].filter((c) => !changes.some((x) => c.startsWith(x.commit))).length,
    unpushed: [...local].map((c) => git(root, "log", "-1", "--format=%h %s", c)).slice(0, 20), unpushedCount: local.size,
    pushCommand: "scripts/run-loop.sh", cost: runCost(root, runId, events, run.status === "running"),
    rounds: rounds.filter((r) => r.verdict).length, turnedDown: turned,
    rejected: turned ? ideas.filter((i) => i.status === "REJECTED").slice(-Math.min(turned, 3)).map((i) => ({ title: i.title, why: i.detail })) : [],
    next: parked ? null : nextAfter(run.status, run.stopReason),
    live,
  };
}

// The page's three states. A safety stop always comes first. A run that only ran out of ideas shows its results
// first, with the question of direction below them; once they are merged, the question is all that is left.
export function pickMode(run, review, turn, replay) {
  if (replay) return "replay";
  if (run.status === "running") return "running";
  if (run.status === "idle") return "idle";
  if (run.status === "parked" && (turn.kind !== "positioning" || !review.waiting)) return "turn";
  return "review";
}
