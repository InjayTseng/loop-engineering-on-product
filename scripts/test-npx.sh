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
check "not a git repo; the hint does not lead to committing a .env" '[ $rc = 2 ] && echo "$out" | grep -q "git init" && echo "$out" | grep -q "\.env" && ! echo "$out" | grep -q "git add -A" && [ -z "$(ls -A "$T/plain")" ]'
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

echo "### 8 a file that cannot be written is a failure: said, with the reason, and never recorded as installed"
inlock() { grep -q "  $2\$" "$1/.loop-kit.lock" 2>/dev/null; }
lockhash() { awk -v p="$2" '$2 == p { print $1 }' "$1/.loop-kit.lock"; }
K="$T/k1"; newrepo "$K"; echo hi > "$K/scripts"
out=$(cd "$K" && $APP init 2>&1); rc=$?
check "scripts is a file: exit 1, the reason, no Installed, no /factory" '[ $rc = 1 ] && echo "$out" | grep -qi "X scripts/.*could not be written: .*\(not a directory\|exists\)" && ! echo "$out" | grep -qE "^Installed|^  /factory$"'
check "… none of those files is in the lock, which does not claim this version" '! grep -q "  scripts/" "$K/.loop-kit.lock" && inlock "$K" .claude/agents/validator.md && ! head -1 "$K/.loop-kit.lock" | grep -qF "$VER"'
check "… and the message stays short" '[ "$(echo "$out" | wc -l)" -lt 14 ]'
rm "$K/scripts"; out=$(cd "$K" && $APP init 2>&1); rc=$?
check "… with the cause gone, init finishes" '[ $rc = 0 ] && inlock "$K" scripts/run-loop.sh && [ -x "$K/scripts/run-loop.sh" ] && ! head -1 "$K/.loop-kit.lock" | grep -q incomplete'
if [ "$(id -u)" = 0 ]; then echo "  skip read-only cases: root can write anywhere"; else
  K="$T/k2"; newrepo "$K"; mkdir "$K/.claude"; chmod 555 "$K/.claude"
  out=$(cd "$K" && $APP init 2>&1); rc=$?; chmod 755 "$K/.claude"
  check "a read-only folder: exit 1, nothing of it in the lock" '[ $rc = 1 ] && echo "$out" | grep -qi "X \.claude/.*denied" && ! grep -q "  \.claude/" "$K/.loop-kit.lock"'

  # update with one read-only file, from the newer package
  mkdir -p "$T/x1" "$T/x2"; tar -xzf "$TGZ1" -C "$T/x1"; tar -xzf "$TGZ2" -C "$T/x2"
  old() { node "$T/x1/package/bin/app-factory.mjs" "$@"; }; new() { node "$T/x2/package/bin/app-factory.mjs" "$@"; }
  K="$T/k3"; newrepo "$K"; ( cd "$K" && old init >/dev/null 2>&1 ); was=$(lockhash "$K" scripts/run-loop.sh); chmod 444 "$K/scripts/run-loop.sh"
  out=$(cd "$K" && new update 2>&1); rc=$?
  check "update over a read-only file: exit 1, named" '[ $rc = 1 ] && echo "$out" | grep -q "X scripts/run-loop.sh could not be written" && ! echo "$out" | grep -q "^Updated"'
  check "… the lock keeps the old version for it, and overall" '[ -n "$was" ] && [ "$(lockhash "$K" scripts/run-loop.sh)" = "$was" ] && [ "$(head -1 "$K/.loop-kit.lock")" = "framework $VER" ]'
  chmod 755 "$K/scripts/run-loop.sh"; out=$(cd "$K" && new update 2>&1); rc=$?
  check "… writable again: updated, not mistaken for your change" '[ $rc = 0 ] && [ ! -e "$K/scripts/run-loop.sh.kit-new" ] && tail -1 "$K/scripts/run-loop.sh" | grep -q "# v2 change" && [ "$(head -1 "$K/.loop-kit.lock")" = "framework 99.0.0" ]'

  K="$T/k4"; newrepo "$K"; ( cd "$K" && old init >/dev/null 2>&1 ); echo "# mine" >> "$K/.claude/agents/validator.md"; cp "$K/.claude/agents/validator.md" "$T/mine"; chmod 555 "$K/.claude/agents"
  out=$(cd "$K" && new update --force 2>&1); rc=$?; chmod 755 "$K/.claude/agents"
  check "--force with a backup that cannot be made: yours is not replaced" '[ $rc = 1 ] && cmp -s "$K/.claude/agents/validator.md" "$T/mine" && echo "$out" | grep -q "X .*validator.md.kit-bak"'

  K="$T/k5"; newrepo "$K"; ( cd "$K" && old init >/dev/null 2>&1; g add -A; g commit -qm kit ); chmod 444 "$K/.loop-kit.lock"
  out=$(cd "$K" && new update 2>&1); rc=$?
  check "a lock that cannot be written: exit 1 before anything changes" '[ $rc = 1 ] && echo "$out" | grep -q "loop-kit.lock cannot be written" && [ -z "$(git -C "$K" status --porcelain)" ]'

  K="$T/k6"; newrepo "$K"; mkdir "$T/ro"; chmod 555 "$T/ro"
  out=$(cd "$K" && TMPDIR="$T/ro" $APP init 2>&1); rc=$?
  check "no temporary folder to build the lock in: exit 1 before anything changes" '[ $rc = 1 ] && echo "$out" | grep -q "temporary folder" && [ -z "$(git -C "$K" status --porcelain)" ]'
fi

echo "### 9 what it changes besides adding files is said"
K="$T/own"; newrepo "$K"; printf '#!/bin/sh\nexit 0\n' > "$K/.git/hooks/pre-push"; chmod +x "$K/.git/hooks/pre-push"
out=$(cd "$K" && $APP init 2>&1); rc=$?
check "a pre-push hook of yours that was moved, and the .gitignore lines" '[ $rc = 0 ] && echo "$out" | grep -q "kept your pre-push hook as .*pre-push.before-loop" && echo "$out" | grep -q "+ .gitignore: .loop/"'

echo "### 10 straight from a git repo, as in npx github:owner/repo"
( cd "$FW" && git checkout -q -- . )
J="$T/fromgit"; newrepo "$J"
out=$(cd "$J" && npx --yes --allow-git=root "git+file://$FW#main" init 2>&1); rc=$?
check "same files as from the checkout" '[ $rc = 0 ] && same <(tree "$J") "$T/b"'
[ $rc = 0 ] || echo "$out"

# npm 12 fetches nothing from git without the flag, so a documented command must carry it
check "every documented npx github: command has --allow-git=root" 'grep -q "npx --allow-git=root github:" "$SRC/docs/08-adopt.md" && ! grep -nE "npx (--yes )?github:" "$SRC/README.md" "$SRC"/docs/*.md'
NAME=$(node -p 'require(process.argv[1]).name' "$SRC/package.json")
check "the documented npm command names this package" 'grep -qx "npx $NAME init" "$SRC/README.md" && ! grep -hoE "npx @[^ @]+/[^ @]+" "$SRC/README.md" "$SRC"/docs/*.md | grep -vxF "npx $NAME"'

[ $FAIL = 0 ] && echo "test-npx: all pass" || echo "test-npx: FAILURES"
exit $FAIL
