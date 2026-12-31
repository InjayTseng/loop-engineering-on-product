// The text of the pull request. Opening and updating one: scripts/test-factory.sh and scripts/test-factory-guards.sh
import test from "node:test";
import assert from "node:assert/strict";
import { body } from "../pr.mjs";

const change = (i) => ({ title: `change ${i} ${"t".repeat(200)}`, commit: `c${i}`, claim: "c".repeat(400), notVerified: "n".repeat(400), metric: "m".repeat(400), check: { verdict: "PASS", evidence: "e".repeat(400) } });
test("many runs in one pull request still fit, with every change in it", () => {
  const t = body(Array.from({ length: 90 }, (_, i) => change(i)), [], "main");
  assert.ok(t.length < 65536, String(t.length)); assert.equal(t.match(/^### change /gm).length, 90); assert.equal(t.match(/Not checked:/g).length, 90);
});
test("a change without a record says so", () => {
  const t = body([{ title: "x", commit: "abc" }], [], "main"); assert.match(t, /no record of the check/); assert.match(t, /Not checked:\*\* not stated/);
});
