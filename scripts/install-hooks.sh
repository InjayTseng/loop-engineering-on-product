#!/usr/bin/env bash
# install-hooks.sh — git-level backstop for the loop's one non-negotiable: never push the live branch.
# Also refuses every push made while LOOP_NO_PUSH=1, which run-loop.sh sets for the agents it starts:
# since v3.2 only the driver pushes, after its checks (a round agent could unset it; this is a backstop).
# The driver checks the branch every round and the spec tells the agent not to, but a hook is the
# only guard that survives a confused agent. Run once per clone: scripts/install-hooks.sh [<repo>]
#
# A pre-push hook you already have is never lost (v3.3): it is moved to pre-push.before-loop and run after
# the loop's own refusals, with the same arguments and stdin; its exit code decides. Where that cannot be
# done safely the script changes nothing, says why, and exits 1:
#   - core.hooksPath points outside this repo's git directory (husky, a global hooks dir): shared or tracked
#   - the loop's hook was edited by hand, or both hook files are someone else's
#   scripts/install-hooks.sh --print   # the hook text, to merge by hand
# Portability: macOS /bin/bash 3.2.
set -eu
PRINT=0; [ "${1:-}" = --print ] && { PRINT=1; shift; }
ROOT="$(cd "${1:-$(dirname "$0")/..}" && pwd)"; cd "$ROOT"
DEPLOY_BRANCH="$(sed -n "s/^DEPLOY_BRANCH=[\"']\{0,1\}\([^\"'[:space:]#]*\).*/\1/p" loop.config.env | head -1)"
DEPLOY_BRANCH="${DEPLOY_BRANCH:-main}"
hook_text() { cat <<HOOK
#!/usr/bin/env bash
# Installed by scripts/install-hooks.sh — refuse any push that updates the live branch, and any push
# at all from an agent the loop driver started (it sets LOOP_NO_PUSH=1; the driver pushes after its checks).
# Do not edit: put your own checks in pre-push.before-loop (executable), which runs after these.
if [ "\${LOOP_NO_PUSH:-}" = 1 ]; then
  echo "pre-push: refusing — a loop round may not push. scripts/run-loop.sh pushes the loop branch after its own checks." >&2; exit 1
fi
refs="\$(cat)"
while read -r local_ref local_sha remote_ref remote_sha; do
  case "\$remote_ref" in refs/heads/$DEPLOY_BRANCH)
    echo "pre-push: refusing to push '$DEPLOY_BRANCH' (live). Merge via a reviewed PR instead." >&2; exit 1;; esac
done <<REFS
\$refs
REFS
own="\$(dirname "\$0")/pre-push.before-loop"
if [ -x "\$own" ]; then
  if [ -n "\$refs" ]; then printf '%s\n' "\$refs" | "\$own" "\$@"; else "\$own" "\$@" </dev/null; fi
  exit \$?
fi
exit 0
HOOK
}
seal() { cksum | cut -d' ' -f1; }     # an edited hook no longer matches the seal on its last line
sealed_text() { local t; t="$(hook_text)"; printf '%s\n# loop-hook-seal: %s\n' "$t" "$(printf '%s\n' "$t" | seal)"; }
[ "$PRINT" = 1 ] && { hook_text; exit 0; }

HOOKS="$(git rev-parse --git-path hooks)"; HOOK="$HOOKS/pre-push"; OWN="$HOOKS/pre-push.before-loop"
stop() { echo "install-hooks: STOPPED, nothing changed — $1" >&2; exit 1; }
COMMON="$(cd "$(git rev-parse --git-common-dir)" && pwd -P)"
ABS="$(mkdir -p "$HOOKS" 2>/dev/null && cd "$HOOKS" && pwd -P)" || stop "cannot open the hooks directory $HOOKS"
case "$ABS/" in "$COMMON"/*) ;; *)
  # already merged by hand there? then there is nothing to do
  if [ -x "$HOOK" ] && grep -q "refs/heads/$DEPLOY_BRANCH)" "$HOOK" && grep -q LOOP_NO_PUSH "$HOOK"; then echo "ok: $HOOK already refuses refs/heads/$DEPLOY_BRANCH"; exit 0; fi
  stop "core.hooksPath is $HOOKS, outside this repo's git directory (tracked by the project, or shared with other repos). Add the loop's checks to $HOOK yourself: scripts/install-hooks.sh --print" ;;
esac

chained=""
if [ -e "$HOOK" ] || [ -L "$HOOK" ]; then
  if grep -q '^# Installed by scripts/install-hooks.sh' "$HOOK" 2>/dev/null; then
    was="$(sed -n 's/^# loop-hook-seal: //p' "$HOOK" | tail -1)"
    if [ -n "$was" ]; then
      [ "$(sed '/^# loop-hook-seal: /d' "$HOOK" | seal)" = "$was" ] || stop "$HOOK was edited by hand. Move your checks to $OWN (executable), delete $HOOK, and rerun"
    elif [ "$(sealed_text)" != "$(cat "$HOOK")" ]; then
      # installed before hooks were sealed: an edit cannot be told apart, so keep a copy
      bak="$HOOK.loop-bak.$(date '+%Y%m%dT%H%M%S')-$$"; cp -p "$HOOK" "$bak"; echo "kept the previous loop hook as $bak"
    fi
  else
    { [ -e "$OWN" ] || [ -L "$OWN" ]; } && stop "both $HOOK and $OWN exist and neither is the loop's. Merge them into $OWN, delete $HOOK, and rerun"
    mv "$HOOK" "$OWN"; echo "kept your pre-push hook as $OWN (it still runs, after the loop's checks)"
  fi
fi
[ -e "$OWN" ] && { if [ -x "$OWN" ]; then chained=", then runs $OWN"; else chained="; $OWN is not executable, so git never ran it and neither does this"; fi; }
sealed_text > "$HOOK.tmp.$$"; chmod +x "$HOOK.tmp.$$"; mv "$HOOK.tmp.$$" "$HOOK"
echo "installed $HOOK (refuses refs/heads/$DEPLOY_BRANCH, and any push while LOOP_NO_PUSH=1$chained)"
