#!/usr/bin/env bash
# test-doctor.sh — scripts/doctor.sh finds each problem, passes a ready repo, calls no model and changes no file;
# and scripts/try.sh runs end to end. Usage: bash scripts/test-doctor.sh   (exit 0 = all pass)
set -u
SRC="$(cd "$(dirname "$0")/.." && pwd)"
eval "$(grep -m1 '^OVERRIDABLE=' "$SRC/scripts/run-loop.sh")"; for v in $OVERRIDABLE CONFIG CLAUDE_BIN LOOP_NO_PUSH; do unset "$v"; done
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT; FAIL=0
check() { if eval "$2"; then echo "  ok   $1"; else echo "  FAIL $1"; grep -E 'FIX|^[0-9]+ action|Ready' "$T/out" | sed 's/^/       /'; FAIL=1; fi; }
( TRY_PACE=0 bash "$SRC/scripts/try.sh" --headless >"$T/try" 2>&1; echo $? >"$T/try.rc" ) & trypid=$!

mkdir -p "$T/bin" "$T/app"; printf '#!/bin/sh\necho "$*" >> "%s/calls"\necho "9.9.9 (stub)"\n' "$T" > "$T/bin/claude"; chmod +x "$T/bin/claude"
export CLAUDE_BIN="$T/bin/claude"
git init -q --bare "$T/origin.git"; cd "$T/app" || exit 1
git init -q; git symbolic-ref HEAD refs/heads/main; echo hi > index.html; git add -A; git commit -qm init; git remote add origin "$T/origin.git"; git push -q origin main 2>/dev/null
"$SRC/scripts/loop-kit.sh" install "$T/app" >/dev/null 2>&1
doc() { scripts/doctor.sh "$@" >"$T/out" 2>&1; rc=$?; }
says() { grep -qE -- "$1" "$T/out"; }
sum() { find "$T/app" -type f -exec cksum {} + | sort; }

echo "### 1 a fresh install: every gap is listed, nothing is changed, no model is called"
a=$(sum); doc; b=$(sum)
check "exit 1 and a count" '[ $rc = 1 ] && says "^[0-9]+ actions needed:"'
check "placeholders named" 'says "not filled in yet in loop.config.env:.* NORTH_STAR.*PRODUCT"'
check "no loop branch, setup not committed, positioning empty" 'says "does not exist yet" && says "setup is not committed" && says "positioning.md is not filled in: Target user"'
check "no file changed, .git included" '[ "$a" = "$b" ]'
check "claude was only asked for its version" '[ "$(sort -u "$T/calls")" = "--version" ]'

echo "### 2 a ready repo"
printf 'PRODUCT="p"\nNORTH_STAR="n"\nFUNNEL="a,b"\nCATEGORIES="a,b"\nBUILD_CMD="test -f index.html"\nDEPLOY_BRANCH="main"\nLOOP_BRANCH="loop"\n' > loop.config.env
sed -i.bak 's/<[^>]*>/filled/g' product/positioning.md; rm -f product/positioning.md.bak
git add -A; git commit -qm setup; git push -q --no-verify origin main 2>/dev/null; git checkout -q -b loop
if command -v jq >/dev/null; then doc; check "exit 0, Ready" '[ $rc = 0 ] && says "^Ready"'; else echo "  skip (jq not installed)"; fi
doc --build; check "--build runs BUILD_CMD" 'says "BUILD_CMD passes"'

echo "### 3 one problem at a time"
one() {  # $1 name, $2 pattern, $3 break it, $4 mend it
  want="$2"; eval "$3"; doc ${5:-}; check "$1" '[ $rc = 1 ] && says "$want"'; eval "$4"; }
cp loop.config.env "$T/good.env"; good='cp "$T/good.env" loop.config.env'
one "on the live branch"        'FIX .*you are on .main.'           'git checkout -q main' 'git checkout -q loop'
one "loop branch = live branch" 'FIX .*are both'                    'echo "LOOP_BRANCH=main" >> loop.config.env' "$good"
one "no hook"                   'FIX .*no pre-push hook'            'mv .git/hooks/pre-push "$T/hook"' 'mv "$T/hook" .git/hooks/pre-push'
one "a hook for another branch" 'FIX .*does not refuse .live.'      'echo "DEPLOY_BRANCH=live" >> loop.config.env' "$good"
one "origin unreachable"        'FIX .*origin does not answer'      'git remote set-url origin "$T/gone.git"' 'git remote set-url origin "$T/origin.git"'
echo 'BUILD_CMD="<your build command>"' >> loop.config.env; doc; check "BUILD_CMD not filled in: listed once" '[ $rc = 1 ] && [ "$(grep -c "FIX .*BUILD_CMD" "$T/out")" = 1 ]'; eval "$good"
one "a bad number"              'FIX .*REFUSE: WINDOW'              'echo "WINDOW=0" >> loop.config.env' "$good"
one "broken config syntax"      'FIX .*not valid shell'             'echo "X=\"" >> loop.config.env' "$good"
one "a renamed judge"           'FIX .*missing from .claude/: judge' 'echo "GATE_VALIDATOR_AGENT=judge" >> loop.config.env' "$good"
one "the build script is gone"  'FIX .*scripts/gone.sh does not exist' 'echo "BUILD_CMD=\"bash scripts/gone.sh\"" >> loop.config.env' "$good"
one "the build fails (--build)" 'FIX .*BUILD_CMD failed'            'mv index.html "$T/i"' 'mv "$T/i" index.html' --build
one "a .kit-new file is waiting" 'FIX .*waiting to be merged: scripts/run-loop.sh.kit-new' 'echo x > scripts/run-loop.sh.kit-new' 'rm scripts/run-loop.sh.kit-new'
one "an unreviewed commit"      'FIX .*1 commit\(s\) on .loop.'     'git commit -q --allow-empty -m mine' 'git reset -q --hard HEAD^'
one "no Claude CLI"             'FIX .*Claude CLI'                  'CLAUDE_BIN=no-such-claude' 'CLAUDE_BIN="$T/bin/claude"'
NOJQ="$T/nojq"; mkdir -p "$NOJQ"; IFS=:; for d in $PATH; do for f in "$d"/*; do n=${f##*/}; [ "$n" = jq ] || [ ! -x "$f" ] || [ -e "$NOJQ/$n" ] || ln -s "$f" "$NOJQ/$n"; done; done; unset IFS
P0="$PATH"; one "no jq"         'FIX .*jq is missing.*stay local'   'PATH="$NOJQ"' 'PATH="$P0"'

echo "### 4 the doctor and the driver agree on which commits nobody checked"
agree() {  # $1 where the new commit is, $2 git commands that put it there, $3 want: park | start
  git commit -q --allow-empty -m "mine: $1"; eval "$2"; rm -rf .loop; doc
  d=start; says "FIX .*commit\(s\) on .loop." && d=park
  SKIP_START_AUDIT=1 scripts/run-loop.sh 1 >"$T/drv" 2>&1; r=start; grep -q "PARKED: .*unreviewed local commit" "$T/drv" && r=park
  [ "$r" = park ] || grep -q "ROUND 1 RESULT" "$T/drv" || r=broken
  check "$1: both say $3" '[ "$d" = '"$3"' ] && [ "$r" = '"$3"' ]'; [ "$d" = "$r" ] || echo "       doctor: $d, driver: $r"
  git reset -q --hard "$h0"; git branch -q -f main "$h0"; rm -rf .loop
  git update-ref -d refs/loop-verified/loop; git update-ref -d refs/remotes/origin/loop; git update-ref refs/remotes/origin/main "$h0"; }
h0=$(git rev-parse HEAD)
agree "only on the loop branch"        ":"                                              park
agree "also on the local live branch"  "git branch -q -f main HEAD"                     park
agree "on origin's live branch"        "git update-ref refs/remotes/origin/main HEAD"   start
agree "on origin's loop branch"        "git update-ref refs/remotes/origin/loop HEAD"   start
agree "accepted by hand"               "scripts/run-loop.sh --accept-local >/dev/null"  start

echo "### 5 the trial"
wait "$trypid"; cp "$T/try" "$T/out"
check "three rounds ship, two are rejected, then it parks for a human" '[ "$(cat "$T/try.rc")" = 0 ] && [ "$(grep -c "RESULT: \(SHIPPED\|UNVERIFIED\)" "$T/try")" = 3 ] && [ "$(grep -c "RESULT: REJECTED" "$T/try")" = 2 ] && says "^PARKED: value plateau"'
[ "$FAIL" = 0 ] && echo "ALL DOCTOR TESTS PASSED" || { echo "DOCTOR TESTS FAILED"; exit 1; }
