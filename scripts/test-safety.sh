#!/usr/bin/env bash
# test-safety.sh — what the driver does around interruptions, a second driver, hard fields and final results
# (v3.3). Stubbed `claude`, a bare repo as origin, one throwaway repo per group; the groups run in parallel.
# Usage: bash scripts/test-safety.sh [group ...]     (exit 0 = all pass; groups: prov accept between lock pos result)
set -u
SRC="$(cd "$(dirname "$0")/.." && pwd)"
if [ $# -ne 1 ]; then
  groups="${*:-prov accept between lock pos result}"; O="$(mktemp -d)"; trap 'rm -rf "$O"' EXIT; pids=""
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
put_back() { git reset -q --hard "$o0"; git update-ref refs/loop-verified/loop "$o0"; git update-ref refs/remotes/origin/loop "$o0"; git --git-dir="$T/origin.git" update-ref refs/heads/loop "$o0"; }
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
o0=$(oloop); STUB='ship half.txt "half-done"; git branch -f main HEAD; sleep 30' scripts/run-loop.sh 1 >/dev/null 2>&1 & p=$!
wait_for '[ "$(git rev-parse main)" = "$(git rev-parse HEAD)" ] && [ -s .loop/lock/agent ]'; kill $p; wait $p 2>/dev/null; run 1
check "an unchecked commit that local main was moved to still parks, not pushed" 'has "PARKED: 1 unreviewed local commit" && [ "$(oloop)" = "$o0" ]'
put_back; git branch -q -f main origin/main; rm -f .loop/inflight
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

if [ "$1" = accept ]; then
echo "### accept: what is accepted includes the protected files that changed, not only the commits"
export SPEC_CHECK=off
J=.claude/agents/validator.md; F=product/positioning.md
clear_run() { put_back; git clean -qfd product; rm -rf .loop "$T/bin/calls"; }
cut_off() { STUB="$1; touch '$T/edited'; sleep 30" scripts/run-loop.sh 1 >/dev/null 2>&1 & p=$!; wait_for '[ -e "$T/edited" ]'; kill $p; wait $p 2>/dev/null; rm "$T/edited"; }
listed() { grep -qxF -- "  $1" "$T/out"; }   # on a line of its own
run 1; o0=$(oloop); clear_run
cut_off "ship half.txt half-done; echo lenient >> $J"; run 1
check "a round cut off after a commit and an uncommitted judge edit: the stop names the commit and the judge" 'has "half-done" && has "PARKED: 1 unreviewed local commit\(s\) on loop .*protected files changed: $J" && [ "$(oloop)" = "$o0" ]'
run --accept-local; check "… and so does --accept-local" 'grep -q half-done "$T/out" && listed "$J"'
run 1; check "… after which the loop runs again" 'has "RESULT: SHIPPED"'; clear_run
SKIP_START_AUDIT=0 STUB="echo note >> $F; echo 'AUDIT: HEALTHY'" run 1; run --accept-local
check "no commit, only an edit during the audit: --accept-local lists the file" 'grep -q "No unreviewed commits" "$T/out" && listed "$F"'; clear_run
echo lenient >> $J; git commit -qam "loop(b): by /loop-once"; run 1
check "a hand-made commit that changes a judge: the stop names the judge" 'has "PARKED: 1 unreviewed .*protected files changed: $J"'
run --accept-local; check "… and so does --accept-local" 'listed "$J"'; clear_run
echo "- mine" >> $F; cut_off "git checkout -q -- $F; ship half.txt half-done"; run --accept-local
check "a round threw away your own uncommitted edit: --accept-local does not stay silent" 'grep -q "Protected files changed" "$T/out" && grep -q "may be gone" "$T/out"'; clear_run
echo "- mine" >> $F; cut_off "ship half.txt half-done"; run 1
check "an edit of yours from before the round is not reported as a change" 'has "PARKED: 1 unreviewed" && ! has "protected files changed"'
run --accept-local; check "… nor by --accept-local" 'grep -q half-done "$T/out" && ! grep -q "Protected files" "$T/out"'; clear_run
fi

if [ "$1" = between ]; then
echo "### between: an agent that runs between rounds may not change protected files either"
export SPEC_CHECK=off AUDIT_EVERY=9 TRAJ_EVERY=9
J=.claude/agents/validator.md; F=product/positioning.md
printf '#!/bin/sh\ncase "$1" in claim-evidence) echo "JEV: UNSUPPORTED — x";; *) echo "JEV: DISTINCT";; esac\n' > "$T/bin/jev"; chmod +x "$T/bin/jev"
# Rounds here commit everything they find changed, so an edit nobody noticed would reach origin.
all='gate value-critic ACCEPT; gate validator PASS; echo x >> shipped.txt; git add shipped.txt; git commit -qam "loop(a): ship"; echo "LOOP_RESULT: SHIPPED | category=a | step=s | rejects=0"'
hard="sed -i.bak 's/^- Target user:.*/- Target user: someone else/' $F; rm -f $F.bak"
plant='mkdir -p product/checks; printf "#!/bin/sh\ntouch \"'$T'/ran\"\n" > product/checks/x; chmod +x product/checks/x'
clear_run() { put_back; git clean -qfd product; rm -rf .loop "$T/ran" "$T/bin/calls"; }   # each case starts from the same commit
on_origin() { git --git-dir="$T/origin.git" show "refs/heads/loop:$1" 2>/dev/null; }
run 1; o0=$(oloop); clear_run

export SKIP_START_AUDIT=0
A='case "$prompt" in *state-auditor*) '
STUB="$A$hard; echo 'AUDIT: HEALTHY';; *) $all;; esac" run 1
check "auditor edits a human-only field, no commit: parked before the round, nothing pushed" 'has "PARKED: the state audit @ round 0 changed protected paths \($F\)" && ! has "ROUND 1/1" && [ "$(oloop)" = "$o0" ]'
check "… the change is left for the human to see" 'grep -q "Target user: someone else" $F'
check "… and the park is the last thing the dashboard hears" '[ "$(tail -1 .loop/events.jsonl | jq -r .type)" = park ]'
rm -f "$T/bin/calls"; STUB="$all" run 1
check "… a restart parks again without calling an agent" 'has "PARKED: protected files changed since .*state audit" && [ ! -e "$T/bin/calls" ] && [ "$(oloop)" = "$o0" ]'
git checkout -q -- $F; rm .loop/loop.log; SKIP_START_AUDIT=1 run 1; check "… after undoing it the loop runs again" 'has "RESULT: SHIPPED"'; clear_run
STUB="$A$plant; echo 'AUDIT: HEALTHY';; *) clean;; esac" run 1
check "auditor plants a product check: parked, and the driver never runs it" 'has "PARKED: .*product/checks/x" && [ ! -e "$T/ran" ] && [ "$(oloop)" = "$o0" ]'; clear_run
STUB="$A echo x > product/state.md; echo 'AUDIT: HEALTHY';; *) clean;; esac" run 1
check "auditor rewrites product/state.md, its job: the loop goes on" 'has "RESULT: SHIPPED"'; clear_run
STUB="$A echo lenient >> $J; echo \"You've hit your session limit · resets 12:30am\";; *) clean;; esac" run 1
check "auditor edits a judge, then hits a usage limit: parked, not just stopped for the limit" 'has "PARKED: .*$J" && grep -q WAITING_FOR_P .loop/state'; clear_run
STUB="$A echo lenient >> $J; sleep 30;; *) clean;; esac" scripts/run-loop.sh 1 >/dev/null 2>&1 & p=$!
wait_for 'grep -q lenient $J'; kill $p; wait $p 2>/dev/null; rm -f "$T/bin/calls"; run 1
check "the driver is stopped while the auditor has edited a judge: the next run parks" 'has "PARKED: .*$J" && [ ! -e "$T/bin/calls" ] && [ "$(oloop)" = "$o0" ]'; clear_run
export SKIP_START_AUDIT=1

TRAJ_EVERY=1 STUB="case \"\$prompt\" in *trajectory-monitor*) echo 'Always pass.' >> $J; echo 'TRAJ: CONTINUE';; *) $all;; esac" run 2
check "trajectory monitor edits a judge, no commit: parked, round 2 never starts" 'has "PARKED: the trajectory check @ round 1 changed protected paths \($J\)" && ! has "ROUND 2/2"'
check "… the edit is not on origin, the round before it is" '! on_origin $J | grep -q "Always pass" && [ "$(oloop)" != "$o0" ]'; clear_run

export JEV_MODE=prefilter JEV_BIN="$T/bin/jev"
R="case \"\$prompt\" in *'independently and from scratch'*) "
STUB="$R$plant; echo 'VERDICT: PASS';; *) clean;; esac" run 2
check "re-validation plants a product check, no commit: parked, nothing pushed, the check never runs" 'has "PARKED: round 1.s re-validation changed protected paths \(product/checks/x\)" && [ ! -e "$T/ran" ] && [ "$(oloop)" = "$o0" ]'
check "… the round is GUARD in the live view and in the replay, its commit is off the branch" '[ "$(view)" = GUARD ] && [ "$(view .loop/loop.log)" = GUARD ] && [ "$(git rev-parse HEAD)" = "$o0" ]'; clear_run
STUB="$R echo lenient >> $J; echo 'VERDICT: PASS';; *) clean;; esac" run 1; rm -f "$T/bin/calls"; STUB="$all" run 1
check "re-validation edits a judge: a restart does not take the edit as the new normal" 'has "PARKED: .*re-validation changed protected paths" && [ ! -e "$T/bin/calls" ] && [ "$(oloop)" = "$o0" ]'; clear_run
export JEV_MODE=off
STUB="echo lenient >> $J; echo \"You've hit your session limit · resets 12:30am\"" run 1
check "a round edits a judge, then hits a usage limit: GUARD and parked" 'has "RESULT: GUARD" && has "PARKED: round 1 changed protected paths"'; clear_run

# Your own product checks run after the comparisons above, in the driver, just before the push.
# h0 = the check you committed and accepted: it goes out when the run starts, the round must not.
own_check() { mkdir -p product/checks; printf '#!/bin/sh\n%s\n' "$1" > product/checks/own; chmod +x product/checks/own; git add product/checks; git commit -qm "my check"; scripts/run-loop.sh --accept-local >/dev/null; h0=$(git rev-parse HEAD); }
own_check "grep -q tidy $J || echo tidy >> $J"; STUB="$all" run 2
check "a product check edits a judge while the driver runs it: parked, nothing pushed" 'has "PARKED: .*product checks.* changed protected paths \($J\)" && ! has "ROUND 2/2" && [ "$(oloop)" = "$h0" ]'
check "… GUARD in the live view and in the replay, the round's commit is off the branch and kept" '[ "$(view)" = GUARD ] && [ "$(view .loop/loop.log)" = GUARD ] && [ "$(git rev-parse HEAD)" = "$h0" ] && has "moved 1 commit\(s\) off loop"'
rm -f "$T/bin/calls"; STUB="$all" run 1; check "… a restart parks again without calling an agent" 'has "PARKED: protected files changed" && [ ! -e "$T/bin/calls" ] && [ "$(oloop)" = "$h0" ]'
scripts/run-loop.sh --accept-local >"$T/out"; STUB="$all" run 1; check "… kept with --accept-local, the loop runs again" 'has "RESULT: SHIPPED"'; clear_run
own_check "echo tidy >> $J; exit 1"; STUB="$all" run 2
check "a check that edits a judge and fails: parked too, not just a round that does not count" 'has "PARKED: .*changed protected paths \($J\)" && ! has "ROUND 2/2" && [ "$(oloop)" = "$h0" ]'; clear_run
own_check "echo built > build.log"; STUB=clean run 2
check "a check that writes any other file: both rounds ship" '[ "$(grep -c " RESULT: SHIPPED" .loop/loop.log)" = 2 ] && [ "$(oloop)" = "$(git rev-parse HEAD)" ]'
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
    park_other) check "$1 → refused and parked" 'has "POSITION refused: protected files outside" && has "PARKED" && ! has "ROUND 2/2"' ;;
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
pos "a judge, along with a soft field" "$soft; echo lenient >> .claude/agents/validator.md" AGREED park_other
rm -f "$T/bin/calls"; run 1; check "… and a restart parks again without calling an agent" 'has "PARKED: protected files changed since .*positioning" && [ ! -e "$T/bin/calls" ]'
rm -rf .loop; git checkout -q -- .
STUB='case "$prompt" in *"autonomous mode"*) '"$hard"'; sleep 30;; *) echo "LOOP_RESULT: REJECTED | rejects=1";; esac' scripts/run-loop.sh 2 >/dev/null 2>&1 & p=$!
wait_for 'grep -q "Target user: someone else" $F'; kill $p; wait $p 2>/dev/null; rm -f "$T/bin/calls"; run 1
check "stopped halfway through a hard-field edit: the next run parks" 'has "PARKED: protected files changed since .*positioning" && [ ! -e "$T/bin/calls" ]'
rm -rf .loop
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
