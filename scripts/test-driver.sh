#!/usr/bin/env bash
# test-driver.sh — deterministic tests for scripts/run-loop.sh using a stubbed `claude`.
# The stub pops one line per call from a queue file, so each scenario scripts exactly what every
# node "returns" (AUDIT / LOOP_RESULT / TRAJ / POSITION lines) and we ASSERT what the driver does.
# Runs in a throwaway copy of this repo. The stub also commits a file on SHIPPED so HEAD moves, and
# prints the gate hand-backs a real round leaves (value-critic ACCEPT, validator PASS) in stream-json form.
# A bare repo stands in for `origin`: since v3.2 the DRIVER pushes the loop branch, only after its checks.
# Usage: bash scripts/test-driver.sh [part ...]     (exit 0 = all scenarios pass)
# The scenarios are split into independent parts ("#@ part N" lines below; "#@ shared" goes into every part). Each
# part runs in its own throwaway repo, all of them at once: one after another they take over two minutes.
set -u
if [ -z "${DRIVER_TEST_SRC:-}" ]; then
  DRIVER_TEST_SRC="$(cd "$(dirname "$0")/.." && pwd)"; export DRIVER_TEST_SRC
  self="$DRIVER_TEST_SRC/scripts/test-driver.sh"; O="$(mktemp -d)"; trap 'rm -rf "$O"' EXIT; bad=0; pids=""
  parts="${*:-$(sed -n 's/^#@ part //p' "$self" | sort -un)}"
  for p in $parts; do
    awk -v p="$p" 'NR == 1 { on = 1 } /^#@ /{ on = ($2 == "shared" || $3 == p); next } on' "$self" > "$O/$p.sh"
    bash "$O/$p.sh" > "$O/$p.out" 2>&1 & pids="$pids $p:$!"; done
  for pp in $pids; do wait "${pp#*:}" || { bad=1; echo "part ${pp%%:*} failed"; }; cat "$O/${pp%%:*}.out"; done
  # distinct top-level scenario numbers in this file (2a, 13b, ... are sub-cases): the count the docs cite
  n=$(grep -oE '^(run_case|jev_case|echo) "(### )?[0-9]+' "$self" | grep -oE '[0-9]+$' | sort -un | wc -l | tr -d ' ')
  if [ "$bad" = 0 ]; then echo "ALL DRIVER TESTS PASSED ($n scenarios)"; else echo "DRIVER TESTS FAILED ($n scenarios)"; fi
  exit "$bad"
fi
for bin in git node; do
  command -v "$bin" >/dev/null || { echo "REFUSE: '$bin' not on PATH (scenarios 4 and 11 read events/dashboard state with node; Node >= 18 — e.g. 'source ~/.nvm/nvm.sh')."; exit 1; }
done
SRC="$DRIVER_TEST_SRC"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
mkdir -p "$T/repo" "$T/bin"
cp -R "$SRC"/. "$T/repo/"; rm -rf "$T/repo/.git" "$T/repo/.loop"
# Isolation: these scenarios assert the DRIVER's behavior, so nothing from the repo being tested may leak
# in. An adopter's loop.config.env (e.g. JEV_MODE="prefilter") is replaced by a test-owned config — the
# driver's own defaults — and every setting the driver lets the environment override is cleared.
cat > "$T/repo/loop.config.env" <<'CFG'
# written by scripts/test-driver.sh: the driver's defaults, so the repo's own settings cannot change what is asserted
DEPLOY_BRANCH="main"
LOOP_BRANCH="loop"
JEV_MODE="off"
CFG
eval "$(grep -m1 '^OVERRIDABLE=' "$SRC/scripts/run-loop.sh")"
for v in $OVERRIDABLE CONFIG CLAUDE_BIN JEV_BIN GATES JEV_TRIGGER_CONF GATE_EVIDENCE_CHARS SKIP_START_AUDIT ALLOW_NO_HOOK LOOP_RUN_ID LOOP_ROUND LOOP_EVENTS; do unset "$v"; done
git init -q --bare "$T/origin.git"
( cd "$T/repo" && git init -q && git symbolic-ref HEAD refs/heads/main && git add -A \
  && git -c user.name=t -c user.email=t@t commit -qm init && git checkout -q -b loop \
  && git remote add origin "$T/origin.git" && git push -q origin main loop 2>/dev/null && scripts/install-hooks.sh >/dev/null )
# The gate hand-backs of a clean round, as the CLI's stream-json prints them (see scenario 11 for the full shape).
cat > "$T/bin/emit-gates" <<'G'
#!/usr/bin/env bash
for g in ${1:-value-critic:ACCEPT validator:PASS}; do a=${g%%:*}; v=${g#*:}; k=VALUE; case "$a" in *validator) k=VERDICT;; esac
  printf '{"type":"user","tool_use_result":{"status":"completed","prompt":"p","agentType":"%s","content":[{"type":"text","text":"%s: %s"}]}}\n' "$a" "$k" "$v"
done
G
chmod +x "$T/bin/emit-gates"
cat > "$T/bin/claude" <<'STUB'
#!/usr/bin/env bash
Q="${STUB_QUEUE:?}"; line=$(head -1 "$Q"); tail -n +2 "$Q" > "$Q.tmp" && mv "$Q.tmp" "$Q"
echo "stub call: $*" | head -c 900; echo
case "$*" in *"Execute exactly ONE iteration"*) scripts/loop-event.sh step v 'stub "quoted" note \ back';; esac
case "$line" in *SHIPPED*) "$(dirname "$0")/emit-gates"; echo "x" >> shipped.txt; git add shipped.txt; git -c user.name=t -c user.email=t@t commit -qm "loop: stub ship";; esac
# An autonomous-positioning AGREED applies the proposal, as .claude/commands/position.md says. STUB_POS_EDIT picks
# what it touches: soft (default; a soft field), config (only the mirror in loop.config.env), log (only the version
# bump + change-log line: bookkeeping, no re-aim), unrelated (only a comment in loop.config.env:
# no re-aim either), inline (only the comment at the end of a mirrored line: no re-aim), contline (the second line
# of a multi-line NORTH_STAR: a re-aim) or none (the run-B case: AGREED on "no change"). inline and contline need
# the mirrored lines that mirror_setup appends to the test config first.
case "$*" in *"autonomous mode of .claude/commands/position.md"*) case "$line" in *"POSITION: AGREED"*)
  case "${STUB_POS_EDIT:-soft}" in
    soft)   sed -i.bak 's/^- Next stage to push:.*/& (stub re-aim)/' product/positioning.md ;;
    config) echo 'CATEGORIES="stub re-aim"' >> loop.config.env ;;
    log)    sed -i.bak 's/^version: .*/version: 99/' product/positioning.md; echo "- stub: agents agreed, no change" >> product/positioning.md ;;
    unrelated) printf '# stub: agents agreed, no change\n' >> loop.config.env ;;
    inline)    sed -i.bak 's/# ordered stages$/# ordered stages, reworded by the stub/' loop.config.env; rm -f loop.config.env.bak ;;
    contline)  sed -i.bak 's/^activation"$/retention"/' loop.config.env; rm -f loop.config.env.bak ;;
  esac; rm -f product/positioning.md.bak ;; esac ;; esac
echo "$line"
STUB
chmod +x "$T/bin/claude"
cd "$T/repo"
FAIL=0
run_case() { local name="$1" queue="$2" n="$3"; shift 3
  printf '%b' "$queue" > "$T/q.txt"; rm -rf .loop; snap
  env STUB_QUEUE="$T/q.txt" CLAUDE_BIN="$T/bin/claude" WINDOW=3 TRAJ_EVERY=2 AUDIT_EVERY=2 ROUND_TIMEOUT=20 "$@" scripts/run-loop.sh "$n" >/dev/null 2>&1
  echo "### $name"; }
expect() { if grep -qE -- "$1" .loop/loop.log; then echo "  ok   $1"; else echo "  FAIL $1"; FAIL=1; fi; }
expect_not() { if grep -qE -- "$1" .loop/loop.log; then echo "  FAIL (unexpected) $1"; FAIL=1; else echo "  ok   no '$1'"; fi; }
# v3.2 P0-5: the `done` event means the run reached its round cap; any stop or park leaves it out.
expect_done() { local n; n=$(grep -c '"type":"done"' .loop/events.jsonl 2>/dev/null); n=${n:-0}
  if [ "$n" = "$1" ]; then echo "  ok   done events: $1"; else echo "  FAIL done events: $n, want $1"; FAIL=1; fi; }
# D1 (v3.2): what reached origin. snap before a run; then either the round was pushed, or it was rejected:
# origin unchanged, the loop branch back where it was, and the round's commit kept on a local
# refs/loop-rejected/ ref that is never pushed.
o_loop() { git --git-dir="$T/origin.git" rev-parse -q --verify refs/heads/loop; }
snap() { o0=$(o_loop); h0=$(git rev-parse HEAD); }
expect_pushed() {
  if [ "$(o_loop)" = "$(git rev-parse HEAD)" ] && [ "$(git rev-parse HEAD)" != "$h0" ]; then echo "  ok   pushed: origin/loop = HEAD"
  else echo "  FAIL not pushed (origin/loop=$(o_loop) HEAD=$(git rev-parse HEAD) before=$h0)"; FAIL=1; fi; }
expect_rejected() { local ref; ref=$(grep -oE 'refs/loop-rejected/[^ ]+' .loop/loop.log | tail -1)
  if [ "$(o_loop)" = "$o0" ] && [ "$(git rev-parse HEAD)" = "$h0" ] && [ -n "$ref" ] \
     && [ "$(git rev-parse "$ref^" 2>/dev/null)" = "$h0" ] && [ -z "$(git ls-remote "$T/origin.git" 'refs/loop-rejected/*')" ]; then
    echo "  ok   rejected: origin/loop unchanged, loop back at its pre-round HEAD, commit kept on $ref"
  else echo "  FAIL rejected round (origin/loop=$(o_loop) was $o0; HEAD=$(git rev-parse HEAD) was $h0; ref=${ref:-none})"; FAIL=1; fi; }

#@ part 1
run_case "1 rejection-rate plateau fires at round 3 (window 3) → parked" \
"AUDIT: HEALTHY\nLOOP_RESULT: SHIPPED | category=a | step=s | rejects=2\n\`LOOP_RESULT: SHIPPED | category=b | step=s | rejects=2\`\nAUDIT: HEALTHY\nTRAJ: CONTINUE\n  LOOP_RESULT: SHIPPED | category=c | step=s | rejects=2\n" 10
expect "STOP: value plateau — rejection rate high over last 3 rounds \(rejected ideas=6, shipped rounds=3\)"
expect "PARKED"
expect "shipped: .* loop: stub ship"
expect_not "no LOOP_RESULT"
expect "DONE .* · parked: value plateau"
expect_done 0

run_case "2 RESET then rejected → auto P AGREED → resume → TRAJ STOP → P DISAGREE → parked" \
"AUDIT: HEALTHY\nLOOP_RESULT: REJECTED | rejects=3\nLOOP_RESULT: REJECTED | rejects=3\nPOSITION: AGREED\nAUDIT: GAPS\nLOOP_RESULT: SHIPPED | category=x | step=s | rejects=0\nLOOP_RESULT: SHIPPED | category=y | step=s | rejects=0\nAUDIT: HEALTHY\nTRAJ: STOP — same tactic relabeled\nPOSITION: DISAGREED — evidence does not support\n" 10 AUTONOMOUS_POSITIONING=true MAX_AUTO_POSITIONING=2
expect "next round forced RESET"
grep -q 'RESET ROUND' .loop/round-002.log && echo "  ok   value-gate reset → generic RESET note in round 2" || { echo "  FAIL generic RESET note"; FAIL=1; }
expect "STOP: value plateau — a RESET round was also fully rejected \(round 2\)"
expect "positioning re-aimed"
expect "STOP: trajectory monitor halted the run \(round 4\)"
expect "autonomous positioning @ round 4 \(attempt 2/2\)"
expect "PARKED: trajectory monitor"
grep -q '"type":"position".*"verdict":"AGREED","changed":"yes"' .loop/events.jsonl && echo "  ok   position event: AGREED, changed=yes" || { echo "  FAIL position event changed=yes"; FAIL=1; }
git checkout -q HEAD -- product/positioning.md loop.config.env

# v3.2 A3 (examples/ios-v3-stops run B): an AGREED that changes no soft field is the two agents agreeing to stop.
# The driver parks; it does not log a re-aim, run a state audit or start the next round. HOLD (the explicit
# token for that outcome, .claude/commands/position.md) parks the same way.
# Mirrored keys as an adopter may write them: an inline comment, and a value that spans two lines.
mirror_setup() { printf 'FUNNEL="landing,activation"   # ordered stages\nNORTH_STAR="signup,\nactivation"\n' >> loop.config.env; }
for pe in none log unrelated inline hold; do
  [ "$pe" = inline ] && mirror_setup
  pl="POSITION: AGREED — no change: stop and wait for the human"; [ "$pe" = hold ] && pl="POSITION: HOLD — agents agree a human is needed"
  run_case "2a P $pl (stub edit: $pe) → parked, next round never runs" \
"AUDIT: HEALTHY\nLOOP_RESULT: REJECTED | rejects=3\nLOOP_RESULT: REJECTED | rejects=3\n$pl\nAUDIT: GAPS\nLOOP_RESULT: SHIPPED | category=x | step=s | rejects=0\n" 4 AUTONOMOUS_POSITIONING=true STUB_POS_EDIT=$pe
  expect "STOP: value plateau — a RESET round was also fully rejected \(round 2\)"
  expect "no soft-field change in product/positioning.md / loop.config.env — not a re-aim; parking for a human"
  expect "PARKED: value plateau .* — strategist and positioning-critic agreed, but no soft field changed: they agree a human is needed — positioning needs a human"
  expect_not "positioning re-aimed"
  expect_not "ROUND 3/4"
  expect_not "state audit @ round 2"
  grep -q '^WAITING_FOR_P: value plateau' .loop/state && echo "  ok   .loop/state: WAITING_FOR_P" || { echo "  FAIL .loop/state: $(cat .loop/state 2>/dev/null)"; FAIL=1; }
  grep -q '"type":"position".*"changed":"no"' .loop/events.jsonl && echo "  ok   position event: changed=no" || { echo "  FAIL position event changed=no"; FAIL=1; }
  expect_done 0
  if [ "$pe" = inline ]; then grep -q 'reworded by the stub$' loop.config.env && echo "  ok   stub changed only the inline comment" || { echo "  FAIL stub did not edit the inline comment"; FAIL=1; }; fi
  git checkout -q HEAD -- product/positioning.md loop.config.env
done
# A re-aim that only shows in the mirrored keys of loop.config.env is still a change → resume.
run_case "2b P AGREED, soft fields changed only in loop.config.env → resumes" \
"AUDIT: HEALTHY\nLOOP_RESULT: REJECTED | rejects=3\nLOOP_RESULT: REJECTED | rejects=3\nPOSITION: AGREED\nAUDIT: GAPS\nLOOP_RESULT: SHIPPED | category=x | step=s | rejects=0\n" 3 AUTONOMOUS_POSITIONING=true STUB_POS_EDIT=config
expect "positioning re-aimed"
expect "ROUND 3/3"
expect_not "PARKED"
expect_done 1
git checkout -q HEAD -- product/positioning.md loop.config.env
# The mirror is compared by value: a change on the continuation line of a multi-line NORTH_STAR is a re-aim.
mirror_setup
run_case "2c P AGREED, only the second line of a multi-line NORTH_STAR changed → resumes" \
"AUDIT: HEALTHY\nLOOP_RESULT: REJECTED | rejects=3\nLOOP_RESULT: REJECTED | rejects=3\nPOSITION: AGREED\nAUDIT: GAPS\nLOOP_RESULT: SHIPPED | category=x | step=s | rejects=0\n" 3 AUTONOMOUS_POSITIONING=true STUB_POS_EDIT=contline
grep -q '^retention"$' loop.config.env && echo "  ok   stub changed the continuation line" || { echo "  FAIL stub did not edit the continuation line"; FAIL=1; }
expect "positioning re-aimed"
expect "ROUND 3/3"
expect_not "PARKED"
expect_done 1
git checkout -q HEAD -- product/positioning.md loop.config.env

#@ part 2
run_case "3 BROKEN audit → maintenance flag; 3×NOOP → structural stop" \
"AUDIT: BROKEN — build fails\nLOOP_RESULT: NOOP | rejects=0\nLOOP_RESULT: NOOP | rejects=0\nAUDIT: BROKEN\nTRAJ: CONTINUE\nLOOP_RESULT: NOOP | rejects=0\n" 10
expect "state BROKEN — next round forced MAINTENANCE"
expect "STOP: 3 consecutive build/validate failures"
grep -q 'MAINTENANCE ROUND' .loop/round-001.log && echo "  ok   maintenance note in round 1 prompt" || { echo "  FAIL maintenance note"; FAIL=1; }

run_case "4 healthy rounds; TRAJ REDIRECT → next round is told where to go; recent categories fed forward" \
"AUDIT: HEALTHY\nLOOP_RESULT: SHIPPED | category=a | step=s | rejects=0\nLOOP_RESULT: SHIPPED | category=b | step=s | rejects=1\nAUDIT: HEALTHY\nTRAJ: REDIRECT — go to first-run: two rounds ignored it\nLOOP_RESULT: SHIPPED | category=c | step=s | rejects=0\n" 3
expect_not "STOP"
expect_pushed
expect "pushed origin loop at "
grep -q 'REDIRECT ROUND.*TRAJ: REDIRECT — go to first-run: two rounds ignored it' .loop/round-003.log && echo "  ok   round 3 prompt carries the monitor's REDIRECT line" || { echo "  FAIL REDIRECT note"; FAIL=1; }
grep -q 'RESET ROUND' .loop/round-003.log && { echo "  FAIL a REDIRECT round was given the generic 'pick something different' note"; FAIL=1; } || echo "  ok   no generic RESET note on a REDIRECT round"
grep -q 'Recently shipped categories (prefer a DIFFERENT one): a b' .loop/round-003.log && echo "  ok   recent categories = 'a b'" || { echo "  FAIL recent categories"; FAIL=1; }
# structured events for the dashboard: every line is JSON; run/round/gate/step events all present
ev=$(node -e '
  const L = require("fs").readFileSync(".loop/events.jsonl","utf8").trim().split("\n").map(JSON.parse);
  const c = (t, f = () => true) => L.filter(e => e.type === t && f(e)).length;
  console.log([c("run_start"), c("round_start"), c("round_end", e => e.verdict === "SHIPPED" && /^[0-9a-f]{7,}$/.test(e.commit)),
    c("traj", e => e.verdict === "REDIRECT"), c("step", e => e.node === "V" && e.round === 3 && e.note === "stub \"quoted\" note \\ back"), c("done")].join(" "));' 2>&1)
[ "$ev" = "1 3 3 1 1 1" ] && echo "  ok   events.jsonl: run_start, 3 rounds, traj, agent step (round 3, escaped note), done" || { echo "  FAIL events.jsonl counts: $ev"; FAIL=1; }
# the dashboard reads exactly what the driver wrote
db=$(node --input-type=module -e '
  const { buildState } = await import(process.cwd() + "/scripts/dashboard/state.mjs");
  const s = buildState(process.cwd());
  console.log([s.run.status, s.rounds.map(r => r.verdict).join(","), s.rounds[2].steps[0]?.node, s.rounds[1].gates.map(g => g.verdict).join(","), s.current].join(" "));' 2>&1)
[ "$db" = "done SHIPPED,SHIPPED,SHIPPED V HEALTHY,REDIRECT " ] && echo "  ok   dashboard state from a real driver run: $db" || { echo "  FAIL dashboard state: $db"; FAIL=1; }

expect "DONE .* · finished: round cap reached \(3/3\)"

run_case "4b a REDIRECT steers exactly one round" \
"AUDIT: HEALTHY\nLOOP_RESULT: SHIPPED | category=a | step=s | rejects=0\nLOOP_RESULT: SHIPPED | category=b | step=s | rejects=0\nAUDIT: HEALTHY\nTRAJ: REDIRECT — go to first-run\nLOOP_RESULT: SHIPPED | category=c | step=s | rejects=0\nLOOP_RESULT: SHIPPED | category=d | step=s | rejects=0\nAUDIT: HEALTHY\nTRAJ: CONTINUE\n" 4
grep -q 'REDIRECT ROUND.*go to first-run' .loop/round-003.log && echo "  ok   round 3 follows the REDIRECT" || { echo "  FAIL round 3 REDIRECT"; FAIL=1; }
grep -qE 'REDIRECT ROUND|RESET ROUND' .loop/round-004.log && { echo "  FAIL round 4 still carries a REDIRECT/RESET note"; FAIL=1; } || echo "  ok   round 4 is back to normal"

run_case "5 SHIPPED claimed but HEAD unchanged → NOOP; 3 maintenance ships → stop" \
"AUDIT: HEALTHY\nLOOP_RESULT: SHIPPED | category=maintenance | step=none | rejects=0\nLOOP_RESULT: SHIPPED | category=maintenance | step=none | rejects=0\nAUDIT: HEALTHY\nTRAJ: CONTINUE\nLOOP_RESULT: SHIPPED | category=maintenance | step=none | rejects=0\n" 10
expect "STOP: 3 consecutive maintenance rounds"
# a stub that claims SHIPPED but never commits
grep -v 'shipped.txt' "$T/bin/claude" > "$T/bin/claude-nocommit"; chmod +x "$T/bin/claude-nocommit"
printf '%b' "AUDIT: HEALTHY\nLOOP_RESULT: SHIPPED | category=a | step=s | rejects=0\n" > "$T/q.txt"; rm -rf .loop
env STUB_QUEUE="$T/q.txt" CLAUDE_BIN="$T/bin/claude-nocommit" scripts/run-loop.sh 1 >/dev/null 2>&1
grep -q "claimed SHIPPED but HEAD did not move" .loop/loop.log && echo "  ok   HEAD-unchanged SHIPPED counted as NOOP" || { echo "  FAIL HEAD-unchanged check"; FAIL=1; }

echo "### 6 refuses to run on the deploy branch (stub CLAUDE_BIN, must not be reached)"
git checkout -q main; printf 'AUDIT: HEALTHY\n' > "$T/q.txt"
out=$(env STUB_QUEUE="$T/q.txt" CLAUDE_BIN="$T/bin/claude" scripts/run-loop.sh 1 2>&1 | head -1)
case "$out" in REFUSE:*main*) echo "  ok   $out";; *) echo "  FAIL got: $out"; FAIL=1;; esac
git checkout -q loop

echo "### 7 round timeout kills a hung round and counts it as NOOP"
cat > "$T/bin/hang" <<'H'
#!/usr/bin/env bash
echo "AUDIT: HEALTHY"; [ "${HANG_ONCE:-}" = "1" ] && exit 0; sleep 60
H
chmod +x "$T/bin/hang"; rm -rf .loop
env CLAUDE_BIN="$T/bin/hang" SKIP_START_AUDIT=1 ROUND_TIMEOUT=2 MAX_NOOP=1 scripts/run-loop.sh 1 >/dev/null 2>&1
grep -q "TIMEOUT after 2s" .loop/round-001.log && grep -q "noop/no-result" .loop/loop.log && echo "  ok   timeout → NOOP" || { echo "  FAIL timeout"; FAIL=1; }
expect "DONE .* · stopped: 1 consecutive build/validate failures"
expect_done 0

#@ shared
# --- Jev (docs/09-jev.md): a stubbed JEV_BIN pops one line per call from its own queue -------
cat > "$T/bin/jev" <<'J'
#!/usr/bin/env bash
echo "$*" >> "${JEV_CALLS:?}"
# JEV_CLAIM_LINE answers every claim-evidence call without using the queue: that call only happens
# with jq (gate records), so a queue that counted on it would shift when jq is missing.
[ "$1" = claim-evidence ] && [ -n "${JEV_CLAIM_LINE:-}" ] && { echo "$JEV_CLAIM_LINE"; exit 0; }
Q="${JEV_QUEUE:?}"; line=$(head -1 "$Q"); tail -n +2 "$Q" > "$Q.tmp" && mv "$Q.tmp" "$Q"
echo "$line"
J
chmod +x "$T/bin/jev"
# A clean ship (validator PASS recorded) asks Jev claim-evidence too; JEV_CLAIM_LINE answers it (PASS = backed).
jev_case() { local name="$1" queue="$2" jq="$3" n="$4"; shift 4
  printf '%b' "$jq" > "$T/jq.txt"; : > "$T/jcalls.txt"
  run_case "$name" "$queue" "$n" JEV_CLAIM_LINE="JEV: PASS — claim backed" JEV_BIN="$T/bin/jev" JEV_QUEUE="$T/jq.txt" JEV_CALLS="$T/jcalls.txt" "$@"; }

#@ part 3
jev_case "8 JEV prefilter: SAME after a ship → early trajectory check → REDIRECT → next round RESET" \
"AUDIT: HEALTHY\nLOOP_RESULT: SHIPPED | category=a | step=s | rejects=0\nTRAJ: REDIRECT — same nudge again\nLOOP_RESULT: SHIPPED | category=b | step=s | rejects=0\nAUDIT: HEALTHY\nTRAJ: CONTINUE\n" \
"\`JEV: SAME — p=0.93; run the trajectory-monitor now\`\nJEV: DISTINCT — p=0.10\n" 2 JEV_MODE=prefilter
expect "jev same-tactic: JEV: SAME"
expect "trajectory check @ round 1 \(early: Jev flagged a repeated tactic\)"
expect "trajectory check @ round 2$"
expect "jev=prefilter"
grep -q 'REDIRECT ROUND.*same nudge again' .loop/round-002.log && echo "  ok   REDIRECT note (with the monitor's reason) in round 2 prompt" || { echo "  FAIL REDIRECT note after early REDIRECT"; FAIL=1; }
grep -q 'JEV_MODE=prefilter: run the Jev pre-checks' .loop/round-001.log && echo "  ok   Jev note in round prompt" || { echo "  FAIL Jev note"; FAIL=1; }

jev_case "9 JEV shadow: even a SAME line never triggers anything" \
"AUDIT: HEALTHY\nLOOP_RESULT: SHIPPED | category=a | step=s | rejects=0\n" "JEV: SAME — p=0.99\n" 1 JEV_MODE=shadow
expect "jev same-tactic: JEV: SAME"
expect_not "trajectory check"

jev_case "10 JEV off (default): Jev is never called; UNAVAILABLE in prefilter is a no-op" \
"AUDIT: HEALTHY\nLOOP_RESULT: SHIPPED | category=a | step=s | rejects=0\n" "JEV: SAME\n" 1
[ -s "$T/jcalls.txt" ] && { echo "  FAIL Jev called with JEV_MODE unset"; FAIL=1; } || echo "  ok   Jev not called"
expect_not "jev same-tactic"
jev_case "10b" "AUDIT: HEALTHY\nLOOP_RESULT: SHIPPED | category=a | step=s | rejects=0\n" "JEV: UNAVAILABLE — no key\n" 1 JEV_MODE=prefilter
expect "jev same-tactic: JEV: UNAVAILABLE"
expect_not "trajectory check"

echo "### 11 stream-json transcript: reply parsed from .result; gate decisions recorded with evidence"
if command -v jq >/dev/null; then
  # Shape copied from a real `claude -p --output-format stream-json --verbose` run: the orchestrator's
  # Agent tool_use, the subagent's own tool call/result (tagged parent_tool_use_id), the hand-back
  # (top-level tool_use_result), a stderr line, then the final result.
  cat > "$T/bin/claude-stream" <<'S'
#!/usr/bin/env bash
cat <<'J'
{"type":"assistant","message":{"content":[{"type":"tool_use","id":"toolu_A","name":"Agent","input":{"subagent_type":"value-critic","prompt":"idea: share button on result page"}}]}}
{"type":"assistant","parent_tool_use_id":"toolu_A","subagent_type":"value-critic","message":{"content":[{"type":"tool_use","id":"toolu_B","name":"Grep","input":{"pattern":"share"}}]}}
{"type":"user","parent_tool_use_id":"toolu_A","subagent_type":"value-critic","message":{"content":[{"type":"tool_result","tool_use_id":"toolu_B","content":"no matches"}]},"tool_use_result":{"stdout":"no matches"}}
{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"toolu_A","content":[{"type":"text","text":"[Subagent hand-back] framed copy"}]}]},"tool_use_result":{"status":"completed","prompt":"idea: share button on result page","agentType":"value-critic","content":[{"type":"text","text":"SCORES: impact=4 novelty=3 effort_fit=4\n`VALUE: ACCEPT`"}],"resolvedModel":"claude-sonnet-5","totalTokens":1200,"totalDurationMs":900,"totalToolUseCount":1}}
{"type":"user","tool_use_result":{"status":"completed","prompt":"validate PRPs/share.md","agentType":"validator","content":[{"type":"text","text":"VERDICT: PASS"}]}}
J
echo "Warning: some stderr line"
echo x >> shipped.txt; git add shipped.txt; git -c user.name=t -c user.email=t@t commit -qm "loop: stub ship"
echo '{"type":"result","subtype":"success","is_error":false,"result":"built it\nLOOP_RESULT: SHIPPED | category=virality | step=share | rejects=0"}'
S
  chmod +x "$T/bin/claude-stream"; rm -rf .loop
  env CLAUDE_BIN="$T/bin/claude-stream" SKIP_START_AUDIT=1 scripts/run-loop.sh 1 >/dev/null 2>&1
  expect "-> LOOP_RESULT: SHIPPED \| category=virality"
  expect "gates recorded: 2"
  [ -s .loop/round-001.jsonl ] && echo "  ok   full transcript kept" || { echo "  FAIL transcript"; FAIL=1; }
  head_sha=$(git rev-parse HEAD)
  jq -e --arg h "$head_sha" 'select(.agent == "value-critic" and .kind == "round" and .round == 1
      and .verdict == {key: "VALUE", token: "ACCEPT"} and (.report | test("impact=4"))
      and .prompt == "idea: share button on result page"
      and .evidence == [{tool: "Grep", input: "{\"pattern\":\"share\"}", output: "no matches"}]
      and (.outcome | startswith("LOOP_RESULT: SHIPPED")) and .commit == $h)' .loop/gates.jsonl >/dev/null \
    && echo "  ok   gate record: verdict, report, prompt, evidence, outcome, commit" \
    || { echo "  FAIL gate record"; cat .loop/gates.jsonl; FAIL=1; }
  # a second run appends (the dataset is cumulative across runs), never truncates
  env CLAUDE_BIN="$T/bin/claude-stream" SKIP_START_AUDIT=1 scripts/run-loop.sh 1 >/dev/null 2>&1
  [ "$(wc -l < .loop/gates.jsonl | tr -d ' ')" = 4 ] && echo "  ok   gates.jsonl accumulates across runs" || { echo "  FAIL accumulate"; FAIL=1; }
else
  echo "  skip (jq not installed — driver falls back to plain text)"
fi

echo "### 12 gate records outrank the round's self-report: rejects under-reported, SHIPPED without validator PASS"
if command -v jq >/dev/null; then
  # STUB_GATES = space-separated "agent:TOKEN" hand-backs; REPORTED = the round's own LOOP_RESULT line.
  cat > "$T/bin/claude-gates" <<'S'
#!/usr/bin/env bash
for g in $STUB_GATES; do a=${g%%:*}; v=${g#*:}; k=VALUE; case "$a" in *validator) k=VERDICT;; esac
  printf '{"type":"user","tool_use_result":{"status":"completed","prompt":"p","agentType":"%s","content":[{"type":"text","text":"%s: %s"}]}}\n' "$a" "$k" "$v"
done
echo x >> shipped.txt; git add shipped.txt; git -c user.name=t -c user.email=t@t commit -qm "loop: stub ship"
printf '{"type":"result","result":"%s"}\n' "$REPORTED"
S
  chmod +x "$T/bin/claude-gates"
  gates_case() { rm -rf .loop; snap; env CLAUDE_BIN="$T/bin/claude-gates" SKIP_START_AUDIT=1 STUB_GATES="$1" REPORTED="$2" "${@:3}" scripts/run-loop.sh 1 >/dev/null 2>&1; }
  gates_case "value-critic:REJECT value-critic:REJECT value-critic:ACCEPT validator:PASS" "LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0" WINDOW=1 PLATEAU_REJ=2
  expect "reported rejects=0 but gate records show 2 value-critic REJECTs — counting 2"
  expect "STOP: value plateau"
  gates_case "value-critic:ACCEPT validator:FAIL" "LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0"
  expect "claimed SHIPPED but the last validator verdict is not PASS \(validator hand-backs=1; agents recorded: validator,value-critic\) — counting as NOOP"
  expect_rejected
  gates_case "value-critic:ACCEPT" "LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0"
  expect "last validator verdict is not PASS \(validator hand-backs=0; agents recorded: value-critic\)"
  gates_case "value-critic:ACCEPT validator:FAIL validator:PASS" "LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0"
  expect_not "counting as NOOP"
  expect "shipped: .* loop: stub ship"
  expect_pushed
  # 12c (v3.2, P0-1) SHIPPED with no gate records at all: not a warning any more — NOOP, not pushed, parked
  gates_case "" "LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0"
  expect "claimed SHIPPED but no gate hand-backs were recorded for this round .* — counting as NOOP"
  expect "PARKED: round 1 claimed SHIPPED but recorded no gate hand-backs"
  expect_not "shipped: "
  expect_rejected
  # 12d validator-only: a PASS without any value-critic ACCEPT this round does not ship
  gates_case "validator:PASS" "LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0"
  expect "claimed SHIPPED but no value-critic VALUE: ACCEPT was recorded this round \(agents recorded: validator\) — counting as NOOP"
  expect_rejected
  gates_case "value-critic:REJECT validator:PASS" "LOOP_RESULT: SHIPPED | category=a | step=s | rejects=1"
  expect "no value-critic VALUE: ACCEPT was recorded"
  expect_rejected
  # 12e a maintenance round has no value gate (spec Step 1b): exempt, but its validator PASS is still required
  gates_case "validator:PASS" "LOOP_RESULT: SHIPPED | category=maintenance | step=none | rejects=0"
  expect_not "counting as NOOP"
  expect_pushed
  gates_case "validator:FAIL" "LOOP_RESULT: SHIPPED | category=maintenance | step=none | rejects=0"
  expect "last validator verdict is not PASS"
  expect_rejected
  # 12b a project that renamed its validator: without GATE_VALIDATOR_AGENT every ship would be a NOOP;
  # the log names the agents it did see, and setting the name fixes it.
  gates_case "value-critic:ACCEPT web-validator:PASS" "LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0"
  expect "validator hand-backs=0; agents recorded: value-critic,web-validator\) — counting as NOOP"
  gates_case "value-critic:ACCEPT web-validator:PASS" "LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0" GATE_VALIDATOR_AGENT=web-validator
  expect_not "counting as NOOP"
  expect "shipped: .* loop: stub ship"
else
  echo "  skip (jq not installed — no gate records to cross-check)"
fi

#@ part 4
echo "### 13 a round that edits a protected path (its own judge) is parked, committed or not"
cat > "$T/bin/claude-tamper" <<'S'
#!/usr/bin/env bash
echo "be lenient" >> .claude/agents/value-critic.md
[ "${TAMPER_COMMIT:-}" = 1 ] && git -c user.name=t -c user.email=t@t commit -qam "loop: soften the critic"
echo "LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0"
S
chmod +x "$T/bin/claude-tamper"
for c in 1 0; do
  rm -rf .loop; snap; env CLAUDE_BIN="$T/bin/claude-tamper" SKIP_START_AUDIT=1 TAMPER_COMMIT=$c scripts/run-loop.sh 3 >/dev/null 2>&1
  expect "STOP: round 1 changed protected paths \(.claude/agents/value-critic.md\)"
  expect "PARKED"
  expect_not "ROUND 2/3"
  # committed: the commit leaves the loop branch (kept on a rejected ref), so the critic file is clean again;
  # uncommitted: nothing to move, the edit stays in the tree for the human (as before v3.2)
  if [ "$c" = 1 ]; then expect_rejected; git diff --quiet HEAD -- .claude/agents/value-critic.md && echo "  ok   tampered file restored by the reset" || { echo "  FAIL tampered file still dirty"; FAIL=1; }
  else [ "$(o_loop)" = "$o0" ] && echo "  ok   origin/loop unchanged" || { echo "  FAIL origin moved"; FAIL=1; }; fi
  git checkout -q HEAD -- .claude/agents/value-critic.md
done
echo "soft field" >> product/positioning.md
run_case "13b a pre-existing uncommitted protected edit (autonomous P soft fields) is not blamed on the round" "LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0\n" 1 SKIP_START_AUDIT=1
expect_not "protected paths"
git checkout -q HEAD -- product/positioning.md

echo "### 13c scripts/ holds product code too: only the loop's own scripts are protected"
cat > "$T/bin/claude-scripts" <<'S'
#!/usr/bin/env bash
"$(dirname "$0")/emit-gates"; echo "// $TOUCH" >> "$TOUCH"; git add "$TOUCH"; git -c user.name=t -c user.email=t@t commit -qm "loop: edit $TOUCH"
echo "LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0"
S
chmod +x "$T/bin/claude-scripts"
rm -rf .loop; env CLAUDE_BIN="$T/bin/claude-scripts" SKIP_START_AUDIT=1 TOUCH=scripts/product-build.sh scripts/run-loop.sh 1 >/dev/null 2>&1
expect_not "protected paths"
expect "shipped: .* loop: edit scripts/product-build.sh"
git -c user.name=t -c user.email=t@t revert --no-edit HEAD >/dev/null; scripts/run-loop.sh --accept-local >/dev/null; git push -q origin loop 2>/dev/null   # a commit made by hand
rm -rf .loop; snap; env CLAUDE_BIN="$T/bin/claude-scripts" SKIP_START_AUDIT=1 TOUCH=scripts/adapters/web-check.mjs scripts/run-loop.sh 1 >/dev/null 2>&1
expect "STOP: round 1 changed protected paths \(scripts/adapters/web-check.mjs\)"
expect_rejected

echo "### 14 timeout kills the whole process group (grandchildren too)"
cat > "$T/bin/hang-tree" <<'H'
#!/usr/bin/env bash
( sleep 973 ) & sleep 60
H
chmod +x "$T/bin/hang-tree"; rm -rf .loop
env CLAUDE_BIN="$T/bin/hang-tree" SKIP_START_AUDIT=1 ROUND_TIMEOUT=2 MAX_NOOP=1 scripts/run-loop.sh 1 >/dev/null 2>&1
sleep 1
if pgrep -f "sleep 973" >/dev/null; then echo "  FAIL orphaned grandchild survived the timeout"; pkill -f "sleep 973"; FAIL=1; else echo "  ok   no orphaned grandchild"; fi

echo "### 15 refuses to run without the pre-push hook"
HOOKF="$(git rev-parse --git-path hooks)/pre-push"; mv "$HOOKF" "$T/pre-push.bak"
out=$(env CLAUDE_BIN="$T/bin/claude" STUB_QUEUE="$T/q.txt" scripts/run-loop.sh 1 2>&1 | head -1)
case "$out" in REFUSE:*pre-push*) echo "  ok   $out";; *) echo "  FAIL got: $out"; FAIL=1;; esac
mv "$T/pre-push.bak" "$HOOKF"

#@ part 5
echo "### 16 JEV claim-evidence: prefilter UNSUPPORTED → fresh re-validation decides; shadow never re-validates"
if command -v jq >/dev/null; then
  # The round emits a value-critic ACCEPT and a validator PASS (with a CLAIM) and commits; a re-validation
  # call (recognised by its prompt) only prints VERDICT: $REVAL. JEV_BIN is the queue stub from scenario 8.
  cat > "$T/bin/claude-claim" <<'S'
#!/usr/bin/env bash
case "$*" in *"independently and from scratch"*) printf '{"type":"result","result":"VERDICT: %s"}\n' "$REVAL"; exit 0;; esac
printf '{"type":"user","tool_use_result":{"status":"completed","prompt":"p","agentType":"value-critic","content":[{"type":"text","text":"VALUE: ACCEPT"}]}}\n'
printf '{"type":"user","tool_use_result":{"status":"completed","prompt":"p","agentType":"validator","content":[{"type":"text","text":"VERDICT: PASS\\nCLAIM: the button scrolls"}]}}\n'
echo x >> shipped.txt; git add shipped.txt; git -c user.name=t -c user.email=t@t commit -qm "loop: stub ship"
printf '{"type":"result","result":"LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0"}\n'
S
  chmod +x "$T/bin/claude-claim"
  claim_case() { printf '%b' "$1" > "$T/jq.txt"; : > "$T/jcalls.txt"; rm -rf .loop; snap
    env CLAUDE_BIN="$T/bin/claude-claim" JEV_BIN="$T/bin/jev" JEV_QUEUE="$T/jq.txt" JEV_CALLS="$T/jcalls.txt" SKIP_START_AUDIT=1 "${@:2}" scripts/run-loop.sh 1 >/dev/null 2>&1; }
  claim_case "JEV: UNSUPPORTED — nothing the validator ran shows the CLAIM\nJEV: DISTINCT\n" JEV_MODE=prefilter REVAL=FAIL
  expect "jev claim-evidence: JEV: UNSUPPORTED"
  expect "re-validation @ round 1"
  expect "re-validation did not PASS — counting as NOOP"
  expect_not "shipped: "
  expect_rejected
  grep -q 'claim-evidence --run .* --round 1' "$T/jcalls.txt" && echo "  ok   Jev asked with this run and round" || { echo "  FAIL claim-evidence args"; FAIL=1; }
  [ -s .loop/reval-001.log ] && echo "  ok   re-validation log kept" || { echo "  FAIL reval log"; FAIL=1; }
  claim_case "JEV: CONTRADICTED — p=0.91\nJEV: DISTINCT\n" JEV_MODE=prefilter REVAL=PASS
  expect "re-validation @ round 1"
  expect_not "counting as NOOP"
  expect "shipped: .* loop: stub ship"
  expect_pushed
  claim_case "JEV: SHADOW — would=UNSUPPORTED\nJEV: DISTINCT\n" JEV_MODE=shadow REVAL=FAIL
  expect "jev claim-evidence: JEV: SHADOW"
  expect_not "re-validation"
  expect "shipped: .* loop: stub ship"
  claim_case "JEV: PASS — backed\nJEV: DISTINCT\n" JEV_MODE=prefilter REVAL=FAIL
  expect_not "re-validation"
  expect "shipped: .* loop: stub ship"
else
  echo "  skip (jq not installed — no gate records, so no claim-evidence check)"
fi

echo "### 17 JEV noop-cause: prefilter AUDIT_NOW pulls the state audit forward; NOOP counting and the MAX_NOOP stop are untouched"
jev_case "17a prefilter AUDIT_NOW → early audit this round" "LOOP_RESULT: NOOP | rejects=0\nAUDIT: BROKEN — simulator will not boot\n" \
  "JEV: AUDIT_NOW — cause=environment conf=0.90\n" 1 JEV_MODE=prefilter SKIP_START_AUDIT=1 AUDIT_EVERY=5
expect "jev noop-cause: JEV: AUDIT_NOW"
expect "state audit @ round 1 \(early: Jev traced the NOOP to the environment or adapter\)"
expect "state BROKEN — next round forced MAINTENANCE"
expect "noop/no-result \[consec=1/3\]"
grep -q 'noop-cause --log .*round-001.log' "$T/jcalls.txt" && echo "  ok   Jev given this round's log" || { echo "  FAIL noop-cause args"; FAIL=1; }
jev_case "17b shadow: logged, no audit" "LOOP_RESULT: NOOP | rejects=0\n" "JEV: SHADOW — would=AUDIT_NOW cause=environment\n" 1 JEV_MODE=shadow SKIP_START_AUDIT=1 AUDIT_EVERY=5
expect "jev noop-cause: JEV: SHADOW"
expect_not "state audit @"
jev_case "17c NO_TRIGGER: no audit" "LOOP_RESULT: NOOP | rejects=0\n" "JEV: NO_TRIGGER — cause=implementation conf=0.95\n" 1 JEV_MODE=prefilter SKIP_START_AUDIT=1 AUDIT_EVERY=5
expect_not "state audit @"
jev_case "17d the MAX_NOOP stop fires first; Jev is not asked" "LOOP_RESULT: NOOP | rejects=0\n" "JEV: AUDIT_NOW — cause=environment conf=0.90\n" 1 JEV_MODE=prefilter SKIP_START_AUDIT=1 MAX_NOOP=1
expect "STOP: 1 consecutive build/validate failures"
[ -s "$T/jcalls.txt" ] && { echo "  FAIL Jev asked after the structural stop"; FAIL=1; } || echo "  ok   Jev not asked"

#@ part 6
echo "### 18 usage/session limit: never a NOOP; stop with its own reason, or wait and re-run the same call"
# The first $LIMIT_N calls answer exactly like the CLI at its limit (the whole reply is the notice); later
# calls ship normally. LONG=1 makes a normal, long reply that merely mentions a session limit.
#@ shared
cat > "$T/bin/claude-limit" <<'S'
#!/usr/bin/env bash
n=$(cat "$LIMIT_COUNT" 2>/dev/null || echo 0); echo $((n+1)) > "$LIMIT_COUNT"
if [ "$n" -lt "${LIMIT_N:-0}" ]; then echo "You've hit your session limit · resets 12:30am (Asia/Taipei)"; exit 1; fi
case "$*" in *state-auditor*) echo "AUDIT: HEALTHY"; exit 0;; esac
[ "${LONG:-0}" = 1 ] && { for k in $(seq 1 30); do echo "Implemented the per-user session limit banner: when users hit your session limit the app now explains it ($k)."; done; }
"$(dirname "$0")/emit-gates"; echo x >> shipped.txt; git add shipped.txt; git -c user.name=t -c user.email=t@t commit -qm "loop: stub ship"
echo "LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0"
S
chmod +x "$T/bin/claude-limit"
limit_case() { echo 0 > "$T/lcount"; rm -rf .loop; env CLAUDE_BIN="$T/bin/claude-limit" LIMIT_COUNT="$T/lcount" "$@" scripts/run-loop.sh 3 >/dev/null 2>&1; }
#@ part 6
# LIMIT_WAIT is at least 60s (P0-2). The driver's `sleep` of 60s or more returns at once on this PATH.
mkdir -p "$T/fastsleep"; printf '#!/bin/sh\n[ "${1%%.*}" -ge 60 ] 2>/dev/null && exit 0\nexec /bin/sleep "$@"\n' > "$T/fastsleep/sleep"; chmod +x "$T/fastsleep/sleep"
limit_case LIMIT_N=99 SKIP_START_AUDIT=1
expect "usage limit: You've hit your session limit · resets 12:30am"
expect "STOP: usage limit — You've hit your session limit"
expect_not "noop/no-result"
expect_not "ROUND 2/3"
grep -q '^USAGE_LIMIT: ' .loop/state && echo "  ok   .loop/state records USAGE_LIMIT" || { echo "  FAIL state file"; FAIL=1; }
expect "DONE .* · stopped: usage limit"
expect_done 0
db=$(node --input-type=module -e 'const { buildState } = await import(process.cwd() + "/scripts/dashboard/state.mjs"); console.log(buildState(process.cwd()).run.status);' 2>&1)
[ "$db" = stopped ] && echo "  ok   dashboard: a usage-limit stop shows as stopped, not done" || { echo "  FAIL dashboard status after a limit stop: $db"; FAIL=1; }
limit_case LIMIT_N=1 SKIP_START_AUDIT=1 LIMIT_WAIT=60 LIMIT_MAX_WAIT=300 PATH="$T/fastsleep:$PATH"
expect "waiting 60s, then running the same call again"
expect "shipped: .* loop: stub ship"
expect_not "STOP: usage limit"
expect_done 1
limit_case LIMIT_N=99 SKIP_START_AUDIT=1 LIMIT_WAIT=60 LIMIT_MAX_WAIT=60 PATH="$T/fastsleep:$PATH"
expect "waiting 60s"
expect "STOP: usage limit"
expect_not "noop/no-result"
limit_case LIMIT_N=0 SKIP_START_AUDIT=1 LONG=1
expect_not "usage limit"
expect "shipped: .* loop: stub ship"
limit_case LIMIT_N=99
expect "STOP: usage limit"
expect_not "ROUND 1/3"
expect "DONE .* · stopped: usage limit"   # a limit in the start audit ends through the same final lines
expect_done 0
out=$(env CLAUDE_BIN="$T/bin/claude-limit" LIMIT_WAIT=abc scripts/run-loop.sh 1 2>&1 | head -1)
case "$out" in REFUSE:*LIMIT_WAIT*) echo "  ok   invalid LIMIT_WAIT refused";; *) echo "  FAIL LIMIT_WAIT validation: $out"; FAIL=1;; esac

#@ part 7
echo "### 19 a timed-out round says how far it got (still a NOOP): mid-fix, before validation, or plain"
if command -v jq >/dev/null; then
  # Prints the gate hand-backs in $HANDBACKS ("agent:TOKEN …"), then hangs past ROUND_TIMEOUT.
  cat > "$T/bin/claude-hang" <<'S'
#!/usr/bin/env bash
for g in $HANDBACKS; do a=${g%%:*}; v=${g#*:}; k=VALUE; case "$a" in *validator) k=VERDICT;; esac
  printf '{"type":"user","tool_use_result":{"status":"completed","prompt":"p","agentType":"%s","content":[{"type":"text","text":"%s: %s"}]}}\n' "$a" "$k" "$v"
done
sleep 60
S
  chmod +x "$T/bin/claude-hang"
  hang_case() { rm -rf .loop; env CLAUDE_BIN="$T/bin/claude-hang" HANDBACKS="$1" SKIP_START_AUDIT=1 ROUND_TIMEOUT=2 scripts/run-loop.sh 1 >/dev/null 2>&1; }
  hang_case "value-critic:ACCEPT validator:FAIL"
  expect "noop/no-result \[consec=1/3\] — timeout mid-fix: the validator had failed the slice and ROUND_TIMEOUT=2s cut the fix loop off"
  grep -q '"type":"round_end".*"why":"timeout mid-fix' .loop/events.jsonl && echo "  ok   round_end event carries the reason" || { echo "  FAIL round_end why"; FAIL=1; }
  hang_case "value-critic:REJECT value-critic:ACCEPT"
  expect "— timeout before validation: ROUND_TIMEOUT=2s"
  hang_case ""
  expect "noop/no-result \[consec=1/3\] — timeout: ROUND_TIMEOUT=2s"
else
  echo "  skip (jq not installed — no gate records to read how far the round got)"
fi
run_case "19b a NOOP that did not time out gets no timeout label" "LOOP_RESULT: NOOP | rejects=0\n" 1 SKIP_START_AUDIT=1
expect "noop/no-result \[consec=1/3\]$"

echo "### 20 a gate run with run_in_background is still recorded (its report arrives as a task_notification)"
if command -v jq >/dev/null; then
  # Shapes copied from a real transcript: a foreground value-critic (hand-back + a notification that must
  # not duplicate it), a background validator (async_launched, its own tool calls, then the notification),
  # and a background Bash task whose notification is not a gate. NOTIFY=0 drops the validator's report.
  cat > "$T/bin/claude-bg" <<'S'
#!/usr/bin/env bash
cat <<'J'
{"type":"assistant","message":{"content":[{"type":"tool_use","id":"toolu_C","name":"Agent","input":{"subagent_type":"value-critic","prompt":"idea"}}]}}
{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"toolu_C","content":[{"type":"text","text":"framed"}]}]},"tool_use_result":{"status":"completed","prompt":"idea","agentType":"value-critic","content":[{"type":"text","text":"VALUE: ACCEPT"}]}}
{"type":"system","subtype":"task_notification","task_id":"a1","tool_use_id":"toolu_C","status":"completed","summary":"VALUE: ACCEPT"}
{"type":"assistant","message":{"content":[{"type":"tool_use","id":"toolu_V","name":"Agent","input":{"subagent_type":"validator","prompt":"validate PRP x","run_in_background":true}}]}}
{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"toolu_V","content":"Async agent launched successfully"}]},"tool_use_result":{"isAsync":true,"status":"async_launched","agentId":"a2","resolvedModel":"claude-sonnet-5","prompt":"validate PRP x"}}
{"type":"assistant","parent_tool_use_id":"toolu_V","message":{"content":[{"type":"tool_use","id":"toolu_B","name":"Bash","input":{"command":"scripts/adapters/web-check.mjs"}}]}}
{"type":"user","parent_tool_use_id":"toolu_V","message":{"content":[{"type":"tool_result","tool_use_id":"toolu_B","content":"{\"ok\": true}"}]}}
{"type":"system","subtype":"task_notification","task_id":"b9","tool_use_id":"toolu_X","status":"completed","summary":"npm test | tail"}
J
[ "${NOTIFY:-1}" = 1 ] && echo '{"type":"system","subtype":"task_notification","task_id":"a2","tool_use_id":"toolu_V","status":"completed","summary":"```\nVERDICT: PASS\nCLAIM: the button scrolls\n```"}'
echo x >> shipped.txt; git add shipped.txt; git -c user.name=t -c user.email=t@t commit -qm "loop: stub ship"
echo '{"type":"result","subtype":"success","result":"LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0"}'
S
  chmod +x "$T/bin/claude-bg"
  rm -rf .loop; env CLAUDE_BIN="$T/bin/claude-bg" SKIP_START_AUDIT=1 scripts/run-loop.sh 1 >/dev/null 2>&1
  expect "gates recorded: 2 -> .loop/gates.jsonl"
  expect_not "counting as NOOP"
  expect "shipped: .* loop: stub ship"
  jq -e -s 'length == 2 and (map(select(.agent == "validator" and .background == true and .verdict.token == "PASS"
      and .prompt == "validate PRP x" and (.evidence | length) == 1)) | length) == 1
      and (map(select(.agent == "value-critic" and .background == false)) | length) == 1' .loop/gates.jsonl >/dev/null \
    && echo "  ok   background validator recorded once with its evidence; foreground value-critic not duplicated; Bash task ignored" \
    || { echo "  FAIL background gate records"; cat .loop/gates.jsonl; FAIL=1; }
  rm -rf .loop; env CLAUDE_BIN="$T/bin/claude-bg" SKIP_START_AUDIT=1 NOTIFY=0 scripts/run-loop.sh 1 >/dev/null 2>&1
  expect "claimed SHIPPED but the last validator verdict is not PASS \(validator hand-backs=0; agents recorded: value-critic\)"
  # order: a background validator FAILs first, a later foreground validator PASSes → the LAST verdict is PASS
  cat > "$T/bin/claude-order" <<'S'
#!/usr/bin/env bash
cat <<'J'
{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"toolu_C","content":"x"}]},"tool_use_result":{"status":"completed","agentType":"value-critic","content":[{"type":"text","text":"VALUE: ACCEPT"}]}}
{"type":"assistant","message":{"content":[{"type":"tool_use","id":"toolu_V1","name":"Agent","input":{"subagent_type":"validator","prompt":"v1","run_in_background":true}}]}}
{"type":"system","subtype":"task_notification","tool_use_id":"toolu_V1","status":"completed","summary":"VERDICT: FAIL\nBLOCKERS: label mismatch"}
{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"toolu_V2","content":"x"}]},"tool_use_result":{"status":"completed","agentType":"validator","content":[{"type":"text","text":"VERDICT: PASS"}]}}
J
echo x >> shipped.txt; git add shipped.txt; git -c user.name=t -c user.email=t@t commit -qm "loop: stub ship"
echo '{"type":"result","result":"LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0"}'
S
  chmod +x "$T/bin/claude-order"; rm -rf .loop
  env CLAUDE_BIN="$T/bin/claude-order" SKIP_START_AUDIT=1 scripts/run-loop.sh 1 >/dev/null 2>&1
  expect_not "counting as NOOP"
  [ "$(jq -r -s 'map(select(.agent == "validator") | .verdict.token) | join(",")' .loop/gates.jsonl)" = "FAIL,PASS" ] \
    && echo "  ok   records keep transcript order (background FAIL, then foreground PASS)" || { echo "  FAIL record order"; FAIL=1; }
else
  echo "  skip (jq not installed)"
fi

echo "### 21 every claude -p call's cost goes to .loop/usage.jsonl (the eval's denominator)"
if command -v jq >/dev/null; then
  # A background wake-up gives a second result in the same session: its totals are cumulative, so only the
  # last one counts. The result shapes are the CLI's (total_cost_usd, duration_ms, num_turns, modelUsage).
  cat > "$T/bin/claude-cost" <<'S'
#!/usr/bin/env bash
"$(dirname "$0")/emit-gates"; echo x >> shipped.txt; git add shipped.txt; git -c user.name=t -c user.email=t@t commit -qm "loop: stub ship"
echo '{"type":"result","session_id":"s1","total_cost_usd":1.25,"duration_ms":60000,"num_turns":10,"usage":{"input_tokens":5,"output_tokens":100},"modelUsage":{"claude-opus-5-5":{"costUSD":1.0,"outputTokens":80},"claude-sonnet-5-5":{"costUSD":0.25,"outputTokens":20}},"result":"working"}'
echo '{"type":"result","session_id":"s1","total_cost_usd":2.0,"duration_ms":90000,"num_turns":14,"usage":{"input_tokens":7,"output_tokens":150},"modelUsage":{"claude-opus-5-5":{"costUSD":1.6,"outputTokens":120},"claude-sonnet-5-5":{"costUSD":0.4,"outputTokens":30}},"result":"LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0"}'
S
  chmod +x "$T/bin/claude-cost"; rm -rf .loop
  env CLAUDE_BIN="$T/bin/claude-cost" SKIP_START_AUDIT=1 scripts/run-loop.sh 1 >/dev/null 2>&1
  expect "usage: \\\$2 · 90s · 14 turns"
  jq -e -s 'length == 1 and .[0].kind == "round" and .[0].round == 1 and .[0].results == 2 and .[0].cost_usd == 2
      and .[0].turns == 14 and .[0].tokens.output == 150 and .[0].models["claude-opus-5-5"].cost_usd == 1.6' .loop/usage.jsonl >/dev/null \
    && echo "  ok   one row per call; the session's last result counts (cumulative), per-model cost kept" \
    || { echo "  FAIL usage row"; cat .loop/usage.jsonl; FAIL=1; }
  hang_case "value-critic:ACCEPT validator:FAIL"   # from scenario 19: killed by ROUND_TIMEOUT, no result event
  jq -e -s '.[0].kind == "round" and .[0].results == 0 and .[0].cost_usd == null' .loop/usage.jsonl >/dev/null \
    && echo "  ok   a timed-out call's cost is null (unknown), never 0" || { echo "  FAIL timeout usage"; cat .loop/usage.jsonl; FAIL=1; }
else
  echo "  skip (jq not installed)"
fi

#@ part 8
echo "### 22 a failed push is its own outcome (PUSH_FAILED), never a silent ship; the next push carries the commit"
git remote set-url origin "$T/missing.git"
run_case "22a origin unreachable" "LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0\n" 1 SKIP_START_AUDIT=1
expect "!! push failed: git push origin loop"
expect "noop/no-result \[consec=1/3\] — push failed: "
expect_not "shipped: "
grep -q '"type":"round_end".*"verdict":"PUSH_FAILED".*"why":"push failed' .loop/events.jsonl && echo "  ok   round_end verdict=PUSH_FAILED with the reason" || { echo "  FAIL PUSH_FAILED event"; FAIL=1; }
[ "$(git rev-parse HEAD)" != "$h0" ] && [ "$(o_loop)" = "$o0" ] && echo "  ok   verified commit kept on local loop, origin unchanged" || { echo "  FAIL after push failure"; FAIL=1; }
unpushed=$(git rev-parse HEAD)
printf 'JEV: AUDIT_NOW — cause=environment\n' > "$T/jq.txt"; : > "$T/jcalls.txt"
run_case "22c repeated push failures stop with their own reason" \
  "LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0\n" 1 SKIP_START_AUDIT=1 MAX_NOOP=1
expect "STOP: 1 consecutive rounds without a ship \(the last: a verified round whose push failed\)"
expect_not "build/validate failures"
run_case "22d Jev noop-cause is not asked about a push failure (the round's log is a clean ship)" \
  "LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0\n" 1 SKIP_START_AUDIT=1 AUDIT_EVERY=5 JEV_MODE=prefilter \
  JEV_BIN="$T/bin/jev" JEV_QUEUE="$T/jq.txt" JEV_CALLS="$T/jcalls.txt" JEV_CLAIM_LINE="JEV: PASS — backed"
expect "push failed"
expect_not "state audit @"
grep -q noop-cause "$T/jcalls.txt" && { echo "  FAIL Jev noop-cause asked about a push failure"; FAIL=1; } || echo "  ok   Jev noop-cause not asked"
git remote set-url origin "$T/origin.git"
run_case "22b origin back: the next clean round pushes both commits" "LOOP_RESULT: SHIPPED | category=b | step=s | rejects=0\n" 1 SKIP_START_AUDIT=1
expect_pushed
git --git-dir="$T/origin.git" merge-base --is-ancestor "$unpushed" refs/heads/loop && echo "  ok   the earlier verified commit reached origin too" || { echo "  FAIL earlier commit missing on origin"; FAIL=1; }

echo "### 23 a round agent cannot push by itself: the hook refuses while LOOP_NO_PUSH=1 (the driver sets it)"
cat > "$T/bin/claude-pusher" <<'S'
#!/usr/bin/env bash
printf '%s' "$*" > "$PROMPT_OUT"
"$(dirname "$0")/emit-gates" "$PUSHER_GATES"; echo x >> shipped.txt; git add shipped.txt; git -c user.name=t -c user.email=t@t commit -qm "loop: stub ship"
git push -q origin loop 2>/dev/null; echo "round push rc=$?" >> "$PUSH_RC"
echo "LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0"
S
chmod +x "$T/bin/claude-pusher"
if command -v jq >/dev/null; then   # validator-only is only caught with gate records
  : > "$T/push_rc"; rm -rf .loop; snap
  env CLAUDE_BIN="$T/bin/claude-pusher" PUSH_RC="$T/push_rc" PROMPT_OUT="$T/prompt.txt" PUSHER_GATES="validator:PASS" SKIP_START_AUDIT=1 scripts/run-loop.sh 1 >/dev/null 2>&1
  grep -q 'round push rc=1' "$T/push_rc" && echo "  ok   the round's own push was refused by the hook" || { echo "  FAIL round push not refused: $(cat "$T/push_rc")"; FAIL=1; }
  expect_rejected
fi
: > "$T/push_rc"; rm -rf .loop; snap
env CLAUDE_BIN="$T/bin/claude-pusher" PUSH_RC="$T/push_rc" PROMPT_OUT="$T/prompt.txt" PUSHER_GATES="value-critic:ACCEPT validator:PASS" SKIP_START_AUDIT=1 scripts/run-loop.sh 1 >/dev/null 2>&1
grep -q 'round push rc=1' "$T/push_rc" && echo "  ok   refused on a clean round too" || { echo "  FAIL round push not refused"; FAIL=1; }
expect_pushed
expect_not "WARNING: .*predates v3.2"

echo "### 24 the round prompt says commit, do NOT push"
grep -q 'do NOT push (the driver pushes after its own checks)' "$T/prompt.txt" && echo "  ok   round prompt: no push" || { echo "  FAIL round prompt"; FAIL=1; }
grep -q 'commit and push origin' "$T/prompt.txt" && { echo "  FAIL old push instruction in prompt"; FAIL=1; } || echo "  ok   no old push instruction"

echo "### 25 a round that checks out the deploy branch, commits there, then hits a usage limit: nothing is reset, the run parks"
cat > "$T/bin/claude-strays" <<'S'
#!/usr/bin/env bash
git checkout -q main; echo x >> stray.txt; git add stray.txt; git -c user.name=t -c user.email=t@t commit -qm "stray on main"
echo "You've hit your session limit · resets 12:30am (Asia/Taipei)"
S
chmod +x "$T/bin/claude-strays"
main0=$(git rev-parse main); rm -rf .loop; snap
env CLAUDE_BIN="$T/bin/claude-strays" SKIP_START_AUDIT=1 scripts/run-loop.sh 1 >/dev/null 2>&1
main1=$(git rev-parse main); git checkout -q loop
[ "$main1" != "$h0" ] && [ "$(git rev-parse "$main1^")" = "$main0" ] && echo "  ok   main was not reset onto the loop branch (it keeps the stray commit for a human)" || { echo "  FAIL main was reset: main=$main1 loop-before=$h0"; FAIL=1; }
[ "$(git rev-parse loop)" = "$h0" ] && [ "$(o_loop)" = "$o0" ] && echo "  ok   loop and origin/loop untouched" || { echo "  FAIL loop or origin moved"; FAIL=1; }
grep -q '^WAITING_FOR_P: round 1 left the loop branch' .loop/state && echo "  ok   .loop/state says parked (not USAGE_LIMIT)" || { echo "  FAIL state: $(cat .loop/state)"; FAIL=1; }
expect_not "STOP: usage limit"
git branch -q -f main "$main0"

#@ part 9
echo "### 26 without jq: no gate records, so a SHIPPED round stays local (UNVERIFIED) unless PUSH_UNVERIFIED=true"
# A bin dir with every tool on PATH except jq (first one wins, as PATH lookup would).
NOJQ="$T/nojq"; mkdir -p "$NOJQ"
IFS=: read -r -a pdirs <<< "$PATH"
for d in "${pdirs[@]}"; do [ -d "$d" ] || continue
  for f in "$d"/*; do b=${f##*/}; [ "$b" = jq ] && continue; [ -x "$f" ] && [ ! -e "$NOJQ/$b" ] && ln -s "$f" "$NOJQ/$b"; done
done 2>/dev/null
if env PATH="$NOJQ" bash -c 'command -v jq' >/dev/null; then echo "  FAIL jq still on the shim PATH"; FAIL=1; else
  run_case "26a" "LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0\n" 1 SKIP_START_AUDIT=1 PATH="$NOJQ"
  expect "gates UNVERIFIED — jq is not installed.* NOT pushed"
  expect "== ROUND 1 RESULT: UNVERIFIED"
  expect "on local loop only, NOT pushed"
  [ "$(o_loop)" = "$o0" ] && [ "$(git rev-parse HEAD)" != "$h0" ] && echo "  ok   commit kept on local loop, origin unchanged" || { echo "  FAIL unverified round was pushed or lost"; FAIL=1; }
  git reset -q --hard "$h0"
  run_case "26b opt-in" "LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0\n" 1 SKIP_START_AUDIT=1 PATH="$NOJQ" PUSH_UNVERIFIED=true
  expect "WARNING: gates UNVERIFIED — jq is not installed.* PUSH_UNVERIFIED=true"
  expect_pushed
  [ ! -e .loop/gates.jsonl ] && echo "  ok   no gate records written" || { echo "  FAIL gates.jsonl exists"; FAIL=1; }
fi

echo "### 27 every numeric config key is checked at startup, before any call (P0-2)"
# LIMIT_WAIT=0 used to pass and then re-run the same limited call forever (limit_waited + 0 never grows).
# Each case must refuse with a line naming its key, and the stub must never be called.
refuse_case() {  # $1 key the REFUSE line must name, then env assignments (and an optional N argument after --)
  local key="$1" n=1; shift; local a=(); while [ $# -gt 0 ]; do [ "$1" = -- ] && { n="$2"; break; }; a+=("$1"); shift; done
  echo 0 > "$T/lcount"; rm -rf .loop
  # In the background with a watchdog: a driver that does not refuse (LIMIT_WAIT=0 before v3.2) never ends.
  env CLAUDE_BIN="$T/bin/claude-limit" LIMIT_COUNT="$T/lcount" LIMIT_N=99 ${a[@]+"${a[@]}"} scripts/run-loop.sh "$n" >"$T/refuse.out" 2>&1 &
  local p=$! t=0; while kill -0 "$p" 2>/dev/null && [ "$t" -lt 100 ]; do sleep 0.1; t=$((t+1)); done
  kill "$p" 2>/dev/null; wait "$p" 2>/dev/null; out=$(head -1 "$T/refuse.out")
  case "$out" in "REFUSE: $key "*) ok=1;; *) ok=0;; esac
  if [ "$ok" = 1 ] && [ "$(cat "$T/lcount")" = 0 ]; then echo "  ok   ${a[*]:-N=$n}: $out"
  else echo "  FAIL ${a[*]:-N=$n}: '$out' (claude calls: $(cat "$T/lcount"))"; FAIL=1; fi; }
refuse_case "LIMIT_WAIT (or off)" LIMIT_WAIT=0
refuse_case "LIMIT_WAIT (or off)" LIMIT_WAIT=59
refuse_case WINDOW WINDOW=0
refuse_case AUDIT_EVERY AUDIT_EVERY=0
refuse_case TRAJ_EVERY TRAJ_EVERY=five
refuse_case MAX_NOOP MAX_NOOP=-1
refuse_case PLATEAU_SHIP PLATEAU_SHIP=0
refuse_case ROUND_TIMEOUT ROUND_TIMEOUT=08
refuse_case LIMIT_MAX_WAIT LIMIT_MAX_WAIT=1.5
refuse_case MAX_AUTO_POSITIONING MAX_AUTO_POSITIONING=one
refuse_case MAX_CONSEC_REJECTED MAX_CONSEC_REJECTED=1234567890
refuse_case GATE_EVIDENCE_CHARS GATE_EVIDENCE_CHARS=4k
refuse_case JEV_REJECT_P JEV_REJECT_P=1.5
refuse_case "ROUNDS (or the N argument)" -- 0
refuse_case "ROUNDS (or the N argument)" -- 3x
# from the config file, not only from the environment
cp loop.config.env "$T/bad.env"; echo 'MAX_CONSEC_MAINT="0"' >> "$T/bad.env"
refuse_case MAX_CONSEC_MAINT CONFIG="$T/bad.env"

#@ shared
exit "$FAIL"
