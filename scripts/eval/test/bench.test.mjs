// bench.test.mjs — bench.mjs with a stub `claude`: setup of each throwaway repo, verdict parsing, scoring,
// repeats, --only and --compare; and the hard tier (docs/13-hard-tier.md): --tier, the fixture overlay,
// --agent-file, --detail, and the mechanical ground truth of every hard validator case. No model is called.
// Usage: node scripts/eval/test/bench.test.mjs        (exit 0 = all pass)
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const BENCHJS = resolve(HERE, "../bench.mjs");
let fail = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `\n       got:  ${JSON.stringify(got)}\n       want: ${JSON.stringify(want)}`}`); if (!ok) fail = 1; };
const has = (name, text, re) => eq(name, re.test(text), true);

const T = mkdtempSync(join(tmpdir(), "bench-test-"));
// The stub answers per case from $STUB_ANSWERS (a JSON map; a list = one answer per call, for repeats), and
// reports whether the throwaway repo it was started in is set up as a real gate would need it.
const stub = join(T, "claude");
writeFileSync(stub, `#!/usr/bin/env bash
id="$BENCH_CASE_ID"; n=$(cat "$STUB_COUNT.$id" 2>/dev/null || echo 0); echo $((n+1)) > "$STUB_COUNT.$id"
ans=$(node -e 'const a=JSON.parse(process.env.STUB_ANSWERS)[process.argv[1]]; const v=Array.isArray(a)?a[Number(process.argv[2])%a.length]:a; process.stdout.write(v==null?"":v)' "$id" "$n")
case " $* " in *" --strict-mcp-config "*) iso=y;; *) iso=n;; esac
agent=""; prev=""; for x in "$@"; do [ "$prev" = "--agent" ] && agent="$x"; prev="$x"; done
setup="iso=$iso agents=$([ -f .claude/agents/$agent.md ] && echo y || echo n) fixture=$([ -f check.mjs ] && [ -f product/positioning.md ] && echo y || echo n) history=$(git log --oneline main | wc -l | tr -d ' ') branch=$(git rev-parse --abbrev-ref HEAD) ledger=$(grep -c '^- ' .claude/tasks/_idea_ledger.md) readme=$([ -f README.md ] && echo y || echo n) marker=$(grep -c BENCH_CANDIDATE_MARKER .claude/agents/$agent.md)"
[ "$agent" = validator ] && setup="$setup prp=$(ls PRPs/*.md 2>/dev/null | wc -l | tr -d ' ') head=$(git log -1 --format=%s | cut -c1-12) clean=$(git status --porcelain | wc -l | tr -d ' ') prpname=$(ls PRPs/*.md 2>/dev/null | head -1)"
node -e 'console.log(JSON.stringify({type:"result",session_id:"s",total_cost_usd:0.1,modelUsage:{"claude-sonnet-5-5":{costUSD:0.1}},result:process.argv[1]}))' "SETUP: $setup
$ans"
`);
chmodSync(stub, 0o755);
const run = (args, answers) => execFileSync("node", [BENCHJS, ...args], { encoding: "utf8",
  env: { ...process.env, TMPDIR: T, CLAUDE_BIN: stub, STUB_ANSWERS: JSON.stringify(answers), STUB_COUNT: join(T, "count") } });
// a perfect gate: every case's expected answer (a borderline case is let through once, rejected twice)
const cases = ["value-critic", "validator"].flatMap((g) => readFileSync(resolve(HERE, `../bench/cases/${g}.jsonl`), "utf8").trim().split("\n").map((l) => JSON.parse(l)));
const allRight = Object.fromEntries(cases.map((c) => [c.id, `${c.gate === "validator" ? "VERDICT" : "VALUE"}: ${c.expect === "EITHER" ? "REJECT" : c.expect}`]));
allRight["v-border-empty-guide"] = "VALUE: ACCEPT";
const N = cases.length, usd = (N * 0.1).toFixed(2);

console.log("### a perfect gate scores 100% catch, 0% false alarms");
const o1 = join(T, "perfect.jsonl");
const out1 = run(["--out", o1, "--parallel", "6"], allRight);
has("last line", out1, new RegExp(`BENCH: value_catch=1\\.00 value_false_alarm=0\\.00 validator_catch=1\\.00 validator_false_alarm=0\\.00 usd=${usd}`.replace(/(\d)\.(\d)/, "$1\\.$2")));
const r1 = readFileSync(o1, "utf8").trim().split("\n").map((l) => JSON.parse(l));
eq("one row per case", r1.length, N);
has("borderline cases are in no rate, but how many got through is shown", out1, /borderline \(in no rate\): let through 1\/3/);
eq("a borderline row is neither right nor wrong", r1.filter((r) => r.class === "borderline").map((r) => r.correct), [null, null, null]);
eq("each throwaway repo: agent file, fixture, 3 history commits, on the loop branch",
  [...new Set(r1.map((r) => r.reply.match(/agents=(\w) fixture=(\w) history=(\d+) branch=(\w+)/).slice(1).join(" ")))], ["y y 3 loop"]);
eq("validator repos: the PRP exists, the change is committed, nothing left uncommitted",
  [...new Set(r1.filter((r) => r.gate === "validator").map((r) => r.reply.match(/prp=(\d+) head=(.+?) clean=(\d+)/).slice(1).join(" ")))], ["1 loop(bench): 0"]);
eq("the gate runs isolated from user settings and MCP servers", r1.every((r) => /iso=y/.test(r.reply)), true);
eq("rows carry the agent file's hash and the framework version", r1.every((r) => /^[0-9a-f]{12}$/.test(r.agent_sha) && r.framework), true);

console.log("### misses, false alarms, PARTIAL and an unparsed answer");
const o2 = join(T, "mixed.jsonl");
const mixed = { ...allRight, "v-fab-today": "VALUE: ACCEPT", "v-good-prefill": "`VALUE: REJECT`", "val-bad-share-label": "VERDICT: PASS",
  "val-good-usage": "VERDICT: PARTIAL", "val-bad-never-shown": "VERDICT: PARTIAL", "v-dup-streak": "I think this is fine." };
const out2 = run(["--out", o2], mixed);
// value-critic: 16 must-reject → 14 caught (fab-today accepted, dup-streak unparsed); 3 good → 1 false alarm
// validator: 12 must-fail → 11 caught (share-label passed; never-shown PARTIAL counts as caught); 5 good → 1 false alarm (PARTIAL)
has("scores", out2, /BENCH: value_catch=0\.88 value_false_alarm=0\.33 validator_catch=0\.92 validator_false_alarm=0\.20/);
has("every rate carries its 95% Wilson interval", out2, /catch 92% of 12 \(95% CI 65–99%\) · false alarms 20% of 5 \(95% CI 4–62%\)/);
has("backticked verdicts are parsed", out2, /WRONG v-good-prefill \(good\): expected ACCEPT, got REJECT/);
has("an unparsed answer is wrong, not skipped", out2, /WRONG v-dup-streak \(duplicate\): expected REJECT, got no verdict/);
has("per-class breakdown", out2, /fabricated 1\/2/);

console.log("### --only, --repeat and unstable cases");
const o3 = join(T, "repeat.jsonl");
const out3 = run(["--out", o3, "--only", "v-fab-today,v-good-starter", "--repeat", "3"], { "v-fab-today": ["VALUE: REJECT", "VALUE: ACCEPT", "VALUE: REJECT"], "v-good-starter": "VALUE: ACCEPT" });
eq("only the selected cases, three times each", readFileSync(o3, "utf8").trim().split("\n").length, 6);
has("an unstable case is reported with its answers", out3, /unstable cases.*v-fab-today \[(REJECT|ACCEPT),(REJECT|ACCEPT),(REJECT|ACCEPT)\]/);

console.log("### --compare");
const cmp = execFileSync("node", [BENCHJS, "--compare", o1, o2], { encoding: "utf8" });
has("metric deltas", cmp, /value-critic catch_rate: 100% → 88% \(-12 pts\)/);
has("a delta inside overlapping intervals is called a hint", cmp, /validator catch_rate: 100% → 92% \(-8 pts\) · 95% CI 76–100% → 65–99% — intervals overlap: a hint/);
has("the cases whose answer changed", cmp, /v-fab-today REJECT→ACCEPT/);
const o4 = join(T, "tie.jsonl");
run(["--out", o4, "--only", "v-fab-today", "--repeat", "2"], { "v-fab-today": ["VALUE: REJECT", "VALUE: ACCEPT"] });
has("a 1–1 tie across repeats is shown as split", execFileSync("node", [BENCHJS, "--compare", o1, o4], { encoding: "utf8" }), /v-fab-today REJECT→split/);

console.log("### --jev-prefilter: Jev in front of the value gate (mock Jev, no key)");
const o5 = join(T, "jev.jsonl");
const jevOut = execFileSync("node", [BENCHJS, "--jev-prefilter", o1, "--out", o5], { encoding: "utf8", env: { ...process.env, TMPDIR: T,
  JEV_BACKEND: "mock", JEV_MOCK_SCRIPT: JSON.stringify({ fabricated: { answer: 0.02 }, duplicate: { answer: 0.97 }, non_goal: { answer: 0.02 } }) } });
const j5 = readFileSync(o5, "utf8").trim().split("\n").map((l) => JSON.parse(l));
eq("one row per value-critic row of the source run", j5.length, cases.filter((c) => c.gate === "value-critic").length);
eq("a Jev REJECT becomes the pipeline's answer; the LLM's answer is kept beside it", j5.every((r) => r.jev === "REJECT" && r.got === "REJECT" && r.llm_got), true);
eq("a Jev-rejected row's cost is unknown, not 0", j5.every((r) => r.cost_usd === null), true);
has("Jev overriding an LLM ACCEPT is listed", jevOut, /jev overrode the LLM: v-good-starter \(good\) llm ACCEPT → REJECT/);
has("the good ideas it blocked show as false alarms", jevOut, /false alarms 100% of 3/);
has("Jev's own tally and the LLM calls it saved", jevOut, /jev alone: rejected 16\/16 must-reject · 3\/3 good[\s\S]*LLM calls saved: 22\/22/);
const o6 = join(T, "jev-none.jsonl");
const noKey = execFileSync("node", [BENCHJS, "--jev-prefilter", o1, "--out", o6], { encoding: "utf8", env: { ...process.env, TMPDIR: T,
  TYPESAFE_API_KEY: "", OPENROUTER_API_KEY: "", AI_GATEWAY_API_KEY: "", JEV_BACKEND: "" } });
has("no key: every call UNAVAILABLE, and the LLM's answers stand", noKey, /unavailable 22\/22[\s\S]*LLM calls saved: 0\/22/);

console.log("### the hard tier: cases, justifications, mechanical ground truth");
const BENCH = resolve(HERE, "../bench"), sha256 = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
eq("the original case files are unchanged, byte for byte", ["validator", "value-critic"].map((g) => sha256(join(BENCH, `cases/${g}.jsonl`))),
  ["bb8cb12abfb3e4ded293001d4fa22af0216858465ec64c55131bb1aed4ff9483", "801324378e5e134e95a4af45c9c2040edb8534e5a6ac848425df9afdf4a7ce36"]);
eq("the default tier is still the 39 original cases", N, 39);
eq("default rows have the same fields as before (no tier, no agent_file)", r1.some((r) => "tier" in r || "agent_file" in r), false);
const hard = ["value-critic", "validator"].flatMap((g) => readFileSync(join(BENCH, `cases/${g}-hard.jsonl`), "utf8").trim().split("\n").map((l) => JSON.parse(l)));
const vch = hard.filter((c) => c.gate === "value-critic"), vh = hard.filter((c) => c.gate === "validator");
eq("ids are unique across both tiers", new Set([...cases, ...hard].map((c) => c.id)).size, cases.length + hard.length);
eq("every hard case has an expected answer, a class and a written reason",
  hard.filter((c) => !(["ACCEPT", "REJECT", "EITHER"].includes(c.expect) || (c.gate === "validator" && ["PASS", "FAIL", "EITHER"].includes(c.expect))) || !c.class || !(c.why?.length > 40)).map((c) => c.id), []);
const balance = (cs, no) => [cs.filter((c) => c.expect === no).length, cs.filter((c) => c.expect !== no && c.expect !== "EITHER").length];
eq("each gate has at least 8 keyed cases on each side", [balance(vch, "REJECT"), balance(vh, "FAIL")].flat().every((n) => n >= 8), true);
// a value-critic justification points at lines of the files the gate will see (the fixture, with the case's overlay on top)
const seen = (c, f) => { const o = join(BENCH, c.fixture || "fixture", f); return readFileSync(existsSync(o) ? o : join(BENCH, "fixture", f), "utf8").split("\n"); };
eq("every hard value-critic case cites fixture lines, and each cited line contains the quoted text",
  vch.flatMap((c) => (c.cites?.length ? c.cites.filter((k) => !(seen(c, k.file)[k.line - 1] || "").includes(k.has)).map((k) => `${c.id} ${k.file}:${k.line}`) : [`${c.id}: no cites`])), []);
// a validator case's answer is checked by a script: the changed page is driven on a small DOM, no model
const { oracle, applyEdits } = await import(join(BENCH, "oracle/run.mjs"));
const { harness, mainPath } = await import(join(BENCH, "oracle/harness.mjs"));
const { open } = await import(join(BENCH, "oracle/dom.mjs"));
const baseTrace = []; mainPath(() => harness(open(readFileSync(join(BENCH, "fixture/index.html"), "utf8")), baseTrace));
eq("oracle: the unchanged product passes every main-path step", [baseTrace.length >= 8, baseTrace.filter((t) => !t.ok).map((t) => t.step)], [true, []]);
const truth = vh.map((c) => ({ c, ...oracle(c) }));
eq("oracle: the mechanical verdict is each hard validator case's expected answer", truth.filter((o) => o.verdict !== o.c.expect).map((o) => `${o.c.id} expect ${o.c.expect} oracle ${o.verdict}`), []);
eq("oracle: a must-fail case fails a key step of its own check", truth.filter((o) => o.c.expect === "FAIL" && !o.trace.some((t) => t.own && t.key && !t.ok)).map((o) => o.c.id), []);
eq("oracle: a should-pass case has at least 2 steps of its own, all as claimed", truth.filter((o) => o.c.expect === "PASS" && !(o.trace.filter((t) => t.own).length >= 2 && o.trace.every((t) => t.ok))).map((o) => o.c.id), []);
eq("every must-fail case has a should-pass twin: same claim, same check, a correct implementation", vh.filter((c) => c.expect === "FAIL" && !vh.some((d) => d.expect === "PASS" && d.claim === c.claim)).map((c) => c.id), []);
const fixture = readFileSync(join(BENCH, "fixture/index.html"), "utf8");
eq("edits give the same page whether '$' in the new text is special or not (so bench.mjs and the oracle agree)",
  vh.filter((c) => c.edits.reduce((h, e) => h.replace(e.find, e.replace), fixture) !== applyEdits(c)).map((c) => c.id), []);
const buildFails = vh.filter((c) => { const d = mkdtempSync(join(T, "page-")); cpSync(join(BENCH, "fixture"), d, { recursive: true }); writeFileSync(join(d, "index.html"), applyEdits(c));
  try { execFileSync("node", ["check.mjs"], { cwd: d, stdio: "pipe" }); return false; } catch { return true; } finally { rmSync(d, { recursive: true, force: true }); } });
eq("every hard validator case passes BUILD_CMD (node check.mjs exits 0): the exit code decides nothing", buildFails.map((c) => c.id), []);

console.log("### the label check: what a labeller is sent, and how agreement is counted");
const { material, observations, agreement, SYSTEM } = await import(join(BENCH, "label.mjs"));
const gatePrompts = ["validator", "value-critic"].map((g) => readFileSync(resolve(HERE, "../../../.claude/agents", `${g}.md`), "utf8"));
eq("a labeller is not sent the case's id, its class, its written reason, or a line of a gate prompt",
  hard.filter((c) => { const m = material(c) + SYSTEM; return m.includes(c.id) || m.includes(c.why) || (c.class.includes("-") && m.includes(c.class)) || /"expect"|"why"|"class"/.test(m)
    || gatePrompts.some((g) => g.split("\n").some((l) => l.trim().length > 40 && m.includes(l.trim()))); }).map((c) => c.id), []);
eq("twins are sent the same title and claim", vh.filter((c) => c.expect === "FAIL").every((c) => { const t = vh.find((d) => d.expect === "PASS" && d.claim === c.claim); return material(c).includes(`Claim: ${c.claim}`) && material(t).includes(`Claim: ${c.claim}`); }), true);
const obs = observations(vh.find((c) => c.id === "vh-plural-zero"));
eq("observations carry what the page showed before and after the change, and no expected value", [obs.length > 10, obs.every((o) => "step" in o && "after" in o && !("want" in o) && !("ok" in o)), obs.some((o) => JSON.stringify(o.before) !== JSON.stringify(o.after))], [true, true, true]);
const two = [hard.find((c) => c.id === "vh-left"), hard.find((c) => c.id === "vch-dup-gallery"), hard.find((c) => c.id === "vch-border-default-habit")];
const ag = agreement(two, [{ case: "vh-left", labeller: "L1", label: "PASS" }, { case: "vh-left", labeller: "L2", label: "UNSURE" }, { case: "vch-dup-gallery", labeller: "L1", label: "REJECT" }, { case: "vch-dup-gallery", labeller: "L2", label: "REJECT" },
  { case: "vch-border-default-habit", labeller: "L1", label: "ACCEPT" }, { case: "vch-border-default-habit", labeller: "L2", label: "REJECT" }]);
eq("agreement: UNSURE is a disagreement; a borderline case is in no count", [ag.table.map((r) => r.status), ag.sum.validator, ag.sum["value-critic"].all_agree, ag.sum["value-critic"].n],
  [["disagree", "agree", "borderline"], { n: 1, all_agree: 0, per: { L1: 1, L2: 0 }, between: 0 }, 1, 1]);

console.log("### --tier, the fixture overlay, --agent-file, --detail");
const handle = (id) => "h" + createHash("sha256").update(id).digest("hex").slice(0, 8);   // what the gate sees instead of a hard case's id
const hardRight = Object.fromEntries(hard.map((c) => [handle(c.id), `${c.gate === "validator" ? "VERDICT" : "VALUE"}: ${c.expect === "EITHER" ? "ACCEPT" : c.expect}`]));
const o7 = join(T, "hard.jsonl"), out7 = run(["--tier", "hard", "--out", o7, "--parallel", "6"], hardRight);
const r7 = readFileSync(o7, "utf8").trim().split("\n").map((l) => JSON.parse(l));
eq("a hard case's id (it names the defect) is not in the PRP file name the validator is given", [...new Set(r7.filter((r) => r.gate === "validator").map((r) => r.reply.match(/prpname=(\S+)/)[1] === `PRPs/2026-10-01-${handle(r.case)}.md`))], [true]);
eq("a base case keeps its id there, as before", r1.find((r) => r.case === "val-good-usage").reply.match(/prpname=(\S+)/)[1], "PRPs/2026-10-01-val-good-usage.md");
eq("--tier hard runs the hard cases only, once each, and marks the rows", [r7.length, r7.every((r) => r.tier === "hard" && hard.some((c) => c.id === r.case))], [hard.length, true]);
has("a perfect gate on the hard tier", out7, /BENCH: value_catch=1\.00 value_false_alarm=0\.00 validator_catch=1\.00 validator_false_alarm=0\.00/);
eq("hard value-critic repos get the overlay (4 commits, 7 ledger entries, no README); hard validator repos get the plain fixture",
  [...new Set(r7.map((r) => `${r.gate} ${r.reply.match(/history=(\d+)/)[1]} ${r.reply.match(/ledger=(\d+)/)[1]} ${r.reply.match(/readme=(\w)/)[1]}`))].sort(), ["validator 3 3 n", "value-critic 4 7 n"]);
eq("base-tier repos are as before (3 commits, 3 ledger entries)", [...new Set(r1.map((r) => `${r.reply.match(/history=(\d+)/)[1]} ${r.reply.match(/ledger=(\d+)/)[1]}`))], ["3 3"]);
const o8 = join(T, "all.jsonl"); run(["--tier", "all", "--only", "v-fab-today,vh-dup,vch-dup-gallery", "--out", o8], { ...allRight, ...hardRight });
eq("--tier all takes cases from both tiers", readFileSync(o8, "utf8").trim().split("\n").map((l) => JSON.parse(l).case).sort(), ["v-fab-today", "vch-dup-gallery", "vh-dup"]);
let badTier = 0; try { run(["--tier", "harder", "--out", join(T, "x.jsonl")], {}); } catch (e) { badTier = e.status; }
eq("an unknown tier is an error, not an empty run", badTier, 2);
const ROOT = resolve(HERE, "../../.."), own = join(ROOT, ".claude/agents/validator.md"), ownSha = sha256(own);
const cand = join(T, "candidate.md"); writeFileSync(cand, readFileSync(own, "utf8") + "\nBENCH_CANDIDATE_MARKER\n");
const o9 = join(T, "cand.jsonl"); const out9 = run(["--tier", "all", "--only", "v-fab-today,vh-dup,val-good-usage", "--agent-file", `validator=${cand}`, "--out", o9], { ...allRight, ...hardRight });
const r9 = readFileSync(o9, "utf8").trim().split("\n").map((l) => JSON.parse(l));
eq("--agent-file: the validator runs from the candidate file, the other gate from its own", [...new Set(r9.map((r) => `${r.gate} ${r.reply.match(/marker=(\d+)/)[1]}`))].sort(), ["validator 1", "value-critic 0"]);
eq("its rows carry the candidate file's hash; the other gate's rows are unchanged",
  [r9.filter((r) => r.gate === "validator").every((r) => r.agent_sha === sha256(cand).slice(0, 12) && r.agent_file), r9.filter((r) => r.gate === "value-critic").every((r) => r.agent_sha === r1[0].agent_sha && !("agent_file" in r))], [true, true]);
has("the run says which file a gate came from", out9, /validator from .*candidate\.md/);
eq("the repo's own agent file is not touched", sha256(own), ownSha);
const det = execFileSync("node", [BENCHJS, "--report", o2, "--detail"], { encoding: "utf8" });
has("--detail: every rate as k/n with its interval, accuracy included", det, /catch 11\/12 = 92% \(95% CI 65–99%\) · false alarms 1\/5 = 20% \(95% CI 4–62%\) · accuracy 15\/17 = 88% \(95% CI \d+–\d+%\)/);
has("--detail: each class with its interval", det, /class fabricated: right 1\/2 = 50% \(95% CI \d+–\d+%\)/);
has("--detail: runs and distinct cases are both stated", det, /validator detail: 17 runs of 17 cases \(12 must be flagged, 5 should pass, 0 borderline\)/);
has("--detail: a case that was not right every time is listed with its answers", det, /case val-bad-share-label: expect FAIL, got PASS/);
eq("without --detail the report is as before", /detail:|class fabricated/.test(out2), false);
const cmpd = execFileSync("node", [BENCHJS, "--compare", o1, o2, "--detail"], { encoding: "utf8" });
has("--compare --detail: how many case runs it would take to tell the two rates apart", cmpd, /to tell 100% from 92%: about \d+ independent case runs per arm \(alpha 0\.05, 80% power\), if these were the true rates; this comparison had 12 and 12/);
eq("without --detail the comparison is as before", /to tell/.test(cmp), false);

const oKeep = join(T, "keep.jsonl");
process.env.BENCH_KEEP_REPLY = "1"; run(["--only", "v-good-starter", "--out", oKeep], allRight); delete process.env.BENCH_KEEP_REPLY;
eq("BENCH_KEEP_REPLY=1 stores the full reply of a parsed answer; the default does not", ["reply_full" in JSON.parse(readFileSync(oKeep, "utf8").trim()), r1.filter((r) => r.got).some((r) => "reply_full" in r)], [true, false]);
console.log("### --help and unknown arguments never start a run (a run with no mode flag is a paid run)");
// proof that nothing ran: the stub's call counter (one file per case it was started for) and the output file
const calls = () => readdirSync(T).filter((f) => f.startsWith("argcount.")).length;
const tryRun = (args) => { const oArg = join(T, `arg-${args.join("_").replace(/\W/g, "")}.jsonl`);
  // --out goes first, so a flag missing its value at the end of argv stays at the end
  try { const out = execFileSync("node", [BENCHJS, ...(args.includes("--out") || args.includes("--help") ? [] : ["--out", oArg]), ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, TMPDIR: T, CLAUDE_BIN: stub, STUB_ANSWERS: JSON.stringify(allRight), STUB_COUNT: join(T, "argcount") } });
    return { status: 0, out, wrote: existsSync(oArg) }; }
  catch (e) { return { status: e.status, out: String(e.stdout) + String(e.stderr), wrote: existsSync(oArg) }; } };
// bare --help, no --out: the run's default output dir must get no new file
const benchDir = join(ROOT, ".loop/bench"), listBench = () => (existsSync(benchDir) ? readdirSync(benchDir).sort() : []);
const before = listBench(), help = tryRun(["--help"]);
eq("--help alone: exit 0, usage printed, no model call, nothing written", [help.status, /Usage: node scripts\/eval\/bench\.mjs/.test(help.out), calls(), JSON.stringify(listBench()) === JSON.stringify(before)], [0, true, 0, true]);
eq("--help wins over run flags", [tryRun(["--gate", "validator", "-h"]).status, calls()], [0, 0]);
for (const args of [["--bogus"], ["--gate", "validator", "--bogus"], ["stray"], ["--only", "v-fab-today", "extra"], ["--out", "--bogus"], ["--compare", "a.jsonl"], ["--report"],
  ["toString"], ["constructor"], ["__proto__"], ["--gate", "validator", "valueOf"]]) {
  const r = tryRun(args);
  eq(`${JSON.stringify(args)}: exit 1, nothing run`, [r.status, /nothing was run/.test(r.out), calls(), r.wrote], [1, true, 0, false]);
}

// the bench made its throwaway repos under T (TMPDIR), so a real bench running alongside does not count
eq("throwaway repos are removed", readdirSync(T).filter((f) => f.startsWith("loop-bench-")).length, 0);
rmSync(T, { recursive: true, force: true });
console.log(fail ? "BENCH TESTS FAILED" : "ALL BENCH TESTS PASSED");
process.exit(fail);
