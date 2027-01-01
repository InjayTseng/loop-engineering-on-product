#!/usr/bin/env bash
# test-kit.sh — tests for scripts/loop-kit.sh: install into a fresh repo, then update it from a "newer"
# framework (a throwaway copy of this checkout with a few files changed).
# Usage: bash scripts/test-kit.sh        (exit 0 = all pass)
set -u
SRC="$(cd "$(dirname "$0")/.." && pwd)"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
FAIL=0
ok()   { echo "  ok   $1"; }
bad()  { echo "  FAIL $1"; FAIL=1; }
check() { if eval "$2"; then ok "$1"; else bad "$1"; fi; }
newrepo() { mkdir -p "$1" && ( cd "$1" && git init -q && git -c user.name=t -c user.email=t@t commit -q --allow-empty -m init ); }

# the "newer" framework: a copy of this checkout, as its own git repo
FW="$T/fw"; mkdir -p "$FW"; ( cd "$SRC" && git ls-files -z | xargs -0 -I{} cp --parents {} "$FW/" 2>/dev/null ) \
  || rsync -a --exclude .git --exclude node_modules --exclude .loop "$SRC/" "$FW/"
[ -f "$FW/scripts/run-loop.sh" ] || rsync -a --exclude .git --exclude node_modules --exclude .loop "$SRC/" "$FW/"
( cd "$FW" && git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm v1 )

echo "### 1 install into a fresh repo"
A="$T/app"; newrepo "$A"
out=$("$FW/scripts/loop-kit.sh" install "$A" 2>&1); rc=$?
check "exit 0" '[ $rc = 0 ]'
check "driver, gate log, agents and spec copied" '[ -f "$A/scripts/run-loop.sh" ] && [ -f "$A/scripts/gate-log.sh" ] && [ -f "$A/.claude/agents/validator.md" ] && [ -f "$A/.claude/tasks/innovation_loop.md" ]'
check "shell scripts and node entry points are executable" '[ -x "$A/scripts/run-loop.sh" ] && [ -x "$A/scripts/jev/jev.mjs" ] && [ -x "$A/scripts/adapters/ios-shot.sh" ]'
check "loop-kit.sh itself is not copied" '[ ! -e "$A/scripts/loop-kit.sh" ]'
check "your files created (config, positioning, state, ledger, backlog)" '[ -f "$A/loop.config.env" ] && [ -f "$A/product/positioning.md" ] && [ -f "$A/.claude/tasks/_idea_ledger.md" ]'
check "lock records the framework version and every framework file" 'head -1 "$A/.loop-kit.lock" | grep -q "^framework [0-9a-f]" && grep -q "  scripts/run-loop.sh$" "$A/.loop-kit.lock"'
check "pre-push hook installed" 'grep -q "refs/heads/main)" "$A/.git/hooks/pre-push"'
check "examples/ and docs/ are not copied into the product" '[ ! -e "$A/examples" ] && [ ! -e "$A/docs" ]'

echo "### 2 install never overwrites a file you already have"
B="$T/app2"; newrepo "$B"; echo 'PRODUCT="mine"' > "$B/loop.config.env"
"$FW/scripts/loop-kit.sh" install "$B" >/dev/null 2>&1
check "existing loop.config.env untouched" '[ "$(cat "$B/loop.config.env")" = "PRODUCT=\"mine\"" ]'

echo "### 3 update: unchanged files move on, your edits are kept, modes restored, config keys listed"
echo "# v2 change" >> "$FW/scripts/run-loop.sh"
echo "# v2 change" >> "$FW/.claude/agents/validator.md"
printf 'NEW_KNOB="1"            # added in v2\n' >> "$FW/loop.config.env"
( cd "$FW" && git -c user.name=t -c user.email=t@t commit -qam v2 )
echo "# my house rule" >> "$A/.claude/agents/validator.md"          # a local customisation
chmod -x "$A/scripts/jev/jev.mjs"                                     # a sync that dropped the bit
echo 'PRODUCT="my app"' >> "$A/loop.config.env"                      # your config
cp "$A/.claude/agents/validator.md" "$T/validator.mine"
out=$("$FW/scripts/loop-kit.sh" update "$A" 2>&1); rc=$?
check "exit 3: something needs a merge" '[ $rc = 3 ]'
check "an unchanged framework file is updated" 'tail -1 "$A/scripts/run-loop.sh" | grep -q "# v2 change"'
check "a file you changed is left as yours" 'cmp -s "$A/.claude/agents/validator.md" "$T/validator.mine"'
check "… and the new version waits next to it as .kit-new" 'tail -1 "$A/.claude/agents/validator.md.kit-new" | grep -q "# v2 change"'
check "the dropped executable bit is restored" '[ -x "$A/scripts/jev/jev.mjs" ]'
check "your loop.config.env is untouched" 'tail -1 "$A/loop.config.env" | grep -q "my app"'
check "the new config key is listed, not written" 'echo "$out" | grep -q "NEW_KNOB=\"1\"" && ! grep -q NEW_KNOB "$A/loop.config.env"'
check "the summary says what happened" 'echo "$out" | grep -qE "1 updated, .* 1 executable bits restored, 1 kept"'

echo "### 4 a second update after merging: the merged file is treated as yours until it matches"
out=$("$FW/scripts/loop-kit.sh" update "$A" 2>&1); rc=$?
check "still kept (you have not merged yet)" '[ $rc = 3 ] && [ -f "$A/.claude/agents/validator.md.kit-new" ]'
cp "$A/.claude/agents/validator.md.kit-new" "$A/.claude/agents/validator.md"; rm "$A/.claude/agents/validator.md.kit-new"
out=$("$FW/scripts/loop-kit.sh" update "$A" 2>&1); rc=$?
check "after taking the new version, update is clean" '[ $rc = 0 ] && echo "$out" | grep -q "0 kept"'

echo "### 5 --force replaces your change and keeps a backup"
echo "# mine again" >> "$A/.claude/agents/validator.md"; cp "$A/.claude/agents/validator.md" "$T/validator.mine2"
echo "# v3" >> "$FW/.claude/agents/validator.md"; ( cd "$FW" && git -c user.name=t -c user.email=t@t commit -qam v3 )
"$FW/scripts/loop-kit.sh" update "$A" --force >/dev/null 2>&1
check "replaced with the framework's version" 'tail -1 "$A/.claude/agents/validator.md" | grep -q "# v3"'
check "yours saved as .kit-bak" 'cmp -s "$A/.claude/agents/validator.md.kit-bak" "$T/validator.mine2"'

echo "### 6 status changes nothing; a repo adopted by hand (no lock) is handled safely"
C="$T/hand"; newrepo "$C"; mkdir -p "$C/scripts"
cp "$FW/scripts/gate-log.sh" "$C/scripts/"                        # identical copy
printf '#!/usr/bin/env bash\necho old driver\n' > "$C/scripts/run-loop.sh"   # an old, differing copy
before=$(cd "$C" && find . -path ./.git -prune -o -type f -print | sort | xargs shasum 2>/dev/null)
"$FW/scripts/loop-kit.sh" status "$C" >/dev/null 2>&1
after=$(cd "$C" && find . -path ./.git -prune -o -type f -print | sort | xargs shasum 2>/dev/null)
check "status wrote nothing" '[ "$before" = "$after" ]'
out=$("$FW/scripts/loop-kit.sh" update "$C" 2>&1); rc=$?
check "without a lock, a differing file is never overwritten" 'grep -q "old driver" "$C/scripts/run-loop.sh" && [ -f "$C/scripts/run-loop.sh.kit-new" ]'
check "an identical file is simply recorded" 'grep -q "  scripts/gate-log.sh$" "$C/.loop-kit.lock"'

tree() { ( cd "$1" && find . -path ./.git -prune -o -type f -print | LC_ALL=C sort | while IFS= read -r f; do
  printf '%s %s %s\n' "$(shasum "$f" | cut -c1-40)" "$(ls -l "$f" | cut -c1-10)" "$f"; done ); }   # path, content and mode of every file

echo "### 7 status --force is refused and changes nothing"
echo "# mine, for status" >> "$A/.claude/agents/validator.md"
echo "# v4" >> "$FW/.claude/agents/validator.md"; ( cd "$FW" && git -c user.name=t -c user.email=t@t commit -qam v4 )
before=$(tree "$A")
out=$("$FW/scripts/loop-kit.sh" status "$A" --force 2>&1); rc=$?
check "status --force exits 2 and says why" '[ $rc = 2 ] && echo "$out" | grep -q "does not take --force"'
check "status --force leaves the tree byte-identical (no .kit-bak, no overwrite)" '[ "$before" = "$(tree "$A")" ]'
out=$("$FW/scripts/loop-kit.sh" status "$A" 2>&1)
check "plain status still reports the pending change, and writes nothing" 'echo "$out" | grep -q "? .claude/agents/validator.md" && [ "$before" = "$(tree "$A")" ]'

echo "### 8 .gitignore gets .loop/ and .claude/settings.local.json, once"
G="$T/gi"; newrepo "$G"; printf 'node_modules/' > "$G/.gitignore"          # no trailing newline
out=$("$FW/scripts/loop-kit.sh" install "$G" 2>&1)
check "both entries added" 'grep -qx ".loop/" "$G/.gitignore" && grep -qx ".claude/settings.local.json" "$G/.gitignore"'
check "the existing last line is kept intact" 'grep -qx "node_modules/" "$G/.gitignore"'
check "install says what it added" 'echo "$out" | grep -q "+ .gitignore: .loop/ (added)" && echo "$out" | grep -q "+ .gitignore: .claude/settings.local.json (added)"'
"$FW/scripts/loop-kit.sh" install "$G" >/dev/null 2>&1; "$FW/scripts/loop-kit.sh" update "$G" >/dev/null 2>&1
check "a second install and an update add no duplicate" '[ "$(grep -cx ".loop/" "$G/.gitignore")" = 1 ] && [ "$(grep -cx ".claude/settings.local.json" "$G/.gitignore")" = 1 ]'
H="$T/gi2"; newrepo "$H"; printf '/.loop\n' > "$H/.gitignore"
"$FW/scripts/loop-kit.sh" install "$H" >/dev/null 2>&1
check "an equivalent existing entry (/.loop) counts; only the missing one is appended" '! grep -qx ".loop/" "$H/.gitignore" && grep -qx ".claude/settings.local.json" "$H/.gitignore"'
U="$T/gi-old"; newrepo "$U"; "$FW/scripts/loop-kit.sh" install "$U" >/dev/null 2>&1
printf 'build/\n' > "$U/.gitignore"                                   # as a repo installed before this existed
out=$("$FW/scripts/loop-kit.sh" update "$U" 2>&1)
check "update adds the entries to a repo installed before this existed" 'grep -qx ".loop/" "$U/.gitignore" && grep -qx ".claude/settings.local.json" "$U/.gitignore" && grep -qx "build/" "$U/.gitignore" && echo "$out" | grep -q "+ .gitignore: .loop/ (added)" && echo "$out" | grep -q "+ .gitignore: .claude/settings.local.json (added)"'
I="$T/gi3"; newrepo "$I"
out=$("$FW/scripts/loop-kit.sh" status "$I" 2>&1)
check "status reports the missing entries without writing .gitignore" 'echo "$out" | grep -q "+ .gitignore: .loop/ (would be added)" && [ ! -e "$I/.gitignore" ]'

echo "### 9 install is lean by default; --with-bench adds the bench and red-team"
L="$T/lean"; newrepo "$L"; out=$("$FW/scripts/loop-kit.sh" install "$L" 2>&1)
check "no bench or red-team files" '[ ! -e "$L/scripts/eval/bench.mjs" ] && [ ! -e "$L/scripts/eval/bench" ] && [ -z "$(ls "$L/scripts/eval" | grep redteam)" ] && [ ! -e "$L/scripts/eval/package.json" ]'
check "label-outcomes and baseline are installed" '[ -f "$L/scripts/eval/label-outcomes.mjs" ] && [ -f "$L/scripts/eval/baseline.mjs" ]'
check "the lock lists no bench file" '! grep -qE "  scripts/eval/(bench|redteam|test/bench|test/redteam|package)" "$L/.loop-kit.lock"'
check "the copied driver names no excluded file" '! grep -qE "bench|redteam" "$L/scripts/run-loop.sh"'
K="$T/lb"; newrepo "$K"; printf 'LOOP_BRANCH=loop-v3   # unquoted, with a comment\n' > "$K/loop.config.env"
outk=$("$FW/scripts/loop-kit.sh" install "$K" 2>&1)
check "the loop branch in next steps is read without a trailing comment" 'echo "$outk" | grep -q "git checkout -b loop-v3   (the loop branch"'
check "next steps point at the adopt guide in the framework checkout" 'echo "$out" | grep -q "$FW/docs/08-adopt.md"'
check "next steps are printed in order" 'echo "$out" | tr "\n" " " | grep -q "git checkout -b loop .*loop.config.env.*install-hooks.sh .*/audit .*/position .*/loop-once .*scripts/run-loop.sh"'
W="$T/bench"; newrepo "$W"; "$FW/scripts/loop-kit.sh" install "$W" --with-bench >/dev/null 2>&1
check "--with-bench installs bench, red-team and package files" '[ -f "$W/scripts/eval/bench.mjs" ] && [ -d "$W/scripts/eval/bench/cases" ] && [ -f "$W/scripts/eval/redteam.mjs" ] && [ -x "$W/scripts/eval/redteam-tee.sh" ] && [ -f "$W/scripts/eval/package.json" ]'
check "… and records them in the lock" 'grep -q "  scripts/eval/bench.mjs$" "$W/.loop-kit.lock"'

echo "### 10 update without --with-bench over an older install that has the bench: left, not deleted"
oldbench=$(shasum "$W/scripts/eval/bench.mjs"); oldline=$(grep "  scripts/eval/bench.mjs$" "$W/.loop-kit.lock")
echo "// v5" >> "$FW/scripts/eval/bench.mjs"; ( cd "$FW" && git -c user.name=t -c user.email=t@t commit -qam v5 )
out=$("$FW/scripts/loop-kit.sh" update "$W" 2>&1); rc=$?
check "update exits 0" '[ $rc = 0 ]'
check "the bench files are still there, unchanged" '[ "$(shasum "$W/scripts/eval/bench.mjs")" = "$oldbench" ] && [ -f "$W/scripts/eval/redteam.mjs" ] && [ ! -e "$W/scripts/eval/bench.mjs.kit-new" ]'
check "their lock lines are kept as before" '[ "$(grep "  scripts/eval/bench.mjs$" "$W/.loop-kit.lock")" = "$oldline" ] && grep -q "  scripts/eval/redteam.mjs$" "$W/.loop-kit.lock"'
check "update says it left them" 'echo "$out" | grep -q "bench/red-team files from an earlier install left as they are"'
"$FW/scripts/loop-kit.sh" update "$W" --with-bench >/dev/null 2>&1
check "update --with-bench brings them up to date" 'tail -1 "$W/scripts/eval/bench.mjs" | grep -q "// v5"'

echo "### 11 install keeps files and hooks you already have (v3.3)"
P="$T/own"; newrepo "$P"; mkdir -p "$P/scripts/dashboard"; echo '<h1>mine</h1>' > "$P/scripts/dashboard/index.html"
printf '#!/bin/sh\necho "$@" > "$(git rev-parse --show-toplevel)/hook.args"; cat > "$(git rev-parse --show-toplevel)/hook.in"; [ ! -e "$(git rev-parse --show-toplevel)/block" ]\n' > "$P/.git/hooks/pre-push"; chmod +x "$P/.git/hooks/pre-push"
cp "$P/.git/hooks/pre-push" "$T/hook.mine"
out=$("$FW/scripts/loop-kit.sh" install "$P" 2>&1); rc=$?
check "a same-named file is kept, the framework's version waits as .kit-new, exit 3" '[ $rc = 3 ] && grep -q mine "$P/scripts/dashboard/index.html" && cmp -s "$P/scripts/dashboard/index.html.kit-new" "$FW/scripts/dashboard/index.html"'
check "the conflict is listed before anything is written, and the end says NOT READY" 'echo "$out" | sed -n 1,2p | grep -q "scripts/dashboard/index.html" && echo "$out" | grep -q "NOT READY: 1 framework file"'
check "your hook is kept byte for byte" 'cmp -s "$P/.git/hooks/pre-push.before-loop" "$T/hook.mine"'
git init -q --bare "$T/own.git"; ( cd "$P" && git remote add origin "$T/own.git" && git branch -M main && git checkout -q -b loop )
push() { ( cd "$P" && rm -f hook.args hook.in && git push -q origin "$@" ) >/dev/null 2>&1; }
check "a loop push runs your hook, with its arguments and stdin" 'push loop && grep -q "^origin $T/own.git" "$P/hook.args" && grep -q "refs/heads/loop" "$P/hook.in"'
touch "$P/block"; ( cd "$P" && git -c user.name=t -c user.email=t@t commit -q --allow-empty -m two )
check "your hook can still refuse a push" '! push loop && [ -e "$P/hook.args" ]'; rm "$P/block"
check "the live branch is refused" '! push main'
check "a round's own push is refused" '! ( cd "$P" && LOOP_NO_PUSH=1 git push -q origin loop ) 2>/dev/null'
h1=$(shasum "$P/.git/hooks/pre-push" "$P/.git/hooks/pre-push.before-loop"); "$FW/scripts/loop-kit.sh" install "$P" >/dev/null 2>&1
check "a second install changes neither hook nor your file" '[ "$h1" = "$(shasum "$P/.git/hooks/pre-push" "$P/.git/hooks/pre-push.before-loop")" ] && grep -q mine "$P/scripts/dashboard/index.html"'
echo "echo my extra check" >> "$P/.git/hooks/pre-push"; h2=$(shasum "$P/.git/hooks/pre-push")
out=$("$P/scripts/install-hooks.sh" 2>&1); rc=$?
check "an edited loop hook is not overwritten: stops and says where checks go" '[ $rc = 1 ] && [ "$h2" = "$(shasum "$P/.git/hooks/pre-push")" ] && echo "$out" | grep -q "pre-push.before-loop"'
"$FW/scripts/loop-kit.sh" install "$P" --force >/dev/null 2>&1
check "install --force replaces the file and keeps yours as .kit-bak" 'grep -q mine "$P/scripts/dashboard/index.html.kit-bak" && cmp -s "$P/scripts/dashboard/index.html" "$FW/scripts/dashboard/index.html"'
Q="$T/husky"; newrepo "$Q"; mkdir "$Q/.husky"; echo '# husky' > "$Q/.husky/pre-push"; git -C "$Q" config core.hooksPath .husky
out=$("$FW/scripts/loop-kit.sh" install "$Q" 2>&1); rc=$?
check "a tracked or shared hooks path (husky) is left alone: stops, exit 3, says how" '[ $rc = 3 ] && [ "$(cat "$Q/.husky/pre-push")" = "# husky" ] && echo "$out" | grep -q -- "--print" && echo "$out" | grep -q "NOT READY: the pre-push hook"'
V="$T/oldhook"; newrepo "$V"; printf '#!/bin/sh\n# Installed by scripts/install-hooks.sh — older\nexit 0\n' > "$V/.git/hooks/pre-push"; "$FW/scripts/loop-kit.sh" install "$V" >/dev/null 2>&1
check "a loop hook from before v3.3 is replaced, with a copy kept" 'grep -q loop-hook-seal "$V/.git/hooks/pre-push" && ls "$V/.git/hooks/" | grep -q "pre-push.loop-bak"'

echo "### 12 the project's own test runner finds the project's own tests, and none of the framework's"
# names a runner collects by itself (Vitest, Jest, Bun, node --test): *.test.*, *.spec.*, and anything under test/ or __tests__/
collected() { ( cd "$1" && find . -path ./.git -prune -o -type f -print | grep -E '(\.|-|_)(test|spec)\.[cm]?[jt]sx?$|/(test|__tests__)/' ); }
R="$T/runner"; newrepo "$R"; echo 'require("node:test")("mine", () => {})' > "$R/mine.test.cjs"
"$FW/scripts/loop-kit.sh" install "$R" >/dev/null 2>&1
check "after an install only the project's own test file is there" '[ "$(collected "$R")" = ./mine.test.cjs ]'
# (only when nothing else is there: otherwise it would run the framework's whole suite here)
check "… and node --test runs that one test and passes" '[ "$(collected "$R")" = ./mine.test.cjs ] && ( cd "$R" && node --test --test-reporter=tap > "$T/tap" 2>&1 ) && grep -q "^# tests 1$" "$T/tap"'
check "the same with --with-bench" '[ -z "$(collected "$W")" ]'
# an install from before: the test files are there, recorded in the lock
O="$T/oldtests"; newrepo "$O"; "$FW/scripts/loop-kit.sh" install "$O" >/dev/null 2>&1
for f in scripts/dashboard/test/state.test.mjs scripts/dashboard/test/fixture.mjs scripts/eval/test/eval.test.mjs scripts/jev/test/jev.test.mjs; do
  mkdir -p "$O/$(dirname $f)"; cp "$FW/$f" "$O/$f"; grep -q "  $f$" "$O/.loop-kit.lock" || echo "$(shasum -a 256 "$O/$f" | cut -c1-64)  $f" >> "$O/.loop-kit.lock"; done
echo "// mine" >> "$O/scripts/eval/test/eval.test.mjs"; echo "// my own" > "$O/scripts/dashboard/test/own.test.mjs"; cp "$O/.loop-kit.lock" "$T/lock.before"
out=$("$FW/scripts/loop-kit.sh" status "$O" 2>&1)
check "status says what update would remove, and removes nothing" 'echo "$out" | grep -q -- "- scripts/jev/test/jev.test.mjs (.*would be removed" && [ -f "$O/scripts/jev/test/jev.test.mjs" ] && cmp -s "$O/.loop-kit.lock" "$T/lock.before"'
out=$("$FW/scripts/loop-kit.sh" update "$O" 2>&1); rc=$?
check "update removes the ones you have not changed, and says so" '[ $rc = 0 ] && [ ! -e "$O/scripts/jev/test" ] && [ ! -e "$O/scripts/dashboard/test/state.test.mjs" ] && [ ! -e "$O/scripts/dashboard/test/fixture.mjs" ] && echo "$out" | grep -q -- "- scripts/jev/test/jev.test.mjs"'
check "… and drops them from the lock" '! grep -qE "  scripts/(jev|dashboard)/test/" "$O/.loop-kit.lock"'
check "one you changed is kept, named and still in the lock" 'tail -1 "$O/scripts/eval/test/eval.test.mjs" | grep -q "// mine" && echo "$out" | grep -q "? scripts/eval/test/eval.test.mjs" && grep -q "  scripts/eval/test/eval.test.mjs$" "$O/.loop-kit.lock"'
check "a file of yours in the same folder is not touched" '[ "$(cat "$O/scripts/dashboard/test/own.test.mjs")" = "// my own" ]'

echo "### 13 update deletes only inside the repo, and names old test files it has no record of"
oldinstall() {  # $1: an install from before, with all of the framework's test files in the lock
  newrepo "$1"; "$FW/scripts/loop-kit.sh" install "$1" >/dev/null 2>&1
  ( cd "$FW" && find scripts/dashboard/test scripts/eval/test scripts/jev/test -type f ) | while read -r f; do
    mkdir -p "$1/$(dirname "$f")"; cp "$FW/$f" "$1/$f"; echo "$(shasum -a 256 "$1/$f" | cut -c1-64)  $f" >> "$1/.loop-kit.lock"; done; }
count() { find "$1" -name '*.test.mjs' | grep -c .; }
for at in scripts/dashboard/test scripts/jev scripts; do
  X="$T/link-$(basename "$at")"; oldinstall "$X"; mv "$X/$at" "$X.outside"; ln -s "$X.outside" "$X/$at"; n=$(count "$X.outside"); cp "$X/.loop-kit.lock" "$T/lock.before"
  out=$("$FW/scripts/loop-kit.sh" update "$X" 2>&1); rc=$?
  check "$at is a link to outside the repo: nothing there is deleted" '[ "$n" -gt 0 ] && [ "$(count "$X.outside")" = "$n" ]'
  f=scripts/jev/test/jev.test.mjs; [ "$at" = scripts/dashboard/test ] && f=scripts/dashboard/test/state.test.mjs
  check "… and each is named and stays in the lock" '[ $rc = 0 ] && echo "$out" | grep -q "? $f (.*symbolic link" && grep -q "  $f$" "$X/.loop-kit.lock"'
done
check "a link inside the repo is not followed either" '( X="$T/link-in"; oldinstall "$X"; mv "$X/scripts/jev" "$X/jev-real"; ln -s ../jev-real "$X/scripts/jev"; "$FW/scripts/loop-kit.sh" update "$X" >/dev/null 2>&1; [ -f "$X/jev-real/test/jev.test.mjs" ] && [ ! -e "$X/scripts/eval/test" ] )'
ln -s "$T/viaroot" "$T/rootlink"; oldinstall "$T/viaroot"; "$FW/scripts/loop-kit.sh" update "$T/rootlink" >/dev/null 2>&1
check "the repo itself reached through a link: its own old tests are removed" '[ "$(count "$T/viaroot")" = 0 ]'
for how in missing empty "cut short" "a broken hash"; do
  X="$T/lock-$(echo "$how" | tr -d ' ')"; oldinstall "$X"; n=$(count "$X"); L2="$X/.loop-kit.lock"
  case "$how" in missing) rm "$L2" ;; empty) : > "$L2" ;; "cut short") head -3 "$L2" > "$T/l"; cp "$T/l" "$L2" ;; *) sed -E 's/^[0-9a-f]{40}//' "$L2" > "$T/l"; cp "$T/l" "$L2" ;; esac
  st=$("$FW/scripts/loop-kit.sh" status "$X" 2>&1); out=$("$FW/scripts/loop-kit.sh" update "$X" 2>&1)
  check "lock $how: every old test file is kept and named, by status too" '[ "$(count "$X")" = "$n" ] && [ "$(echo "$out" | grep -c "? scripts/.*\.test\.mjs (.*no usable record")" = "$n" ] && [ "$(echo "$st" | grep -c "no usable record")" -ge "$n" ]'
  check "… and not recorded as installed" '! grep -qE "  scripts/(dashboard|eval|jev)/test/" "$X/.loop-kit.lock"'
done

[ "$FAIL" = 0 ] && echo "ALL KIT TESTS PASSED" || { echo "KIT TESTS FAILED"; exit 1; }
