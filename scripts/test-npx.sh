#!/usr/bin/env bash
# test-npx.sh — tests for the npm package: pack it, install it with npx the way a person would, and compare the
# result with an install from the checkout. Needs npm; the package has no dependencies, so nothing is downloaded.
# Usage: bash scripts/test-npx.sh        (exit 0 = all pass)
set -u
SRC="$(cd "$(dirname "$0")/.." && pwd)"
T="$(cd "$(mktemp -d)" && pwd -P)"; trap 'rm -rf "$T"' EXIT
FAIL=0
ok()   { echo "  ok   $1"; }
bad()  { echo "  FAIL $1"; FAIL=1; }
check() { if eval "$2"; then ok "$1"; else bad "$1"; fi; }
g() { git -c user.name=t -c user.email=t@t -c commit.gpgsign=false "$@"; }
newrepo() { mkdir -p "$1" && ( cd "$1" && git init -q && g commit -q --allow-empty -m init ); }
# a private npm cache, so nothing here comes from (or stays in) this machine's; no update notices, no network needed
export npm_config_cache="$T/npm" npm_config_update_notifier=false npm_config_audit=false npm_config_fund=false
VER="$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).version' "$SRC/package.json")"

# the framework as a repo of its own, from the files git knows or would add; plus a stray node_modules, as after `npm ci`
FW="$T/fw"; mkdir -p "$FW"
( cd "$SRC" && git ls-files -z --cached --others --exclude-standard | while IFS= read -r -d '' f; do [ ! -e "$f" ] || printf '%s\0' "$f"; done | tar --null -T - -cf - ) | tar -xf - -C "$FW"
( cd "$FW" && git init -q -b main && g add -A && g commit -qm v1 )
mkdir -p "$FW/scripts/jev/node_modules/x" "$FW/scripts/eval/node_modules/x"; echo 1 > "$FW/scripts/jev/node_modules/x/i.js"; echo 1 > "$FW/scripts/eval/node_modules/x/i.js"
pack() { ( cd "$FW" && npm pack --silent --pack-destination "$1" >/dev/null 2>"$T/pack.err" ) || cat "$T/pack.err"; }
mkdir -p "$T/v1" "$T/v2"; pack "$T/v1"; TGZ1="$(ls "$T"/v1/*.tgz)"
# (--package: npx takes a bare absolute path for a program to run)
npx1() { npx --yes --package="$TGZ1" app-factory "$@"; }
tree() { ( cd "$1" && find . -path ./.git -prune -o -type f ! -name .loop-kit.lock -print | LC_ALL=C sort | while IFS= read -r f; do
  x=-; [ -x "$f" ] && x=x; echo "$x $(cksum < "$f") $f"; done; sed 1d .loop-kit.lock ); }

same() { diff "$1" "$2" > "$T/diff" || { head -10 "$T/diff"; return 1; }; }

echo "### 1 what is in the package"
tar -tzf "$TGZ1" > "$T/list"
check "no node_modules, no tests of the framework itself, no docs or examples" '! grep -qE "node_modules|scripts/(test-(kit|npx|factory|doctor|checks)|try)\.sh|package/(docs|examples|\.github|\.loop)/" "$T/list"'
check "no install scripts: installing runs nothing by itself" 'node -e '"'"'const s=JSON.parse(require("fs").readFileSync(process.argv[1])).scripts||{};process.exit(["preinstall","install","postinstall","prepare"].some(k=>s[k])?1:0)'"'"' "$FW/package.json"'

echo "### 2 npx … init gives exactly what an install from the checkout gives"
A="$T/app"; B="$T/ref"; newrepo "$A"; newrepo "$B"
out=$(cd "$A" && npx1 init 2>&1); rc=$?
"$FW/scripts/loop-kit.sh" install "$B" >/dev/null 2>&1
check "exit 0" '[ $rc = 0 ]'
tree "$A" > "$T/a"; tree "$B" > "$T/b"
check "same files, contents, executable bits and lock lines ($(grep -c . "$T/b") lines)" '[ -s "$T/b" ] && same "$T/a" "$T/b"'
check "the pre-push hook is installed" 'cmp -s "$A/.git/hooks/pre-push" "$B/.git/hooks/pre-push"'
check "the lock records the package version" '[ "$(head -1 "$A/.loop-kit.lock")" = "framework $VER" ]'
check "short, and ends with the one next step" '[ "$(echo "$out" | wc -l)" -lt 12 ] && echo "$out" | tail -3 | grep -q "^  /factory$"'
( cd "$A" && g add -A && g commit -qm kit )
out=$(cd "$A" && npx1 init 2>&1); rc=$?
check "a second init changes nothing" '[ $rc = 0 ] && [ -z "$(git -C "$A" status --porcelain)" ]'

out=$(cd "$A" && npx1 init --verbose 2>&1)
check "the guide it names exists for a package install: a link, not a missing file" 'echo "$out" | grep -q "https://github.com/.*/docs/08-adopt.md has the details"'

echo "### 3 with --with-bench too"
C="$T/bench"; D="$T/benchref"; newrepo "$C"; newrepo "$D"
( cd "$C" && npx1 init --with-bench >/dev/null 2>&1 ); "$FW/scripts/loop-kit.sh" install "$D" --with-bench >/dev/null 2>&1
rm -rf "$D"/scripts/*/node_modules
check "same files as from the checkout" 'same <(tree "$C") <(tree "$D")'

echo "### 4 update from a newer package"
echo "# v2 change" >> "$FW/scripts/run-loop.sh"; echo "# v2 change" >> "$FW/.claude/agents/validator.md"
printf 'NEW_KNOB="1"\n' >> "$FW/loop.config.env"
sed 's/^  "version": .*/  "version": "99.0.0",/' "$FW/package.json" > "$T/p" && cp "$T/p" "$FW/package.json"
pack "$T/v2"; TGZ2="$(ls "$T"/v2/*.tgz)"
echo "# mine" >> "$A/.claude/agents/validator.md"; ( cd "$A" && g commit -qam mine )
out=$(cd "$A" && npx --yes --package="$TGZ2" app-factory status 2>&1)
check "status changes nothing" '[ -z "$(git -C "$A" status --porcelain)" ] && echo "$out" | grep -q "nothing changed"'
out=$(cd "$A" && npx --yes --package="$TGZ2" app-factory update 2>&1); rc=$?
check "exit 3, and the file to merge is named" '[ $rc = 3 ] && echo "$out" | grep -q "validator.md.kit-new"'
check "your version is kept, the rest is updated" 'tail -1 "$A/.claude/agents/validator.md" | grep -q "# mine" && tail -1 "$A/scripts/run-loop.sh" | grep -q "# v2 change"'
check "the new config key is shown" 'echo "$out" | grep -q "NEW_KNOB=\"1\""'
check "the lock has the new version" 'head -1 "$A/.loop-kit.lock" | grep -q "^framework 99.0.0$"'

echo "### 5 where it refuses, it says why and writes nothing"
APP="node $SRC/bin/app-factory.mjs"
mkdir -p "$T/plain"; out=$(cd "$T/plain" && $APP init 2>&1); rc=$?
check "not a git repo" '[ $rc = 2 ] && echo "$out" | grep -q "git init" && [ -z "$(ls -A "$T/plain")" ]'
H="$T/home"; newrepo "$H"; mkdir -p "$H/project"; out=$(cd "$H/project" && HOME="$H" $APP init 2>&1); rc=$?
check "the only repo around is the home folder" '[ $rc = 2 ] && [ ! -e "$H/loop.config.env" ] && echo "$out" | grep -q "home folder"'
E1="$T/fresh"; newrepo "$E1"; out=$(cd "$E1" && $APP update 2>&1); rc=$?
check "update before init" '[ $rc = 2 ] && echo "$out" | grep -q "run init first" && [ -z "$(git -C "$E1" status --porcelain)" ]'
out=$(cd "$E1" && $APP init --frce 2>&1); rc=$?
check "a mistyped option" '[ $rc = 2 ] && [ -z "$(git -C "$E1" status --porcelain)" ]'
out=$(cd "$SRC" && $APP init 2>&1); rc=$?
check "the framework itself" '[ $rc = 2 ] && echo "$out" | grep -q "framework itself"'

echo "### 6 from a subfolder, with something in the way"
F="$T/my app"; newrepo "$F"; mkdir -p "$F/src" "$F/.claude/agents"; echo mine > "$F/.claude/agents/validator.md"
out=$(cd "$F/src" && $APP init 2>&1); rc=$?
check "installs at the top of the repo and says so" '[ -f "$F/loop.config.env" ] && [ ! -e "$F/src/loop.config.env" ] && echo "$out" | grep -qF "Using the top of the git repo: $F"'
check "your file is kept; not ready, so no /factory yet" '[ $rc = 3 ] && [ "$(cat "$F/.claude/agents/validator.md")" = mine ] && echo "$out" | grep -q "Not ready yet" && ! echo "$out" | grep -q "^  /factory$"'
G="$T/hooks"; newrepo "$G"; git -C "$G" config core.hooksPath .husky
out=$(cd "$G" && $APP init 2>&1); rc=$?
check "a hook that cannot be installed is explained" '[ $rc = 3 ] && echo "$out" | grep -q "core.hooksPath" && echo "$out" | grep -q "Not ready yet"'

echo "### 7 a package folder inside someone else's repo does not take that repo's commit as its version"
N="$T/outer"; newrepo "$N"; tar -xzf "$TGZ1" -C "$N"; I="$T/inner"; newrepo "$I"
( cd "$I" && node "$N/package/bin/app-factory.mjs" init >/dev/null 2>&1 )
check "version is the package's" '[ "$(head -1 "$I/.loop-kit.lock")" = "framework $VER" ]'

echo "### 8 straight from a git repo, as in npx github:owner/repo"
( cd "$FW" && git checkout -q -- . )
J="$T/fromgit"; newrepo "$J"
out=$(cd "$J" && npx --yes "git+file://$FW#main" init 2>&1); rc=$?
check "same files as from the checkout" '[ $rc = 0 ] && same <(tree "$J") "$T/b"'
[ $rc = 0 ] || echo "$out"

[ $FAIL = 0 ] && echo "test-npx: all pass" || echo "test-npx: FAILURES"
exit $FAIL
