#!/usr/bin/env bash
# test-checks.sh — scripts/checks.mjs: the spec check, the human's product checks, `prove`, and what the driver does
# with them. Stubbed `claude`, a local origin. Usage: bash scripts/test-checks.sh   (exit 0 = all pass)
set -u
SRC="$(cd "$(dirname "$0")/.." && pwd)"
command -v jq >/dev/null || { echo "  skip (jq not installed)"; exit 0; }
eval "$(grep -m1 '^OVERRIDABLE=' "$SRC/scripts/run-loop.sh")"; for v in $OVERRIDABLE CONFIG CLAUDE_BIN LOOP_NO_PUSH; do unset "$v"; done
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t SKIP_START_AUDIT=1
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT; FAIL=0; mkdir -p "$T/bin" "$T/app"
check() { if eval "$2"; then echo "  ok   $1"; else echo "  FAIL $1"; sed 's/^/       /' "$T/out" | tail -8; FAIL=1; fi; }
says() { grep -qE -- "$1" "$T/out"; }
c() { node scripts/checks.mjs "$@" >"$T/out" 2>&1; rc=$?; }
oloop() { git --git-dir="$T/origin.git" rev-parse -q --verify refs/heads/loop || echo none; }

git init -q --bare "$T/origin.git"; cd "$T/app" || exit 1; git init -q; git symbolic-ref HEAD refs/heads/main; echo fine > page.txt; git add -A; git commit -qm init
"$SRC/scripts/loop-kit.sh" install "$T/app" >/dev/null 2>&1
printf 'PRODUCT="p"\nCATEGORIES="a,b"\nTRUST_PRODUCT="true"\nDEPLOY_BRANCH="main"\nLOOP_BRANCH="loop"\nSPEC_CHECK="enforce"\n' > loop.config.env
git add -A; git commit -qm setup; git remote add origin "$T/origin.git"; git push -q --no-verify origin main 2>/dev/null; git checkout -q -b loop
good='- category: a\n- Validator CLAIM: the page says hello\n- Expected metric: sign-ups, up, read in GA4\n'
spec() { printf -- "$1" > PRPs/t.md; shift; c spec PRPs/t.md "$@"; }

echo "### 1 the spec check says what to write"
spec "$good";                                          check "a complete spec passes" '[ $rc = 0 ]'
spec "$good" --final;                                  check "… but not at the end, without what was left unchecked" '[ $rc = 1 ] && says "Not verified: <what"'
spec "$good- Not verified: a real phone\n" --final;    check "… and passes with it" '[ $rc = 0 ]'
spec '- category: a\n- Validator CLAIM: x\n- Expected metric: engagement\n';          check "a metric with no direction or place fails" '[ $rc = 1 ] && says "needs a direction and a place"'
spec '- category: a\n- Validator CLAIM: x\n- Expected metric: none (nothing measures it)\n'; check "none, with its reason, passes" '[ $rc = 0 ]'
spec '- category: a\n- Validator CLAIM: [one observable sentence]\n- Expected metric: none\n'; check "a template placeholder is not a claim" '[ $rc = 1 ] && says "No claim"'
spec '- category: maintenance\n- Validator CLAIM: x\n'; check "maintenance needs no metric" '[ $rc = 0 ]'
rm PRPs/t.md

echo "### 2 a change that was measured and did not help"
echo bad >> page.txt; printf -- "$good- Not verified: x\n" > PRPs/one.md; git add -A; git commit -qm "loop(a): Louder button — moves s"; W=$(git rev-parse --short HEAD)
git checkout -q main; git merge -q --no-ff -m merge loop; git push -q --no-verify origin main 2>/dev/null; git checkout -q loop
node scripts/outcomes.mjs record "$W" --result worse --before 12% --after 9% --source GA4 --period 2026-01 >/dev/null; git add -A; git commit -qm outcome; git push -q origin loop
spec "$good";                                          check "the next spec in that category must name it" '[ $rc = 1 ] && says "$W \"Louder button\" \(worse\)"'
spec "$good- Differs from: $W\n";                      check "naming it without a reason fails" '[ $rc = 1 ] && says "no reason"'
spec "$good- Differs from: $W — it helps before the click, not after\n"; check "naming it with a reason passes" '[ $rc = 0 ]'
spec "$good- Removes: $W\n";                           check "removing it passes" '[ $rc = 0 ]'
spec "$(echo "$good" | sed 's/category: a/category: b/')"; check "another category is not held up" '[ $rc = 0 ]'
rm PRPs/t.md
node scripts/outcomes.mjs brief >"$T/out"; check "the brief puts removing it first" 'says "STILL IN THE PRODUCT: $W"'

echo "### 3 a correction becomes a check"
mkdir -p product/checks; printf '#!/bin/sh\ngrep -q bad page.txt || exit 0\necho "page.txt says bad. Say it kindly."; exit 1\n' > product/checks/kind.sh
c product;                                             check "a check that is not executable is a failure, not a pass" '[ $rc = 1 ] && says "chmod \+x"'
chmod +x product/checks/kind.sh; c product;            check "a failing check prints its own advice" '[ $rc = 1 ] && says "Say it kindly"'
c prove product/checks/kind.sh "$W";                   check "not proved while today's product fails it too" '[ $rc = 1 ] && says "also stops today"'
echo fine > page.txt; git add -A; git commit -qm "take it out"; git push -q origin loop
c prove product/checks/kind.sh "$W";                   check "proved: fails then, passes now" '[ $rc = 0 ] && says "^Proved"'
c prove product/checks/kind.sh main~1;                 check "not proved on a commit it lets through" '[ $rc = 1 ] && says "would have let that change through"'
printf '#!/no/such/shell\n' > product/checks/gone.sh; chmod +x product/checks/gone.sh; c prove product/checks/gone.sh "$W"; rm product/checks/gone.sh
check "a check that cannot run proves nothing" '[ $rc = 1 ] && says "could not run"'
check "prove leaves no worktree and no change" '[ "$(git worktree list | wc -l | tr -d " ")" = 1 ] && [ -z "$(git status --porcelain)" ]'

ln -s "$T/app" "$T/link"; node "$T/link/scripts/checks.mjs" product >"$T/out" 2>&1; rc=$?; check "started through a symlink it still runs" '[ $rc = 0 ] && says "^CHECK: ok 1"'

echo "### 4 the driver"
cat > "$T/bin/claude" <<'S'
#!/usr/bin/env bash
gate() { printf '{"type":"user","tool_use_result":{"status":"completed","prompt":"p","agentType":"%s","content":[{"type":"text","text":"%s"}]}}\n' "$1" "$2"; }
gate value-critic "VALUE: ACCEPT"; gate validator "VERDICT: PASS"; eval "$STUB"
git add -A page.txt PRPs product; git commit -qm "loop(${CAT:-b}): A change — moves s"; echo "LOOP_RESULT: SHIPPED | category=${CAT:-b} | step=s | rejects=0"
S
chmod +x "$T/bin/claude"; export CLAUDE_BIN="$T/bin/claude"
round() { rm -rf .loop; o0=$(oloop); scripts/run-loop.sh 1 >"$T/out" 2>&1 </dev/null; }   # reads STUB, CAT, SPEC_CHECK
full='printf -- "'"$good"'- Not verified: x\n" > PRPs/$$.md'
export STUB="$full; echo more >> page.txt"; round;     check "a round with a full spec ships" 'says "RESULT: SHIPPED" && [ "$(oloop)" != "$o0" ]'
export STUB='echo more >> page.txt'; round;            check "no spec: not pushed, and the log says what to write" 'says "RESULT: NOOP" && [ "$(oloop)" = "$o0" ] && grep -q "committed no spec" .loop/checks-001.log && [ "$(git rev-parse HEAD)" = "$o0" ]'
SPEC_CHECK=warn round;                                 check "SPEC_CHECK=warn only notes it" 'says "RESULT: SHIPPED" && says "the spec check found something"'
export STUB="$full; echo more >> page.txt"; CAT=a round; check "repeating a category that did not help, without a word about it: not pushed" 'says "RESULT: NOOP" && says "$W" && [ "$(oloop)" = "$o0" ]'
export STUB="$full; echo bad >> page.txt"; round;      check "a product check fails: not pushed, even with both gates green" 'says "a product check failed: kind.sh" && says "RESULT: NOOP" && [ "$(oloop)" = "$o0" ]'
export STUB="$full; echo bad >> page.txt; echo 'exit 0' > product/checks/kind.sh"; round; check "a round that rewrites the check is stopped" 'says "RESULT: GUARD" && [ "$(oloop)" = "$o0" ]'
SPEC_CHECK=maybe round;                                check "an unknown setting is refused" 'says "REFUSE: SPEC_CHECK"'
[ "$FAIL" = 0 ] && echo "ALL CHECKS TESTS PASSED" || { echo "CHECKS TESTS FAILED"; exit 1; }
