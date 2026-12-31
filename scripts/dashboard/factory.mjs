#!/usr/bin/env node
// factory.mjs — one entry point: where does this repo stand, and what comes next? Used by /factory (docs/16-factory.md).
//
//   node scripts/dashboard/factory.mjs status [--rounds N] [--json]   the state, the facts behind it, the next step; changes nothing
//   node scripts/dashboard/factory.mjs setup [--build "<command>"] [--agreed <code>] [--live <branch>] [--timeout <seconds>]
//                                                            find and RUN the build check, write the settings, make the branch;
//                                                            a command it does not know runs only with the code it was shown with
//   node scripts/dashboard/factory.mjs progress <step> <doing|done|needs-you> ["note"]   show the person how far the setup is
//   node scripts/dashboard/factory.mjs commit-setup          commit the loop's own files, and nothing else, on the loop branch
//   node scripts/dashboard/factory.mjs start [rounds] --confirm <code> [--accept <commit>] [--on-a-guess] [--no-open]
//                                                            start the driver in the background and open the dashboard;
//                                                            status prints the whole line, with the code of its card
//   node scripts/dashboard/factory.mjs pr                   open (or update) the one pull request, loop branch to live branch
//   node scripts/dashboard/factory.mjs dashboard [--no-open] open the dashboard (starts it if needed)
//   node scripts/dashboard/factory.mjs stop                  stop the driver and the round in flight
//
// It decides nothing the driver decides: every check in run-loop.sh still runs. `start` accepts commits nobody checked
// only when --accept names the exact HEAD a person was shown, and --confirm fits the card (rounds, model, commit, direction).
// The code shows that nothing on the card changed since status printed it; it cannot show that a person read it. It lives in scripts/dashboard/ because that directory is
// installed by loop-kit.sh and protected from the rounds already.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openPr, repoOf } from "./pr.mjs";
import { clear, mark, progress, text } from "./progress.mjs";
import { loopFiles, removedByUpdate, setup } from "./setup.mjs";
import { buildState, readConfig, recordedChanges } from "./state.mjs";

const SELF = fileURLToPath(import.meta.url), HERE = dirname(SELF);
export const DEFAULT_ROUNDS = 3;
const read = (p) => { try { return readFileSync(p, "utf8"); } catch { return ""; } };
const mtime = (root, f) => { try { return statSync(join(root, f)).mtimeMs; } catch { return 0; } };
const git = (root, ...a) => { try { return execFileSync("git", a, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- processes: a pid counts only with the start time recorded next to it, as in run-loop.sh ----------------
const startedAt = (pid) => (spawnSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", env: { ...process.env, LC_ALL: "C" } }).stdout || "").replace(/\s+/g, " ").trim();
export function sameProcess(pid, started) {
  if (!/^\d+$/.test(pid || "")) return false;
  const now = startedAt(pid);
  return Boolean(now) && (!started || now === started);
}
function driver(root) {
  const f = (n) => read(join(root, ".loop/lock", n)).trim();
  const pid = f("pid"), agent = f("agent");
  const running = sameProcess(pid, f("started"));
  return { pid, running, stale: !running && existsSync(join(root, ".loop/lock")),
    orphan: !running && sameProcess(agent, f("agent_started")) ? agent : "" };
}

// --- facts --------------------------------------------------------------------------------------------------
// Doctor's findings, each with its action: the FIX lines and the numbered list are in the same order.
export function parseDoctor(out) {
  const wrong = [...out.matchAll(/^ {2}FIX {3}(.*)$/gm)].map((m) => m[1]);
  const todo = [...out.matchAll(/^ {2}\d+\. (.*)$/gm)].map((m) => m[1]);
  const all = wrong.map((w, i) => ({ wrong: w, todo: todo[i] || "" }));
  // commits waiting for a person are a question of their own, not a gap in the setup
  return all.filter((f) => !/that neither the driver nor you have marked as checked/.test(f.wrong));
}
function doctor(root, ...args) {
  const r = spawnSync("bash", [join(root, "scripts/doctor.sh"), ...args], { cwd: root, encoding: "utf8" });
  const fixes = parseDoctor(r.stdout || "");
  // no verdict at all is a failure, never "nothing to fix"
  if (!/^(Ready\.|\d+ actions? needed:)/m.test(r.stdout || "")) fixes.push({ wrong: `scripts/doctor.sh did not finish: ${(r.stderr || r.error?.message || "no output").trim().split("\n")[0]}`, todo: "run scripts/doctor.sh and read what it says" });
  return fixes;
}

export function positioningFacts(text) {
  const f = (k) => {
    const v = (text.replace(/[*`]/g, "").match(new RegExp(`^\\s*-\\s*${k}[^:\\n]*:[ \\t]*(.*)$`, "m")) || [])[1]?.trim() || "";
    return /^<.*>$/.test(v) ? "" : v;
  };
  const word = (k, re) => { const v = f(k); return { text: v, is: (v.match(re) || [])[1]?.toLowerCase() || "" }; };
  return { evidence: word("Evidence for user and problem", /^(interviews|data|guess)\b/i), users: word("Real users today", /^(some|none)\b/i), notYet: word("Own rules that say not yet", /^(none)\b/i),
    user: f("Target user"), nonGoals: f("Non-goals"), trust: f("Trust rules"), northStar: f("North star"), next: f("Next stage to push") };
}

// The driver's check_provenance, without the local live branch: anything on this machine can move that.
const APPROVAL = { wrong: "the direction is a draft: no person has approved it", todo: "show it to a person; when they agree, set approved_by: human and approved_on: <today> in the positioning file" };
// What only users can answer has to say where it comes from. A file from before these lines existed is not held to them.
export function evidenceGaps(t) {
  const p = positioningFacts(t), has = (k) => new RegExp(`^\\s*-\\s*${k}`, "m").test(t.replace(/[*`]/g, ""));
  return [["Evidence for user and problem", p.evidence.is, "start it with interviews, data or guess"], ["Real users today", p.users.is, "start it with some or none"], ["Own rules that say not yet", p.notYet.text, "write none, or the file and the rule"]]
    .filter(([k, v]) => has(k) && !v).map(([k, , how]) => ({ wrong: `the positioning does not say "${k}"`, todo: how }));
}
// Reasons to ask people before building. Nobody to learn from and only a guess to build on: every round would treat the
// guess as a fact, and no number could correct it.
export function askFirst(p) {
  const why = [];
  if (p.notYet?.text && !p.notYet.is) why.push(`your own rule says not yet: ${p.notYet.text}`);
  if (p.evidence?.is === "guess" && p.users?.is === "none") why.push("who it is for and what their problem is are guesses, and there are no users yet who could prove them wrong");
  return why;
}
// The template says "approved_by: human" before anyone has read it, so a date is needed too. A draft is a draft whatever
// date an earlier version left in the file.
export const approved = (t) => !/^approved_by:\s*["']?draft\b/im.test(t) && /^approved_on:\s*\d{4}-\d\d-\d\d\b/m.test(t);
const knownRefs = (root, loop, live) => [`refs/loop-verified/${loop}`, `refs/remotes/origin/${loop}`, `refs/remotes/origin/${live}`]
    .filter((r) => git(root, "rev-parse", "-q", "--verify", `${r}^{commit}`)).map((r) => `^${r}`);
function unreviewed(root, loop, live) {
  if (git(root, "symbolic-ref", "--short", "-q", "HEAD") !== loop) return [];
  return git(root, "log", "--format=%h %an: %s", "HEAD", ...knownRefs(root, loop, live)).split("\n").filter(Boolean);
}

// --- protected files: what only a person may change ---------------------------------------------------------
// The driver's own list, worked out by its own lines (setting, environment and default), so that the two cannot drift apart.
// null = the list could not be read, which must never look like "nothing is protected".
const PATHS = `f=scripts/run-loop.sh; CONFIG="\${CONFIG:-loop.config.env}"
for k in OVERRIDABLE LOOP_SPEC POSITIONING LOOP_SCRIPTS PROTECTED_PATHS; do grep -q "^$k=" "$f" || exit 3; done
eval "$(grep -m1 '^OVERRIDABLE=' "$f")"; for v in $OVERRIDABLE; do eval "_env_$v=\\\${$v-__unset__}"; done
case "$CONFIG" in /*) c="$CONFIG" ;; *) c="./$CONFIG" ;; esac; [ -f "$c" ] || exit 3; . "$c" >/dev/null 2>&1
for v in $OVERRIDABLE; do eval "[ \\"\\$_env_$v\\" = __unset__ ] || $v=\\$_env_$v"; done
for k in LOOP_SPEC POSITIONING LOOP_SCRIPTS PROTECTED_PATHS; do eval "$(grep -m1 "^$k=" "$f")"; done
set -- $PROTECTED_PATHS; [ $# -gt 0 ] || exit 3; printf '%s\\0' "$@"`;
export function protectedPaths(root) {
  const r = spawnSync("bash", ["-c", PATHS], { cwd: root, encoding: "utf8" });
  return r.status === 0 ? r.stdout.split("\0").filter(Boolean) : null;
}
function filesFrom(root, ...a) { const r = spawnSync("git", a, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 }); return r.status === 0 ? r.stdout.split("\0").map((x) => x.trim()).filter(Boolean) : null; }
// loose: changed and not committed. committed: changed by commits nobody has reviewed yet.
function protectedChanges(root, loop, live) {
  const paths = protectedPaths(root); if (!paths) return { loose: null, committed: null };
  const edited = filesFrom(root, "diff", "--name-only", "--no-renames", "-z", "HEAD", "--", ...paths), added = filesFrom(root, "ls-files", "--others", "--exclude-standard", "-z", "--", ...paths);
  const inCommits = unreviewed(root, loop, live).length ? filesFrom(root, "log", "-m", "--name-only", "--no-renames", "--format=", "-z", "HEAD", ...knownRefs(root, loop, live), "--", ...paths) : [];
  const sorted = (xs) => [...new Set(xs)].sort();
  return { loose: edited && added && sorted([...edited, ...added]),
    committed: inCommits && sorted(inCommits) };
}
// Every name, always; many are put together by directory.
export function byDirectory(files) {
  if (files.length <= 20) return files;
  const dirs = new Map(); for (const f of files) { const d = dirname(f); dirs.set(d, [...(dirs.get(d) || []), f.slice(d === "." ? 0 : d.length + 1)]); }
  return [...dirs].map(([d, names]) => `${d === "." ? "" : `${d}/: `}${names.join(", ")}`);
}
const UNKNOWN_LIST = { wrong: "the list of protected files could not be read from scripts/run-loop.sh and loop.config.env", todo: "bring the loop's files up to date (scripts/loop-kit.sh update) or correct PROTECTED_PATHS" };
// Everything that stands between this repository and a start, the same for the card and for the start itself.
function blockers(root, { pfile, ptext, files, offline }) {
  const { loose, committed } = files;
  return [...doctor(root, ...(offline ? ["--offline"] : [])), ...evidenceGaps(ptext), ...(ptext && !approved(ptext) ? [APPROVAL] : []),
    ...(!loose || !committed ? [UNKNOWN_LIST] : loose.length ? [{ wrong: `protected files changed and are not committed: ${byDirectory(loose).join("; ")}`, todo: `look at each (git diff HEAD). Undo what is not yours; commit what is (commit-setup for the loop's own files and ${pfile}), so that the card lists it` }] : [])];
}

// What the person was shown, as a code: another number of rounds, model, commit or direction gives another one.
export const confirmCode = ({ rounds, model, head, direction }) => createHash("sha256").update(JSON.stringify([Number(rounds), model, head, direction])).digest("hex").slice(0, 12);
const modelOf = (cfg) => process.env.LOOP_MODEL || cfg.LOOP_MODEL || "sonnet";
const goodRounds = (n) => { if (!/^[1-9]\d{0,2}$/.test(String(n))) throw new Refuse(`rounds must be a whole number from 1 to 999 (got '${n}')`); return Number(n); };

// The loop's changes that origin's live branch does not have yet, from every run and not only the last. One whose record is
// gone is listed by its commit; one nobody has reviewed is in that list instead.
function waitingChanges(root, loop, live, open) {
  const has = (r) => git(root, "rev-parse", "-q", "--verify", `${r}^{commit}`), base = [`refs/remotes/origin/${live}`, `refs/heads/${live}`].find(has), tip = `refs/heads/${loop}`;
  if (!base || !has(tip) || git(root, "rev-parse", `${base}^{tree}`) === git(root, "rev-parse", `${tip}^{tree}`)) return [];   // the same files: merged as a squash
  const records = recordedChanges(root);
  return git(root, "log", "--reverse", "--format=%H %s", `${base}..${tip}`).split("\n").filter(Boolean).flatMap((l) => {
    const c = records.filter((x) => l.startsWith(x.commit)).at(-1); if (c) return [c];
    return / loop\(/.test(l.slice(40, 46)) && !open.some((u) => l.startsWith(u.split(" ")[0])) ? [{ commit: l.slice(0, 7), title: l.slice(41), claim: "", notVerified: "no record of its check is on this machine" }] : [];
  });
}

// What a round has cost here, all calls included. No figure is better than an invented one.
export function costPerRound(usage) {
  const rows = usage.split("\n").flatMap((l) => { try { return l.trim() ? [JSON.parse(l)] : []; } catch { return []; } });
  const rounds = rows.filter((r) => r.kind === "round" && typeof r.cost_usd === "number").length;
  const missing = rows.filter((r) => typeof r.cost_usd !== "number").length;
  return rounds ? { usd: rows.reduce((a, r) => a + (r.cost_usd || 0), 0) / rounds, rounds, missing } : null;
}
export function costLine(per, n) {
  if (!per) return `not measured here yet; a night of 20 rounds has been put at $50-200, so ${n} round${n === 1 ? "" : "s"} may be about $${Math.round(n * 2.5)}-${n * 10}`;
  return `about $${(per.usd * n).toFixed(2)} for ${n} round${n === 1 ? "" : "s"} (average of the ${per.rounds} measured here${per.missing ? `; ${per.missing} calls had no figure, so it may be more` : ""})`;
}

export function collect(root, asked) {
  const cfg = readConfig(read(join(root, "loop.config.env")));
  const loop = cfg.LOOP_BRANCH || "loop", live = cfg.DEPLOY_BRANCH || "main", pfile = cfg.POSITIONING || "product/positioning.md";
  const s = buildState(root), d = driver(root), parkedAt = mtime(root, ".loop/state");
  const ptext = read(join(root, pfile)), files = protectedChanges(root, loop, live), open = unreviewed(root, loop, live);
  return {
    loop, live, driver: d, fixes: blockers(root, { pfile, ptext, files, offline: true }), unreviewed: open, protectedFiles: files.committed || [], asked, direction: ptext, head: git(root, "rev-parse", "HEAD"),
    ran: s.run.status !== "idle", status: s.run.status, turn: s.turn, stopReason: s.run.stopReason, next: s.review?.next || null,
    // answered since the run parked: a person changed the direction (the driver was not running, so no agent of it did)
    directionChanged: Boolean(parkedAt) && mtime(root, pfile) > parkedAt,
    inflight: existsSync(join(root, ".loop/inflight")),
    waiting: waitingChanges(root, loop, live, open).map((c) => ({ commit: c.commit, title: c.title, claim: c.claim, notVerified: c.notVerified })),
    turnedDown: s.review?.turnedDown || 0, rounds: s.review?.rounds || 0, runCost: s.review?.cost || null, due: s.outcomes?.totals?.due || 0,
    now: s.current ? `${s.current.round != null ? `round ${s.current.round}: ` : ""}${s.current.label}` : "", planned: s.run.n,
    product: s.run.product, model: modelOf(cfg), positioning: positioningFacts(ptext),
    repo: repoOf(root), pr: read(join(root, ".loop/pr")).trim(),
    perRound: costPerRound(read(join(root, ".loop/usage.jsonl"))),
  };
}

// --- the states, first match wins ----------------------------------------------------------------------
export function pickState(f) {
  if (f.driver.running) return "running";
  if (f.driver.orphan) return "interrupted";      // its agent may still be writing here
  const answered = f.turn && ((f.turn.kind === "commits" && !f.unreviewed.length) || (f.turn.kind === "positioning" && f.directionChanged));
  if (f.turn && !answered) return "needs-you";
  if (!f.turn && f.ran && /structural/i.test(f.stopReason || "")) return "needs-you";
  if (!f.turn && (f.inflight || f.driver.stale || (f.status === "stopped" && !f.stopReason))) return "interrupted";
  if (f.fixes.length) return "setup";
  if (f.waiting.length) return "results";
  if (askFirst(f.positioning).length) return "ask-first";
  return "ready";
}

export function report(f, state) {
  const o = [`STATE: ${state}`], add = (k, v) => v && o.push(`${`${k}:`.padEnd(13)}${v}`), list = (t, xs) => { if (xs.length) { o.push(t); for (const x of xs) o.push(`  - ${x}`); } };
  add("Product", f.product);
  if (state === "running") { add("Now", f.now || "starting"); add("Rounds", `${f.rounds} finished of ${f.planned}`); add("Driver", `pid ${f.driver.pid}`); }
  if (state === "needs-you") {
    if (f.turn) { add("Decide", f.turn.decision); add("Why", f.turn.reason); add("Suggested", f.turn.suggestion); add("Look at", f.turn.command); }
    else { add("Decide", "What to fix before the next run"); add("Why", f.stopReason); add("Suggested", f.next?.text); add("Look at", f.next?.command); }
  }
  if (state === "interrupted") {
    if (f.driver.orphan) add("Careful", `the driver is gone but its agent is still working (process group ${f.driver.orphan}). Stop it first: kill -- -${f.driver.orphan}`);
    else add("What", `the last run ended without a final report${f.inflight ? ", in the middle of a round" : ""}. Nothing unchecked was pushed.`);
  }
  if (state !== "running") {
    list("Changes waiting for review:", f.waiting.map((c) => `${c.commit} ${c.title}${c.claim ? ` | claim: ${c.claim}` : ""}${c.notVerified ? ` | not checked: ${c.notVerified}` : ""}`));
    if (f.waiting.length) add("Pull request", f.pr || "none yet: node scripts/dashboard/factory.mjs pr");
    if (f.ran) add("Last run", `${f.rounds} rounds, ${f.turnedDown} ideas turned down${f.runCost?.calls ? `, $${f.runCost.usd.toFixed(2)}${f.runCost.missing ? ` plus ${f.runCost.missing} calls without a figure` : ""}` : ""}${f.stopReason ? `; stopped: ${f.stopReason}` : ""}`);
    if (f.due) add("Measure", `${f.due} merged changes are due for a look at their numbers: node scripts/outcomes.mjs`);
    list(state === "setup" ? "To set up:" : "Not ready:", f.fixes.map((x) => `${x.wrong} -> ${x.todo}`));
    list("Commits nobody has reviewed yet (starting accepts them, so show every one):", f.unreviewed);
    list("Protected files these commits change (the loop's own rules, judges and settings; show every one):", byDirectory(f.protectedFiles || []));
    const p = f.positioning, why = askFirst(p), n = f.asked || (why.length ? 1 : DEFAULT_ROUNDS);
    o.push("", "Run card", ...why.map((w) => `  NOT YET   ${w}`), `  Goal      ${p.next || "(not decided)"}`, `  Measure   ${p.northStar || "(not decided)"}`, `  For       ${p.user || "(not decided)"}`,
      `  Based on  ${p.evidence?.text || "not stated"}; users today: ${p.users?.text || "not stated"}`,
      `  Never     ${[p.nonGoals, p.trust].filter(Boolean).join("; ") || "(not decided)"}`, `  Rounds    ${n}`, `  Model     ${f.model}`,
      `  Cost      ${costLine(f.perRound, n)}`, "  Access    runs any command your user account can, without asking",
      `  Branch    ${f.loop}; nothing reaches ${f.live} until you merge it`,
      f.repo ? `  Ship      when the run ends, one pull request on ${f.repo}: ${f.loop} -> ${f.live}` : `  Ship      pushed to ${f.loop}; origin is not on GitHub, so you open the pull request`);
    if (why.length) o.push("", "Advice: do not start. Ask people first, and come back with what they said.");
    if (!f.fixes.length && !f.driver.orphan) o.push("", `${why.length ? "ONLY IF THE PERSON INSISTS" : "START"}: node scripts/dashboard/factory.mjs start ${n} --confirm ${confirmCode({ ...f, rounds: n })}${why.length ? " --on-a-guess" : ""}${f.unreviewed.length ? ` --accept ${f.head.slice(0, 12)}` : ""}`);
  }
  return o.join("\n");
}

// --- actions -----------------------------------------------------------------------------------------------
class Refuse extends Error {}
// A run started from inside a Claude Code session must not look like a part of it. Sign-in and provider settings stay.
const SESSION_ENV = /^(CLAUDECODE|CLAUDE_PID|CLAUDE_EFFORT|CLAUDE_CODE_(ENTRYPOINT|SESSION_ID|SESSION_ATTENDED|CHILD_SESSION|CHILD_NOTES_DIR|EXECPATH|MESSAGING_SOCKET|MESSAGING_TOKEN|EMIT_SESSION_STATE_EVENTS))$/;
export const cleanEnv = (env) => Object.fromEntries(Object.entries(env).filter(([k]) => !SESSION_ENV.test(k)));

function background(root, cmd, args, log) {
  mkdirSync(join(root, ".loop"), { recursive: true });
  const fd = openSync(join(root, ".loop", log), "w");
  const p = spawn(cmd, args, { cwd: root, detached: true, stdio: ["ignore", fd, fd], env: cleanEnv(process.env) });
  closeSync(fd); p.on("error", () => { p.failed = true; }); p.unref(); return p;
}
const answers = (port) => new Promise((ok) => {
  const q = get({ host: "127.0.0.1", port, path: "/", timeout: 1500 }, (r) => { r.resume(); ok(r.statusCode === 200); });
  q.on("error", () => ok(false)); q.on("timeout", () => { q.destroy(); ok(false); }); });
const free = (port) => new Promise((ok) => { const s = createServer(); s.once("error", () => ok(false)); s.listen(port, "127.0.0.1", () => s.close(() => ok(true))); });

async function dashboard(root, open) {
  const file = join(root, ".loop/dashboard.json");
  let at = {}; try { at = JSON.parse(read(file)); } catch { /* none yet */ }
  if (!(sameProcess(String(at.pid || ""), at.started) && await answers(at.port))) {
    // Up = our own server says it has the port. An answer alone could come from another repo's dashboard that took it first.
    let port = 4400, p, up = false; const out = () => read(join(root, ".loop/dashboard.out"));
    for (; port < 4500 && !up; port += up ? 0 : 1) {
      if (!(await free(port))) continue;
      p = background(root, process.execPath, [join(root, "scripts/dashboard/serve.mjs"), "--port", String(port)], "dashboard.out");
      for (let i = 0; i < 50 && !up && p.exitCode === null && !p.failed; i++) { await sleep(100); up = out().includes(`http://127.0.0.1:${port} `); }
      if (!up && !/EADDRINUSE/.test(out())) break;
    }
    if (!up) throw new Refuse(`the dashboard did not start: ${out().trim().split("\n").find((l) => /Error/.test(l)) || "no output"}`);
    at = { pid: p.pid, port, started: startedAt(p.pid) }; writeFileSync(file, JSON.stringify(at));
  }
  const url = `http://127.0.0.1:${at.port}`;
  if (open) spawn(process.platform === "darwin" ? "open" : "xdg-open", [url], { stdio: "ignore", detached: true }).on("error", () => {}).unref();
  return url;
}

function commitSetup(root) {
  const cfg = readConfig(read(join(root, "loop.config.env"))), loop = cfg.LOOP_BRANCH || "loop";
  const br = git(root, "symbolic-ref", "--short", "-q", "HEAD");
  if (br !== loop) throw new Refuse(`you are on '${br || "(detached)"}'; the setup is committed on '${loop}'`);
  const gone = removedByUpdate(root), files = loopFiles(root, cfg).filter((f) => existsSync(join(root, f)) || gone.includes(f));
  const ignored = files.filter((f) => spawnSync("git", ["check-ignore", "-q", "--", f], { cwd: root }).status === 0);
  if (ignored.length) throw new Refuse(`.gitignore hides files the loop needs committed: ${ignored.slice(0, 5).join(", ")}${ignored.length > 5 ? ` and ${ignored.length - 5} more` : ""}`);
  const changed = git(root, "status", "--porcelain", "--untracked-files=all", "--", ...files);
  if (!changed) return "The setup is already committed.";
  const run = (...a) => { const r = spawnSync("git", a, { cwd: root, encoding: "utf8" }); if (r.status !== 0) throw new Refuse(`git ${a[0]} failed: ${(r.stderr || r.stdout).trim().split("\n").at(-1)}`); };
  run("add", "--", ...files);
  run("commit", "-q", "-m", "Set up the product loop", "--only", "--", ...files);   // whatever else is staged stays staged
  return `Committed the loop's setup: ${git(root, "log", "-1", "--format=%h %s")} (${changed.split("\n").length} files)`;
}

async function start(root, { rounds, accept, confirm, open, onAGuess }) {
  if (process.env.LOOP_NO_PUSH === "1") throw new Refuse("an agent the loop started may not start a loop");
  goodRounds(rounds);
  const d = driver(root);
  if (d.running) return `A loop is already running here (pid ${d.pid}).\nDashboard: ${await dashboard(root, open)}`;
  if (d.orphan) throw new Refuse(`the last driver is gone but its agent is still working. Stop it first: kill -- -${d.orphan}`);
  const cfg = readConfig(read(join(root, "loop.config.env"))), loop = cfg.LOOP_BRANCH || "loop", live = cfg.DEPLOY_BRANCH || "main";
  const pfile = cfg.POSITIONING || "product/positioning.md", ptext = read(join(root, pfile)), files = protectedChanges(root, loop, live);
  const fixes = blockers(root, { pfile, ptext, files });
  if (fixes.length) throw new Refuse(`not ready:\n${fixes.map((f) => `  - ${f.wrong} -> ${f.todo}`).join("\n")}`);
  const why = askFirst(positioningFacts(ptext));
  if (why.length && !onAGuess) throw new Refuse(`not yet:\n${why.map((w) => `  - ${w}`).join("\n")}\nAsk people first. If the person has read this and still wants to build, add --on-a-guess`);
  const todo = unreviewed(root, loop, live), head = git(root, "rev-parse", "HEAD"), again = "Run status, show the card to a person, and start with the line it prints";
  if (todo.length && !accept) throw new Refuse(`${todo.length} commit(s) nobody has reviewed. ${again}\n${todo.map((c) => `  - ${c}`).join("\n")}`);
  if (todo.length && (!/^[0-9a-f]{7,40}$/.test(accept) || !head.startsWith(accept))) throw new Refuse(`--accept ${accept} is not the current commit (${head.slice(0, 12)}): something changed since it was shown. Run status again`);
  if (!confirm) throw new Refuse(`no --confirm code. ${again}`);
  if (confirm !== confirmCode({ rounds, model: modelOf(cfg), head, direction: ptext })) throw new Refuse(`this is not what the card showed: the rounds, the model, the commit or the direction is different. ${again}`);
  let accepted = "";
  if (todo.length) {
    const r = spawnSync("bash", [join(root, "scripts/run-loop.sh"), "--accept-local"], { cwd: root, encoding: "utf8" });
    if (r.status !== 0) throw new Refuse(`could not accept the commits: ${(r.stdout + r.stderr).trim()}`);
    // the driver's own words, and the protected files it did not name
    const rest = byDirectory(files.committed.filter((f) => !r.stdout.split("\n").some((l) => l.trim() === f)));
    accepted = `${r.stdout.trim()}\n${rest.length ? `Protected files these commits change:\n${rest.map((f) => `  ${f}`).join("\n")}\n` : ""}`;
  }
  const p = background(root, process.execPath, [SELF, "run", String(rounds)], "driver.out");
  // started = the driver holds the lock and has written its first event; a refusal ends the process before that
  let up = false;
  for (let i = 0; i < 100 && !up && p.exitCode === null && !p.failed; i++) { await sleep(100); up = driver(root).running; }
  if (!up) throw new Refuse(`the driver did not start:\n${read(join(root, ".loop/driver.out")).trim().split("\n").slice(-5).join("\n") || "no output"}`);
  clear(root);   // the setup is over; the page now shows the run
  let url; try { url = await dashboard(root, open); } catch (e) { url = `not available (${e.message}). The loop runs without it`; }
  return `${accepted}Started: ${rounds} round${String(rounds) === "1" ? "" : "s"} (pid ${driver(root).pid || "already finished"}).\nDashboard: ${url}\nLog: ${join(root, ".loop/loop.log")}\nStop: node scripts/dashboard/factory.mjs stop`;
}

function ship(root) {
  if (process.env.LOOP_NO_PUSH === "1") throw new Refuse("an agent the loop started may not open a pull request");
  const cfg = readConfig(read(join(root, "loop.config.env")));
  const r = openPr(root, { loop: cfg.LOOP_BRANCH || "loop", live: cfg.DEPLOY_BRANCH || "main", changes: recordedChanges(root) });
  if (r.url) writeFileSync(join(root, ".loop/pr"), `${r.url}\n`);
  if (!r.ok) throw new Refuse(r.text); return r.text;
}
// What `start` leaves in the background: the driver, then the pull request its card announced. A driver that was stopped
// or crashed opens nothing; /factory offers it afterwards.
async function runThenShip(root, rounds) {
  const code = await new Promise((ok) => { const c = spawn("bash", [join(root, "scripts/run-loop.sh"), rounds], { cwd: root, stdio: "inherit" }); c.on("exit", (n) => ok(n)); c.on("error", () => ok(1)); });
  if (code !== 0) return `The driver ended with ${code ?? "a signal"}: no pull request was opened.`;
  rmSync(join(root, ".loop/pr"), { force: true });
  return ship(root);
}

async function stop(root) {
  const d = driver(root); if (!d.running) return "No loop is running here.";
  process.kill(Number(d.pid), "SIGTERM");
  for (let i = 0; i < 100 && driver(root).running; i++) await sleep(100);
  if (driver(root).running) throw new Refuse(`the driver (pid ${d.pid}) has not stopped yet; check again in a moment`);
  return "Stopped. A round cut short leaves its work here; the next start checks it first.";
}

async function main(argv) {
  const root = resolve(HERE, "../.."), [cmd = "status", ...rest] = argv, opt = { open: true, rounds: DEFAULT_ROUNDS };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === "--json") opt.json = true; else if (a === "--no-open") opt.open = false;
    else if (a === "--build" && cmd === "setup") { opt.build = rest[++i]; if (!opt.build?.trim()) throw new Refuse("--build needs a command"); }
    else if (a === "--timeout" && cmd === "setup") { opt.timeout = Number(rest[++i]); if (!(opt.timeout >= 1)) throw new Refuse("--timeout needs a number of seconds"); }
    else if (a === "--agreed" && cmd === "setup") (opt.agreed ||= []).push(rest[++i] || "");
    else if (a === "--live" && cmd === "setup") { opt.live = rest[++i]; if (!opt.live) throw new Refuse("--live needs a branch name"); }
    else if (a === "--rounds" && cmd === "status") opt.asked = goodRounds(rest[++i]);
    else if (cmd === "progress" && !a.startsWith("-")) (opt.words ||= []).push(a);
    else if (a === "--on-a-guess") opt.onAGuess = true;
    else if (a === "--confirm") opt.confirm = rest[++i] || "missing";
    else if (a === "--accept") opt.accept = rest[++i] || "missing"; else if (!a.startsWith("-") && (cmd === "start" || cmd === "run")) opt.rounds = a;
    else throw new Refuse(`unknown option: ${a}`);
  }
  if (!existsSync(join(root, "loop.config.env"))) throw new Refuse("loop.config.env is missing: install the framework first (scripts/loop-kit.sh install <repo>)");
  if (cmd === "status") { const f = collect(root, opt.asked), state = pickState(f); return opt.json ? JSON.stringify({ state, ...f }, null, 1) : report(f, state); }
  if (cmd === "setup") {
    if (process.env.LOOP_NO_PUSH === "1") throw new Refuse("an agent the loop started may not change its setup");
    const d = driver(root); if (d.running || d.orphan) throw new Refuse("a loop is working here; stop it before changing its setup");
    mark(root, "project", "doing"); mark(root, "check", "doing", "running the product's own build and tests");
    const r = await setup(root, { build: opt.build, timeout: opt.timeout, agreed: opt.agreed, live: opt.live });
    mark(root, "project", r.project ? "done" : "needs-you", r.project); mark(root, "check", r.check ? "done" : "needs-you", r.check || "nothing proves yet that the product works");
    return `${r.text}\n\n${r.left ? "Work through the DO lines, ask the ASK lines, then run setup again." : "Nothing left here. Next: the audit and the direction, then status."}`;
  }
  if (cmd === "progress") {
    if (opt.words) { try { mark(root, ...opt.words); } catch (e) { throw new Refuse(e.message); } }
    return text(progress(root)) || "The setup has not started.";
  }
  if (cmd === "commit-setup") return commitSetup(root);
  if (cmd === "start") return start(root, opt);
  if (cmd === "dashboard") return `Dashboard: ${await dashboard(root, opt.open)}`;
  if (cmd === "pr") return ship(root);
  if (cmd === "run") return runThenShip(root, opt.rounds);   // only for start
  if (cmd === "stop") return stop(root);
  throw new Refuse(`unknown command: ${cmd} (status, setup, progress, commit-setup, start, pr, dashboard, stop)`);
}
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(SELF)) {
  main(process.argv.slice(2)).then((t) => { console.log(t); process.exit(0); }, (e) => { console.error(e instanceof Refuse ? `REFUSE: ${e.message}` : e); process.exit(1); });
}
