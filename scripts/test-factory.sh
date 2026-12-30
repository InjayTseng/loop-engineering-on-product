#!/usr/bin/env bash
# test-factory.sh — /factory's script against the real installer, doctor and driver, with the scripted agent of try.sh:
# a repo goes through every state, and what must be refused is refused. No model is called.
# Usage: bash scripts/test-factory.sh   (exit 0 = all pass)
set -u
SRC="$(cd "$(dirname "$0")/.." && pwd)"
eval "$(grep -m1 '^OVERRIDABLE=' "$SRC/scripts/run-loop.sh")"; for v in $OVERRIDABLE CONFIG LOOP_NO_PUSH SKIP_START_AUDIT ALLOW_NO_HOOK LOOP_ROUND LOOP_EVENTS; do unset "$v"; done
command -v jq >/dev/null || { echo "test-factory: jq is needed"; exit 1; }
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t TRY_PACE=0
T="$(cd "$(mktemp -d)" && pwd -P)"; P="$T/app"; FAIL=0; rc=0
bye() { for f in "$P/.loop/lock/pid" "$T/dash.pid"; do [ -s "$f" ] && kill "$(cat "$f")" 2>/dev/null; done; [ -s "$T/orphan" ] && kill -- "-$(cat "$T/orphan")" 2>/dev/null; sleep 0.3; rm -rf "$T"; }
trap bye EXIT
check() { if eval "$2"; then echo "  ok   $1"; else echo "  FAIL $1"; sed 's/^/       /' "$T/out" | head -20; FAIL=1; fi; }
fac() { node scripts/dashboard/factory.mjs "$@" >"$T/out" 2>&1; rc=$?; }
says() { grep -qE -- "$1" "$T/out"; }
state() { fac status; [ "$rc" = 0 ] && [ "$(head -1 "$T/out")" = "STATE: $1" ]; }
ended() { local i=0; while [ -d .loop/lock ] && [ "$i" -lt 600 ]; do sleep 0.1; i=$((i+1)); done; [ ! -d .loop/lock ]; }
line() { sed -n -e 's/^START: node [^ ]* //p' -e 's/^ONLY IF THE PERSON INSISTS: node [^ ]* //p' "$T/out"; }   # what status says to run
# shellcheck disable=SC2046
go() { fac status --rounds "$1"; fac $(line) --no-open; }   # start as the card says
sum() { find "$P" -type f -exec cksum {} + | sort; }

mkdir -p "$P" "$T/bin"; git init -q --bare "$T/origin.git"; cp "$SRC/scripts/try/index.html" "$SRC/scripts/try/check.mjs" "$P/"; cd "$P" || exit 1
git init -q; git symbolic-ref HEAD refs/heads/main; git config user.name t; git config user.email t@t; git config commit.gpgsign false
git add -A; git commit -qm init; git remote add origin https://github.com/t/app.git; git config "url.$T/origin.git.insteadOf" https://github.com/t/app.git; git push -q origin main 2>/dev/null
# the scripted agent, unless a file asks for one that hangs
printf '#!/bin/sh\n[ "$1" = --version ] && { echo stub; exit 0; }\nenv | cut -d= -f1 > "%s/env.new"; mv "%s/env.new" "%s/env"\n[ -f "%s/hang" ] && exec sleep 300\nexec node "%s/scripts/try/agent.mjs" "$@"\n' "$T" "$T" "$T" "$T" "$SRC" > "$T/bin/claude"; chmod +x "$T/bin/claude"
export CLAUDE_BIN="$T/bin/claude"
# GitHub: git talks to the local origin under a GitHub address; gh is a stub that remembers one pull request
cat > "$T/bin/gh" <<GH
#!/bin/bash
echo "\$*" >> "$T/gh.log"
[ "\$1 \$2" = "api repos/t/app/branches/main" ] && { echo true; exit 0; }
while [ \$# -gt 0 ]; do case "\$1" in list) m=list ;; create) m=create ;; edit) m=edit ;; --body) printf '%s' "\$2" > "$T/body.new"; shift ;; esac; shift; done
case "\$m" in
  list) [ -f "$T/body" ] && jq -Rsc '[{number:7,url:"https://github.com/t/app/pull/7",body:.,isCrossRepository:false}]' < "$T/body" || echo "[]" ;;
  create|edit) mv "$T/body.new" "$T/body"; echo https://github.com/t/app/pull/7 ;; esac
GH
chmod +x "$T/bin/gh"; export PATH="$T/bin:$PATH"
"$SRC/scripts/loop-kit.sh" install "$P" >"$T/install" 2>&1

echo "### 1 setup"
a=$(sum); state setup; b=$(sum)
check "a fresh install: setup, with every gap" 'state setup && says "NORTH_STAR" && says "loop branch .* does not exist"'
check "status changes no file" '[ "$a" = "$b" ]'
check "the command is installed, and the step-by-step ones stay" '[ -f .claude/commands/factory.md ] && [ -f .claude/commands/audit.md ] && [ -f .claude/commands/position.md ] && [ -f .claude/commands/loop-once.md ] && grep -q "^/loop-once" "$SRC/README.md"'
fac start 1 --no-open; check "start refuses while something is missing" '[ $rc = 1 ] && says "REFUSE: not ready" && [ ! -d .loop/lock ]'
fac commit-setup; check "commit-setup refuses on the live branch" '[ $rc = 1 ] && says "you are on .main."'
fac dashboard --no-open; url=$(sed -n 's/^Dashboard: //p' "$T/out"); node -p 'JSON.parse(require("fs").readFileSync(".loop/dashboard.json")).pid' > "$T/dash.pid"
fac progress audit doing "reading pages"; check "the page shows the setup before any run" 'curl -fsS "$url/api/state" | jq -e ".mode == \"idle\" and .setup[2].status == \"doing\" and .setup[2].note == \"reading pages\"" >/dev/null'
fac progress nope doing; check "an unknown step is refused" '[ $rc = 1 ]'
echo wip > wip.txt; fac setup; check "setup stops at the person's unfinished work" 'says "ASK .*wip.txt" && [ "$(git branch --show-current)" = main ]'; rm wip.txt
fac setup; check "a page without Playwright: asks, writes no build check" 'says "ASK .*Playwright" && grep -q "^BUILD_CMD=\"node scripts/adapters/web-check.mjs /tmp" loop.config.env'
check "branch and push protection are done" '[ "$(git branch --show-current)" = loop ] && [ -x .git/hooks/pre-push ]'
fac setup --build "false"; check "a check that fails is not written down" 'says "DO .*fails: false" && ! grep -q "^BUILD_CMD=.false" loop.config.env'
fac setup --build "node check.mjs"; code=$(sed -n 's/.*--agreed \([0-9a-f]*\).*/\1/p' "$T/out")
check "a command it does not know is shown, not run" 'says "ASK .*Not recognised: node check.mjs" && says "file check.mjs" && [ -n "$code" ] && ! grep -q "^BUILD_CMD=.node check" loop.config.env'
fac setup --build "node check.mjs" --agreed "$code"; cp "$T/out" "$T/keep"; fac progress; check "setup marks its own steps" 'says "^✓ Find a check.*node check.mjs"'; cp "$T/keep" "$T/out"; check "one that passes is" 'says "ok .*passes .*: node check.mjs" && grep -q "^BUILD_CMD=\"node check.mjs\"  *$\|^BUILD_CMD=\"node check.mjs\"$" loop.config.env'
LOOP_NO_PUSH=1 fac setup; check "an agent of the loop may not run setup" '[ $rc = 1 ]'
sed -i.bak -e 's/^PRODUCT=.*/PRODUCT="Pomello"/' -e 's/^NORTH_STAR=.*/NORTH_STAR="second sessions"/' -e 's/^OBSERVE=.*/OBSERVE="index.html"/' loop.config.env; rm -f loop.config.env.bak
fac setup; check "then nothing is left for setup" 'says "^Nothing left here"'
field() { sed -i.bak "s|^- $1:.*|- $1: $2|" product/positioning.md; rm -f product/positioning.md.bak; }
sed -E -i.bak '/^- (Evidence for|Real users|Own rules)/!s/<[^>]*>/filled/g' product/positioning.md; rm -f product/positioning.md.bak
check "where the direction comes from has to be said" 'state setup && says "does not say .Evidence for user" && says "does not say .Real users today" && says "does not say .Own rules"'
field "Evidence for user and problem" "guess, nobody was asked"; field "Real users today" none; field "Own rules that say not yet" none
echo mine > my-notes.txt; echo staged > my-staged.txt; git add my-staged.txt
fac start 1 --no-open; check "a direction nobody approved cannot start" '[ $rc = 1 ] && [ ! -d .loop/lock ] && state setup && says "the direction is a draft"'
sed -i.bak 's/^approved_on:.*/approved_on: 2026-01-01/' product/positioning.md; rm -f product/positioning.md.bak
fac commit-setup; check "commit-setup leaves the person's own files out" '[ $rc = 0 ] && ! git show --name-only --format= HEAD | grep -q "^my-" && git show --name-only --format= HEAD | grep -q "^scripts/run-loop.sh$"'
check "and still staged" '[ "$(git diff --cached --name-only)" = my-staged.txt ]'
git rm -q --cached my-staged.txt; rm -f my-notes.txt my-staged.txt

echo "### 1b not yet"
now() { git rev-parse --short=12 HEAD; }
check "a guess and no users: ask first, one round, no plain START" 'state ask-first && says "^  NOT YET   who it is for" && says "^  Rounds    1$" && ! says "^START"'
fac start 1 --no-open --accept "$(now)"; check "start refuses" '[ $rc = 1 ] && says "REFUSE: not yet" && [ ! -d .loop/lock ]'
field "Real users today" "some, 340 visits a week"; fac commit-setup; check "a guess with real users is not held up" 'state ready'
field "Real users today" none; field "Evidence for user and problem" "interviews, notes.md"; fac commit-setup; check "interviews without users are enough" 'state ready && says "^  Based on  interviews, notes.md; users today: none"'
field "Own rules that say not yet" "docs/plan.md: no code before 5 interviews"; fac commit-setup; check "the owner's own rule comes first" 'state ask-first && says "NOT YET   your own rule says not yet: docs/plan.md"'
touch "$T/hang"; go 1; check "a person may still insist" '[ $rc = 0 ] && [ -d .loop/lock ]'; fac stop; rm -f "$T/hang" "$T/env"
field "Own rules that say not yet" none; fac commit-setup; git update-ref -d refs/loop-verified/loop; rm -rf .loop/events.jsonl .loop/loop.log .loop/state .loop/inflight

echo "### 2 ready, and the one confirmation"
git commit -q --allow-empty -m "a person's own commit"
check "ready, and both unreviewed commits are shown" 'state ready && says "Set up the product loop" && says "a person.s own commit"'
check "the card states cost and access" 'says "^  Cost      not measured" && says "^  Access    runs any command" && says "^  Ship .*one pull request on t/app: loop -> main"'
fac start 1 --no-open; check "no start without accepting them" '[ $rc = 1 ] && says "nobody has reviewed" && [ ! -d .loop/lock ]'
old=$(git rev-parse --short=12 HEAD); git commit -q --allow-empty -m "arrived later"
fac start 1 --no-open --accept "$old"; check "no start when a commit arrived after the card" '[ $rc = 1 ] && says "is not the current commit" && ! git rev-parse -q --verify refs/loop-verified/loop >/dev/null'
for n in 0 -1 x 1.5; do fac start "$n" --no-open --accept "$(git rev-parse --short=12 HEAD)"; check "rounds '$n' refused" '[ $rc = 1 ] && [ ! -d .loop/lock ]'; done
LOOP_NO_PUSH=1 fac start 1 --no-open --accept "$(git rev-parse --short=12 HEAD)"; check "an agent of the loop may not start one" '[ $rc = 1 ] && says "may not start a loop"'

echo "### 3 running"
touch "$T/hang"; export CLAUDECODE=1 CLAUDE_CODE_SESSION_ID=s; go 3; unset CLAUDECODE CLAUDE_CODE_SESSION_ID
url=$(sed -n 's/^Dashboard: //p' "$T/out"); node -p 'JSON.parse(require("fs").readFileSync(".loop/dashboard.json")).pid' > "$T/dash.pid"
check "started, with a dashboard that shows this run" '[ $rc = 0 ] && says "^Started: 3 rounds" && curl -fsS "$url/api/state" | jq -e ".run.status == \"running\" and .run.n == 3 and .setup == null" >/dev/null'
i=0; while [ ! -s "$T/env" ] && [ "$i" -lt 50 ]; do sleep 0.1; i=$((i+1)); done
check "the run is not part of the calling session" '[ -s "$T/env" ] && ! grep -qE "^(CLAUDECODE|CLAUDE_CODE_SESSION_ID)$" "$T/env"'
check "state running" 'state running'
pid=$(cat .loop/lock/pid); fac start 3 --no-open; check "a second start only shows the first run" '[ $rc = 0 ] && says "already running here \(pid $pid\)" && [ "$(sed -n "s/^Dashboard: //p" "$T/out")" = "$url" ]'

echo "### 4 interrupted"
cat .loop/lock/agent > "$T/orphan"; kill -9 "$pid"; sleep 0.3
check "driver killed, agent alive: interrupted, and no start line" 'state interrupted && says "agent is still working" && ! says "^START"'
fac start 1 --no-open; check "start refuses beside it" '[ $rc = 1 ] && says "Stop it first"'
kill -- "-$(cat "$T/orphan")"; sleep 0.3; : > "$T/orphan"
check "agent gone: still interrupted, can start" 'state interrupted && says "^START"'
echo "x 1 $(git rev-parse HEAD) 0" > .loop/inflight; echo "// left by an agent" >> scripts/checks.mjs   # as a round cut short would leave it
fac start 1 --no-open; check "a rule file changed by a cut-off round blocks the start" '[ $rc = 1 ] && says "setup is not committed" && [ "$(cat .loop/lock/pid)" = "$pid" ]'
fac commit-setup; check "kept: it is listed for a person" 'state interrupted && says "START: .* --accept"'
go 1; sleep 0.5; check "accepted: the driver goes on" 'says "^Accepting as reviewed" && says "scripts/checks\.mjs" && [ $rc = 0 ] && [ -d .loop/lock ] && [ ! -s .loop/state ]'
fac stop
go 1; fac stop; check "stop ends the run" '[ $rc = 0 ] && says "^Stopped" && [ ! -d .loop/lock ]'
rm -f "$T/hang"

echo "### 5 a whole run, a decision, results"
check "a stopped run opened no pull request" '! grep -qE "pr (create|edit)" "$T/gh.log"'
go 6; check "starts again" '[ $rc = 0 ]'; ended; i=0; while [ ! -s .loop/pr ] && [ "$i" -lt 100 ]; do sleep 0.1; i=$((i+1)); done
check "the run ends in one pull request, never a merge" '[ "$(grep -c "^pr create" "$T/gh.log")" = 1 ] && ! grep -q "^pr merge" "$T/gh.log" && [ "$(cat .loop/pr)" = https://github.com/t/app/pull/7 ]'
check "it says what was checked and what was not, for each change" '[ "$(grep -c "^### .*(" "$T/body")" = 3 ] && [ "$(grep -c "Not checked:" "$T/body")" = 3 ] && grep -q "Checked by a separate agent" "$T/body"'
fac pr; check "again: the same one is updated" '[ $rc = 0 ] && says "^Pull request updated" && [ "$(grep -c "^pr create" "$T/gh.log")" = 1 ]'
echo "my words" > "$T/body"; fac pr; check "a description a person wrote is left alone" '[ $rc = 0 ] && says "left alone" && [ "$(cat "$T/body")" = "my words" ]'
LOOP_NO_PUSH=1 fac pr; check "an agent of the loop may not open one" '[ $rc = 1 ]'
check "parked: a decision comes first" 'state needs-you && says "^Decide: +What should the loop work on next" && says "^Changes waiting for review:"'
sleep 1.1; sed -i.bak 's/^- Next stage to push:.*/- Next stage to push: return/' product/positioning.md; rm -f product/positioning.md.bak; fac commit-setup
check "direction chosen: results" 'state results && says "^  Goal      return"'
git checkout -q main; git merge -q --no-edit loop; git push -q --no-verify origin main 2>/dev/null; git checkout -q loop
rm -f "$T/body"; fac pr; check "nothing left to propose: no empty pull request" '[ $rc = 0 ] && says "^Nothing to open" && [ ! -f "$T/body" ]'
check "all merged: ready" 'state ready'
git commit -q --allow-empty -m "moved main"; git update-ref refs/heads/main HEAD
check "local main vouches for nothing" 'state ready && says "moved main"'
[ "$FAIL" = 0 ] && echo "ALL FACTORY TESTS PASSED" || { echo "FACTORY TESTS FAILED"; exit 1; }
