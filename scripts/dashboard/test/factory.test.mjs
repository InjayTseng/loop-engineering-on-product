// The rules of /factory on their own: which state wins, and what is never left out. The real thing: scripts/test-factory.sh
import test from "node:test";
import assert from "node:assert/strict";
import { approved, askFirst, byDirectory, confirmCode, cleanEnv, costLine, evidenceGaps, costPerRound, parseDoctor, pickState, positioningFacts, report } from "../factory.mjs";

const base = { loop: "loop", live: "main", driver: { running: false, stale: false, orphan: "" }, fixes: [], unreviewed: [], head: "a".repeat(40), ran: false, status: "idle",
  turn: null, stopReason: "", next: null, directionChanged: false, inflight: false, waiting: [], turnedDown: 0, rounds: 0, runCost: null, due: 0, now: "", planned: 3,
  product: "p", model: "sonnet", positioning: {}, perRound: null };
const st = (o) => pickState({ ...base, ...o });
const fix = [{ wrong: "w", todo: "t" }], waiting = [{ commit: "abc1234", title: "x" }];

test("each state", () => {
  assert.equal(st({}), "ready");
  assert.equal(st({ fixes: fix }), "setup");
  assert.equal(st({ ran: true, status: "running", driver: { running: true } }), "running");
  assert.equal(st({ ran: true, status: "done", waiting }), "results");
  assert.equal(st({ ran: true, status: "parked", turn: { kind: "positioning" } }), "needs-you");
  assert.equal(st({ ran: true, status: "stopped" }), "interrupted");
});
test("what wins when several are true", () => {
  assert.equal(st({ driver: { orphan: "12" }, turn: { kind: "positioning" }, waiting }), "interrupted");
  assert.equal(st({ turn: { kind: "positioning" }, waiting, fixes: fix }), "needs-you");
  assert.equal(st({ ran: true, status: "stopped", stopReason: "usage limit: resets 3am" }), "ready");
  assert.equal(st({ ran: true, status: "stopped", stopReason: "3 consecutive build/validate failures (structural)" }), "needs-you");
});
test("an answered question is not asked again; an unanswered one is", () => {
  assert.equal(st({ turn: { kind: "commits" }, unreviewed: ["a b"] }), "needs-you");
  assert.equal(st({ turn: { kind: "commits" } }), "ready");
  assert.equal(st({ turn: { kind: "positioning" }, directionChanged: true, waiting }), "results");
  assert.equal(st({ turn: { kind: "protected" }, directionChanged: true }), "needs-you");
});
test("the card always states cost, access and every unreviewed commit; no start line while something is missing", () => {
  const t = report({ ...base, unreviewed: ["abc me: mine"] }, "ready");
  assert.match(t, /Cost +not measured here yet/); assert.match(t, /Access +runs any command/); assert.match(t, /- abc me: mine/);
  assert.match(t, /START: .* start 3 --confirm [0-9a-f]{12} --accept a{12}$/m);
  assert.doesNotMatch(report({ ...base, fixes: fix }, "setup"), /START:/);
});
test("cost: measured per round with every call counted, and gaps are said", () => {
  const u = [{ kind: "audit", cost_usd: 1 }, { kind: "round", cost_usd: 2 }, { kind: "round", cost_usd: 3 }, { kind: "round", cost_usd: null }].map((x) => JSON.stringify(x)).join("\n");
  assert.deepEqual(costPerRound(u), { usd: 3, rounds: 2, missing: 1 });
  assert.match(costLine(costPerRound(u), 3), /\$9\.00 for 3 rounds.*2 measured here; 1 calls had no figure/);
  assert.equal(costPerRound(""), null);
});
test("doctor's findings keep their actions; unreviewed commits are not a setup gap", () => {
  const out = "  ok    x\n  FIX   first\n  FIX   2 commit(s) on 'loop' that neither the driver nor you have marked as checked\n  FIX   third\n\n3 actions needed:\n  1. do a\n  2. review\n  3. do c\n";
  assert.deepEqual(parseDoctor(out), [{ wrong: "first", todo: "do a" }, { wrong: "third", todo: "do c" }]);
});
test("placeholders in the positioning are not facts", () => {
  const { user, nonGoals, trust, northStar, next } = positioningFacts("- Target user: <who>\n- **Non-goals**: teams\n- Next stage to push: start\n");
  assert.deepEqual({ user, nonGoals, trust, northStar, next }, { user: "", nonGoals: "teams", trust: "", northStar: "", next: "start" });
});
test("a run leaves the calling session behind and keeps the sign-in", () => {
  assert.deepEqual(Object.keys(cleanEnv({ CLAUDECODE: "1", CLAUDE_CODE_SESSION_ID: "x", CLAUDE_CODE_MESSAGING_TOKEN: "t", CLAUDE_CODE_OAUTH_TOKEN: "k", CLAUDE_CODE_USE_BEDROCK: "1", ANTHROPIC_API_KEY: "k", PATH: "p" })),
    ["CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CODE_USE_BEDROCK", "ANTHROPIC_API_KEY", "PATH"]);
});
test("when to ask people first", () => {
  const p = (e, u, r) => positioningFacts(`- Evidence for user and problem: ${e}\n- Real users today: ${u}\n- Own rules that say not yet: ${r}\n`), n = (...a) => askFirst(p(...a)).length;
  assert.equal(n("guess (founder)", "none", "none"), 1); assert.equal(n("guess", "some, 340 a week", "none"), 0); assert.equal(n("data, GA4", "none", "none"), 0);
  assert.equal(n("data", "some", "docs/a.md: wait"), 1); assert.equal(n("guess", "none", "docs/a.md: wait"), 2); assert.equal(askFirst(positioningFacts("- Target user: x")).length, 0);
});
test("a draft is a draft, whatever date is left in the file", () => {
  assert.ok(approved("approved_by: human  # x\napproved_on: 2026-01-01")); assert.ok(approved("approved_by: agents\napproved_on: 2026-01-01")); assert.ok(approved("approved_on: 2026-01-01"));
  for (const by of ["draft", "Draft", '"draft"', "draft # was human"]) assert.ok(!approved(`approved_by: ${by}\napproved_on: 2026-01-01`), by);
});
test("the code of a card changes with each thing the card promises, and with nothing else", () => {
  const card = { rounds: 3, model: "sonnet", head: "a", direction: "x" }, code = confirmCode(card);
  assert.equal(confirmCode({ ...card, rounds: "3", spare: 1 }), code);
  for (const other of [{ rounds: 50 }, { model: "opus" }, { head: "b" }, { direction: "y" }]) assert.notEqual(confirmCode({ ...card, ...other }), code);
  const line = (o) => report({ ...base, direction: "x", ...o }, "ready").match(/--confirm (\w+)/)[1];
  assert.equal(line({}), confirmCode({ rounds: 3, model: "sonnet", head: base.head, direction: "x" })); assert.notEqual(line({ asked: 5 }), line({}));
});
test("protected files: every name is listed, however many", () => {
  assert.deepEqual(byDirectory([".github/a.yml", "b"]), [".github/a.yml", "b"]);
  const many = Array.from({ length: 30 }, (_, i) => `d/${i}.md`); assert.deepEqual(byDirectory([...many, "top"]), [`d/: ${many.map((f) => f.slice(2)).join(", ")}`, "top"]);
});
test("evidence in other words is asked for again; a file from before these lines is left alone", () => {
  assert.equal(evidenceGaps("- Evidence for user and problem: we are sure\n- Real users today: none\n- Own rules that say not yet: none\n").length, 1);
  assert.deepEqual(evidenceGaps("- Target user: x\n"), []);
});
