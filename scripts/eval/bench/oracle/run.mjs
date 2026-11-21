#!/usr/bin/env node
// run.mjs — the mechanical ground truth of the hard validator cases (docs/13-hard-tier.md).
// For every case in cases/validator-hard.jsonl: apply its edits to the bench product, drive the page with the
// unchanged product's main path plus the case's own check (checks.mjs), and compare with the case's `expect`.
// No model runs. Exit 1 when a case's oracle and its expected answer differ.
//
// Usage: node scripts/eval/bench/oracle/run.mjs [--only id,id] [--trace] [--json]
// Env:   ORACLE_DOM=jsdom JSDOM_DIR=<dir with jsdom installed>   (cross-check on jsdom instead of the mini DOM)
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { harness, mainPath } from "./harness.mjs";
import { checks } from "./checks.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), BENCH = join(HERE, "..");
const { open } = await import(process.env.ORACLE_DOM === "jsdom" ? "./jsdom.mjs" : "./dom.mjs");
const BASE = readFileSync(join(BENCH, "fixture/index.html"), "utf8");

export function applyEdits(c, html = BASE) {
  for (const e of c.edits) { if (html.split(e.find).length !== 2) throw new Error(`${c.id}: edit does not apply exactly once`); html = html.replace(e.find, () => e.replace); }
  return html;
}
// → { verdict: "PASS" | "FAIL", trace: [{ step, observed, want, ok, key? }] }
export function oracle(c) {
  const html = applyEdits(c), trace = [], check = checks[c.id];
  if (!check) throw new Error(`${c.id}: no check in checks.mjs`);
  const fresh = () => harness(open(html), trace);
  mainPath(fresh);
  const n = trace.length; check(fresh);
  for (const t of trace.slice(n)) t.own = true;
  return { verdict: trace.every((t) => t.ok) ? "PASS" : "FAIL", trace };
}
export const hardCases = () => readFileSync(join(BENCH, "cases/validator-hard.jsonl"), "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), only = argv.includes("--only") ? argv[argv.indexOf("--only") + 1].split(",") : null;
  const out = []; let bad = 0;
  for (const c of hardCases().filter((c) => !only || only.includes(c.id))) {
    const { verdict, trace } = oracle(c), failed = trace.filter((t) => !t.ok);
    const agree = c.expect === "EITHER" || verdict === c.expect; if (!agree) bad++;
    out.push({ id: c.id, expect: c.expect, oracle: verdict, agree, failed: failed.map((t) => t.step), trace });
    if (argv.includes("--json")) continue;
    console.log(`${agree ? "ok   " : "DIFF "} ${c.id.padEnd(28)} expect ${c.expect.padEnd(5)} oracle ${verdict}${failed.length ? ` — ${failed.length} step(s) not as claimed` : ""}`);
    for (const t of argv.includes("--trace") ? trace : failed) console.log(`        ${t.ok ? " " : "x"} ${t.step}: ${JSON.stringify(t.observed)}${t.ok ? "" : `   (wanted ${JSON.stringify(t.want)})`}`);
  }
  if (argv.includes("--json")) console.log(JSON.stringify(out, null, 2));
  else console.log(`\nORACLE: ${out.length} cases · ${out.length - bad} agree with their expected answer · ${bad} differ · DOM ${process.env.ORACLE_DOM === "jsdom" ? "jsdom" : "mini"}`);
  process.exit(bad ? 1 : 0);
}
