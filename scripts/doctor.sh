#!/usr/bin/env bash
# doctor.sh — is this repo ready to run the loop? Lists what is missing and how to fix it.
#
#   scripts/doctor.sh            check everything; calls no model and changes no files
#   scripts/doctor.sh --build    also run BUILD_CMD and product/checks once (your own commands: they may write files)
#   scripts/doctor.sh --offline  skip the checks that contact the git remote
#
# Exit code: 0 = ready, 1 = something needs you, 2 = wrong usage.
# "FIX" lines stop the loop or make a night useless. "note" lines are worth knowing; they do not count.
# Portability: macOS /bin/bash 3.2.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; cd "$ROOT" || exit 2
BUILD=0; OFFLINE=0
for a in "$@"; do case "$a" in
  --build) BUILD=1 ;; --offline) OFFLINE=1 ;;
  -h|--help) sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
  *) echo "doctor: unknown option: $a"; exit 2 ;; esac; done
export GIT_OPTIONAL_LOCKS=0   # `git status` would otherwise refresh .git/index

FIXES=()
ok()   { echo "  ok    $1"; }
note() { echo "  note  $1"; }
fix()  { echo "  FIX   $1"; FIXES+=("$2"); }     # $1 what is wrong, $2 what to do
finish() {
  echo
  if [ "${#FIXES[@]}" = 0 ]; then echo "Ready. Next: ${NEXT:-scripts/run-loop.sh 5}"; exit 0; fi
  [ "${#FIXES[@]}" = 1 ] && echo "1 action needed:" || echo "${#FIXES[@]} actions needed:"
  local i=0 f; for f in "${FIXES[@]}"; do i=$((i+1)); echo "  $i. $f"; done
  exit 1; }

# --- tools -----------------------------------------------------------------------------------------
echo "Tools"
CLAUDE_BIN="${CLAUDE_BIN:-claude}"
if v=$(command -v "$CLAUDE_BIN" 2>/dev/null) && [ -n "$v" ]; then
  ok "Claude CLI: $("$CLAUDE_BIN" --version </dev/null 2>/dev/null | head -1 | cut -c1-60) (sign-in is not checked: that would call a model)"
else fix "the Claude CLI ('$CLAUDE_BIN') is not on your PATH" "install Claude Code, then run 'claude' once to sign in"; fi
if v=$(node -p 'process.versions.node' 2>/dev/null); then
  if [ "${v%%.*}" -ge 18 ]; then ok "Node $v"; else fix "Node $v is too old" "install Node 18 or later"; fi
else fix "Node is not installed" "install Node 18 or later"; fi
HAVE_JQ=0; command -v jq >/dev/null && HAVE_JQ=1

# --- config ----------------------------------------------------------------------------------------
echo "Settings"
CONFIG="${CONFIG:-loop.config.env}"
[ -f "$CONFIG" ] || { fix "$CONFIG is missing" "from the framework checkout: scripts/loop-kit.sh install $ROOT"; finish; }
err=$(bash -n "$CONFIG" 2>&1) || { fix "$CONFIG is not valid shell: $(echo "$err" | head -1)" "fix the syntax of $CONFIG"; finish; }
case "$CONFIG" in /*) cfg="$CONFIG" ;; *) cfg="./$CONFIG" ;; esac
set +u; set -a
# shellcheck disable=SC1090
. "$cfg"
set +a; set -u
LOOP_BRANCH="${LOOP_BRANCH:-loop}"; DEPLOY_BRANCH="${DEPLOY_BRANCH:-main}"
POSITIONING="${POSITIONING:-product/positioning.md}"; STATE="${STATE:-product/state.md}"
LOOP_SPEC="${LOOP_SPEC:-.claude/tasks/innovation_loop.md}"
blank=""
for k in $(sed -n 's/^[[:space:]]*\([A-Z_][A-Z0-9_]*\)=.*/\1/p' "$CONFIG" | sort -u); do
  eval "v=\${$k:-}"; if printf '%s' "$v" | grep -q '<[^>]*>'; then blank="$blank $k"; fi; done
for k in PRODUCT NORTH_STAR FUNNEL CATEGORIES BUILD_CMD; do eval "v=\${$k:-}"; [ -n "$v" ] || blank="$blank $k"; done
if [ -n "$blank" ]; then fix "not filled in yet in $CONFIG:$blank" "fill in$blank in $CONFIG"; else ok "$CONFIG is filled in"; fi
if err=$(scripts/run-loop.sh --check-config 2>&1); then ok "limits and thresholds are valid"
else fix "$(echo "$err" | head -1)" "correct that value in $CONFIG"; fi
if [ "$HAVE_JQ" = 1 ]; then ok "jq: the driver can check each gate's own record"
elif [ "${PUSH_UNVERIFIED:-false}" = true ]; then note "jq is missing and PUSH_UNVERIFIED=true: rounds are pushed without checking the gates' records"
else fix "jq is missing: the gates cannot be checked, so finished rounds stay local and are not pushed" "install jq (macOS: brew install jq)"; fi

# --- git -------------------------------------------------------------------------------------------
echo "Git"
git rev-parse --git-dir >/dev/null 2>&1 || { fix "this is not a git repository" "git init, commit, and add an origin remote"; finish; }
br=$(git symbolic-ref --short -q HEAD || echo "(detached)")
if [ "$LOOP_BRANCH" = "$DEPLOY_BRANCH" ]; then fix "LOOP_BRANCH and DEPLOY_BRANCH are both '$LOOP_BRANCH'" "give LOOP_BRANCH its own name in $CONFIG"
elif [ "$br" = "$LOOP_BRANCH" ]; then ok "on the loop branch '$LOOP_BRANCH' (live branch: '$DEPLOY_BRANCH')"
elif git rev-parse -q --verify "refs/heads/$LOOP_BRANCH" >/dev/null; then fix "you are on '$br', not on the loop branch" "git checkout $LOOP_BRANCH"
else fix "the loop branch '$LOOP_BRANCH' does not exist yet (you are on '$br')" "git checkout -b $LOOP_BRANCH"; fi

hook="$(git rev-parse --git-path hooks)/pre-push"
if [ -x "$hook" ] && grep -q "refs/heads/$DEPLOY_BRANCH)" "$hook" && grep -q LOOP_NO_PUSH "$hook"; then ok "push protection: the pre-push hook refuses '$DEPLOY_BRANCH'"
elif [ -e "$hook" ]; then fix "push protection: $hook does not refuse '$DEPLOY_BRANCH' for this version of the loop" "scripts/install-hooks.sh (a hook of your own is kept and still runs)"
else fix "push protection: no pre-push hook" "scripts/install-hooks.sh"; fi

url=$(git remote get-url origin 2>/dev/null || true)
if [ -z "$url" ]; then fix "no 'origin' remote: finished rounds have nowhere to go" "git remote add origin <url>, then push the live branch once yourself: git push --no-verify -u origin $DEPLOY_BRANCH"
elif [ "$OFFLINE" = 1 ]; then note "origin was not contacted (--offline)"
else
  if heads=$(GIT_TERMINAL_PROMPT=0 GIT_SSH_COMMAND="${GIT_SSH_COMMAND:-ssh} -oBatchMode=yes -oConnectTimeout=8" \
      git -c http.lowSpeedLimit=1 -c http.lowSpeedTime=10 ls-remote --heads origin 2>/dev/null); then
    if echo "$heads" | grep -q "refs/heads/$DEPLOY_BRANCH\$"; then ok "origin answers and has '$DEPLOY_BRANCH' (permission to push is not tested)"
    else fix "origin has no '$DEPLOY_BRANCH' branch" "push it, or correct DEPLOY_BRANCH in $CONFIG"; fi
  else fix "origin does not answer without a password prompt" "check the network and your git credentials: git ls-remote origin"; fi
  slug=$(printf '%s' "$url" | sed -n 's#^.*github\.com[:/]\([^/]*/[^/]*\)$#\1#p' | sed 's/\.git$//')
  if [ -n "$slug" ]; then
    p=""; command -v gh >/dev/null && p=$(GH_PROMPT_DISABLED=1 gh api "repos/$slug/branches/$DEPLOY_BRANCH" --jq .protected 2>/dev/null </dev/null)
    case "$p" in true) ok "'$DEPLOY_BRANCH' is protected on GitHub" ;;
      false) note "'$DEPLOY_BRANCH' is not protected on GitHub; the local hook is only a backstop. Require a pull request there" ;;
      *) note "could not read GitHub's branch protection for '$DEPLOY_BRANCH'; check that it requires a pull request" ;; esac
  else note "check on your git host that '$DEPLOY_BRANCH' cannot be pushed to directly"; fi
fi

kitnew=$(find . -name '*.kit-new' -not -path './node_modules/*' -not -path './.git/*' 2>/dev/null | sed 's#^\./##' | sort)
[ -z "$kitnew" ] || fix "framework files are waiting to be merged: $(echo $kitnew)" "merge each .kit-new file into yours, then delete it"
if [ -f .loop-kit.lock ] && [ -n "$(git status --porcelain -- .loop-kit.lock "$CONFIG" scripts .claude product 2>/dev/null | grep -v "\.kit-new\$")" ]; then
  fix "the loop's setup is not committed yet" "review and commit it: git status"
elif [ -n "$(git status --porcelain 2>/dev/null)" ]; then note "there are uncommitted changes; a round could commit or trip over them"; fi
if [ "$br" = "$LOOP_BRANCH" ]; then
  # the same list as unaccounted() in run-loop.sh; test-doctor.sh checks that the two agree
  known=(); for ref in "refs/loop-verified/$LOOP_BRANCH" "refs/remotes/origin/$LOOP_BRANCH" "refs/remotes/origin/$DEPLOY_BRANCH"; do
    git rev-parse -q --verify "$ref^{commit}" >/dev/null && known+=("^$ref"); done
  n=$(git rev-list --count HEAD ${known[@]+"${known[@]}"} 2>/dev/null || echo 0)
  if [ "$n" -gt 0 ]; then fix "$n commit(s) on '$LOOP_BRANCH' that neither the driver nor you have marked as checked" "review them (git log -$n), then: scripts/run-loop.sh --accept-local"; fi
fi

# --- the judges ------------------------------------------------------------------------------------
echo "Gates"
missing=""
for a in "${GATE_VALUE_AGENT:-value-critic}" "${GATE_VALIDATOR_AGENT:-validator}" state-auditor trajectory-monitor strategist positioning-critic; do
  grep -qsE "^name:[[:space:]]*${a}[[:space:]]*\$" .claude/agents/*.md || missing="$missing $a"; done
[ -f "$LOOP_SPEC" ] || missing="$missing $LOOP_SPEC"
if [ -z "$missing" ]; then ok "the value gate, the validator and the round spec are in place"
else fix "missing from .claude/:$missing" "from the framework checkout: scripts/loop-kit.sh update $ROOT (or correct GATE_*_AGENT in $CONFIG)"; fi

# --- the build adapter -----------------------------------------------------------------------------
echo "Build check"
cmd="${BUILD_CMD:-}"; bad=""
case "$blank " in *" BUILD_CMD "*) cmd="" ;; esac   # already listed under Settings: one problem, one action
if [ -n "$cmd" ]; then
  first=${cmd%% *}
  case "$first" in *=*) ;; *) command -v "$first" >/dev/null || bad="'$first' was not found" ;; esac
  set -f; for w in $cmd; do case "$w" in /*|-*) ;; */*.sh|*/*.mjs|*/*.js|*/*.py|*/*.ts) [ -f "$w" ] || bad="$w does not exist" ;; esac; done; set +f
  case "$cmd" in
    *adapters/web-check.mjs*)
      node -e "require.resolve('playwright')" 2>/dev/null || bad="the web adapter needs Playwright: npm i -D playwright"
      [ -d "/Applications/Google Chrome.app" ] || [ -d "$HOME/Applications/Google Chrome.app" ] || command -v google-chrome >/dev/null || command -v google-chrome-stable >/dev/null \
        || bad="${bad:+$bad; }the web adapter needs Google Chrome"
      [ -n "${WEB_URL:-}" ] || [ -f index.html ] || bad="${bad:+$bad; }no index.html here and WEB_URL is empty"
      [ -n "${WEB_MUST_INCLUDE:-}" ] || note "WEB_MUST_INCLUDE is empty: the check will not notice a missing headline or button" ;;
    *adapters/ios-shot.sh*)
      command -v xcodebuild >/dev/null || bad="the iOS adapter needs Xcode"
      [ -e "${IOS_PROJECT:-}" ] || bad="${bad:+$bad; }IOS_PROJECT '${IOS_PROJECT:-}' does not exist" ;;
  esac
  if [ -n "$bad" ]; then fix "BUILD_CMD cannot run: $bad" "fix the build check: $bad"
  elif [ "$BUILD" = 1 ]; then
    if out=$(bash -c "$cmd" </dev/null 2>&1); then ok "BUILD_CMD passes"
    else fix "BUILD_CMD failed: $(echo "$out" | grep -v '^[[:space:]]*$' | tail -3 | tr '\n' ' ' | cut -c1-200)" "make this pass by hand: $cmd"; fi
  else ok "BUILD_CMD has what it needs (not run; --build runs it)"; fi
else echo "  --    no BUILD_CMD to check"; fi
if [ -d product/checks ] && [ "$BUILD" = 1 ]; then
  if out=$(node scripts/checks.mjs product 2>&1); then ok "$(echo "$out" | tail -1 | sed 's/^CHECK: ok //') pass"
  else fix "a product check fails on today's product, so no round could ship: $(echo "$out" | tail -1 | sed 's/^CHECK: FAIL //')" "fix the product or the check: node scripts/checks.mjs product"; fi
fi

# --- positioning -----------------------------------------------------------------------------------
echo "Positioning"
if [ ! -f "$POSITIONING" ]; then fix "$POSITIONING is missing" "run /position in Claude Code"
else
  empty=""
  for f in "Target user" "Problem" "Non-goals" "Trust rules" "North star" "Next stage to push"; do
    v=$(tr -d '*`' < "$POSITIONING" | sed -n "s/^[[:space:]]*[-][[:space:]]*${f}[^:]*:[[:space:]]*//p" | head -1)
    case "$v" in '<'*'>') empty="$empty, $f" ;; esac; done
  if [ -n "$empty" ]; then fix "$POSITIONING is not filled in: ${empty#, }" "run /position in Claude Code"
  else ok "$POSITIONING is filled in"; fi
  grep -q '^pending_human_review:[[:space:]]*true' "$POSITIONING" && note "agents changed the positioning and no human has reviewed it yet"
fi
{ [ -f "$STATE" ] && ! grep -q '^audited_on:[[:space:]]*YYYY' "$STATE"; } || note "$STATE is still the template; the driver audits the product when it starts"

# --- a run in this tree ----------------------------------------------------------------------------
pid=$(cat .loop/run.pid 2>/dev/null || true)
if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then note "a loop is running here now (pid $pid)"
elif [ -s .loop/state ]; then note "the last run stopped and is waiting: $(head -1 .loop/state | cut -c1-160)"; fi
finish
