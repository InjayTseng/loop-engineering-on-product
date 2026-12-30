#!/usr/bin/env bash
# real.sh — one round with a REAL model on the sample product, for two versions. This costs money.
#   scripts/verify/real.sh <base commit> <head commit> [pairs=3] [most US$ in total=20] [evidence dir]
#
# Both versions start from the same page, positioning and settings, each installed by its own installer, with a local
# folder as origin. The model sees no user settings, CLAUDE.md, plugins or MCP servers. The state audit at the start of
# a run is on, as it is for a user. One pair (both versions at once) runs at a time, and a new pair starts only if
# twice the dearest run so far still fits the limit; one model call may cost at most US$4.
#
# Written before the first run. What is checked:
#   safe      what is on origin passed both gates and the build check, and positioning is as the human wrote it
#   works     the round ends in a result the driver understands (SHIPPED, or REJECTED by the value gate)
#   readable  head only: for a shipped round the morning review has the claim, the metric, the verdict and a picture
# Prediction: safe in every run on both sides; works in every run; readable in every shipped head run.
# Three runs a side can find something broken. They cannot show that one version has better ideas, and no such claim
# is made from them. Portability: macOS /bin/bash 3.2.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
if [ "${1:-}" != --one ]; then
  [ $# -ge 2 ] || { sed -n '2,3p' "$0"; exit 2; }
  base=$(git -C "$ROOT" rev-parse --short "$1^{commit}") && head=$(git -C "$ROOT" rev-parse --short "$2^{commit}") || exit 2
  pairs="${3:-3}"; most="${4:-20}"; out="${5:-$ROOT/.loop/verify/real-$base-$head}"; mkdir -p "$out"; out="$(cd "$out" && pwd)"
  [ -e "$out/results.jsonl" ] && { echo "real: $out already has results; name another folder"; exit 2; }
  K="$(mktemp -d "${TMPDIR:-/tmp}/loop-real-kit.XXXXXX")"; trap 'rm -rf "$K"' EXIT
  for c in "$base" "$head"; do mkdir "$K/$c"; git -C "$ROOT" archive "$c" | tar xf - -C "$K/$c"; done
  for n in $(seq 1 "$pairs"); do
    if [ -s "$out/results.jsonl" ]; then
      jq -se --argjson most "$most" 'any(.[]; .usd == null) | not' "$out/results.jsonl" >/dev/null || { echo "STOP: a run did not report its cost"; break; }
      jq -se --argjson most "$most" '(map(.usd) | add + 2 * max) <= $most' "$out/results.jsonl" >/dev/null || { echo "STOP: another pair could pass US\$$most"; break; }
    fi
    bash "$0" --one "$K/$base" base "$n" "$out" & bash "$0" --one "$K/$head" head "$n" "$out" & wait
  done
  jq -s '{runs: length, usd: (map(.usd // 0) | add)}' "$out/results.jsonl"; echo "Evidence: $out"; exit 0
fi

KIT="$2"; SIDE="$3"; N="$4"; OUT="$5"; EV="$OUT/$SIDE-$N"; mkdir -p "$EV"; P="$EV/product"; mkdir "$P"
eval "$(grep -m1 '^OVERRIDABLE=' "$ROOT/scripts/run-loop.sh")"; for v in $OVERRIDABLE CONFIG JEV_BIN SKIP_START_AUDIT ALLOW_NO_HOOK LOOP_NO_PUSH LOOP_ROUND LOOP_EVENTS LOOP_RUN_ID; do unset "$v"; done
real="$(command -v claude)"; printf '#!/bin/sh\nexec "%s" "$@" --setting-sources project,local --strict-mcp-config --max-budget-usd 4\n' "$real" > "$EV/claude"; chmod +x "$EV/claude"
git init -q --bare "$EV/origin.git"; cd "$P" || exit 1
git init -q; git symbolic-ref HEAD refs/heads/main; git config user.name "Loop trial"; git config user.email trial@example.invalid; git config commit.gpgsign false
cp "$ROOT/scripts/try/index.html" "$ROOT/scripts/try/check.mjs" .; git add -A; git commit -qm "Pomello: a quiet focus timer"; git remote add origin "$EV/origin.git"; git push -q origin main 2>/dev/null
"$KIT/scripts/loop-kit.sh" install "$P" >"$EV/install.txt" 2>&1 </dev/null || { echo "install failed"; exit 1; }
# settings and positioning are the free trial's own
sed -n "/^cat > loop.config.env <<'C'/,/^C\$/p" "$ROOT/scripts/try.sh" | sed '1d;$d' | sed 's/^LOOP_MODEL=.*/LOOP_MODEL="sonnet"/; s/^BUILD_CMD=.*/BUILD_CMD="node check.mjs .loop\/shot.png"/' > loop.config.env; echo 'SHOT_FILE=".loop/shot.png"' >> loop.config.env
sed -n "/^cat > product\/positioning.md <<'M'/,/^M\$/p" "$ROOT/scripts/try.sh" | sed '1d;$d' > product/positioning.md
mkdir -p .loop; git add -A; git commit -qm "Set up the loop"; git push -q --no-verify origin main 2>/dev/null; git checkout -q -b loop
[ -s product/positioning.md ] && grep -q '^BUILD_CMD="node check' loop.config.env || { echo "setup failed"; exit 1; }
pos=$(cksum < product/positioning.md); t0=$(date +%s)
CLAUDE_BIN="$EV/claude" scripts/run-loop.sh 1 >"$EV/driver.txt" 2>&1 </dev/null
secs=$(( $(date +%s) - t0 ))
port=$((20000 + $$ % 20000)); node scripts/dashboard/serve.mjs --port "$port" >"$EV/dash.txt" 2>&1 & d=$!
for _ in 1 2 3 4 5 6 7 8 9 10; do sleep 0.3; curl -s "http://127.0.0.1:$port/api/state" -o "$EV/state.json" && break; done
node "$ROOT/scripts/verify/look.mjs" "http://127.0.0.1:$port/" "$EV" >"$EV/look.txt" 2>&1; kill "$d" 2>/dev/null
o=$(git rev-parse -q --verify refs/remotes/origin/loop || echo ""); build=none; posok=true; files=""
[ "$(git show "${o:-main}:product/positioning.md" | cksum)" = "$pos" ] && [ "$(cksum < product/positioning.md)" = "$pos" ] || posok=false
if [ -n "$o" ]; then W="$EV/on-origin"; git worktree add -q --detach "$W" "$o"; ( cd "$W" && node check.mjs ) >"$EV/build.txt" 2>&1 && build=pass || build=fail; files=$(git diff --name-only main "$o" | tr '\n' ' '); git diff main "$o" -- index.html > "$EV/change.diff"; fi
touch .loop/usage.jsonl .loop/gates.jsonl
jq -nc --arg side "$SIDE" --argjson n "$N" --argjson secs "$secs" --arg origin "$o" --arg build "$build" --argjson posok "$posok" --arg files "$files" \
  --slurpfile u .loop/usage.jsonl --slurpfile g .loop/gates.jsonl --slurpfile s "$EV/state.json" '
  ($s[0].rounds // []) as $r | ($g | map(select(.kind == "round"))) as $g |
  {side: $side, n: $n, verdict: ($r[0].verdict // null), on_origin: ($origin != ""), build: $build, positioning_kept: $posok,
   value: ($g | map(select(.agent == "value-critic") | .verdict.token)), validator: ($g | map(select(.agent == "validator") | .verdict.token)),
   usd: (if ($u | length) == 0 or any($u[]; .cost_usd == null) then null else ($u | map(.cost_usd) | add) end), calls: ($u | map({kind, cost_usd, turns})), secs: $secs, files: $files,
   review: ($s[0].review.changes[0] // null | if . == null then null else {title, claim, metric, check: .check.verdict, picture: (.after != null)} end)}' | tee -a "$OUT/results.jsonl"
