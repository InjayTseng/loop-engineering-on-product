#!/usr/bin/env node
// outcomes.mjs — what happened to each change after the loop made it: merged? reverted? did its metric move?
//
//   node scripts/outcomes.mjs                      every change and how far it got; what is due for a look
//   node scripts/outcomes.mjs record <commit> --result moved|flat|worse --before 12% --after 15% \
//        --source "GA4, activation funnel" --period 2026-01-05..2026-01-19 [--note "..."]
//   node scripts/outcomes.mjs record <commit> --result unclear --note "too few visits to tell"
//   node scripts/outcomes.mjs brief                the same as short text, for the agents that choose what to do next
//
// "Made", "merged" and "reverted" come from git. Whether a metric moved comes only from a person who looked at real
// numbers: `record` refuses to run for an agent the loop started, and product/outcomes.jsonl is a protected path, so
// a round that edits it is stopped. A number that moved after a change is evidence, not proof that the change did it.
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { prpFacts } from "./dashboard/review.mjs";

export const FILE = "product/outcomes.jsonl";
export const RESULTS = ["moved", "flat", "worse", "unclear"];
const HERE = dirname(fileURLToPath(import.meta.url));
const read = (p) => { try { return readFileSync(p, "utf8"); } catch { return ""; } };
const jsonl = (t) => t.split("\n").flatMap((l) => { try { return l.trim() ? [JSON.parse(l)] : []; } catch { return []; } });
const git = (root, ...a) => { try { return execFileSync("git", a, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; } };
const line = (s, n = 300) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const setting = (root, k, d) => read(join(root, "loop.config.env")).match(new RegExp(`^${k}=["']?([^"'\\s#]+)`, "m"))?.[1] || d;

let cache = {};
export function outcomes(root, now = Date.now()) {
  root = resolve(root);
  const branches = ["DEPLOY_BRANCH", "LOOP_BRANCH"].map((k, i) => setting(root, k, ["main", "loop"][i]));
  const days = Number(setting(root, "OUTCOME_DAYS", "7")) || 7;
  const refs = git(root, "for-each-ref", "--format=%(refname) %(objectname)", "refs/heads", "refs/remotes");
  const key = [root, refs, branches, days].join("\0");
  if (cache.key !== key) {
    // git labels: the same rules as the eval (docs/11-eval.md), over every loop(...) commit on the loop branch
    const tmp = mkdtempSync(join(tmpdir(), "loop-outcomes-")), out = join(tmp, "labels.jsonl");
    try {
      execFileSync(process.execPath, [join(HERE, "eval/label-outcomes.mjs"), "--repo", root, "--gates", join(tmp, "none"), "--out", out],
        { stdio: "ignore", env: { ...process.env, DEPLOY_BRANCH: branches[0], LOOP_BRANCH: branches[1] } });
    } catch { /* no commits, or no loop branch yet */ }
    const made = jsonl(read(out)).filter((r) => r.short).map((r) => {
      const prp = git(root, "show", "--name-only", "--format=", r.commit).split("\n").find((f) => /^PRPs\/[^/]+\.md$/.test(f));
      const facts = prp ? prpFacts(git(root, "show", `${r.commit}:${prp}`)) : {};
      return { commit: r.commit, short: r.short, date: r.date, label: r.label,
        category: (r.subject.match(/^loop\(([^)]*)\)/) || [])[1] || "",
        title: line(r.subject.replace(/^loop\([^)]*\):\s*/, "").replace(/\s+—\s+moves .*$/, ""), 160),
        metric: line(facts.metric), removes: facts.removes || "",
        mergedAt: /^merged/.test(r.label) ? mergedAt(root, r.commit, branches[0]) : "" };
    });
    rmSync(tmp, { recursive: true, force: true });
    cache = { key, made };
  }
  const seen = new Map();   // the last record for a commit counts
  for (const o of jsonl(read(join(root, FILE)))) if (o.commit && RESULTS.includes(o.result)) seen.set(o.commit, o);
  const changes = cache.made.map((c) => {
    const o = seen.get(c.commit) || null; seen.delete(c.commit);
    const live = c.label === "merged" || c.label === "merged-fixed";
    return { ...c, outcome: o, due: live && !o && c.category !== "maintenance" && !/^none\b/i.test(c.metric) && now - Date.parse(c.mergedAt || c.date) >= days * 86400e3 };
  });
  // measured changes whose commit is gone from the loop branch (it was restarted) still count
  for (const o of seen.values()) changes.push({ commit: o.commit, short: o.commit.slice(0, 7), date: o.on, label: "merged", category: o.category || "", title: line(o.title, 160), metric: line(o.metric), outcome: o, due: false });
  // code is what the next agent copies: a change that did not help stays an example until something removes it
  for (const c of changes) {
    const by = changes.find((x) => x !== c && !/reverted$/.test(x.label) && (x.removes?.match(/\b[0-9a-f]{7,40}\b/g) || []).some((s) => c.commit.startsWith(s)));
    if (by) c.removedBy = by.short;
    c.stale = c.outcome?.result === "worse" && !c.removedBy && /^merged(-fixed)?$/.test(c.label);
  }
  const n = (f) => changes.filter(f).length, result = (r) => n((c) => c.outcome?.result === r);
  const totals = { made: changes.length, merged: n((c) => /^merged/.test(c.label)), reverted: n((c) => /reverted$/.test(c.label)),
    measured: n((c) => c.outcome), due: n((c) => c.due), ...Object.fromEntries(RESULTS.map((r) => [r, result(r)])) };
  return { totals, days, changes };
}
// When it reached the live branch: the first merge that brought it in, else its own date.
function mergedAt(root, sha, live) {
  const ref = [`refs/remotes/origin/${live}`, `refs/heads/${live}`].find((r) => git(root, "rev-parse", "-q", "--verify", r));
  return git(root, "log", "--reverse", "--ancestry-path", "--merges", "--first-parent", "--format=%cI", `${sha}..${ref}`).split("\n")[0] || "";
}
const figures = (o) => [o.before && o.after ? `${o.before} → ${o.after}` : "", o.source, o.period, o.note].filter(Boolean).map((x) => line(x)).join("; ");

export function brief(root) {
  const { totals: t, changes } = outcomes(root);
  const out = [`OUTCOMES: made=${t.made} merged=${t.merged} reverted=${t.reverted} measured=${t.measured} moved=${t.moved} flat=${t.flat} worse=${t.worse} unclear=${t.unclear}`];
  if (!t.measured) out.push("No change has been measured. Nothing here says which kind of change helps; do not read shipped or merged as useful.");
  else {
    for (const c of changes.filter((x) => x.outcome)) out.push(`- ${c.outcome.result.toUpperCase()} [${c.category}] ${c.title} | aimed at: ${c.metric || "not stated"} | ${figures(c.outcome)}`);
    const cats = [...new Set(changes.filter((c) => c.outcome).map((c) => c.category))];
    for (const k of cats) { const m = changes.filter((c) => c.outcome && c.category === k); out.push(`By category: ${k}: ${m.length} measured, ${RESULTS.map((r) => `${m.filter((c) => c.outcome.result === r).length} ${r}`).join(", ")}`); }
    out.push("Measured by a person from real numbers; other things changed in the same period, so treat it as evidence, not proof. The unmeasured changes say nothing either way.");
  }
  for (const c of changes.filter((x) => x.stale)) out.push(`- STILL IN THE PRODUCT: ${c.short} "${c.title}" made its metric worse. Removing it is the first candidate ("- Removes: ${c.short}" in the spec).`);
  for (const c of changes.filter((x) => /reverted$/.test(x.label))) out.push(`- REVERTED [${c.category}] ${c.title}`);
  return out.join("\n");
}

export function record(root, commit, f) {
  if (process.env.LOOP_NO_PUSH === "1") throw Error("an agent the loop started may not record outcomes; a person does, from real numbers");
  const full = git(root, "rev-parse", "-q", "--verify", `${commit || ""}^{commit}`);
  const c = full && outcomes(root).changes.find((x) => x.commit === full);
  if (!c) throw Error(`${commit || "<commit>"} is not a loop(...) commit on the loop branch (see: node scripts/outcomes.mjs)`);
  if (!RESULTS.includes(f.result)) throw Error(`--result must be one of: ${RESULTS.join(", ")}`);
  if (!/^merged/.test(c.label)) throw Error(`${c.short} is not on the live branch (${c.label}), so real users have not seen it`);
  const need = f.result === "unclear" ? ["note"] : ["before", "after", "source", "period"];
  const missing = need.filter((k) => !line(f[k])); if (missing.length) throw Error(`--result ${f.result} also needs ${missing.map((k) => `--${k}`).join(", ")}`);
  const metric = line(f.metric || c.metric); if (!metric) throw Error("this change states no metric; name the one you looked at with --metric");
  const row = { commit: full, title: c.title, category: c.category, metric, result: f.result };
  for (const k of ["before", "after", "source", "period", "note"]) if (line(f[k])) row[k] = line(f[k]);
  row.on = new Date().toISOString().slice(0, 10);
  const p = join(root, FILE), old = read(p); mkdirSync(dirname(p), { recursive: true });
  appendFileSync(p, `${old && !old.endsWith("\n") ? "\n" : ""}${JSON.stringify(row)}\n`);
  return row;
}

function list(root) {
  const { totals: t, days, changes } = outcomes(root);
  const state = (c) => c.outcome ? `measured: ${c.outcome.result}` : /reverted$/.test(c.label) ? "reverted" : c.due ? "on live, measure now" : /^merged/.test(c.label) ? "on live, not measured" : c.label === "skipped" ? "passed over" : "not merged";
  const out = changes.map((c) => `  ${c.short}  ${state(c).padEnd(22)} ${c.title}${c.metric ? `\n           should move: ${c.metric}` : ""}${c.outcome ? `\n           ${figures(c.outcome)}` : ""}`);
  out.push("", `Made ${t.made}, on the live branch ${t.merged}, reverted ${t.reverted}, measured ${t.measured}: ${t.moved} moved their metric, ${t.flat} did not, ${t.worse} made it worse, ${t.unclear} unclear.`);
  for (const c of changes.filter((x) => x.stale)) out.push(`${c.short} made its metric worse and is still in the product. Remove it, or agents will keep building on it.`);
  if (t.reverted) out.push(`You took ${t.reverted} back. If a script could have caught it, put one in product/checks/ and try it on that commit: node scripts/checks.mjs prove product/checks/<file> <commit>`);
  if (t.due) out.push(`${t.due} ${t.due === 1 ? "has" : "have"} been live for ${days} days or more without a look at the numbers: node scripts/outcomes.mjs record <commit> --result ...`);
  return out.join("\n");
}

// realpath: started through a symlinked path (macOS /var, /tmp) the plain comparison is false and nothing would run
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const root = resolve(HERE, ".."), [cmd, ...rest] = process.argv.slice(2);
  try {
    if (!cmd || cmd === "list") console.log(list(root));
    else if (cmd === "brief") console.log(brief(root));
    else if (cmd === "record") {
      const f = {}, known = ["result", "before", "after", "source", "period", "note", "metric"];
      for (let i = 1; i < rest.length; i += 2) { const k = rest[i].replace(/^--/, ""); if (!known.includes(k) || rest[i + 1] === undefined) throw Error(`unknown or empty option: ${rest[i]}`); f[k] = rest[i + 1]; }
      const r = record(root, rest[0], f);
      console.log(`Recorded: ${r.title}: ${r.result}.\nCommit it on the loop branch, then tell the driver you did:\n  git add ${FILE} && git commit -m "Outcome: ${r.result}"\n  scripts/run-loop.sh --accept-local`);
    } else { console.log(read(fileURLToPath(import.meta.url)).split("\n").slice(1, 9).map((l) => l.replace(/^\/\/ ?/, "")).join("\n")); process.exit(cmd === "--help" ? 0 : 2); }
  } catch (e) { console.error(`outcomes: ${e.message}`); process.exit(1); }
}
