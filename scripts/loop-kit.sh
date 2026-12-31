#!/usr/bin/env bash
# loop-kit.sh — install this framework into a product repo, and update it later without losing local work.
#
# Run it from a checkout of loop-engineering-on-product (the npm package runs it too, through bin/app-factory.mjs):
#   scripts/loop-kit.sh install <repo> [--force] [--with-bench] copy the framework in, create your files, install the hook
#   scripts/loop-kit.sh update  <repo> [--force] [--with-bench] bring framework files up to date
#   scripts/loop-kit.sh status  <repo> [--with-bench]          what update would do; changes nothing (refuses --force)
#   --with-bench also installs the gate bench and red-team eval (scripts/eval/bench*, redteam*), left out by default
#
# Two kinds of files:
#   framework files  scripts, agents, commands, the round spec, templates. Installed and updated here.
#                    <repo>/.loop-kit.lock records the hash of each one as installed. On update, a file you
#                    have NOT changed since is replaced; a file you HAVE changed is left alone and the new
#                    version is written next to it as <file>.kit-new for you to merge (--force replaces it,
#                    keeping yours as <file>.kit-bak). Executable bits are always restored.
#                    Install follows the same rule (v3.3): a file you already have under a framework name is
#                    listed first and kept; an existing pre-push hook is chained, never replaced.
#   your files       loop.config.env, product/, the idea ledger and backlog, research briefs, PRPs. Created on
#                    install only if missing; never touched by update. New config keys the framework gained
#                    are listed for you to add by hand.
#   .gitignore       install and update append `.loop/` and `.claude/settings.local.json` if either is missing
#                    (gate records keep tool output, which can include tokens); status only reports it.
# Lean by default: the runtime needs only label-outcomes.mjs and baseline.mjs from scripts/eval. The bench and the
# red-team (and their jsdom package files) are framework research; --with-bench adds them. An update
# without --with-bench never deletes bench files an older install left: they stay as they are, keep their lock line,
# and are reported.
# The framework's own tests (scripts/*/test/) stay here: Vitest, Jest, Bun and `node --test` collect every *.test.mjs in
# a repo, so installed ones ran as the product's tests and failed. An older install has them: update removes each one
# that is still as installed. It keeps and names one you changed, one behind a symbolic link, and one the lock does not have.
# Exit codes: 0 done; 3 done, but something needs a merge or the hook was not installed; 1 something could not be
# written (each is listed with the reason, and is not recorded as installed); 2 wrong use.
# Why: adopters who synced by hand lost executable bits, and either overwrote their own changes or skipped
# fixes to avoid doing so.
set -uo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"
cmd="${1:-}"; DST="${2:-}"; FORCE=0; BENCH=0
usage() { sed -n '4,8p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
case "$cmd" in install|update|status) ;; *) usage ;; esac
shift 2 2>/dev/null || shift $#
for a in "$@"; do case "$a" in --force) FORCE=1 ;; --with-bench) BENCH=1 ;; *) echo "loop-kit: unknown option: $a"; usage ;; esac; done
# status is a dry run; --force would make it write .kit-bak copies and overwrite your files, so refuse it outright
[ "$cmd" = status ] && [ "$FORCE" = 1 ] && { echo "loop-kit: status never changes anything, so it does not take --force (run update --force to apply it)"; exit 2; }
[ -n "$DST" ] && [ -d "$DST" ] || { echo "loop-kit: no such directory: ${DST:-<repo>}"; exit 2; }
DST="$(cd "$DST" && pwd)"
[ "$DST" = "$SRC" ] && { echo "loop-kit: that is the framework checkout itself"; exit 2; }
LOCK="$DST/.loop-kit.lock"
if command -v sha256sum >/dev/null; then hashf() { sha256sum "$1" | cut -c1-64; }; else hashf() { shasum -a 256 "$1" | cut -c1-64; }; fi
# From a checkout, the version is its commit. From the npm package there is no .git, and asking git anyway would
# answer for whatever repo happens to be around the npm cache, so use the package's own version.
if [ -e "$SRC/.git" ]; then
  VERSION="$(git -C "$SRC" rev-parse --short HEAD 2>/dev/null || echo unknown)"
  git -C "$SRC" diff --quiet HEAD 2>/dev/null || VERSION="$VERSION+dirty"
else
  VERSION="$(sed -n 's/^  "version": "\([^"]*\)".*/\1/p' "$SRC/package.json" 2>/dev/null | head -1)"; VERSION="${VERSION:-unknown}"
fi

# --- the framework's files (relative paths), listed from this checkout -------------------------------------
framework_files() {
  ( cd "$SRC"
    # (loop-kit.sh itself stays here: it always runs from the framework checkout)
    ls scripts/run-loop.sh scripts/gate-log.sh scripts/loop-event.sh scripts/install-hooks.sh scripts/test-driver.sh scripts/test-safety.sh scripts/doctor.sh scripts/outcomes.mjs scripts/checks.mjs 2>/dev/null
    find scripts/adapters scripts/dashboard scripts/eval -type f ! -path '*/node_modules/*' ! -path '*/test/*' ! -name '.DS_Store' 2>/dev/null
    find scripts/jev -type f ! -path '*/node_modules/*' ! -path '*/test/*' ! -name '.DS_Store' 2>/dev/null
    find .claude/agents .claude/commands -type f -name '*.md' 2>/dev/null
    ls .claude/tasks/innovation_loop.md .claude/settings.local.json.example research/TEMPLATE.md 2>/dev/null
    find PRPs/templates -type f 2>/dev/null ) | sort -u
}
# the gate bench and red-team eval: installed only with --with-bench. Nothing in the runtime uses them.
is_bench() {
  case "$1" in
    scripts/eval/bench*|scripts/eval/redteam*) return 0 ;;
    scripts/eval/package.json|scripts/eval/package-lock.json) return 0 ;;   # jsdom, for the red-team only
  esac; return 1; }
# --- your files: created on install when missing, never updated ---------------------------------------------
OWNED="loop.config.env product/positioning.md product/state.md .claude/tasks/_idea_ledger.md .claude/tasks/_product_backlog.md"

locked_hash() { [ -f "$LOCK" ] && awk -v p="$1" '$2 == p { print $1 }' "$LOCK"; }
executable() { case "$1" in *.sh) return 0;; esac; head -c 2 "$SRC/$1" 2>/dev/null | grep -q '^#!'; }
copy() {  # $1 rel path: copy from the framework, with the right mode
  mkdir -p "$(dirname "$DST/$1")" && cp "$SRC/$1" "$DST/$1" || return 1
  if executable "$1"; then chmod +x "$DST/$1" || return 1; fi; }

copy_owned() { mkdir -p "$(dirname "$DST/$1")" || return 1; if [ -f "$SRC/$1" ]; then cp "$SRC/$1" "$DST/$1"; else : > "$DST/$1"; fi; }
hookfail=0; new=0; updated=0; same=0; kept=0; forced=0; fixedmode=0; failed=0
say() { echo "  $*"; }
cannot() { echo "loop-kit: $1; nothing was changed"; exit 1; }
# the new lock is built here first, without its version line: that line depends on whether everything was written
NEWLOCK="$(mktemp "${TMPDIR:-/tmp}/loop-kit.XXXXXX")" || cannot "cannot write to the temporary folder ${TMPDIR:-/tmp}"
trap 'rm -f "$NEWLOCK"' EXIT
rec() { echo "$1  $2" >> "$NEWLOCK" || cannot_record=1; }; cannot_record=0
if [ "$cmd" != status ]; then
  [ -w "$DST" ] || cannot "$DST is not writable"
  [ ! -e "$LOCK" ] || { [ -f "$LOCK" ] && [ -w "$LOCK" ]; } || cannot "$LOCK cannot be written"
fi
DRY=""; [ "$cmd" = status ] && { DRY="would be "; echo "  (dry run: nothing below is changed)"; }
# every write to the adopter's repo goes through this: on status it does nothing
mut() { [ "$cmd" = status ] || "$@"; }
# … and the ones that can fail go through this: it runs the command, and says and counts what could not be written
try() {  # $1 = the file, the rest = the command
  local f="$1" err; shift
  err=$(mut "$@" 2>&1) && return 0
  failed=$((failed+1)); say "X $f could not be written: $(printf '%s\n' "$err" | head -1)"; return 1; }
benchleft=0

# install: say what is in the way before writing anything
if [ "$cmd" = install ]; then
  conflicts=""
  for f in $(framework_files); do
    [ "$BENCH" = 0 ] && is_bench "$f" && continue
    [ -e "$DST/$f" ] || continue
    have=$(hashf "$DST/$f"); [ "$have" = "$(hashf "$SRC/$f")" ] || [ "$have" = "$(locked_hash "$f")" ] || conflicts="$conflicts $f"
  done
  if [ -n "$conflicts" ]; then
    echo "  already here and different from the framework's ($([ "$FORCE" = 1 ] && echo "--force: replaced, yours saved as .kit-bak" || echo "yours is kept")):"
    for f in $conflicts; do echo "    $f"; done
  fi
fi

for f in $(framework_files); do
  if [ "$BENCH" = 0 ] && is_bench "$f"; then
    # not installed by default; a copy from an older install is left alone (never deleted), lock line kept as is
    if [ -e "$DST/$f" ]; then
      benchleft=$((benchleft+1)); was=$(locked_hash "$f"); [ -n "$was" ] && rec "$was" "$f"
    fi
    continue
  fi
  want=$(hashf "$SRC/$f")
  if [ ! -e "$DST/$f" ]; then
    if try "$f" copy "$f"; then say "+ $f"; new=$((new+1)); rec "$want" "$f"
    elif [ "$cmd" != status ] && [ -f "$DST/$f" ] && [ ! -L "$DST/$f" ]; then rm -f "$DST/$f"; fi   # our own half-written copy
    continue
  fi
  have=$(hashf "$DST/$f"); was=$(locked_hash "$f")
  if [ "$have" = "$want" ]; then
    same=$((same+1)); rec "$want" "$f"
    if executable "$f" && [ ! -x "$DST/$f" ] && try "$f" chmod +x "$DST/$f"; then say "x $f (executable bit ${DRY}restored)"; fixedmode=$((fixedmode+1)); fi
    continue
  fi
  if [ -n "$was" ] && [ "$have" = "$was" ]; then
    # unchanged since we installed it: take the new version
    if try "$f" copy "$f"; then say "~ $f"; updated=$((updated+1)); rec "$want" "$f"; else rec "$was" "$f"; fi
  elif [ "$FORCE" = 1 ]; then
    # no backup, no replacement
    if try "$f.kit-bak" cp "$DST/$f" "$DST/$f.kit-bak" && try "$f" copy "$f"; then
      say "! $f (yours ${DRY}kept as $f.kit-bak)"; forced=$((forced+1)); rec "$want" "$f"
    elif [ -n "$was" ]; then rec "$was" "$f"; fi
  else
    # changed locally (or no record of what was installed): never overwrite
    if try "$f.kit-new" cp "$SRC/$f" "$DST/$f.kit-new" && { ! executable "$f" || try "$f.kit-new" chmod +x "$DST/$f.kit-new"; }; then
      say "? $f (changed here — new version ${DRY}written to $f.kit-new; merge it, or rerun with --force)"
    fi
    kept=$((kept+1)); [ -n "$was" ] && rec "$was" "$f"
  fi
done

# the framework's tests that an older install brought (see the top): every name the lock has, or this version has
old_tests() {
  { [ ! -f "$LOCK" ] || awk '$2 ~ /^scripts\/(dashboard|eval|jev)\/test\/[A-Za-z0-9_.-]+$/ { print $2 }' "$LOCK"
    ( cd "$SRC" && find scripts/dashboard/test scripts/eval/test scripts/jev/test -type f 2>/dev/null ); } | sort -u; }
# deleting follows a link to a folder, so only a folder that really is where its name says, inside the repo
REAL="$(cd "$DST" && pwd -P)"
in_place() { [ "$(cd "$DST/$(dirname "$1")" 2>/dev/null && pwd -P)" = "$REAL/$(dirname "$1")" ]; }
for f in $(old_tests); do
  [ -e "$DST/$f" ] || continue
  was=$(locked_hash "$f"); why=""
  if ! printf '%s' "$was" | awk 'NR > 1 || !/^[0-9a-f]+$/ || length($0) != 64 { bad = 1 } END { exit bad || !NR }'; then
    was=""; why="there is no usable record that loop-kit installed it"
  elif ! in_place "$f"; then why="its folder is reached through a symbolic link"
  elif [ "$(hashf "$DST/$f")" != "$was" ]; then why="changed here"; fi
  if [ -n "$why" ]; then
    say "? $f (a test of the framework itself; $why: kept. Your own test runner may collect it; delete it if you do not need it)"
  elif try "$f" rm -f "$DST/$f"; then
    say "- $f (a test of the framework itself: ${DRY}removed)"; mut rmdir "$(dirname "$DST/$f")" 2>/dev/null; continue
  fi
  [ -z "$was" ] || rec "$was" "$f"
done

if [ "$cmd" = install ]; then
  for f in $OWNED; do
    [ -e "$DST/$f" ] && continue
    try "$f" copy_owned "$f" && say "+ $f (yours from now on)"
  done
  try research/briefs mkdir -p "$DST/research/briefs"; try PRPs mkdir -p "$DST/PRPs"
fi
[ "$benchleft" = 0 ] || say "= $benchleft bench/red-team files from an earlier install left as they are (not updated, not deleted; rerun with --with-bench to update them)"

# .gitignore: .loop/ holds gate records with tool output (can include tokens); settings.local.json is per-machine
GI="$DST/.gitignore"
# keep the last existing line intact when the file does not end in a newline
ignore() { if [ -s "$GI" ] && [ -n "$(tail -c 1 "$GI")" ]; then echo >> "$GI" || return 1; fi; echo "$1" >> "$GI"; }
for entry in .loop/ .claude/settings.local.json; do
  case "$entry" in .loop/) pat='^/?\.loop/?[[:space:]]*$' ;; *) pat='^/?\.claude/settings\.local\.json[[:space:]]*$' ;; esac
  [ -f "$GI" ] && grep -qE "$pat" "$GI" && continue
  try .gitignore ignore "$entry" && say "+ .gitignore: $entry (${DRY}added)"
done

# config keys the framework has that this repo's loop.config.env does not
if [ -f "$DST/loop.config.env" ]; then
  missing=$(comm -23 <(sed -n 's/^\([A-Z_][A-Z0-9_]*\)=.*/\1/p' "$SRC/loop.config.env" | sort -u) \
                     <(sed -n 's/^[# ]*\([A-Z_][A-Z0-9_]*\)=.*/\1/p' "$DST/loop.config.env" | sort -u))
  if [ -n "$missing" ]; then
    echo "  config keys to consider adding to loop.config.env (defaults apply until you do):"
    for k in $missing; do printf '    %s\n' "$(grep -m1 "^$k=" "$SRC/loop.config.env")"; done
  fi
fi

if [ "$cmd" != status ]; then
  # the version line says "this version" only when all of it is here; what was written is recorded either way
  head1="framework $VERSION"
  [ "$failed" = 0 ] || { head1="$(head -1 "$LOCK" 2>/dev/null)"; head1="${head1:-framework incomplete}"; }
  # whole or not at all: a half-written lock would make every file look changed by you
  put_lock() { [ "$cannot_record" = 0 ] && { echo "$head1" && cat "$NEWLOCK"; } > "$LOCK.tmp.$$" && mv -f "$LOCK.tmp.$$" "$LOCK"; }
  try .loop-kit.lock put_lock || rm -f "$LOCK.tmp.$$"
  if [ "$cmd" = install ] && [ "$failed" = 0 ] && git -C "$DST" rev-parse --git-dir >/dev/null 2>&1; then
    # the framework's own copy: $DST may keep a different file under that name
    hookout=$(bash "$SRC/scripts/install-hooks.sh" "$DST" 2>&1) || hookfail=1
    printf '%s\n' "$hookout" | sed 's/^/  /'
  fi
fi
if [ "$failed" -gt 0 ]; then
  echo "FAILED: $failed file(s) could not be written, listed above with an X. The $cmd is not complete: fix the cause and run it again."
  exit 1
fi
echo "loop-kit $cmd → $DST @ framework $VERSION: $new new, $updated ${DRY}updated, $same unchanged, $fixedmode executable bits ${DRY}restored, $kept kept (see .kit-new)$([ "$FORCE" = 1 ] && echo ", $forced forced")"
if [ "$cmd" = install ]; then
  LB="$(sed -n "s/^LOOP_BRANCH=[\"']\{0,1\}\([^\"'[:space:]#]*\).*/\1/p" "$DST/loop.config.env" 2>/dev/null | head -1)"
  GUIDE="$SRC/docs/08-adopt.md"; [ -f "$GUIDE" ] || GUIDE="https://github.com/InjayTseng/loop-engineering-on-product/blob/main/docs/08-adopt.md"   # the npm package has no docs/
  echo "next: open Claude Code in $DST and run /factory. It sets the rest up and asks you once before it starts."
  echo "or step by step, in $DST:"
  echo "  at any point: scripts/doctor.sh   (what is still missing; calls no model, changes nothing)"
  echo "  1. git checkout -b ${LB:-loop}   (the loop branch; the loop never runs on DEPLOY_BRANCH)"
  echo "  2. fill in loop.config.env; if DEPLOY_BRANCH is not main, re-run scripts/install-hooks.sh"
  echo "  3. /audit       (state-auditor writes product/state.md)"
  echo "  4. /position    (converges product/positioning.md)"
  echo "  5. /loop-once   (one round by hand: check the gates behave)"
  echo "  6. commit, then: scripts/run-loop.sh --accept-local   (you reviewed the local commits)"
  echo "  7. scripts/run-loop.sh 5   (a short headless run; then overnight)"
  echo "  optional: (cd scripts/jev && npm ci) if you use Jev; $GUIDE has the details"
elif [ "$cmd" = update ]; then
  echo "next: (cd scripts/jev && npm ci) if you use Jev; then bash scripts/test-driver.sh"
fi
[ "$cmd" = install ] && [ "$kept" -gt 0 ] && echo "NOT READY: $kept framework file(s) were not installed because yours is in the way; merge each .kit-new first."
[ "$hookfail" = 0 ] || echo "NOT READY: the pre-push hook was not installed (see above); run-loop.sh refuses to start without it."
[ "$kept" -eq 0 ] && [ "$hookfail" = 0 ] || exit 3   # something needs a merge; scripts can tell
