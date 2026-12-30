#!/usr/bin/env bash
# try.sh — watch the loop work on a small sample page in about a minute. No model is called and nothing is spent.
#
#   scripts/try.sh              set up a throwaway product, open the dashboard, run five rounds
#   scripts/try.sh --no-open    do not open the browser
#   scripts/try.sh --headless   no dashboard: run, print the summary, exit
#   scripts/try.sh --keep       keep the throwaway product afterwards and print where it is
#
# What is real: the install, the driver and all its checks, the commits, the pushes (to a local repository in the same
# temporary folder) and the dashboard. What is scripted: the agent. Its ideas and verdicts are in scripts/try/agent.mjs.
# Needs git, Node 18+ and (recommended) jq. Portability: macOS /bin/bash 3.2.
set -uo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"; OPEN=1; HEADLESS=0; KEEP=0
for a in "$@"; do case "$a" in --no-open) OPEN=0 ;; --headless) HEADLESS=1 ;; --keep) KEEP=1 ;;
  -h|--help) sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;; *) echo "try: unknown option: $a"; exit 2 ;; esac; done
for b in git node; do command -v "$b" >/dev/null || { echo "try: '$b' is not on your PATH"; exit 1; }; done
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 18 ] || { echo "try: Node 18 or later is needed"; exit 1; }
# settings from your shell must not steer the trial
eval "$(grep -m1 '^OVERRIDABLE=' "$SRC/scripts/run-loop.sh")"; for v in $OVERRIDABLE CONFIG JEV_BIN SKIP_START_AUDIT ALLOW_NO_HOOK LOOP_NO_PUSH LOOP_ROUND LOOP_EVENTS; do unset "$v"; done

T="$(mktemp -d "${TMPDIR:-/tmp}/loop-try.XXXXXX")"; P="$T/pomello"; DRV=""; DASH=""
stop() { [ -n "$DRV" ] && kill "$DRV" 2>/dev/null; [ -n "$DASH" ] && kill "$DASH" 2>/dev/null; wait 2>/dev/null
  if [ "$KEEP" = 1 ]; then echo "Kept: $P"; else rm -rf "$T"; fi; }
trap stop EXIT; trap 'exit 130' INT TERM

mkdir -p "$P"; git init -q --bare "$T/origin.git"; cp "$SRC/scripts/try/index.html" "$SRC/scripts/try/check.mjs" "$P/"
cd "$P" || exit 1
git init -q; git symbolic-ref HEAD refs/heads/main; git config user.name "Scripted trial"; git config user.email trial@example.invalid; git config commit.gpgsign false
git add -A; git commit -qm "Pomello: a quiet focus timer"; git remote add origin "$T/origin.git"; git push -q origin main 2>/dev/null
"$SRC/scripts/loop-kit.sh" install "$P" >"$T/install.log" 2>&1 || { cat "$T/install.log"; exit 1; }
cat > loop.config.env <<'C'
PRODUCT="Pomello, a quiet focus timer (sample product)"
NORTH_STAR="people who finish a second focus session"
FUNNEL="landing,start,finish,return"
CATEGORIES="activation,engagement,retention"
TRUST_PRODUCT="true"
DEPLOY_BRANCH="main"
LOOP_BRANCH="loop"
LOOP_MODEL="scripted-trial"
BUILD_CMD="node check.mjs"
SPEC_CHECK="enforce"
OBSERVE="index.html"
C
if [ "${TRY_PACE:-1}" != 0 ]; then export TRY_SHOT="$T/shot.png"; echo "SHOT_FILE=\"$TRY_SHOT\"" >> loop.config.env; fi
cat > product/positioning.md <<'M'
---
approved_by: human
approved_on: 2026-01-01
pending_human_review: false
version: 1
---
# Positioning — Pomello (sample)

## Hard fields (human only)
- Target user: someone who wants to start one task and not manage an app
- Problem: timers with accounts, streaks and settings are one more thing to manage
- Alternatives: the phone's clock
- Why us: one page, one button
- Non-goals: accounts, notifications, teams
- Trust rules: no invented numbers, no pressure

## Soft fields (agents may refine; flagged for review)
- North star: people who finish a second focus session
- Funnel: landing → start → finish → return
- Categories and current emphasis: activation, engagement, retention
- Next stage to push: start

## Change log
- 2026-01-01 v1 — sample
M
git add -A; git commit -qm "Set up the loop"; git push -q --no-verify origin main 2>/dev/null; git checkout -q -b loop

echo "Trial: a scripted agent (no AI, no cost) works on a sample page. The driver and its checks are the real ones."
if [ "$HEADLESS" = 0 ]; then
  port=4400; while node -e "require('net').connect($port,'127.0.0.1').on('connect',()=>process.exit(0)).on('error',()=>process.exit(1))"; do port=$((port+1)); done
  node "$P/scripts/dashboard/serve.mjs" --port "$port" >"$T/dash.log" 2>&1 & DASH=$!
  echo "Dashboard: http://127.0.0.1:$port"
  if [ "$OPEN" = 1 ]; then sleep 1; { command -v open >/dev/null && open "http://127.0.0.1:$port"; } || { command -v xdg-open >/dev/null && xdg-open "http://127.0.0.1:$port"; } >/dev/null 2>&1; fi
fi
CLAUDE_BIN="$SRC/scripts/try/agent.mjs" scripts/run-loop.sh 6 >"$T/run.log" 2>&1 & DRV=$!
wait "$DRV"; rc=$?; DRV=""
echo; grep -E 'ROUND [0-9]+ RESULT:|=== PARKED' .loop/loop.log | sed 's/^ *== //; s/^=== //; s/ State is in .*//; s/ ===$//'
echo; echo "Commits waiting for a human on the loop branch:"; git log --reverse --format='  %h %s' main..loop
[ "$rc" = 0 ] && [ "$(git rev-list --count main..loop)" -gt 0 ] || { echo "try: the run did not finish as expected:"; tail -20 "$T/run.log"; exit 1; }
[ "$HEADLESS" = 1 ] && exit 0
echo; echo "The dashboard stays open. Press Ctrl-C to stop it and remove the sample."
wait "$DASH"
