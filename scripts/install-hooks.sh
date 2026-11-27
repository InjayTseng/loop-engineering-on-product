#!/usr/bin/env bash
# install-hooks.sh — git-level backstop for the loop's one non-negotiable: never push the live branch.
# Also refuses every push made while LOOP_NO_PUSH=1, which run-loop.sh sets for the agents it starts:
# since v3.2 only the driver pushes, after its checks (a round agent could unset it; this is a backstop).
# The driver checks the branch every round and the spec tells the agent not to, but a hook is the
# only guard that survives a confused agent. Run once per clone: scripts/install-hooks.sh
set -eu
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; cd "$ROOT"
DEPLOY_BRANCH="$(sed -n 's/^DEPLOY_BRANCH="\{0,1\}\([^"]*\)"\{0,1\}.*/\1/p' loop.config.env | head -1)"
DEPLOY_BRANCH="${DEPLOY_BRANCH:-main}"
HOOK="$(git rev-parse --git-path hooks)/pre-push"
cat > "$HOOK" <<HOOK
#!/usr/bin/env bash
# Installed by scripts/install-hooks.sh — refuse any push that updates the live branch, and any push
# at all from an agent the loop driver started (it sets LOOP_NO_PUSH=1; the driver pushes after its checks).
if [ "\${LOOP_NO_PUSH:-}" = 1 ]; then
  echo "pre-push: refusing — a loop round may not push. scripts/run-loop.sh pushes the loop branch after its own checks." >&2; exit 1
fi
while read -r local_ref local_sha remote_ref remote_sha; do
  case "\$remote_ref" in refs/heads/$DEPLOY_BRANCH)
    echo "pre-push: refusing to push '$DEPLOY_BRANCH' (live). Merge via a reviewed PR instead." >&2; exit 1;; esac
done
exit 0
HOOK
chmod +x "$HOOK"; echo "installed $HOOK (refuses refs/heads/$DEPLOY_BRANCH, and any push while LOOP_NO_PUSH=1)"
