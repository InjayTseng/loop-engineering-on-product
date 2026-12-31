#!/usr/bin/env bash
# test-factory-guards.sh — what /factory must refuse, show or keep, one repository per case, side by side. Each case is a
# way past the first version that an independent review found. Real installer, doctor, driver and git; the agent and gh are
# stand-ins, and no model is called. Usage: bash scripts/test-factory-guards.sh [case ...]   (exit 0 = all pass)
set -u
SRC="$(cd "$(dirname "$0")/.." && pwd)"
CASES="protected evidence draft confirm history fork"
if [ "${1:-}" != --case ]; then
  T="$(cd "$(mktemp -d)" && pwd -P)"; trap 'rm -rf "$T"' EXIT; FAIL=0; pids=""
  [ $# = 0 ] || CASES="$*"
  for c in $CASES; do bash "$0" --case "$c" "$T" >"$T/$c.log" 2>&1 & pids="$pids $c:$!"; done
  for x in $pids; do wait "${x#*:}" || FAIL=1; cat "$T/${x%%:*}.log"; done
  [ "$FAIL" = 0 ] && echo "ALL FACTORY GUARD TESTS PASSED" || { echo "FACTORY GUARD TESTS FAILED"; exit 1; }
  exit 0
fi

CASE="$2"; T="$3/$2"; P="$T/app"; FAIL=0; rc=0
eval "$(grep -m1 '^OVERRIDABLE=' "$SRC/scripts/run-loop.sh")"; for v in $OVERRIDABLE CONFIG LOOP_NO_PUSH SKIP_START_AUDIT ALLOW_NO_HOOK LOOP_ROUND LOOP_EVENTS; do unset "$v"; done
command -v jq >/dev/null || { echo "test-factory-guards: jq is needed"; exit 1; }
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t TRY_PACE=0
check() { if eval "$2"; then echo "  ok   $1"; else echo "  FAIL $1"; sed 's/^/       /' "$T/out" | head -30; FAIL=1; fi; }
fac() { node scripts/dashboard/factory.mjs "$@" >"$T/out" 2>&1; rc=$?; }
says() { grep -qE -- "$1" "$T/out"; }
state() { fac status; [ "$rc" = 0 ] && [ "$(head -1 "$T/out")" = "STATE: $1" ]; }
now() { git rev-parse --short=12 HEAD; }
idle() { [ ! -d .loop/lock ] && [ ! -f "$T/called" ]; }   # no driver, and no agent was ever started
line() { sed -n -e 's/^START: node [^ ]* //p' -e 's/^ONLY IF THE PERSON INSISTS: node [^ ]* //p' "$T/out"; }   # what status says to run
# shellcheck disable=SC2046
go() { fac status ${1:+--rounds "$1"}; fac $(line) --no-open; }      # start as the card says
field() { sed -i.bak "s|^- $1:.*|- $1: $2|" product/positioning.md; rm -f product/positioning.md.bak; }
front() { sed -i.bak "s|^$1:.*|$1: $2|" product/positioning.md; rm -f product/positioning.md.bak; }
ended() { local i=0; while { [ -d .loop/lock ] || pgrep -f "$P/scripts/dashboard/factory.mjs run" >/dev/null; } && [ "$i" -lt 900 ]; do sleep 0.1; i=$((i+1)); done; }
bye() { cd "$P" 2>/dev/null || return; fac stop; [ -f .loop/dashboard.json ] && kill "$(jq .pid .loop/dashboard.json)" 2>/dev/null; cd /; }
trap bye EXIT

mkdir -p "$P/.github/workflows" "$T/bin"; git init -q --bare "$T/origin.git"; cp "$SRC/scripts/try/index.html" "$SRC/scripts/try/check.mjs" "$P/"; cd "$P" || exit 1
git init -q; git symbolic-ref HEAD refs/heads/main; git config user.name t; git config user.email t@t; git config commit.gpgsign false
echo "on: push" > .github/workflows/ci.yml; git add -A; git commit -qm init
git remote add origin https://github.com/t/app.git; git config "url.$T/origin.git.insteadOf" https://github.com/t/app.git; git push -q origin main 2>/dev/null
cat > "$T/bin/claude" <<SH
#!/bin/sh
[ "\$1" = --version ] && { echo stub; exit 0; }
touch "$T/called"; [ -f "$T/hang" ] && exec sleep 300
exec node "$SRC/scripts/try/agent.mjs" "\$@"
SH
# gh remembers one pull request of this repository; \$T/others holds pull requests of other people
cat > "$T/bin/gh" <<GH
#!/bin/bash
echo "\$*" | head -1 >> "$T/gh.log"
while [ \$# -gt 0 ]; do case "\$1" in list) m=list ;; create) m=create ;; edit) m=edit; n=\$2 ;; --body) printf '%s' "\$2" > "$T/body.new"; shift ;; esac; shift; done
case "\$m" in
  list) { [ -f "$T/others" ] && cat "$T/others" || echo "[]"; [ -f "$T/body" ] && jq -Rsc '[{number:7,url:"https://github.com/t/app/pull/7",body:.,isCrossRepository:false}]' < "$T/body"; } | jq -sc add ;;
  create) mv "$T/body.new" "$T/body"; echo https://github.com/t/app/pull/7 ;;
  edit) mv "$T/body.new" "$T/body.\$n"; [ "\$n" = 7 ] && mv "$T/body.7" "$T/body"; echo "https://github.com/t/app/pull/\$n" ;; esac
GH
chmod +x "$T/bin/claude" "$T/bin/gh"; export CLAUDE_BIN="$T/bin/claude" PATH="$T/bin:$PATH"
"$SRC/scripts/loop-kit.sh" install "$P" >"$T/install" 2>&1
fac setup --build "node check.mjs"; agreed=$(sed -n 's/.*--agreed \([0-9a-f]*\).*/\1/p' "$T/out" | head -1); [ -z "$agreed" ] || fac setup --build "node check.mjs" --agreed "$agreed"
sed -i.bak -e 's/^PRODUCT=.*/PRODUCT="Pomello"/' -e 's/^NORTH_STAR=.*/NORTH_STAR="n"/' -e 's/^OBSERVE=.*/OBSERVE="index.html"/' loop.config.env; rm -f loop.config.env.bak
sed -E -i.bak '/^- (Evidence for|Real users|Own rules)/!s/<[^>]*>/filled/g' product/positioning.md; rm -f product/positioning.md.bak
front approved_on 2026-01-01; field "Evidence for user and problem" "data, GA4"; field "Real users today" "some, 340"; field "Own rules that say not yet" none
fac commit-setup

echo "### $CASE"
check "the sample product is ready" 'state ready'
case "$CASE" in
protected)
  echo "x 1 $(git rev-parse main) 0" > .loop/inflight; echo "# left by an agent" >> .github/workflows/ci.yml; echo "on: push" > .github/workflows/new.yml
  check "protected files changed and not committed: status names each one and offers no start" 'state interrupted && says "\.github/workflows/ci\.yml" && says "\.github/workflows/new\.yml" && ! says "^START"'
  fac start 1 --no-open --accept "$(now)"
  check "start refuses and names them; nothing is accepted" '[ $rc = 1 ] && says "REFUSE" && says "\.github/workflows/ci\.yml" && says "\.github/workflows/new\.yml" && idle && [ -f .loop/inflight ] && ! git rev-parse -q --verify refs/loop-verified/loop >/dev/null'
  git add .github; check "staged is not committed" 'fac status; says "\.github/workflows/new\.yml" && ! says "^START"'
  git commit -qm "keep the workflow change"
  check "committed: the card lists the commit, and each protected file in it" 'state interrupted && says "keep the workflow change" && says "^START" && says "^Protected files these commits change" && says "\.github/.*ci\.yml" && says "\.github/.*new\.yml"'
  touch "$T/hang"; go 1; check "and so does the start" '[ $rc = 0 ] && says "keep the workflow change" && says "\.github/.*ci\.yml" && says "\.github/.*new\.yml"'; fac stop
  echo "# again" >> .github/workflows/ci.yml; git commit -qam "again"; go 1; check "a few files: one line each, nothing else" '[ $rc = 0 ] && says "^ *(- )?\.github/workflows/ci\.yml$" && ! says "new\.yml"'; fac stop
  sed -i.bak 's|^# PROTECTED_PATHS=.*|PROTECTED_PATHS="secret-rules $CONFIG"|' loop.config.env; rm -f loop.config.env.bak; echo a > secret-rules; git add secret-rules; fac commit-setup; git commit -qm rules
  echo b >> secret-rules; echo "# mine" >> .github/workflows/ci.yml
  check "the list is the driver's own, with the owner's setting" 'fac status; says "Not ready|To set up" && says "secret-rules" && ! says "\.github/workflows"'
  sed 's/^PROTECTED_PATHS=/RENAMED=/' scripts/run-loop.sh > "$T/rl" && cp "$T/rl" scripts/run-loop.sh; git commit -qam x
  check "a list that cannot be read is not an empty one" 'fac status; says "protected" && ! says "^START"' ;;
evidence)
  field "Evidence for user and problem" "we are quite sure"; field "Real users today" nobody; fac commit-setup; fac start 1 --no-open --accept "$(now)"
  check "other words for the evidence: start refuses as status does" '[ $rc = 1 ] && says "does not say .Evidence for user" && says "does not say .Real users today" && idle'
  fac start 1 --no-open --on-a-guess --accept "$(now)"; check "also with --on-a-guess" '[ $rc = 1 ] && says "does not say" && idle'
  field "Evidence for user and problem" "<interviews | data | guess>"; fac commit-setup; fac start 1 --no-open --accept "$(now)"
  check "and for the template's own text" '[ $rc = 1 ] && says "does not say .Evidence for user" && idle'
  sed -i.bak -E '/^- (Evidence for|Real users|Own rules)/d' product/positioning.md; rm -f product/positioning.md.bak; fac commit-setup; touch "$T/hang"; go
  check "a file from before these lines still starts" '[ $rc = 0 ] && says "^Started"' ;;
draft)
  front approved_by "draft   # rewritten"; field "Target user" "somebody else"; fac commit-setup
  check "a draft over an approved file: the old date does not count" 'state setup && says "direction is a draft" && ! says "^START"'
  fac start 1 --no-open --accept "$(now)"; check "start refuses it" '[ $rc = 1 ] && says "direction is a draft" && idle'
  front approved_by '"Draft"'; fac commit-setup; check "quoted, in capitals" 'state setup'
  front approved_by agents; fac commit-setup; check "agents of an overnight run are not a draft" 'state ready'
  front approved_by human; front approved_on YYYY-MM-DD; fac commit-setup; check "no date is a draft" 'state setup'
  front approved_on 2026-01-02; fac commit-setup; touch "$T/hang"; go; check "approved: it starts" '[ $rc = 0 ] && says "^Started"' ;;
confirm)
  touch "$T/hang"; fac start 3 --no-open --accept "$(now)"; check "no start without the code from the card" '[ $rc = 1 ] && says "status" && says "--confirm" && idle'
  fac status; three=$(line); code=$(echo "$three" | sed 's/.*--confirm \([0-9a-f]*\).*/\1/')
  check "the card's start line has a code" 'echo "$three" | grep -qE "^start 3 --confirm [0-9a-f]{12} --accept"'
  fac start 50 --no-open --confirm "$code" --accept "$(now)"; check "a card for 3 rounds does not start 50" '[ $rc = 1 ] && says "not what the card showed" && idle'
  fac start 3 --no-open --confirm 000000000000 --accept "$(now)"; check "an invented code is refused" '[ $rc = 1 ] && idle'
  LOOP_MODEL=opus fac start 3 --no-open --confirm "$code" --accept "$(now)"; check "another model is refused" '[ $rc = 1 ] && says "not what the card showed" && idle'
  check "a refused start accepts no commit" '! git rev-parse -q --verify refs/loop-verified/loop >/dev/null'
  git commit -q --allow-empty -m later; fac start 3 --no-open --confirm "$code" --accept "$(now)"; check "another commit is refused" '[ $rc = 1 ] && says "not what the card showed" && idle'
  fac status; code=$(line | sed 's/.*--confirm \([0-9a-f]*\).*/\1/')
  git update-index --assume-unchanged product/positioning.md; field "Target user" "somebody else"; fac start 3 --no-open --confirm "$code" --accept "$(now)"
  check "another direction is refused, even one git does not report" '[ $rc = 1 ] && says "not what the card showed" && idle'
  git update-index --no-assume-unchanged product/positioning.md; git checkout -q product/positioning.md
  scripts/run-loop.sh --accept-local >/dev/null; fac start 3 --no-open; check "needed also when no commit waits" '[ $rc = 1 ] && says "--confirm" && idle'
  fac status --rounds 5; check "a card for another number of rounds, with its cost" 'says "^  Rounds    5$" && says "Cost .*5 rounds" && says "^START: .* start 5 --confirm"'
  fac status --rounds 0; check "rounds are checked there too" '[ $rc = 1 ]'
  go 5; check "and that one starts" '[ $rc = 0 ] && says "^Started: 5 rounds"' ;;
history)
  # shellcheck disable=SC2034
  go 3; ended; a=$(git log --format=%h --grep='^loop(' | wc -l | tr -d ' '); check "a first run: three changes" 'state results && [ "$a" = 3 ] && [ "$(grep -c "| claim:" "$T/out")" = 3 ]'
  field "Next stage to push" return; fac commit-setup; touch "$T/hang"; go 1; fac stop; rm -f "$T/hang"
  go 1; ended; fac status; cp "$T/out" "$T/second"
  check "a second run without a result: the first three still wait for review, with their claims" '[ "$(head -1 "$T/out")" = "STATE: results" ] && [ "$(grep -c "| claim:" "$T/out")" = 3 ] && [ "$(grep -c "| not checked:" "$T/out")" = 3 ]'
  fac pr; cp "$T/body" "$T/out"
  check "the pull request keeps what was checked and what was not" '[ "$(grep -c "^### .*(" "$T/body")" = 3 ] && [ "$(grep -c "Should now be true:" "$T/body")" = 3 ] && [ "$(grep -c "Checked by a separate agent:" "$T/body")" = 3 ] && [ "$(grep -c "Not checked:.*real phone" "$T/body")" = 3 ]'
  rm -f .loop/gates.jsonl .loop/events.jsonl .loop/loop.log; fac pr; cp "$T/body" "$T/out"
  check "without the records it says so for each change" '[ "$(grep -c "^### .*(" "$T/body")" = 3 ] && [ "$(grep -c "no record of the check" "$T/body")" = 3 ]'
  fac status; check "and they still wait for review" '[ "$(head -1 "$T/out")" = "STATE: results" ]'
  git checkout -q main; git merge -q --no-edit loop; git push -q --no-verify origin main 2>/dev/null; git checkout -q loop; check "merged: nothing waits" 'state ready' ;;
fork)
  echo '[{"number":99,"url":"https://github.com/t/app/pull/99","body":"<!-- product-loop --> not ours","isCrossRepository":true}]' > "$T/others"
  go 3; ended; cat "$T/gh.log" > "$T/out"
  check "a pull request from a fork with the same branch name is left alone, and ours is opened" '! grep -q "^pr edit" "$T/gh.log" && [ "$(grep -c "^pr create" "$T/gh.log")" = 1 ]'
  fac pr; check "the next time ours is updated, not theirs" '[ $rc = 0 ] && says "updated: https://github.com/t/app/pull/7$" && ! grep -q "^pr edit 99" "$T/gh.log"'
  rm -f "$T/body"; echo '[{"number":98,"url":"https://github.com/t/app/pull/98","body":"a person wrote this","isCrossRepository":true}]' > "$T/others"
  fac pr; check "nor is a stranger's address reported as ours" '[ $rc = 0 ] && ! says "pull/98"' ;;
*) echo "unknown case: $CASE"; exit 1 ;;
esac
exit "$FAIL"
