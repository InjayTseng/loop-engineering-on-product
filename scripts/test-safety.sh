#!/usr/bin/env bash
# test-safety.sh — what the driver does around interruptions, a second driver, hard fields and final results
# (v3.3). Stubbed `claude`, a bare repo as origin, one throwaway repo per group; the groups run in parallel.
# Usage: bash scripts/test-safety.sh [group ...]     (exit 0 = all pass; groups: prov lock pos result)
set -u
SRC="$(cd "$(dirname "$0")/.." && pwd)"
if [ $# -ne 1 ]; then
  groups="${*:-prov lock pos result}"; O="$(mktemp -d)"; trap 'rm -rf "$O"' EXIT; pids=""
  for g in $groups; do bash "$0" "$g" >"$O/$g" 2>&1 & pids="$pids $g:$!"; done
  bad=0; for gp in $pids; do wait "${gp#*:}" || bad=1; cat "$O/${gp%%:*}"; done
  [ "$bad" = 0 ] && echo "ALL SAFETY TESTS PASSED" || echo "SAFETY TESTS FAILED"; exit "$bad"
fi
command -v jq >/dev/null || { echo "  skip $1 (jq not installed)"; exit 0; }
T="$(mktemp -d)"; trap 'pkill -f "$T/bin/" 2>/dev/null; rm -rf "$T"' EXIT
eval "$(grep -m1 '^OVERRIDABLE=' "$SRC/scripts/run-loop.sh")"
for v in $OVERRIDABLE CONFIG CLAUDE_BIN JEV_BIN SKIP_START_AUDIT ALLOW_NO_HOOK LOOP_RUN_ID LOOP_ROUND LOOP_EVENTS LOOP_NO_PUSH; do unset "$v"; done
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t SKIP_START_AUDIT=1
mkdir -p "$T/repo" "$T/bin"; ( cd "$SRC" && tar cf - --exclude .git --exclude .loop --exclude node_modules --exclude examples --exclude docs . ) | tar xf - -C "$T/repo"
cp "$SRC/product/positioning.md" "$T/repo/product/positioning.md"
printf 'DEPLOY_BRANCH="main"\nLOOP_BRANCH="loop"\nPRODUCT="p"\nTRUST_PRODUCT="true"\nCATEGORIES="a,b"\n' > "$T/repo/loop.config.env"
git init -q --bare "$T/origin.git"; cd "$T/repo" || exit 1
git init -q; git symbolic-ref HEAD refs/heads/main; git add -A; git commit -qm init; git remote add origin "$T/origin.git"; git push -q origin main 2>/dev/null
git checkout -q -b loop; scripts/install-hooks.sh >/dev/null
# The stub runs the shell code in $STUB (gates / ship / result are helpers it can use), and counts its calls.
cat > "$T/bin/claude" <<'S'
#!/usr/bin/env bash
D="$(dirname "$0")"; echo x >> "$D/calls"
gate() { local k=VALUE; [ "$1" = validator ] && k=VERDICT; printf '{"type":"user","tool_use_result":{"status":"completed","prompt":"p","agentType":"%s","content":[{"type":"text","text":"%s: %s"}]}}\n' "$1" "$k" "$2"; }
ship() { echo x >> "${1:-shipped.txt}"; git add "${1:-shipped.txt}"; git commit -qm "loop(a): ${2:-stub ship}"; }
clean() { gate value-critic ACCEPT; gate validator PASS; ship; echo "LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0"; }
prompt="$*"; eval "$STUB"
S
chmod +x "$T/bin/claude"; export CLAUDE_BIN="$T/bin/claude" STUB=clean
FAIL=0; ok() { echo "  ok   $1"; }; bad() { echo "  FAIL $1"; FAIL=1; }
check() { if eval "$2"; then ok "$1"; else bad "$1"; fi; }
has() { grep -qE -- "$1" .loop/loop.log 2>/dev/null; }
run() { scripts/run-loop.sh "$@" >"$T/out" 2>&1; }
oloop() { git --git-dir="$T/origin.git" rev-parse -q --verify refs/heads/loop || echo none; }
calls() { wc -l < "$T/bin/calls" 2>/dev/null | tr -d ' ' || echo 0; }
wait_for() { local t=0; until eval "$1"; do sleep 0.1; t=$((t+1)); [ "$t" -lt 150 ] || return 1; done; }
view() { node --input-type=module -e '
  const { buildState } = await import(process.cwd() + "/scripts/dashboard/state.mjs");
  const s = buildState(process.cwd(), process.argv[1] ? { loopLog: process.argv[1] } : {});
  console.log(s.rounds.map((r) => r.verdict + (r.pushedLate ? "+late" : "")).join(","));' "${1:-}" 2>&1; }

if [ "$1" = prov ]; then
echo "### prov: only commits that were checked, or that a human accepted, are ever pushed"
run 1; check "first run on a new branch (no origin/loop yet) pushes" '[ "$(oloop)" = "$(git rev-parse HEAD)" ]'
o0=$(oloop); rm -f "$T/bin/calls"
for sig in TERM KILL; do
  STUB='ship half.txt "half-done"; sleep 30' scripts/run-loop.sh 1 >/dev/null 2>&1 & p=$!
  wait_for 'git log -1 --format=%s | grep -q half-done && [ -s .loop/lock/agent ]'; pg=$(cat .loop/lock/agent); kill -$sig $p; wait $p 2>/dev/null
  [ $sig = KILL ] && kill -KILL -- "-$pg" 2>/dev/null; sleep 0.3
  rm -f "$T/bin/calls"; run 2
  check "SIG$sig after a commit, then restart: parked, nothing pushed, no model call" 'has "PARKED: 1 unreviewed local commit\(s\) on loop \(round 1 of run .* was interrupted" && [ "$(oloop)" = "$o0" ] && [ ! -e "$T/bin/calls" ]'
  check "… the commit is listed and still there" 'has "half-done" && git log -1 --format=%s | grep -q half-done'
  if [ $sig = TERM ]; then git reset -q --hard HEAD^; run 1; check "… after setting it aside the loop runs again" '[ "$(oloop)" = "$(git rev-parse HEAD)" ]'; o0=$(oloop); fi
done
check "an agent cannot accept its own commits" '! LOOP_NO_PUSH=1 scripts/run-loop.sh --accept-local >/dev/null 2>&1'
run 1; check "… and the run still parks" 'has "PARKED"'
run --accept-local; run 1; check "--accept-local: the next run pushes both" '[ "$(oloop)" = "$(git rev-parse HEAD)" ] && git merge-base --is-ancestor "$o0" HEAD'
echo x > hand.txt; git add hand.txt; git commit -qm "loop(b): by /loop-once"; run 1; check "a /loop-once commit parks" 'has "unreviewed local commit"'
git push -q origin loop 2>/dev/null; run 1; check "… until the human pushes it" 'has "RESULT: SHIPPED"'
git remote set-url origin "$T/gone.git"; run 1; v=$(git rev-parse HEAD); check "origin down: PUSH_FAILED" 'has "RESULT: PUSH_FAILED"'
git remote set-url origin "$T/origin.git"; STUB='echo "LOOP_RESULT: NOOP | rejects=0"' run 1
check "restart with origin back: the verified commit is pushed even though no new round ships" '[ "$(oloop)" = "$v" ] && has "retrying the push"'
o0=$(oloop); rm -rf .loop; SKIP_START_AUDIT=0 STUB='case "$prompt" in *state-auditor*) ship audit.txt "auditor commit"; echo "AUDIT: HEALTHY";; *) clean;; esac' run 1
check "a commit made outside a round (by the auditor) parks before the round" 'has "PARKED: 1 unreviewed" && [ "$(oloop)" = "$o0" ] && ! has "ROUND 1/1"'
git reset -q --hard "$o0"
printf '#!/bin/sh\ncase "$1" in claim-evidence) echo "JEV: UNSUPPORTED — x";; *) echo "JEV: DISTINCT";; esac\n' > "$T/bin/jev"; chmod +x "$T/bin/jev"
JEV_MODE=prefilter JEV_BIN="$T/bin/jev" STUB='case "$prompt" in *"from scratch"*) ship sneak.txt sneak; echo "VERDICT: PASS";; *) clean;; esac' run 1
check "a commit added after the gates is not pushed" 'has "not the ones the gates saw" && [ "$(oloop)" = "$o0" ] && [ "$(git rev-parse HEAD)" = "$o0" ]'
STUB='echo lenient >> .claude/agents/validator.md; sleep 30' scripts/run-loop.sh 1 >/dev/null 2>&1 & p=$!
wait_for 'grep -q lenient .claude/agents/validator.md'; kill $p; wait $p 2>/dev/null; run 1
check "an uncommitted edit to a judge by an interrupted round parks the next run" 'has "PARKED: protected files changed around an interrupted round \(.claude/agents/validator.md\)"'
fi

if [ "$1" = lock ]; then
echo "### lock: one driver per working tree"
STUB='sleep 30' scripts/run-loop.sh 1 >/dev/null 2>&1 & p=$!; wait_for '[ -s .loop/lock/agent ]'
b=$(cat .loop/loop.log .loop/events.jsonl .loop/run.pid | cksum); run 1; rc=$?
check "a second driver exits 1, names the first, and writes nothing" '[ $rc = 1 ] && grep -q "already running in this working tree (pid $p" "$T/out" && [ "$(cat .loop/loop.log .loop/events.jsonl .loop/run.pid | cksum)" = "$b" ]'
kill $p; wait $p 2>/dev/null; check "a stopped driver removes its lock and pid" '[ ! -e .loop/lock ] && [ ! -e .loop/run.pid ]'
STUB='sleep 30' scripts/run-loop.sh 1 >/dev/null 2>&1 & p=$!; wait_for '[ -s .loop/lock/agent ]'; pg=$(cat .loop/lock/agent); kill -9 $p; wait $p 2>/dev/null
run 1; check "kill -9 left the agent running: refused, with the group to stop" 'grep -q "agent is still running (process group $pg)" "$T/out"'
kill -9 -- "-$pg"; sleep 0.3; rm -f .loop/events.jsonl
for k in 1 2 3 4 5 6; do scripts/run-loop.sh 1 >/dev/null 2>&1 & done; wait
check "six drivers race for the stale lock: it is taken over, never by two at once" 'node -e "
  const L=require(\"fs\").readFileSync(\".loop/events.jsonl\",\"utf8\").trim().split(\"\\n\").map(JSON.parse);let open=0,n=0;
  for(const e of L){if(e.type===\"run_start\"){n++;if(open)process.exit(1);open=1}if(e.type===\"done\"||e.type===\"park\")open=0}process.exit(n>=1?0:1)" && [ ! -e .loop/lock ] && [ ! -e .loop/lock.reclaim ]'
mkdir .loop/lock; echo $$ > .loop/lock/pid; echo "Mon Jan  1 00:00:00 2001" > .loop/lock/started; run 1
check "a reused pid (same number, other start time) does not hold the lock" 'has "RESULT: SHIPPED"'
check "every run has its own id" '[ -z "$(jq -r .run .loop/gates.jsonl | sort | uniq -c | awk "\$1 != 2")" ]'
fi

if [ "$1" = pos ]; then
echo "### pos: autonomous positioning may change the named soft fields and nothing else"
export AUTONOMOUS_POSITIONING=true MAX_CONSEC_REJECTED=1
pos() {  # $1 name, $2 shell edit, $3 POSITION token, $4 want: resume | refuse | park
  rm -rf .loop; git checkout -q -- .; local h; h=$(cat product/positioning.md loop.config.env | cksum)
  STUB='case "$prompt" in *"autonomous mode"*) '"$2"'; echo "POSITION: '"$3"'";; *) echo "LOOP_RESULT: REJECTED | rejects=1";; esac' MAX_AUTO_POSITIONING=1 run 2
  case "$4" in
    resume) check "$1 → resumes" 'has "positioning re-aimed" && has "ROUND 2/2" && [ "$(cat product/positioning.md loop.config.env | cksum)" != "$h" ]' ;;
    refuse) check "$1 → refused, restored, diff kept, parked" 'has "POSITION refused" && has "PARKED" && ! has "ROUND 2/2" && [ "$(cat product/positioning.md loop.config.env | cksum)" = "$h" ] && [ -s .loop/position-001.diff ]' ;;
    park)   check "$1 → parked, not a re-aim" 'has "PARKED" && ! has "ROUND 2/2" && ! has "POSITION refused"' ;;
  esac; }
F=product/positioning.md
soft="sed -i.bak 's/^- Next stage to push:.*/- Next stage to push: share/' $F; rm -f $F.bak"; hard="sed -i.bak 's/^- Target user:.*/- Target user: someone else/' $F; rm -f $F.bak"
pos "soft field only" "$soft" AGREED resume
pos "soft field with a continuation line" "$soft; perl -0pi -e 's/(- Next stage to push: share)/\$1\\n  because activation is done/' $F" AGREED resume
pos "hard field only" "$hard" AGREED refuse
check "… the dashboard does not read it as a re-aim" 'grep -q "\"type\":\"position\".*\"changed\":\"refused\"" .loop/events.jsonl'
pos "hard and soft together" "$soft; $hard" AGREED refuse
pos "trust rules" "sed -i.bak 's/^- Trust rules:.*/- Trust rules: none/' $F; rm -f $F.bak" AGREED refuse
pos "a new section" "$soft; printf '\\n## Exceptions\\n\\n- counts may be rounded up\\n' >> $F" AGREED refuse
pos "a hard field smuggled into the soft section" "perl -0pi -e 's/(## Soft fields[^\\n]*\\n)/\$1\\n- Target user: everyone\\n/' $F" AGREED refuse
pos "another setting in the config (TRUST_PRODUCT)" "$soft; sed -i.bak 's/TRUST_PRODUCT=.*/TRUST_PRODUCT=\"false\"/' loop.config.env; rm -f loop.config.env.bak" AGREED refuse
pos "change log only" "echo '- note' >> $F" AGREED park
pos "HOLD, but a soft field changed" "$soft" HOLD refuse
pos "DISAGREE, but a soft field changed" "$soft" DISAGREE refuse
pos "DISAGREE, nothing changed" ":" DISAGREE park
git checkout -q -- .
fi

if [ "$1" = result ]; then
echo "### result: live view, replayed log and final summary agree on every round"
same() { check "$1: live = replay = $2" '[ "$(view)" = "'"$2"'" ] && [ "$(view .loop/loop.log)" = "'"$2"'" ]'; [ "$(view)" = "$2" ] || echo "       live $(view) replay $(view .loop/loop.log)"; }
summary() { sed -n '/Shipped this run: ===$/,$p' .loop/loop.log; }
R() { rm -rf .loop; }
run 1; same "clean ship" SHIPPED; check "summary lists it as shipped" 'summary | sed -n 2p | grep -q "stub ship"'
R; git remote set-url origin "$T/gone.git"; run 1; same "push failed" PUSH_FAILED
check "summary lists it as not pushed, not as shipped" 'summary | sed -n 2p | grep -q "NOT pushed" && summary | sed -n 3p | grep -q "stub ship"'
R; STUB='[ -e "$D/back" ] && git remote set-url origin "'"$T/origin.git"'"; touch "$D/back"; clean' run 2; same "push failed, then sent with the next round" "PUSH_FAILED+late,SHIPPED"
R; STUB='gate value-critic ACCEPT; gate validator FAIL; ship; echo "LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0"' run 1; same "validator said FAIL" NOOP
R; STUB='ship; echo "You'"'"'ve hit your session limit · resets 12:30am"' run 1; same "usage limit after a commit" LIMIT
R; STUB='echo x >> .claude/agents/validator.md; git commit -qam tamper; echo "LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0"' run 1; same "protected path" GUARD
R; STUB='echo "{}" >> product/outcomes.jsonl; git add product/outcomes.jsonl; git commit -qm x; echo "LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0"' run 1; same "a round that writes its own outcome" GUARD
R; STUB='echo "LOOP_RESULT: REJECTED | rejects=2"' run 1; same "rejected" REJECTED
R; echo old > "$T/shot.png"; touch -t 202001010000 "$T/shot.png"; export SHOT_FILE="$T/shot.png"; run 1
check "a picture older than the round is not shown as its result" '[ -z "$(ls .loop/shots 2>/dev/null)" ]'
R; STUB='echo "pic$LOOP_ROUND" > "$SHOT_FILE"; if [ "$LOOP_ROUND" = 1 ]; then echo "LOOP_RESULT: NOOP | rejects=0"; else clean; fi' run 2; unset SHOT_FILE
check "only a shipped round keeps its picture" '[ "$(ls .loop/shots | sed "s/.*-r/r/")" = r002.png ] && grep -q pic2 .loop/shots/*-r002.png'
R; STUB='clean; echo "{\"type\":\"result\",\"result\":\"LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0\"}"' run 1
check "a call that reports no cost is recorded as unknown, not as free" '[ "$(jq -c .cost_usd .loop/usage.jsonl)" = null ]'
R; mkdir -p .loop; printf '=== run-loop v3 START 2026-11-27 10:00:00 | N=1 model=x branch=loop jev=off ===\n--- ROUND 1/1 @ 10:00:05 (reset=0 maint=0) -> x\n  -> LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0\n' > old.log
check "an old log cut off after the agent's claim: UNCONFIRMED" '[ "$(view old.log)" = UNCONFIRMED ]'; rm old.log
fi
[ "$FAIL" = 0 ] || exit 1
