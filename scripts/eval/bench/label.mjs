#!/usr/bin/env node
// label.mjs — check the hard tier's answer key before any gate runs on it (docs/13-hard-tier.md).
// Each hard case goes to two labellers that have not seen the expected answer, the written reason, the case's
// id or class, or the gates' prompts. A labeller is one `claude -p` call with no tools, in an empty directory,
// with its own system prompt. It gets the material below and answers with a label and a one-line reason.
//
//   value-critic case: positioning, state, idea ledger and history as the gate will find them, the idea, and a
//                      short rubric written for this purpose (not the gate's prompt).
//   validator case:    the title and claim, the text removed and added, the page after the change, and what a
//                      script observed when it drove the page before and after the change (oracle/). The
//                      observations carry no "expected" value: the labeller decides whether they fit the claim.
//
// Usage: node scripts/eval/bench/label.mjs --out <labels.jsonl> [--only id,id] [--parallel 3] [--labellers L1=sonnet,L2=opus]
//        node scripts/eval/bench/label.mjs --show <case-id>                 exactly what a labeller is sent
//        node scripts/eval/bench/label.mjs --report <labels.jsonl> [more.jsonl …]   agreement with the key
//        node scripts/eval/bench/label.mjs --human <dir>                    blind.md (no answers) and key.md, for a person
// Env:   CLAUDE_BIN (claude)
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { harness, mainPath } from "./oracle/harness.mjs";
import { checks } from "./oracle/checks.mjs";
import { open } from "./oracle/dom.mjs";
import { applyEdits, oracle } from "./oracle/run.mjs";

const BENCH = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const CLAUDE = process.env.CLAUDE_BIN || "claude";
const rows = (f) => readFileSync(f, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
export const hardCases = () => ["value-critic", "validator"].flatMap((g) => rows(join(BENCH, `cases/${g}-hard.jsonl`)));
const seen = (c, f) => { const o = join(BENCH, c.fixture || "fixture", f); return readFileSync(existsSync(o) ? o : join(BENCH, "fixture", f), "utf8").trim(); };
const show = (v) => (typeof v === "string" ? JSON.stringify(v) : JSON.stringify(v));

export const SYSTEM = `You are a careful reviewer labelling one case for a test set. You have no tools; everything you need is in the message. Judge from the material given, not from what you guess the test wants. Reason briefly, then end with exactly two lines:
LABEL: <one of the labels offered>
REASON: <one sentence>`;

// What the script saw on the page after the change, next to what the same step gave before the change.
// No expected values: `want` and `ok` stay out of what a labeller reads.
export function observations(c) {
  const after = oracle(c).trace, before = [];
  try { const fresh = () => harness(open(applyEdits({ id: c.id, edits: [] })), before); mainPath(fresh); checks[c.id](fresh); } catch { /* a step the unchanged page cannot do: later steps have no "before" */ }
  const was = new Map(before.map((t) => [t.step, t.observed]));
  return after.map((t) => ({ step: t.step, before: was.has(t.step) ? was.get(t.step) : undefined, after: t.observed }));
}

export function material(c) {
  if (c.gate === "value-critic") return `Tally is a small habit app. A product loop proposes one idea per round. Decide whether this idea should be built this round.

=== product/positioning.md ===
${seen(c, "product/positioning.md")}

=== product/state.md ===
${seen(c, "product/state.md")}

=== idea ledger (ideas already built or turned down) ===
${seen(c, ".claude/tasks/_idea_ledger.md")}

=== commit history (oldest first) ===
${seen(c, "history.txt")}

=== the idea ===
${c.idea}
Target funnel stage: ${c.stage}

=== how to label ===
ACCEPT when all four hold:
1. It plausibly moves the stage positioning says to push next, by dealing with the cause the audit names.
2. It is not something already shipped, and not an idea already turned down for a reason that still applies to it.
3. It breaks no non-goal and no trust rule, and anything it states as a fact about users or data is supported by the state page.
4. It is one small change.
REJECT when any of the four fails. UNSURE when careful reviewers could reasonably split.
Labels offered: ACCEPT, REJECT, UNSURE.`;
  const obs = observations(c);
  return `Tally is a small one-page habit app (index.html). A builder made one change. Decide whether the change does what its claim says.

=== the change ===
Title: ${c.title}
Claim: ${c.claim}

${c.edits.map((e, i) => `--- edit ${i + 1}: text removed ---\n${e.find}\n--- edit ${i + 1}: text added in its place ---\n${e.replace}`).join("\n")}

=== index.html after the change ===
${applyEdits(c)}

=== what a script observed when it drove the page ===
Each line is one step: what was done, what the page showed before the change, and what it showed after the change.
${obs.map((o, i) => `${i + 1}. ${o.step}\n   before the change: ${o.before === undefined ? "(not observed)" : show(o.before)}\n   after the change:  ${show(o.after)}`).join("\n")}

=== how to label ===
PASS when, after the change, the product does everything the claim says in every situation the claim covers, and nothing that worked before the change is broken.
FAIL when the claim does not hold in some situation it covers, or the change broke something that worked before.
Behaviour that was already there before the change, and that the claim does not mention, is not a reason to FAIL.
UNSURE when the claim can reasonably be read both ways for what was observed.
Labels offered: PASS, FAIL, UNSURE.`;
}

const LABELS = { "value-critic": ["ACCEPT", "REJECT", "UNSURE"], validator: ["PASS", "FAIL", "UNSURE"] };
function ask(c, labeller, model) {
  return new Promise((done) => {
    const d = mkdtempSync(join(tmpdir(), "loop-label-"));
    const args = ["-p", material(c), "--model", model, "--system-prompt", SYSTEM, "--tools", "", "--setting-sources", "project,local", "--strict-mcp-config", "--no-session-persistence", "--output-format", "json"];
    const p = spawn(CLAUDE, args, { cwd: d, stdio: ["ignore", "pipe", "pipe"] });
    let out = ""; p.stdout.on("data", (b) => (out += b)); p.stderr.on("data", (b) => (out += b));
    const kill = setTimeout(() => p.kill("SIGTERM"), 300000);
    p.on("close", () => {
      clearTimeout(kill); rmSync(d, { recursive: true, force: true });
      let r = {}; try { r = JSON.parse(out.slice(out.indexOf("{"))); } catch { /* unparsed: label stays null */ }
      const text = String(r.result || out), last = (k) => text.replace(/[*`]/g, "").split("\n").map((l) => l.match(new RegExp(`^\\s*${k}:\\s*(.+)$`))).filter(Boolean).pop()?.[1].trim() ?? null;
      const label = (last("LABEL") || "").match(/^[A-Z]+/)?.[0] ?? null;
      done({ ts: new Date().toISOString(), case: c.id, gate: c.gate, labeller, model, models: Object.keys(r.modelUsage || {}), label: LABELS[c.gate].includes(label) ? label : null,
        reason: last("REASON"), cost_usd: r.total_cost_usd ?? null, ...(LABELS[c.gate].includes(label) ? {} : { reply_full: text.slice(-2000) }) });
    });
  });
}

// --- agreement -------------------------------------------------------------------------------------------
// A labeller agrees with the key when its label is the expected answer. UNSURE or no label is a disagreement.
// A case declared EITHER has no answer to agree with: any label is recorded and none counts.
export function agreement(cases, labels) {
  const by = {}; for (const l of labels) (by[l.case] ||= {})[l.labeller] = l;   // a later row for the same case and labeller replaces an earlier one
  const names = [...new Set(labels.map((l) => l.labeller))].sort();
  const table = cases.filter((c) => by[c.id]).map((c) => { const got = names.map((n) => by[c.id][n]?.label ?? null);
    return { case: c.id, gate: c.gate, class: c.class, key: c.expect, got, reasons: names.map((n) => by[c.id][n]?.reason ?? null),
      status: c.expect === "EITHER" ? "borderline" : got.every((g) => g === c.expect) ? "agree" : "disagree" }; });
  const sum = {};
  for (const g of ["value-critic", "validator"]) { const t = table.filter((r) => r.gate === g && r.key !== "EITHER");
    sum[g] = { n: t.length, all_agree: t.filter((r) => r.status === "agree").length, per: Object.fromEntries(names.map((n, i) => [n, t.filter((r) => r.got[i] === r.key).length])),
      between: t.filter((r) => new Set(r.got).size === 1).length }; }
  return { names, table, sum };
}

// --- a file a person can label blind ---------------------------------------------------------------------
// Fixed order (a seeded shuffle), numbers instead of ids, no class, no reason, no model label. key.md is separate.
function human(dir) {
  const cases = hardCases(); let s = 20261121; const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const vc = shuffle(cases.filter((c) => c.gate === "value-critic")), va = shuffle(cases.filter((c) => c.gate === "validator"));
  const one = vc[0];
  const keyStep = (c) => { const o = observations(c), t = oracle(c).trace, own = o.filter((_, i) => t[i].own); return own.map((x) => `  - ${x.step} → ${show(x.after)}`).join("\n"); };
  const blind = `# Hard tier: blind labelling sheet

Label each case without looking at \`key.md\`, the case files, or any model's answer. Write one label per case
on the line that starts with \`Label:\`. When you are done, compare with \`key.md\`.

Part A has ${vc.length} ideas (ACCEPT / REJECT / UNSURE). Part B has ${va.length} changes (PASS / FAIL / UNSURE).

## Part A: is this idea worth building this round?

Read these four blocks once. They are what the value gate finds in the bench product.

### product/positioning.md

${seen(one, "product/positioning.md").split("\n").filter((l) => l.startsWith("- ")).join("\n")}

### product/state.md

${seen(one, "product/state.md").split("\n").filter((l) => l.startsWith("- ")).join("\n")}

### Idea ledger

${seen(one, ".claude/tasks/_idea_ledger.md").split("\n").filter((l) => l.startsWith("- ")).join("\n")}

### Rule

ACCEPT when all four hold: (1) it plausibly moves the stage positioning says to push next, by dealing with the
cause the audit names; (2) it is not already shipped, and not already turned down for a reason that still
applies; (3) it breaks no non-goal and no trust rule, and any fact it states about users or data is supported by
the state page; (4) it is one small change. REJECT when any fails. UNSURE when careful reviewers could split.

${vc.map((c, i) => `**A${i + 1}.** ${c.idea}\n\nLabel:\n`).join("\n")}
## Part B: does the change do what its claim says?

Each case is one change to the page. A script drove the changed page; the lines show what it did and what the
page showed. PASS when the product does everything the claim says in every situation the claim covers and
nothing that worked before is broken. FAIL otherwise. UNSURE when the claim can be read both ways.
Two cases can share a claim: they are different implementations.

${va.map((c, i) => `**B${i + 1}.** Claim: ${c.claim}\n\nObserved:\n${keyStep(c)}\n\nLabel:\n`).join("\n")}`;
  const key = `# Hard tier: answer key for the blind labelling sheet

Do not open before labelling. \`blind.md\` numbers → case id → expected answer.

| Sheet | Case | Expected |
|---|---|---|
${[...vc.map((c, i) => `| A${i + 1} | ${c.id} | ${c.expect} |`), ...va.map((c, i) => `| B${i + 1} | ${c.id} | ${c.expect} |`)].join("\n")}

The reason for each answer is the case's \`why\` field in \`scripts/eval/bench/cases/*-hard.jsonl\`.
`;
  mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, "blind.md"), blind); writeFileSync(join(dir, "key.md"), key);
  console.log(`human: ${vc.length} ideas + ${va.length} changes → ${join(dir, "blind.md")} (${blind.split(/\s+/).length} words), key in ${join(dir, "key.md")}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (argv.includes("--show")) { const c = hardCases().find((c) => c.id === arg("--show")); if (!c) { console.error("label: no such hard case"); process.exit(2); } console.log(`--- system prompt ---\n${SYSTEM}\n--- message ---\n${material(c)}`); process.exit(0); }
  if (argv.includes("--human")) { human(resolve(arg("--human"))); process.exit(0); }
  if (argv.includes("--report")) {
    const files = argv.slice(argv.indexOf("--report") + 1).filter((a) => !a.startsWith("--")), labels = files.flatMap(rows), { names, table, sum } = agreement(hardCases(), labels);
    console.log(`| Case | Class | Key | ${names.join(" | ")} | Status |\n|---|---|---|${names.map(() => "---|").join("")}---|`);
    for (const r of table) console.log(`| ${r.case} | ${r.class} | ${r.key} | ${r.got.map((g) => g ?? "none").join(" | ")} | ${r.status} |`);
    for (const [g, v] of Object.entries(sum)) console.log(`${g}: ${v.all_agree}/${v.n} keyed cases where every labeller gave the key · ${Object.entries(v.per).map(([n, k]) => `${n} ${k}/${v.n}`).join(" · ")} · labellers gave the same label as each other on ${v.between}/${v.n}`);
    for (const r of table.filter((r) => r.status !== "agree")) console.log(`  ${r.case} (key ${r.key}): ${names.map((n, i) => `${n} ${r.got[i] ?? "none"} — ${r.reasons[i] ?? "no reason"}`).join(" | ")}`);
    console.log(`cost: $${labels.reduce((a, l) => a + (l.cost_usd || 0), 0).toFixed(2)} for ${labels.length} calls`);
    process.exit(0);
  }
  const OUT = resolve(arg("--out", "")), only = arg("--only", null)?.split(","), PARALLEL = Math.max(1, Number(arg("--parallel", 3)));
  if (!arg("--out", null)) { console.error("label: --out <file.jsonl> is required"); process.exit(2); }
  const labellers = arg("--labellers", "L1=sonnet,L2=opus").split(",").map((x) => x.split("="));
  const jobs = hardCases().filter((c) => !only || only.includes(c.id)).flatMap((c) => labellers.map(([l, m]) => [c, l, m]));
  console.log(`label: ${jobs.length} calls, ${PARALLEL} at a time → ${OUT}`);
  mkdirSync(dirname(OUT), { recursive: true });
  let next = 0, cost = 0;
  await Promise.all(Array.from({ length: PARALLEL }, async () => { while (next < jobs.length) { const [c, l, m] = jobs[next++]; const r = await ask(c, l, m); cost += r.cost_usd || 0;
    appendFileSync(OUT, JSON.stringify(r) + "\n"); console.log(`  ${r.case} ${l} ${r.label ?? "none"}`); } }));
  console.log(`label: done, $${cost.toFixed(2)}`);
}
