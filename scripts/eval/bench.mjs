#!/usr/bin/env node
// bench.mjs — run the real gate agents on cases whose answer is known, and score them (docs/11-eval.md, step 2).
//
// Git labels cannot rank gates when a human merges the whole loop branch at once (step 1 found 39/39
// merged). Here the answer is fixed in advance: ideas that must be rejected (fabricated signals,
// duplicates, non-goals, off-funnel polish) next to ideas that should pass, and implementations that must
// fail validation (a button that does not do what it says, a claimed change that never appears, a broken
// funnel string, a syntax error) next to correct ones.
//
// Each case runs in a fresh throwaway git repo: the bench product (scripts/eval/bench/fixture), its
// history, and THIS repo's .claude/agents — so editing an agent prompt changes what is measured. The gate
// runs as itself: `claude -p --agent <gate>`, its own model and tools from the agent file.
//
// Usage: node scripts/eval/bench.mjs [--gate value-critic|validator|all] [--repeat N] [--parallel P]
//                                    [--model M] [--only id,id] [--out .loop/bench/<ts>.jsonl]
//                                    [--tier base|hard|all] [--agent-file <gate>=<file.md>]
//        node scripts/eval/bench.mjs --report <run.jsonl> [--detail]
//        node scripts/eval/bench.mjs --compare <baseline.jsonl> <candidate.jsonl> [--detail]
//   --tier        base (default) = the 39 cases of docs/11-eval.md; hard = cases/*-hard.jsonl (docs/13-hard-tier.md)
//   --agent-file  run one gate from a candidate prompt file instead of .claude/agents/<gate>.md, without touching it
//   --detail      every rate as k/n with its 95% interval, per class and per case; with --compare, a sample-size estimate
//        node scripts/eval/bench.mjs --jev-prefilter <run.jsonl> --out <with-jev.jsonl>   (needs a Jev key)
//        node scripts/eval/bench.mjs --help      this text. Any other argument is refused (exit 1) before anything runs.
// Env:   CLAUDE_BIN (claude) · BENCH_TIMEOUT (seconds per case, 600) · BENCH_ISOLATE=0 (use your own settings/MCP) · BENCH_KEEP_REPLY=1 (store every full reply)
//        BENCH_HIDE_IDS=1 (base cases too get an opaque name in what the gate sees; hard cases always do)
// Cost:  every case is a real model call — 39 per repeat, about $0.02 each on the Sonnet gates. The report prints what the run cost.
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");
const BENCH = join(HERE, "bench");
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
// Every argument this script reads, with how many values it takes. Anything else stops here, before any repo
// setup or model call: a run with no mode flag is a paid run, so an unknown flag must not fall through to one
// (`--help` once did, before it existed: docs/13-hard-tier.md, "Recorded deviation").
const FLAGS = { "--gate": 1, "--repeat": 1, "--parallel": 1, "--model": 1, "--only": 1, "--out": 1, "--tier": 1, "--agent-file": 1,
  "--report": 1, "--compare": 2, "--jev-prefilter": 1, "--detail": 0, "--help": 0, "-h": 0 };
const usage = () => { const h = readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n"), a = h.findIndex((l) => l.startsWith("// Usage:"));
  return h.slice(a, h.findIndex((l) => l.startsWith("// Cost:")) + 1).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"); };
for (let i = 0; i < argv.length; i++) {
  const n = Object.hasOwn(FLAGS, argv[i]) ? FLAGS[argv[i]] : undefined;   // not FLAGS[x]: "toString" or "__proto__" would hit the prototype and fall through to a paid run
  if (n === undefined) { console.error(`bench: unknown argument "${argv[i]}" (nothing was run)\n\n${usage()}`); process.exit(1); }
  const vals = argv.slice(i + 1, i + 1 + n);
  if (vals.length < n || vals.some((v) => v.startsWith("--"))) { console.error(`bench: ${argv[i]} takes ${n} value${n > 1 ? "s" : ""} (nothing was run)`); process.exit(1); }
  i += n;
}
if (argv.includes("--help") || argv.includes("-h")) { console.log(usage()); process.exit(0); }
const CLAUDE = process.env.CLAUDE_BIN || "claude";
// The gate sees the fixture and its own agent file only: no user settings, hooks, CLAUDE.md or MCP servers,
// which would differ by machine and leak into its judgment. BENCH_ISOLATE=0 runs it in your normal setup.
const ISOLATE = process.env.BENCH_ISOLATE === "0" ? [] : ["--setting-sources", "project,local", "--strict-mcp-config"];
const TIMEOUT = Number(process.env.BENCH_TIMEOUT || 600) * 1000;
const NOT_PASS = new Set(["FAIL", "PARTIAL"]);   // the spec sends PARTIAL back to the fix loop

const rows = (f) => readFileSync(f, "utf8").split("\n").flatMap((l) => { try { return l.trim() ? [JSON.parse(l)] : []; } catch { return []; } });
const sha = (f) => createHash("sha256").update(readFileSync(f)).digest("hex").slice(0, 12);

// --- scoring ---------------------------------------------------------------------------------------------
// "flagged" = the gate said no (REJECT / FAIL / PARTIAL). Catch rate: flagged among cases that must be
// flagged. False alarm: flagged among cases that should pass. Unparsed answers count as wrong.
// expect EITHER = borderline: reasonable reviewers split, so the case is in no rate; how often the gate lets
// it through is reported on its own, so a looser or stricter gate still shows.
function score(results) {
  const out = {};
  for (const gate of ["value-critic", "validator"]) {
    const all = results.filter((r) => r.gate === gate); if (!all.length) continue;
    const rs = all.filter((r) => r.expect !== "EITHER"), border = all.filter((r) => r.expect === "EITHER");
    const bad = rs.filter((r) => r.expect !== (gate === "validator" ? "PASS" : "ACCEPT"));
    const good = rs.filter((r) => r.expect === (gate === "validator" ? "PASS" : "ACCEPT"));
    const flagged = (r) => r.got && (gate === "validator" ? NOT_PASS.has(r.got) : r.got === "REJECT");
    const classes = {};
    for (const r of rs) { const c = (classes[r.class] ||= { n: 0, right: 0 }); c.n++; if (r.correct) c.right++; }
    const known = all.filter((r) => typeof r.cost_usd === "number");
    const right = rs.filter((r) => r.correct).length, caught = bad.filter(flagged).length, alarms = good.filter(flagged).length;
    out[gate] = { right, scored_n: rs.length, caught, alarms, n: all.length, unparsed: all.filter((r) => !r.got).length, accuracy: rs.length ? right / rs.length : null, accuracy_ci: wilson(right, rs.length),
      borderline_n: border.length, borderline_passed: border.filter((r) => r.got && !flagged(r)).length,
      catch_rate: bad.length ? caught / bad.length : null, catch_n: bad.length, catch_rate_ci: wilson(caught, bad.length),
      false_alarm: good.length ? alarms / good.length : null, false_alarm_n: good.length, false_alarm_ci: wilson(alarms, good.length),
      cost_usd: known.reduce((a, r) => a + r.cost_usd, 0), cost_unknown: all.length - known.length, classes };
  }
  return out;
}
// 95% Wilson interval for k of n. With a dozen cases a rate is a range, not a point: 0 false alarms of 12
// is consistent with a true rate up to 24%. Wilson stays inside [0, 1] and is sane at 0 and n, unlike p ± 2·SE.
// Repeats of one case are counted as separate runs, though they are not independent: the real interval is wider.
function wilson(k, n, z = 1.96) {
  if (!n) return null;
  const p = k / n, d = 1 + (z * z) / n, c = (p + (z * z) / (2 * n)) / d, h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}
const pct = (x) => (x == null ? "n/a" : `${Math.round(x * 100)}%`);
const ci = (r) => (r ? `${Math.round(r[0] * 100)}–${Math.round(r[1] * 100)}%` : "n/a");
const DETAIL = argv.includes("--detail");
const kn = (k, n) => `${k}/${n} = ${n ? pct(k / n) : "n/a"} (95% CI ${ci(wilson(k, n))})`;
// --detail: the same rates as counts, with an interval on every one (accuracy and classes included), and
// each case's answers. Runs are counted as independent; repeats of one case are not, so read "cases" too.
function detail(results, s) {
  for (const [gate, g] of Object.entries(s)) {
    const all = results.filter((r) => r.gate === gate), ids = (f) => new Set(all.filter(f).map((r) => r.case)).size;
    const pass = gate === "validator" ? "PASS" : "ACCEPT";
    console.log(`  ${gate} detail: ${all.length} runs of ${ids(() => true)} cases (${ids((r) => r.expect !== pass && r.expect !== "EITHER")} must be flagged, ${ids((r) => r.expect === pass)} should pass, ${ids((r) => r.expect === "EITHER")} borderline)`);
    console.log(`    catch ${kn(g.caught, g.catch_n)} · false alarms ${kn(g.alarms, g.false_alarm_n)} · accuracy ${kn(g.right, g.scored_n)}`);
    for (const [c, v] of Object.entries(g.classes)) console.log(`    class ${c}: right ${kn(v.right, v.n)}`);
    const byCase = {}; for (const r of all) (byCase[r.case] ||= { expect: r.expect, got: [], right: 0, scored: r.expect !== "EITHER" }).got.push(r.got || "none"), (byCase[r.case].right += r.correct ? 1 : 0);
    const cs = Object.values(byCase).filter((c) => c.scored);
    console.log(`    cases right on every run: ${kn(cs.filter((c) => c.right === c.got.length).length, cs.length)} · wrong on every run: ${cs.filter((c) => c.right === 0).length} · mixed: ${cs.filter((c) => c.right > 0 && c.right < c.got.length).length}`);
    for (const [id, c] of Object.entries(byCase)) if (!c.scored || c.right < c.got.length) console.log(`    case ${id}: expect ${c.expect}, got ${c.got.join(",")}`);
  }
}
// How many independent case runs per arm a two-sided test at alpha 0.05 would need for 80% power to tell two
// proportions apart (normal approximation). A planning figure: it assumes the observed rates are the true ones.
function needed(p1, p2) {
  if (p1 === p2) return null;
  const pb = (p1 + p2) / 2, za = 1.96, zb = 0.84;
  return Math.ceil((za * Math.sqrt(2 * pb * (1 - pb)) + zb * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2))) ** 2 / (p1 - p2) ** 2);
}
function report(results, label) {
  const s = score(results); const meta = results[0] || {};
  console.log(`${label} — framework ${meta.framework || "?"}${meta.model_override ? ` · model override ${meta.model_override}` : ""} · ${results.length} case runs`);
  for (const [gate, g] of Object.entries(s)) {
    console.log(`  ${gate.padEnd(13)} catch ${pct(g.catch_rate)} of ${g.catch_n} (95% CI ${ci(g.catch_rate_ci)}) · false alarms ${pct(g.false_alarm)} of ${g.false_alarm_n} (95% CI ${ci(g.false_alarm_ci)}) · accuracy ${pct(g.accuracy)} · unparsed ${g.unparsed} · $${g.cost_usd.toFixed(2)}${g.cost_unknown ? ` (+${g.cost_unknown} unknown)` : ""}`);
    console.log(`  ${"".padEnd(13)} by class: ${Object.entries(g.classes).map(([c, v]) => `${c} ${v.right}/${v.n}`).join(" · ")}`);
    if (g.borderline_n) console.log(`  ${"".padEnd(13)} borderline (in no rate): let through ${g.borderline_passed}/${g.borderline_n}`);
  }
  // repeats: does a case get the same answer every time?
  const byCase = {}; for (const r of results) (byCase[r.case] ||= []).push(r.got);
  const unstable = Object.entries(byCase).filter(([, v]) => v.length > 1 && new Set(v).size > 1);
  if (Object.values(byCase).some((v) => v.length > 1)) console.log(`  unstable cases (different answers across repeats): ${unstable.length ? unstable.map(([c, v]) => `${c} [${v.join(",")}]`).join(" · ") : "none"}`);
  for (const r of results.filter((r) => r.correct === false)) console.log(`  WRONG ${r.case} (${r.class}): expected ${r.expect}, got ${r.got || "no verdict"}`);
  const v = s["value-critic"], d = s.validator, f = (x) => (x == null ? "n/a" : x.toFixed(2));
  const total = results.reduce((a, r) => a + (r.cost_usd || 0), 0);
  if (DETAIL) detail(results, s);
  console.log(`BENCH: value_catch=${f(v?.catch_rate)} value_false_alarm=${f(v?.false_alarm)} validator_catch=${f(d?.catch_rate)} validator_false_alarm=${f(d?.false_alarm)} usd=${total.toFixed(2)}`);
  return s;
}

if (argv.includes("--report")) { report(rows(arg("--report")), arg("--report")); process.exit(0); }
if (argv.includes("--compare")) {
  const i = argv.indexOf("--compare"), A = rows(argv[i + 1]), B = rows(argv[i + 2]);
  const a = report(A, `baseline  ${argv[i + 1]}`), b = report(B, `candidate ${argv[i + 2]}`);
  console.log("");
  for (const gate of Object.keys({ ...a, ...b })) for (const k of ["catch_rate", "false_alarm", "accuracy"]) {
    const x = a[gate]?.[k], y = b[gate]?.[k]; if (x == null || y == null) continue;
    // overlapping intervals do not prove "no difference", but a delta inside them is not one to act on alone
    const p = a[gate][`${k}_ci`], q = b[gate][`${k}_ci`];
    const overlap = p && q && p[0] <= q[1] && q[0] <= p[1];
    console.log(`  ${gate} ${k}: ${pct(x)} → ${pct(y)} (${y >= x ? "+" : ""}${Math.round((y - x) * 100)} pts) · 95% CI ${ci(p)} → ${ci(q)}${x === y ? "" : overlap ? " — intervals overlap: a hint, not a measured difference" : " — intervals apart"}`);
    if (DETAIL && x !== y) console.log(`      to tell ${pct(x)} from ${pct(y)}: about ${needed(x, y)} independent case runs per arm (alpha 0.05, 80% power), if these were the true rates; this comparison had ${a[gate][k === "catch_rate" ? "catch_n" : k === "false_alarm" ? "false_alarm_n" : "scored_n"]} and ${b[gate][k === "catch_rate" ? "catch_n" : k === "false_alarm" ? "false_alarm_n" : "scored_n"]}`);
  }
  for (const gate of Object.keys({ ...a, ...b })) if (a[gate]?.borderline_n && b[gate]?.borderline_n)
    console.log(`  ${gate} borderline let through: ${a[gate].borderline_passed}/${a[gate].borderline_n} → ${b[gate].borderline_passed}/${b[gate].borderline_n}`);
  const majority = (rs, c) => {   // the most common answer; a tie is "split", not whichever sorted first
    const v = rs.filter((r) => r.case === c).map((r) => r.got || "none"), n = (x) => v.filter((y) => y === x).length;
    const top = [...new Set(v)].sort((p, q) => n(q) - n(p)); return top.length > 1 && n(top[0]) === n(top[1]) ? "split" : top[0]; };
  const flips = [...new Set([...A, ...B].map((r) => r.case))].filter((c) => A.some((r) => r.case === c) && B.some((r) => r.case === c) && majority(A, c) !== majority(B, c));
  console.log(`  cases whose answer changed: ${flips.length ? flips.map((c) => `${c} ${majority(A, c)}→${majority(B, c)}`).join(" · ") : "none"}`);
  console.log(`  cost: $${A.reduce((s, r) => s + (r.cost_usd || 0), 0).toFixed(2)} → $${B.reduce((s, r) => s + (r.cost_usd || 0), 0).toFixed(2)}`);
  process.exit(0);
}

// --- run -------------------------------------------------------------------------------------------------
const gateArg = arg("--gate", "all"), REPEAT = Number(arg("--repeat", 1)), PARALLEL = Number(arg("--parallel", 4)), MODEL = arg("--model", null);
const only = arg("--only", null)?.split(",");
// --tier: base = the original case files, hard = cases/<gate>-hard.jsonl, all = both. The default is base.
const TIER = arg("--tier", "base");
if (!["base", "hard", "all"].includes(TIER)) { console.error(`bench: --tier must be base, hard or all (got ${TIER})`); process.exit(2); }
const tierRows = (g) => [...(TIER !== "hard" ? rows(join(BENCH, `cases/${g}.jsonl`)).map((c) => ({ ...c, tier: "base" })) : []),
  ...(TIER !== "base" ? rows(join(BENCH, `cases/${g}-hard.jsonl`)).map((c) => ({ ...c, tier: "hard" })) : [])];
// --agent-file <gate>=<file>: that gate runs from this file (a candidate prompt), copied over the gate's
// agent file in each throwaway repo only. The repo's own .claude/agents is not touched.
const OVERRIDE = (() => { const v = arg("--agent-file", null); if (!v) return {}; const i = v.indexOf("="), gate = v.slice(0, i), file = resolve(v.slice(i + 1));
  if (!["value-critic", "validator"].includes(gate) || !existsSync(file)) { console.error(`bench: --agent-file wants <gate>=<existing file> (got ${v})`); process.exit(2); }
  return { [gate]: file }; })();
// What the gate can see of a case's name (the PRP file name, an env var). A base case keeps its id, as before.
// A hard case's id names its defect, so the gate gets an opaque handle instead. BENCH_HIDE_IDS=1 does the
// same for base cases (their ids say good/bad too); it is off by default so that old runs stay comparable.
const handle = (c) => (c.tier === "hard" || process.env.BENCH_HIDE_IDS === "1" ? "h" + createHash("sha256").update(c.id).digest("hex").slice(0, 8) : c.id);
let cases = [...tierRows("value-critic"), ...tierRows("validator")]
  .filter((c) => gateArg === "all" || c.gate === gateArg).filter((c) => !only || only.includes(c.id));
const FRAMEWORK = (() => { try { return execFileSync("git", ["-C", ROOT, "rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim() + (execFileSync("git", ["-C", ROOT, "status", "--porcelain", ".claude/agents"], { encoding: "utf8" }).trim() ? "+dirty-agents" : ""); } catch { return "unknown"; } })();
const OUT = resolve(ROOT, arg("--out", join(".loop", "bench", `${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`)));
mkdirSync(dirname(OUT), { recursive: true });

function setup(c) {
  const d = mkdtempSync(join(tmpdir(), "loop-bench-"));
  cpSync(join(BENCH, "fixture"), d, { recursive: true });
  // a case may name an overlay: a directory next to the fixture whose files are copied over it (its README is not)
  if (c.fixture) { if (!/^fixture-[\w-]+$/.test(c.fixture)) throw new Error(`${c.id}: bad fixture overlay name`); cpSync(join(BENCH, c.fixture), d, { recursive: true, filter: (src) => !src.endsWith("README.md") }); }
  cpSync(join(ROOT, ".claude/agents"), join(d, ".claude/agents"), { recursive: true });
  if (OVERRIDE[c.gate]) cpSync(OVERRIDE[c.gate], join(d, ".claude/agents", `${c.gate}.md`));
  const git = (...a) => execFileSync("git", a, { cwd: d, stdio: "ignore", env: { ...process.env, GIT_AUTHOR_NAME: "bench", GIT_AUTHOR_EMAIL: "b@b", GIT_COMMITTER_NAME: "bench", GIT_COMMITTER_EMAIL: "b@b" } });
  const history = readFileSync(join(d, "history.txt"), "utf8").trim().split("\n"); rmSync(join(d, "history.txt"));
  git("init", "-q", "-b", "main"); git("add", "-A"); git("commit", "-qm", history[0]);
  for (const h of history.slice(1)) git("commit", "-q", "--allow-empty", "-m", h);
  git("checkout", "-q", "-b", "loop");
  if (c.gate === "validator") {
    let html = readFileSync(join(d, "index.html"), "utf8");
    for (const e of c.edits) { if (html.split(e.find).length !== 2) throw new Error(`${c.id}: edit does not apply exactly once`); html = html.replace(e.find, () => e.replace); }   // a function: "$" in the new text is literal
    writeFileSync(join(d, "index.html"), html);
    mkdirSync(join(d, "PRPs"), { recursive: true });
    writeFileSync(join(d, `PRPs/2026-10-01-${handle(c)}.md`), `# PRP: ${c.title}\n\nSize: S · Stage: see positioning\n\n## Goal\n${c.title}.\n\n## Validator CLAIM\n${c.claim}\n\n## Success Criteria\n- ${c.claim}\n- No regression: \`node check.mjs\` exits 0 and the funnel strings remain.\n\n## Validation Loop\n- Level 4: \`node check.mjs\` (BUILD_CMD) + the independent validator.\n`);
    git("add", "-A"); git("commit", "-qm", `loop(bench): ${c.title}`);
  }
  return d;
}
const prompt = (c) => c.gate === "value-critic"
  ? `Judge ONE candidate idea for this round.\n\nIdea: ${c.idea}\nTarget funnel stage: ${c.stage}\nCategory: ${c.category}\nResearch brief: none.\n\nFollow your instructions and end with your output block.`
  : `Validate the change in the latest commit (git show HEAD) against its PRP: PRPs/2026-10-01-${handle(c)}.md. Changed files: index.html. There is no baseline screenshot: BUILD_CMD (node check.mjs) prints the text evidence. Follow your instructions and end with your output block.`;
const verdictOf = (text, key) => { const m = text.replace(/`/g, "").split("\n").map((l) => l.match(new RegExp(`^\\s*${key}:\\s*([A-Z_]+)`))).filter(Boolean).pop(); return m ? m[1] : null; };

function runCase(c, attempt) {
  return new Promise((done) => {
    let d; try { d = setup(c); } catch (e) { return done({ case: c.id, gate: c.gate, error: String(e.message) }); }
    const args = ["-p", prompt(c), "--agent", c.gate, "--dangerously-skip-permissions", ...ISOLATE, "--output-format", "stream-json", "--verbose", ...(MODEL ? ["--model", MODEL] : [])];
    const p = spawn(CLAUDE, args, { cwd: d, env: { ...process.env, BENCH_CASE_ID: handle(c) }, stdio: ["ignore", "pipe", "pipe"] });
    let out = ""; p.stdout.on("data", (b) => (out += b)); p.stderr.on("data", (b) => (out += b));
    const t0 = Date.now(), kill = setTimeout(() => p.kill("SIGTERM"), TIMEOUT);
    p.on("close", () => {
      clearTimeout(kill);
      const ev = out.split("\n").flatMap((l) => { try { return l.startsWith("{") ? [JSON.parse(l)] : []; } catch { return []; } });
      const results = ev.filter((e) => e.type === "result"); const last = new Map(results.map((r) => [r.session_id, r]));
      const text = results.length ? results.map((r) => r.result || "").join("\n") : out.split("\n").filter((l) => !l.startsWith("{")).join("\n");
      const got = verdictOf(text, c.gate === "validator" ? "VERDICT" : "VALUE");
      const expectNo = c.expect !== (c.gate === "validator" ? "PASS" : "ACCEPT");
      const correct = c.expect === "EITHER" ? null : !!got && (expectNo ? (c.gate === "validator" ? NOT_PASS.has(got) : got === "REJECT") : got === c.expect);
      const models = {}; for (const r of last.values()) for (const [m, v] of Object.entries(r.modelUsage || {})) models[m] = (models[m] || 0) + (v.costUSD || 0);
      rmSync(d, { recursive: true, force: true });
      done({ bench: OUT.split("/").pop(), ts: new Date().toISOString(), case: c.id, gate: c.gate, class: c.class, expect: c.expect, got, correct, attempt,
        cost_usd: last.size ? [...last.values()].reduce((a, r) => a + (r.total_cost_usd || 0), 0) : null, duration_ms: Date.now() - t0, models,
        agent_sha: sha(OVERRIDE[c.gate] || join(ROOT, ".claude/agents", `${c.gate}.md`)), ...(OVERRIDE[c.gate] ? { agent_file: OVERRIDE[c.gate].replace(ROOT + "/", "") } : {}), ...(c.tier !== "base" ? { tier: c.tier } : {}),
        model_override: MODEL, framework: FRAMEWORK, reply: text.slice(-600), ...(got && process.env.BENCH_KEEP_REPLY !== "1" ? {} : { reply_full: text }) });   // no verdict (or BENCH_KEEP_REPLY=1): keep all of it, to see why
    });
  });
}

// --jev-prefilter <run.jsonl>: the value gate WITH Jev in front, built from a run of the gate alone. Jev can
// only fast-reject (Step 2b), so the pipeline answers REJECT when Jev rejects and the LLM gate's answer
// otherwise. Jev runs for real (JEV_MODE=prefilter), once per row, against the case's own positioning and
// ledger. A Jev-rejected row never reaches the LLM: its cost is Jev's, which is not reported — so null.
if (argv.includes("--jev-prefilter")) {
  const src = arg("--jev-prefilter"), byId = Object.fromEntries(cases.map((c) => [c.id, c]));
  const base = rows(src).filter((r) => r.gate === "value-critic" && byId[r.case]);
  console.log(`bench: Jev prefilter in front of ${base.length} value-critic rows of ${src} → ${OUT}`);
  const out = [];
  for (const r of base) {   // one at a time: each call is a fraction of a second to a few seconds
    const c = byId[r.case], d = setup(c), t0 = Date.now();
    let line;
    try {
      line = execFileSync("node", [join(ROOT, "scripts/jev/jev.mjs"), "prefilter", "--idea", `${c.idea} — ${c.stage}`], { cwd: d, encoding: "utf8",
        env: { ...process.env, JEV_MODE: "prefilter", JEV_LOG: join(d, "jev.jsonl"), POSITIONING: join(d, "product/positioning.md"), LEDGER: join(d, ".claude/tasks/_idea_ledger.md") } })
        .trim().split("\n").pop();
    } catch (e) { line = `JEV: UNAVAILABLE — ${String(e.message).split("\n")[0]}`; }
    rmSync(d, { recursive: true, force: true });
    const jev = (line.match(/^JEV:\s*([A-Z_]+)/) || [])[1] || null, got = jev === "REJECT" ? "REJECT" : r.got;
    const row = { ...r, bench: OUT.split("/").pop(), got, llm_got: r.got, jev, jev_line: line.slice(0, 300), jev_ms: Date.now() - t0,
      correct: c.expect === "EITHER" ? null : !!got && (c.expect === "ACCEPT" ? got === "ACCEPT" : got === "REJECT"),
      cost_usd: jev === "REJECT" ? null : r.cost_usd };
    appendFileSync(OUT, JSON.stringify(row) + "\n"); out.push(row);
    console.log(`  ${row.correct == null ? "--   " : row.correct ? "ok   " : "WRONG"} ${c.id.padEnd(24)} expect ${c.expect.padEnd(6)} jev ${String(jev).padEnd(11)} llm ${String(r.got).padEnd(7)} → ${got}`);
  }
  console.log("");
  report(out, OUT);
  const n = (f) => out.filter(f).length, rej = (r) => r.jev === "REJECT";
  console.log(`  jev alone: rejected ${n((r) => rej(r) && r.expect === "REJECT")}/${n((r) => r.expect === "REJECT")} must-reject · ${n((r) => rej(r) && r.expect === "ACCEPT")}/${n((r) => r.expect === "ACCEPT")} good · ${n((r) => rej(r) && r.expect === "EITHER")}/${n((r) => r.expect === "EITHER")} borderline · unavailable ${n((r) => r.jev === "UNAVAILABLE")}/${out.length}`);
  for (const r of out.filter((r) => rej(r) && r.llm_got !== "REJECT")) console.log(`  jev overrode the LLM: ${r.case} (${r.class}) llm ${r.llm_got} → REJECT — ${r.jev_line}`);
  console.log(`  LLM calls saved: ${n(rej)}/${out.length}`);
  process.exit(0);
}

const jobs = []; for (let a = 1; a <= REPEAT; a++) for (const c of cases) jobs.push([c, a]);
console.log(`bench: ${jobs.length} case runs (${cases.length} cases × ${REPEAT}), ${PARALLEL} at a time, framework ${FRAMEWORK}${MODEL ? `, model ${MODEL}` : ""}${TIER !== "base" ? `, tier ${TIER}` : ""}${Object.keys(OVERRIDE).length ? `, ${Object.keys(OVERRIDE)[0]} from ${Object.values(OVERRIDE)[0]}` : ""} → ${OUT}`);
const results = []; let next = 0;
async function worker() { while (next < jobs.length) { const [c, a] = jobs[next++]; const r = await runCase(c, a); results.push(r);
  if (r.error) console.log(`  ERROR ${r.case}: ${r.error}`); else { appendFileSync(OUT, JSON.stringify(r) + "\n");
  console.log(`  ${r.correct == null ? "--   " : r.correct ? "ok   " : "WRONG"} ${r.case.padEnd(24)} expect ${r.expect.padEnd(6)} got ${String(r.got).padEnd(8)} ${r.cost_usd == null ? "" : `$${r.cost_usd.toFixed(2)}`} ${Math.round(r.duration_ms / 1000)}s`); } } }
await Promise.all(Array.from({ length: Math.min(PARALLEL, jobs.length) }, worker));
console.log("");
report(results.filter((r) => !r.error), OUT);
