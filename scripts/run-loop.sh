#!/usr/bin/env bash
# run-loop.sh — the deterministic outer driver of the graph in docs/00-pipeline.md (v3).
#
# Each round is a FRESH headless `claude -p` executing exactly ONE iteration of $LOOP_SPEC
# (C → R → F → S → D → V → Y). The driver never reasons; it parses one result line per node
# and owns everything the round agent must not self-judge:
#   • branch isolation   — refuses to run unless on $LOOP_BRANCH, re-checked EVERY round;
#                          a SHIPPED claim only counts if HEAD actually advanced
#   • the push           — the round only commits; the DRIVER pushes origin $LOOP_BRANCH, and only
#                          after its checks (protected paths, gate records, re-validation) pass.
#                          A round that does not count has its commits moved to a local ref
#                          refs/loop-rejected/<run>-rNNN that is never pushed (decision D1, v3.2)
#   • provenance         — a commit nobody checked (an interrupted round, /loop-once, a hand edit) parks
#                          the run instead of riding along with the next push; --accept-local after review
#   • protected files    — compared before and after every agent call: in a round, and in the audit, trajectory
#                          check and re-validation around it, and again after the product checks, before the
#                          push; a difference parks the run (node P has its own check)
#   • one driver         — .loop/lock allows a single driver per working tree
#   • current state (C)  — deep audit by state-auditor at run start and every $AUDIT_EVERY rounds;
#                          BROKEN forces the next round into maintenance mode
#   • category diversity — feeds "recently shipped categories" into the next prompt
#   • plateau            — stops on rolling REJECTION RATE (rejects per shipped idea), not on
#                          "N consecutive fully-rejected rounds" (that signal never fires; v2.1)
#   • reset              — a rejected round forces the next round to a different funnel angle
#   • trajectory (T)     — every $TRAJ_EVERY rounds an independent agent checks for drift;
#                          with JEV_MODE=prefilter also EARLY, when Jev flags a shipped change as
#                          the same tactic as a recent one (Jev only triggers T, T still decides)
#   • positioning (P)    — on a value STOP, optionally lets strategist + positioning-critic re-aim
#                          the soft fields (AUTONOMOUS_POSITIONING=true), at most
#                          $MAX_AUTO_POSITIONING times; resumes only if that changed a soft field
#                          (an AGREED that changed nothing parks too); otherwise parks and waits for a human
#   • round timeout      — a hung round is killed after $ROUND_TIMEOUT seconds (counts as NOOP)
#
# Usage:  scripts/run-loop.sh [N]        # N overrides ROUNDS from loop.config.env
# Env:    CONFIG (loop.config.env) · CLAUDE_BIN (claude) · any config key (env beats file) ·
#         SKIP_START_AUDIT=1 · ROUND_TIMEOUT (1800) · JEV_BIN (scripts/jev/jev.mjs; docs/09-jev.md)
#         scripts/run-loop.sh --accept-local   # you reviewed the local commits it listed
# Stop:   kill $(cat .loop/run.pid)      # also kills the round in flight
# Logs:   .loop/loop.log (one line per event) · .loop/round-NNN.log · .loop/audit-NNN.log ·
#         .loop/traj-NNN.log · .loop/position-NNN.log · .loop/push-NNN.log · .loop/state (WAITING_FOR_P when parked) ·
#         .loop/jev.jsonl (every Jev call, any mode) · .loop/events.jsonl (structured run / round /
#         step events for scripts/dashboard/; the round agent adds `step` events via scripts/loop-event.sh)
#         Each *.log is the reply the driver parses; with jq installed a sibling *.jsonl holds the
#         full stream-json transcript, and every gate decision in it (VALUE / VERDICT / TRAJ / AUDIT /
#         POSITION, with the gate's full report and evidence) is appended to .loop/gates.jsonl —
#         the cumulative, cross-run dataset for calibrating the gates (scripts/gate-log.sh).
#
# Portability: written for macOS /bin/bash 3.2. Do NOT use `${arr[@]: -N}` (returns an empty
# array when the array is shorter than N — the bug that silently disabled v2.1's plateau).
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; cd "$ROOT"

CONFIG="${CONFIG:-loop.config.env}"
[ -f "$CONFIG" ] || { echo "REFUSE: $CONFIG not found. Copy and fill loop.config.env first."; exit 1; }
# Environment overrides beat the config file (documented usage: LOOP_MODEL=... scripts/run-loop.sh).
OVERRIDABLE="ROUNDS LOOP_MODEL POSITIONING_MODEL LOOP_BRANCH DEPLOY_BRANCH WINDOW PLATEAU_REJ PLATEAU_SHIP MAX_CONSEC_REJECTED MAX_NOOP MAX_CONSEC_MAINT TRAJ_EVERY AUDIT_EVERY AUTONOMOUS_POSITIONING MAX_AUTO_POSITIONING LOOP_SPEC POSITIONING STATE ROUND_TIMEOUT JEV_MODE JEV_REJECT_P PROTECTED_PATHS GATE_VALUE_AGENT GATE_VALIDATOR_AGENT LIMIT_WAIT LIMIT_MAX_WAIT CHECK_CMDS PUSH_UNVERIFIED SHOT_FILE SPEC_CHECK"
for v in $OVERRIDABLE; do eval "_env_$v=\${$v-__unset__}"; done
# shellcheck disable=SC1090
set -a; . "$CONFIG"; set +a
for v in $OVERRIDABLE; do eval "[ \"\$_env_$v\" = __unset__ ] || $v=\$_env_$v"; done

ACCEPT=0; CHECK_CONFIG=0
case "${1:-}" in --accept-local) ACCEPT=1; shift ;; --check-config) CHECK_CONFIG=1; shift ;; esac
N="${1:-${ROUNDS:-20}}"
CLAUDE_BIN="${CLAUDE_BIN:-claude}"
LOOP_MODEL="${LOOP_MODEL:-sonnet}"
POSITIONING_MODEL="${POSITIONING_MODEL:-$LOOP_MODEL}"
LOOP_BRANCH="${LOOP_BRANCH:-loop}"; DEPLOY_BRANCH="${DEPLOY_BRANCH:-main}"
WINDOW="${WINDOW:-5}"; PLATEAU_REJ="${PLATEAU_REJ:-2}"; PLATEAU_SHIP="${PLATEAU_SHIP:-3}"
MAX_CONSEC_REJECTED="${MAX_CONSEC_REJECTED:-2}"; MAX_NOOP="${MAX_NOOP:-3}"; MAX_CONSEC_MAINT="${MAX_CONSEC_MAINT:-3}"
TRAJ_EVERY="${TRAJ_EVERY:-5}"; AUDIT_EVERY="${AUDIT_EVERY:-5}"
AUTONOMOUS_POSITIONING="${AUTONOMOUS_POSITIONING:-false}"; MAX_AUTO_POSITIONING="${MAX_AUTO_POSITIONING:-1}"
LOOP_SPEC="${LOOP_SPEC:-.claude/tasks/innovation_loop.md}"
POSITIONING="${POSITIONING:-product/positioning.md}"; STATE="${STATE:-product/state.md}"
ROUND_TIMEOUT="${ROUND_TIMEOUT:-1800}"
# Without jq there are no gate records, so nothing independent says a round passed. Such rounds stay local
# (UNVERIFIED) unless the owner opts in to pushing them on the round's own word.
PUSH_UNVERIFIED="${PUSH_UNVERIFIED:-false}"
# A usage/session limit is not a failure of the product or the harness: never count it as a NOOP.
# LIMIT_WAIT=off stops the run with a USAGE_LIMIT reason; LIMIT_WAIT=<seconds> waits and runs the same call
# again, until LIMIT_MAX_WAIT seconds of waiting in total.
# A wait under 60s would only hammer the limit (and LIMIT_WAIT=0 never used up LIMIT_MAX_WAIT: v3.2 P0-2).
LIMIT_WAIT="${LIMIT_WAIT:-off}"; LIMIT_MAX_WAIT="${LIMIT_MAX_WAIT:-28800}"
# What a round may never change: its own judges, the harness, and the objective (node P owns positioning).
# Only the loop's own files under scripts/ — the product this is copied into may keep its code there too.
LOOP_SCRIPTS="scripts/run-loop.sh scripts/gate-log.sh scripts/loop-event.sh scripts/install-hooks.sh scripts/test-driver.sh scripts/test-safety.sh scripts/doctor.sh scripts/outcomes.mjs scripts/checks.mjs scripts/adapters scripts/jev scripts/dashboard scripts/eval"
PROTECTED_PATHS="${PROTECTED_PATHS:-.claude/agents .claude/commands $LOOP_SPEC $LOOP_SCRIPTS .github $CONFIG $POSITIONING product/outcomes.jsonl product/checks}"
SPEC_CHECK="${SPEC_CHECK:-warn}"   # enforce | warn | off: a shipped round's spec against scripts/checks.mjs
# The subagent names the driver cross-checks in .loop/gates.jsonl (they must match .claude/agents/*.md `name:`).
GATE_VALUE_AGENT="${GATE_VALUE_AGENT:-value-critic}"; GATE_VALIDATOR_AGENT="${GATE_VALIDATOR_AGENT:-validator}"
JEV_MODE="${JEV_MODE:-off}"; JEV_REJECT_P="${JEV_REJECT_P:-0.85}"; JEV_BIN="${JEV_BIN:-$ROOT/scripts/jev/jev.mjs}"
export JEV_MODE JEV_REJECT_P   # the round agent's own Jev calls (spec Step 2b, validator 3b) inherit the mode

# --- every number the driver (or its gate-log.sh) reads, checked once before any call (v3.2 P0-2) ---
# A bad value would otherwise surface mid-run: an empty or 0 *_EVERY divides by zero, a non-number
# breaks the [ -ge ] tests, a bad GATE_EVIDENCE_CHARS silently records no gates (every SHIPPED → NOOP).
# Plain decimal integers only: no sign, no leading zero (bash reads 08 as bad octal), at most 9 digits.
need_int() {  # $1 key (as named in the REFUSE line), $2 value, $3 minimum
  case "$2" in ''|*[!0-9]*|0?*) ;; *) [ "${#2}" -le 9 ] && [ "$2" -ge "$3" ] && return 0 ;; esac
  echo "REFUSE: $1 must be a whole number >= $3 (got '$2')."; exit 1; }
need_int "ROUNDS (or the N argument)" "$N" 1
need_int WINDOW "$WINDOW" 1; need_int PLATEAU_REJ "$PLATEAU_REJ" 1; need_int PLATEAU_SHIP "$PLATEAU_SHIP" 1
need_int MAX_CONSEC_REJECTED "$MAX_CONSEC_REJECTED" 1; need_int MAX_NOOP "$MAX_NOOP" 1; need_int MAX_CONSEC_MAINT "$MAX_CONSEC_MAINT" 1
need_int TRAJ_EVERY "$TRAJ_EVERY" 1; need_int AUDIT_EVERY "$AUDIT_EVERY" 1; need_int MAX_AUTO_POSITIONING "$MAX_AUTO_POSITIONING" 0
need_int ROUND_TIMEOUT "$ROUND_TIMEOUT" 1; need_int LIMIT_MAX_WAIT "$LIMIT_MAX_WAIT" 0
[ "$LIMIT_WAIT" = off ] || need_int "LIMIT_WAIT (or off)" "$LIMIT_WAIT" 60
[ -z "${GATE_EVIDENCE_CHARS:-}" ] || need_int GATE_EVIDENCE_CHARS "$GATE_EVIDENCE_CHARS" 0
printf '%s' "$JEV_REJECT_P" | grep -Eq '^(0?\.[0-9]+|0|1|1\.0+)$' \
  || { echo "REFUSE: JEV_REJECT_P must be a probability from 0 to 1, e.g. 0.85 (got '$JEV_REJECT_P')."; exit 1; }
case "$SPEC_CHECK" in enforce|warn|off) ;; *) echo "REFUSE: SPEC_CHECK must be enforce, warn or off (got '$SPEC_CHECK')."; exit 1 ;; esac
[ "$CHECK_CONFIG" = 1 ] && exit 0   # scripts/doctor.sh: the numbers are valid, and nothing was written
LOGDIR="$ROOT/.loop"; mkdir -p "$LOGDIR"
RUN_ID="$(date '+%Y%m%dT%H%M%S')-$$"; export LOOP_RUN_ID="$RUN_ID"   # unique even for two runs in one second; Jev rows carry it

# --- one driver per working tree (v3.3) --------------------------------------------------------
# Taken before anything in .loop/ is written: a second driver would overwrite the first one's pid, round
# logs and gate records. mkdir is atomic. The lock names its owner by pid AND process start time, so a
# reused pid does not look like a live run. A dead owner's lock is taken over under a second mkdir lock,
# so two starters cannot both reclaim it.
LOCK="$LOGDIR/lock"; HAVE_LOCK=0
proc_start() { LC_ALL=C ps -o lstart= -p "$1" 2>/dev/null | tr -s ' ' | sed 's/^ //;s/ $//'; }
same_proc() {  # $1 pid, $2 recorded start time → 0 when that very process is still alive
  local now; case "$1" in ''|*[!0-9]*) return 1 ;; esac
  now=$(proc_start "$1"); [ -n "$now" ] || { kill -0 "$1" 2>/dev/null; return; }
  [ -z "$2" ] || [ "$now" = "$2" ]; }
lock_field() { cat "$LOCK/$1" 2>/dev/null; }
take_lock() {
  local t pid pg
  while ! mkdir "$LOCK" 2>/dev/null; do
    [ -d "$LOCK" ] || { [ -w "$LOGDIR" ] && continue; echo "REFUSE: cannot create $LOCK."; exit 1; }
    t=0; while [ -d "$LOCK" ] && [ ! -s "$LOCK/pid" ] && [ "$t" -lt 3 ]; do sleep 1; t=$((t+1)); done   # an owner between mkdir and its pid
    pid=$(lock_field pid)
    if same_proc "$pid" "$(lock_field started)"; then
      echo "REFUSE: a loop is already running in this working tree (pid $pid, run $(lock_field run), started $(lock_field started))."
      echo "        Last event: $(tail -1 "$LOGDIR/loop.log" 2>/dev/null | cut -c1-160)"
      echo "        Watch it: tail -f .loop/loop.log   Stop it: kill $pid"; exit 1
    fi
    if ! mkdir "$LOCK.reclaim" 2>/dev/null; then
      echo "REFUSE: another driver is taking over a stale lock right now. If none is, remove $LOCK.reclaim and rerun."; exit 1
    fi
    if [ "$(lock_field pid)" != "$pid" ]; then rmdir "$LOCK.reclaim"; continue; fi
    # A killed driver (kill -9) can leave its agent running; that agent may still commit to this tree.
    pg=$(lock_field agent)
    if [ -n "$pg" ] && kill -0 -- "-$pg" 2>/dev/null && { [ -z "$(proc_start "$pg")" ] || same_proc "$pg" "$(lock_field agent_started)"; }; then
      rmdir "$LOCK.reclaim"
      echo "REFUSE: the previous driver died but its agent is still running (process group $pg). Stop it first: kill -- -$pg"; exit 1
    fi
    rm -rf "$LOCK"; if mkdir "$LOCK" 2>/dev/null; then rmdir "$LOCK.reclaim"; break; fi
    rmdir "$LOCK.reclaim"
  done
  HAVE_LOCK=1; proc_start $$ > "$LOCK/started"; echo "$RUN_ID" > "$LOCK/run"; echo $$ > "$LOCK/pid"; }
CUR_PG=""
# The picture BUILD_CMD leaves behind (SHOT_FILE, or the first .png named in BUILD_CMD / OBSERVE). The validator's
# last check wrote it, so a copy taken when a round ships shows the product as it was checked: the dashboard's
# "after". The driver takes no screenshot itself, and a picture older than the round is not used.
SHOT_FILE="${SHOT_FILE:-$(printf '%s\n' "${BUILD_CMD:-} ${OBSERVE:-}" | tr -s ' \t"' '\n\n\n' | grep -m1 '\.png$')}"
shot_mark() { : > "$LOGDIR/shot.mark"; }
keep_shot() {  # $1 round (0 = the start audit)
  [ -n "$SHOT_FILE" ] && [ -f "$SHOT_FILE" ] && [ ! "$LOGDIR/shot.mark" -nt "$SHOT_FILE" ] || return 0
  mkdir -p "$LOGDIR/shots" && cp "$SHOT_FILE" "$LOGDIR/shots/$RUN_ID-r$(pad "$1").png" 2>/dev/null; return 0; }
cleanup() {
  [ "$HAVE_LOCK" = 1 ] || return 0
  [ -n "$CUR_PG" ] && kill -TERM -- "-$CUR_PG" 2>/dev/null
  pkill -P $$ 2>/dev/null
  # only the owner clears the run's own state
  [ "$(cat "$LOGDIR/run.pid" 2>/dev/null)" = "$$" ] && rm -f "$LOGDIR/run.pid"
  [ "$(lock_field pid)" = "$$" ] && rm -rf "$LOCK"
  return 0; }
trap cleanup EXIT
trap 'exit 143' TERM; trap 'exit 130' INT
take_lock; echo $$ > "$LOGDIR/run.pid"
say() { echo "$*" | tee -a "$LOGDIR/loop.log"; }
# shellcheck source=loop-event.sh
. "$ROOT/scripts/loop-event.sh"; export LOOP_EVENTS="$LOGDIR/events.jsonl"   # emit (see dashboard)
pad() { printf '%03d' "$1"; }

# --- result-line parsing ---------------------------------------------------------------------
# Agents wrap the protocol line in backticks or indent it more often than not (11/20 rounds in the
# web-v2 example run). Strip backticks, anchor at line start, take the LAST match.
resline() {  # $1 file, $2 key → full line
  tr -d '`' < "$1" | grep -E "^[[:space:]]*$2:" | tail -1; }
verdict() {  # $1 file, $2 key → first UPPERCASE token after "KEY:" (e.g. AGREED, not DISAGREED)
  resline "$1" "$2" | sed -E "s/^[[:space:]]*$2:[[:space:]]*([A-Z_]+).*/\1/"; }

# --- headless call with a per-round timeout (portable: macOS has no `timeout`) -----------------
# With jq, capture the full stream-json transcript (subagent reports + their tool calls) so the gate
# decisions can be recorded; without it, fall back to plain text — the driver works either way.
STREAM=0; command -v jq >/dev/null && STREAM=1
run_claude_once() {  # $1 log (the reply the driver parses), $2 model, $3 prompt
  # Each call runs in its own process group (set -m), so a timeout — or the round simply ending —
  # also reaps what it spawned (subagents, browsers, simulators, dev servers). stdin is /dev/null:
  # a background process group that reads a terminal would be stopped by SIGTTIN.
  local raw="$1" pid t=0; [ "$STREAM" = 1 ] && raw="${1%.log}.jsonl"
  # LOOP_NO_PUSH=1: no agent the driver starts may push; the pre-push hook refuses while it is set.
  set -m
  if [ "$STREAM" = 1 ]; then
    LOOP_NO_PUSH=1 "$CLAUDE_BIN" -p "$3" --dangerously-skip-permissions --model "$2" --output-format stream-json --verbose </dev/null >"$raw" 2>&1 &
  else
    LOOP_NO_PUSH=1 "$CLAUDE_BIN" -p "$3" --dangerously-skip-permissions --model "$2" </dev/null >"$raw" 2>&1 &
  fi
  pid=$!; set +m; CUR_PG=$pid; proc_start "$pid" > "$LOCK/agent_started"; echo "$pid" > "$LOCK/agent"
  # poll quickly for the first second (a refused or limited call returns at once), then every second
  local q=0; while [ "$q" -lt 5 ] && kill -0 "$pid" 2>/dev/null; do sleep 0.2; q=$((q+1)); done
  while kill -0 "$pid" 2>/dev/null; do
    if [ "$t" -ge "$ROUND_TIMEOUT" ]; then
      echo "TIMEOUT after ${ROUND_TIMEOUT}s" >>"$raw"; kill -TERM -- "-$pid" 2>/dev/null || kill "$pid" 2>/dev/null
      t=0; while kill -0 "$pid" 2>/dev/null && [ "$t" -lt 5 ]; do sleep 1; t=$((t+1)); done
      kill -KILL -- "-$pid" 2>/dev/null; break
    fi
    sleep 1; t=$((t+1))
  done
  wait "$pid" 2>/dev/null; kill -TERM -- "-$pid" 2>/dev/null; CUR_PG=""; rm -f "$LOCK/agent" "$LOCK/agent_started"
  [ "$STREAM" = 1 ] && { reply_text "$raw" >"$1"; record_usage "$1"; }; return 0; }
# What each claude -p call cost, from its transcript's `result` event(s), to .loop/usage.jsonl — the
# denominator for any eval ("$ per merged change"). One row per call; kind and round come from the log name
# (round-003, audit-005, traj-, position-, reval-). A background agent can wake the session again, giving
# several results: take each session's last (its totals are cumulative) and add sessions. A call killed by
# the timeout or cut by a usage limit has no result — its cost is null (unknown), never 0.
record_usage() {  # $1 log
  local base kind rnd; base=$(basename "$1" .log); kind=${base%-*}; rnd=${base##*-}
  jq -R -s -c --arg run "$RUN_ID" --arg kind "$kind" --arg round "$rnd" '
    split("\n") | map(fromjson? // empty) | map(select(.type == "result")) as $r
    | ($r | group_by(.session_id) | map(last)) as $l
    | def sum(f): ($l | map(f // 0) | add // 0);
    { run: $run, kind: $kind, round: ($round | tonumber? // null), ts: (now | todate), results: ($r | length),
      cost_usd: (if ($l | length) == 0 or any($l[]; .total_cost_usd == null) then null else sum(.total_cost_usd) end),
      duration_ms: (if ($l | length) == 0 then null else sum(.duration_ms) end),
      turns: (if ($l | length) == 0 then null else sum(.num_turns) end),
      tokens: { input: sum(.usage.input_tokens), output: sum(.usage.output_tokens),
                cache_read: sum(.usage.cache_read_input_tokens), cache_write: sum(.usage.cache_creation_input_tokens) },
      models: ([$l[] | (.modelUsage // {}) | to_entries[]] | group_by(.key)
               | map({key: .[0].key, value: {cost_usd: (map(.value.costUSD // 0) | add), output_tokens: (map(.value.outputTokens // 0) | add)}})
               | from_entries) }' "${1%.log}.jsonl" >> "$LOGDIR/usage.jsonl" 2>/dev/null || true
  local c; c=$(tail -1 "$LOGDIR/usage.jsonl" 2>/dev/null | jq -r 'select(.cost_usd != null) | "$\(.cost_usd * 100 | round / 100) · \(.duration_ms / 1000 | round)s · \(.turns) turns"' 2>/dev/null)
  [ -n "$c" ] && say "    usage: $c"; return 0; }
# The reply = the transcript's final `result`; for a killed round, a crash, or a plain-text
# CLAUDE_BIN there is none, so keep every line that is not a JSON event (incl. the TIMEOUT line).
reply_text() {
  local r; r=$(jq -rR 'fromjson? | select(.type == "result") | .result // empty' "$1" 2>/dev/null)
  if [ -n "$r" ]; then printf '%s\n' "$r"; else grep -v '^{' "$1"; fi; return 0; }
# The CLI's limit notice replaces the whole reply ("You've hit your session limit · resets 12:30am …").
# Only a SHORT reply counts: a normal round may well mention limits in product text.
limit_line() {  # $1 reply log → the limit message, or empty
  [ -f "$1" ] && [ "$(wc -c < "$1" | tr -d ' ')" -lt 600 ] || return 0
  grep -m1 -iE "hit your (session|usage|weekly|daily|monthly) limit|usage limit (reached|exceeded)|limit (will )?resets? (at|in) " "$1" | cut -c1-200; return 0; }
LIMIT_LINE=""; limit_waited=0
run_claude() {  # same arguments as run_claude_once; sets LIMIT_LINE when the call ended on a usage limit
  while :; do
    run_claude_once "$@"; LIMIT_LINE=$(limit_line "$1")
    [ -n "$LIMIT_LINE" ] || return 0
    say "  !! usage limit: $LIMIT_LINE"; emit limit "line=$LIMIT_LINE"
    if [ "$LIMIT_WAIT" = off ] || [ $((limit_waited + LIMIT_WAIT)) -gt "$LIMIT_MAX_WAIT" ]; then return 0; fi
    say "     waiting ${LIMIT_WAIT}s, then running the same call again (waited ${limit_waited}s of ${LIMIT_MAX_WAIT}s so far)"
    sleep "$LIMIT_WAIT"; limit_waited=$((limit_waited + LIMIT_WAIT))
  done; }
# How the run ended, for the final log line: set by every stop that ends the run. Empty after the loop =
# it ran to its round cap, the only exit that emits `done` (a stop is not "done": v3.2 P0-5).
END_HOW=""
stop_for_limit() {  # $1 round
  END_HOW="stopped: usage limit"
  echo "USAGE_LIMIT: $LIMIT_LINE" > "$LOGDIR/state"; emit stop "round#=$1" "reason=usage limit: $LIMIT_LINE"
  say "=== STOP: usage limit — $LIMIT_LINE. Not a product or harness failure; no NOOP counted. Run scripts/run-loop.sh again after the reset: an unfinished round resumes from the ledger's [IN_PROGRESS] (Step 0). ==="; }

record_gates() {  # $1 log, $2 kind, $3 round, $4 outcome line, $5 commit (only when HEAD moved)
  [ "$STREAM" = 1 ] || return 0
  local n; n=$("$ROOT/scripts/gate-log.sh" "${1%.log}.jsonl" "$RUN_ID" "$2" "$3" "${4:-}" "${5:-}" 2>/dev/null)
  [ "${n:-0}" -gt 0 ] 2>/dev/null && say "    gates recorded: $n -> .loop/gates.jsonl"; return 0; }

# --- what the round's own gates decided, from .loop/gates.jsonl (not from the round's self-report)
gate_counts() {  # $1 round → "<value REJECTs> <validator hand-backs> <last validator PASS 0|1> <all hand-backs> <value ACCEPTs> <agents seen>"
  [ "$STREAM" = 1 ] && [ -f "$LOGDIR/gates.jsonl" ] || { echo "0 0 0 0 0 -"; return 0; }
  jq -Rrn --arg run "$RUN_ID" --argjson r "$1" --arg va "$GATE_VALUE_AGENT" --arg vd "$GATE_VALIDATOR_AGENT" '
    [inputs | fromjson? | select(.run == $run and .kind == "round" and .round == $r)] as $g
    | ($g | map(select(.agent == $vd))) as $v
    | [($g | map(select(.agent == $va and .verdict.token == "REJECT")) | length),
       ($v | length), (if ($v | last | .verdict.token) == "PASS" then 1 else 0 end), ($g | length),
       ($g | map(select(.agent == $va and .verdict.token == "ACCEPT")) | length),
       ($g | map(.agent) | unique | join(",") | if . == "" then "-" else . end)]
    | map(tostring) | join(" ")' "$LOGDIR/gates.jsonl" 2>/dev/null || echo "0 0 0 0 0 -"; }

# --- protected paths: a round that edits its judges, the harness or the objective is parked ----
# Fingerprint of the working tree vs a base commit, restricted to PROTECTED_PATHS. Taken before and after
# each agent call against the same base, so only that agent's own edits (committed or not) count — an
# uncommitted soft-field edit left by autonomous node P before the call is not attributed to it.
# It sees what git reports: an edit hidden from git (ignore rules, assume-unchanged) is not in it.
protected_fp() {  # $1 base commit
  # shellcheck disable=SC2086
  { git diff "$1" -- $PROTECTED_PATHS
    git ls-files --others --exclude-standard -z -- $PROTECTED_PATHS | xargs -0 cksum 2>/dev/null; } 2>/dev/null | cksum; }
other_protected_fp() {  # the protected paths node P has no business in: all but positioning and the config
  local p keep=""; for p in $PROTECTED_PATHS; do case "$p" in "$POSITIONING"|"$CONFIG") ;; *) keep="$keep $p" ;; esac; done
  local PROTECTED_PATHS="$keep"; [ -z "$keep" ] || protected_fp HEAD; }
protected_list() {  # $1 base commit → protected files that differ from it (tracked or untracked), one per line
  # shellcheck disable=SC2086
  { git diff --name-only "$1" -- $PROTECTED_PATHS; git ls-files --others --exclude-standard -- $PROTECTED_PATHS; } 2>/dev/null | sort -u; }
protected_names() { protected_list "$1" | tr '\n' ' ' | sed 's/ $//'; }   # the same, on one line

# --- gate 0: never on the live branch (re-run every round) ---------------------------------
check_branch() {
  local br; br=$(git rev-parse --abbrev-ref HEAD)
  if [ "$br" != "$LOOP_BRANCH" ] || [ "$br" = "$DEPLOY_BRANCH" ]; then
    say "REFUSE: on branch '$br'; the loop only runs on '$LOOP_BRANCH' ('$DEPLOY_BRANCH' = live). Aborting."; exit 1
  fi; }
check_branch
# The hook is a local backstop, not a boundary (`git push --no-verify` skips it): protect
# DEPLOY_BRANCH on the remote too. Refusing here only guarantees a clone never runs without it.
HOOK="$(git rev-parse --git-path hooks)/pre-push"
if [ "${ALLOW_NO_HOOK:-0}" != "1" ] && { [ ! -x "$HOOK" ] || ! grep -q "refs/heads/$DEPLOY_BRANCH)" "$HOOK"; }; then
  echo "REFUSE: no pre-push hook refusing '$DEPLOY_BRANCH' at $HOOK. Run scripts/install-hooks.sh (ALLOW_NO_HOOK=1 to override)."; exit 1
fi
if [ -x "$HOOK" ] && ! grep -q LOOP_NO_PUSH "$HOOK"; then
  say "WARNING: $HOOK predates v3.2: it does not stop a round from pushing by itself. Re-run scripts/install-hooks.sh."
fi
for f in "$LOOP_SPEC" "$POSITIONING" "$STATE"; do
  [ -f "$f" ] || { echo "REFUSE: $f not found (positioning/state are inputs to every round)."; exit 1; }
done

# An agent that runs between rounds is held to the same rule. Without this, its uncommitted edit would be the
# next round's "before", so nobody would see it. The "before" is also written to $INFLIGHT, so neither
# stopping the driver during the call nor restarting it afterwards turns the edit into the new normal.
INFLIGHT="$LOGDIR/inflight"
KEEP_FIX="inspect git diff, then undo the change, or keep it with scripts/run-loop.sh --accept-local"
between_before() {  # $1 round, $2 who
  btw_who="$2"; btw_base=$(git rev-parse HEAD); btw_fp=$(protected_fp "$btw_base")
  echo "$RUN_ID $1 $btw_base $(echo "$btw_fp" | tr -d ' ') $btw_who" > "$INFLIGHT"; }
between_after() {  # $1 round → parks the run (END_HOW is set) when protected files are not as they were
  local reason
  if [ "$(protected_fp "$btw_base")" = "$btw_fp" ]; then rm -f "$INFLIGHT"; return 0; fi
  reason="$btw_who changed protected paths ($(protected_names "$btw_base")) — only you may change the gates, the harness or positioning"
  say "=== STOP: $reason ==="; emit stop "round#=$1" "reason=$reason"
  park_for_human "$reason" "$KEEP_FIX"; }

# --- node C: deep audit (fresh agent; rewrites product/state.md) ---------------------------
maint_flag=0
run_audit() {   # $1 = round number for the log name, $2 = why (optional)
  local alog="$LOGDIR/audit-$(pad "$1").log"
  say "  · state audit @ round $1${2:+ ($2)} -> $alog"; emit audit_start "round#=$1" "why=${2:-}"
  between_before "$1" "the state audit @ round $1"
  run_claude "$alog" "$LOOP_MODEL" "Spawn the state-auditor subagent (.claude/agents/state-auditor.md) to audit this repository and the running product from scratch and REWRITE $STATE. Report its final AUDIT: line verbatim as your last line."
  local A; A=$(resline "$alog" AUDIT); say "    ${A:-<no AUDIT line>}"
  emit audit "round#=$1" "verdict=$(verdict "$alog" AUDIT)" "line=$A"
  record_gates "$alog" audit "$1" "$A"
  [ "$(verdict "$alog" AUDIT)" = "BROKEN" ] && { maint_flag=1; say "    state BROKEN — next round forced MAINTENANCE"; }; between_after "$1"; }

# --- node P (autonomous): two senior agents must agree -------------------------------------
auto_pos=0
# What "positioning changed" means, mechanically: the content of $POSITIONING without its front
# matter (version / approved_by / pending_human_review) and without its "## Change log" section,
# plus the VALUES of the keys $CONFIG mirrors soft fields into (NORTH_STAR / FUNNEL / CATEGORIES, as
# .claude/commands/position.md mirrors them), read by sourcing $CONFIG in a subshell the way the
# driver itself reads it at startup — so a multi-line value counts by its value, and a comment or
# another setting does not count. (Sourcing an agent-edited file runs nothing the agent could not
# already run: it has a shell in this repo, and the next run sources the file anyway.)
# A version bump, a change-log line, a comment or another setting is not a re-aim; any other
# difference is a change.
positioning_hash() {
  { awk 'NR==1 && /^---[[:space:]]*$/ { fm=1; next }
         fm { if (/^---[[:space:]]*$/) fm=0; next }
         /^##[[:space:]]+[Cc]hange[ -]?[Ll]og/ { cl=1; next }
         cl && /^##?[[:space:]]/ { cl=0 }
         !cl' "$POSITIONING" 2>/dev/null
    echo "--- $CONFIG"
    ( unset NORTH_STAR FUNNEL CATEGORIES; set +u; . "$CONFIG" >/dev/null 2>&1 </dev/null
      printf '%s=%s:%s\n' NORTH_STAR "${#NORTH_STAR}" "$NORTH_STAR" FUNNEL "${#FUNNEL}" "$FUNNEL" CATEGORIES "${#CATEGORIES}" "$CATEGORIES" ); } | cksum; }
# What only a human may change (v3.3), as text to compare: everything in the positioning file except its
# front matter, its change log, and the NAMED soft fields inside "## Soft fields" (north star, funnel,
# categories, next stage, falsifier). A new section, an unknown field or any edit elsewhere counts as hard.
positioning_hard() {  # $1 file
  awk 'NR==1 && /^---[[:space:]]*$/ { fm=1; next }
       fm { if (/^---[[:space:]]*$/) fm=0; next }
       /^##[[:space:]]+[Cc]hange[ -]?[Ll]og/ { cl=1; soft=0; next }
       cl && /^##?[[:space:]]/ { cl=0 }
       cl { next }
       /^##[[:space:]]+[Ss]oft/ { soft=1; ok=0; print; next }
       /^#/ { soft=0 }
       soft && /^[-*][[:space:]]/ { l=tolower($0); gsub(/[*_`]/, "", l); sub(/^-?[[:space:]]*/, "", l)
         ok = (l ~ /^(north star|funnel|categor|next stage|falsifier)/) }
       soft && (ok || /^[[:space:]]*$/) { next }
       { print }' "$1" 2>/dev/null; }
# Every setting in the config by value, except the three mirrored soft fields. Comments do not count.
config_hard() {  # $1 absolute path
  env -i HOME="$HOME" PATH="$PATH" bash -c 'set -a; . "$1" >/dev/null 2>&1 </dev/null; unset NORTH_STAR FUNNEL CATEGORIES _; export -p' _ "$1" 2>/dev/null; }
pos_park_note=""
run_autonomous_positioning() {   # returns 0 if positioning changed (continue), 1 otherwise (park)
  local base plog before after changed=no V P cfg bad="" names fp0
  base="$LOGDIR/position-$(pad "$1")"; plog="$base.log"
  case "$CONFIG" in /*) cfg="$CONFIG" ;; *) cfg="$ROOT/$CONFIG" ;; esac
  say "  · autonomous positioning @ round $1 (attempt $((auto_pos+1))/$MAX_AUTO_POSITIONING) -> $plog"; emit position_start "round#=$1"
  before=$(positioning_hash); cp "$POSITIONING" "$base.before.md"; cp "$cfg" "$base.before.env"
  fp0=$(other_protected_fp); between_before "$1" "autonomous positioning @ round $1"
  run_claude "$plog" "$POSITIONING_MODEL" "Run the autonomous mode of .claude/commands/position.md: spawn strategist, then positioning-critic on its proposal; apply to SOFT fields of $POSITIONING only if the critic returns AGREED; mirror soft fields into loop.config.env. End with the POSITION: line verbatim."
  after=$(positioning_hash); [ "$before" != "$after" ] && changed=yes
  P=$(resline "$plog" POSITION); say "    ${P:-<no POSITION line>}"; V=$(verdict "$plog" POSITION)
  names=""
  [ "$(positioning_hard "$base.before.md")" = "$(positioning_hard "$POSITIONING")" ] || names="$POSITIONING"
  [ "$(config_hard "$base.before.env")" = "$(config_hard "$cfg")" ] || names="${names:+$names, }$CONFIG"
  if [ -n "$names" ]; then bad="it changed fields only a human may change ($names)"
  elif [ "$V" != AGREED ] && [ "$changed" = yes ]; then bad="it changed soft fields although the result was ${V:-missing}, not AGREED"; fi
  if [ -n "$bad" ]; then
    # Keep what it wanted as a diff, then put the objective back: a rerun must not pick it up unseen.
    changed=refused
    { diff -u "$base.before.md" "$POSITIONING"; diff -u "$base.before.env" "$cfg"; } > "$base.diff"
    cp "$base.before.md" "$POSITIONING"; cp "$base.before.env" "$cfg"
    pos_park_note="autonomous positioning was refused: $bad; the files were restored and the attempted change is in .loop/position-$(pad "$1").diff"
    say "    POSITION refused: $bad — restored; diff kept at $base.diff"
  elif [ "$(other_protected_fp)" != "$fp0" ]; then
    changed=refused; pos_park_note="autonomous positioning changed protected files outside positioning; inspect git status before rerunning"
    say "    POSITION refused: protected files outside $POSITIONING / $CONFIG changed"
  fi
  rm -f "$base.before.md" "$base.before.env"
  [ "$(other_protected_fp)" != "$fp0" ] || rm -f "$INFLIGHT"   # still changed: the next start parks too
  emit position "round#=$1" "verdict=$V" "changed=$changed" "line=$P"
  record_gates "$plog" position "$1" "$P"
  [ "$changed" = refused ] && return 1
  # Only AGREED with a change resumes. AGREED that changed nothing means both agents agreed to stop
  # (a "no change" proposal, examples/ios-v3-stops run B): that is a park, not a re-aim. So is HOLD.
  if [ "$V" = "AGREED" ] && [ "$changed" = yes ]; then auto_pos=$((auto_pos+1)); return 0; fi
  if [ "$V" = "AGREED" ] || [ "$V" = "HOLD" ]; then
    pos_park_note="strategist and positioning-critic agreed, but no soft field changed: they agree a human is needed"
    say "    POSITION $V with no soft-field change in $POSITIONING / $CONFIG — not a re-aim; parking for a human"
  fi
  return 1; }

# --- node T: independent trajectory check -------------------------------------------------
run_traj() {   # $1 round, $2 why → sets STOP / reset_flag / redirect_line from the TRAJ line
  local tlog="$LOGDIR/traj-$(pad "$1").log"
  say "  · trajectory check @ round $1${2:+ ($2)}"; emit traj_start "round#=$1" "why=$2"
  between_before "$1" "the trajectory check @ round $1"
  run_claude "$tlog" "$LOOP_MODEL" "Spawn the trajectory-monitor subagent (.claude/agents/trajectory-monitor.md) over the last $TRAJ_EVERY commits, judged against $POSITIONING. Report its TRAJ: line verbatim as your last line."
  local T; T=$(resline "$tlog" TRAJ); say "    ${T:-<no TRAJ line>}"
  emit traj "round#=$1" "verdict=$(verdict "$tlog" TRAJ)" "line=$T" "why=$2"
  record_gates "$tlog" traj "$1" "$T"
  case "$(verdict "$tlog" TRAJ)" in
    STOP)     STOP="trajectory monitor halted the run (round $1)" ;;
    # Keep the whole line: a REDIRECT names where to go, and the next round must see it — a bare
    # "pick something different" lets the round wander anywhere but there.
    REDIRECT) reset_flag=1; redirect_line=$(printf '%s' "$T" | cut -c1-600) ;;
  esac; between_after "$1"; }

# --- Jev same-tactic pre-check (optional, docs/09-jev.md) -----------------------------------
# Only ever returns "run T early" (0) or "nothing" (1). It cannot stop, reset or ship anything:
# shadow mode just logs, and an OFF / UNAVAILABLE / ESCALATE / DISTINCT line is a no-op.
jev_same_tactic() {   # $1 round
  [ "$JEV_MODE" = "off" ] && return 1
  local J; J=$("$JEV_BIN" same-tactic --n "$TRAJ_EVERY" 2>/dev/null | tr -d '`' | grep -E '^[[:space:]]*JEV:' | tail -1)
  say "  · jev same-tactic: ${J:-<no JEV line>}"; emit jev_same "round#=$1" "line=$J"
  [ "$JEV_MODE" = "prefilter" ] && [ "$(echo "$J" | sed -E 's/^[[:space:]]*JEV:[[:space:]]*([A-Z_]+).*/\1/')" = "SAME" ]; }

# --- Jev claim-evidence check (optional, docs/09-jev.md) --------------------------------------
# Is the validator's PASS backed by what it actually ran (its tool outputs in gates.jsonl)? Jev can
# only TRIGGER a fresh, independent re-validation; whether the round counts as shipped is decided by
# that validator's VERDICT, under the same rule as any other validator hand-back.
jev_claim_check() {   # $1 round → 0 = re-validate (prefilter + UNSUPPORTED / CONTRADICTED)
  [ "$JEV_MODE" = "off" ] && return 1
  local J; J=$("$JEV_BIN" claim-evidence --run "$RUN_ID" --round "$1" 2>/dev/null | tr -d '`' | grep -E '^[[:space:]]*JEV:' | tail -1)
  say "  · jev claim-evidence: ${J:-<no JEV line>}"; emit jev_claim "round#=$1" "line=$J"
  [ "$JEV_MODE" = "prefilter" ] || return 1
  case "$(echo "$J" | sed -E 's/^[[:space:]]*JEV:[[:space:]]*([A-Z_]+).*/\1/')" in UNSUPPORTED|CONTRADICTED) return 0 ;; esac
  return 1; }
# --- Jev noop-cause (optional): a NOOP round caused by the environment or the adapter will repeat,
# so the state audit should look now rather than at the next multiple of AUDIT_EVERY. Only ever moves
# the audit earlier; the NOOP counters and the MAX_NOOP stop are untouched.
jev_noop_cause() {   # $1 round → 0 = audit now (prefilter + AUDIT_NOW)
  [ "$JEV_MODE" = "off" ] && return 1
  local J; J=$("$JEV_BIN" noop-cause --log "$LOGDIR/round-$(pad "$1").log" 2>/dev/null | tr -d '`' | grep -E '^[[:space:]]*JEV:' | tail -1)
  say "  · jev noop-cause: ${J:-<no JEV line>}"; emit jev_noop "round#=$1" "line=$J"
  [ "$JEV_MODE" = "prefilter" ] && [ "$(echo "$J" | sed -E 's/^[[:space:]]*JEV:[[:space:]]*([A-Z_]+).*/\1/')" = "AUDIT_NOW" ]; }
revalidate() {   # $1 round → 0 when a fresh validator returns PASS
  local rlog="$LOGDIR/reval-$(pad "$1").log"
  say "  · re-validation @ round $1 (the validator's PASS is not backed by its own evidence) -> $rlog"; emit reval_start "round#=$1"
  run_claude "$rlog" "$LOOP_MODEL" "Spawn the $GATE_VALIDATOR_AGENT subagent (.claude/agents/$GATE_VALIDATOR_AGENT.md) to validate, independently and from scratch, the change in the latest commit (git show HEAD) against its PRP (the PRPs/*.md file that commit adds or changes). It must run BUILD_CMD from loop.config.env itself and observe the PRP's Validator CLAIM directly; earlier validation of this change does not count. Do not edit any files. Report its VERDICT: line verbatim as your last line."
  local R; R=$(resline "$rlog" VERDICT); say "    ${R:-<no VERDICT line>}"
  record_gates "$rlog" reval "$1" "$R"; emit reval "round#=$1" "verdict=$(verdict "$rlog" VERDICT)" "line=$R"
  [ "$(verdict "$rlog" VERDICT)" = "PASS" ]; }

park_for_human() {  # $1 reason, $2 what the human does (default: positioning)
  END_HOW="parked: $1"; echo "WAITING_FOR_P: $1" > "$LOGDIR/state"; emit park "reason=$1"
  say "=== PARKED: $1 — ${2:-positioning needs a human (/position)}. State is in $LOGDIR/state. ==="; }

# --- where every commit on the loop branch came from (v3.3) --------------------------------------
# A push carries the branch's whole history, so a commit left by an interrupted round, by /loop-once or by
# hand would ride along with the next verified round. refs/loop-verified/<branch> marks the last commit that
# passed the driver's checks (or that a human accepted). A commit is accounted for when it is reachable from
# that mark, or from origin's loop or live branch. The local live branch does not count: an agent can move it.
# Anything else parks the run.
VERIFIED_REF="refs/loop-verified/$LOOP_BRANCH"; LOCAL_OK=""
unaccounted() {  # → commits on HEAD nobody checked, oldest first
  local ref known=(); for ref in "$VERIFIED_REF" "refs/remotes/origin/$LOOP_BRANCH" "refs/remotes/origin/$DEPLOY_BRANCH"; do
    git rev-parse -q --verify "$ref^{commit}" >/dev/null && known+=("^$ref"); done
  [ -n "$LOCAL_OK" ] && known+=("^$LOCAL_OK")   # this run's own UNVERIFIED rounds (no jq): never pushed by it
  git rev-list --reverse HEAD ${known[@]+"${known[@]}"}; }
list_commits() { local c; for c in $1; do say "       $(git log -1 --format='%h %an %ad %s' --date=short "$c" | cut -c1-150)"; done; }
# Protected files that are not as the driver last recorded them, committed or not: against the fingerprint an
# interrupted or parked call left, else against the last checked commit. With neither there is nothing to compare.
changed_protected() {  # sets CP_NAMES (one per line, empty = no change) and CP_SINCE
  local run rnd base="" fp="" who=""; CP_NAMES=""; CP_SINCE=""
  [ -f "$INFLIGHT" ] && read -r run rnd base fp who < "$INFLIGHT"
  if [ -n "$fp" ]; then
    [ "$(protected_fp "$base" | tr -d ' ')" != "$fp" ] || return 0
    CP_SINCE="before ${who:-round $rnd} of run $run"; CP_NAMES=$(protected_list "$base")
    [ -n "$CP_NAMES" ] || CP_NAMES="(no file to name: an uncommitted edit made before then may be gone)"
  elif base=$(git rev-parse -q --verify "$VERIFIED_REF^{commit}"); then
    CP_SINCE="the last checked commit ($(git rev-parse --short "$base"))"; CP_NAMES=$(protected_list "$base")
  fi; }
check_provenance() {  # $1 round (0 = start) → 1 and parked when HEAD holds commits nobody checked
  local un n why="" run rnd base fp who=""; un=$(unaccounted)
  if [ -f "$INFLIGHT" ]; then
    read -r run rnd base fp who < "$INFLIGHT"; why=" (round $rnd of run $run was interrupted before its checks)"
    [ -z "$who" ] || why=" ($who of run $run was interrupted, or stopped for what it changed)"
  fi
  if [ -n "$un" ]; then
    n=$(echo "$un" | wc -l | tr -d ' ')
    say "  !! $n commit(s) on $LOOP_BRANCH passed no check the driver knows of$why:"; list_commits "$un"
    changed_protected
    if [ -n "$CP_NAMES" ]; then
      say "     Protected files changed since $CP_SINCE, committed or not:"; say "$(echo "$CP_NAMES" | sed 's/^/       /')"
      why="$why; protected files changed: $(echo "$CP_NAMES" | tr '\n' ' ' | sed 's/ $//')"
    fi
    say "     Nothing was pushed or reset. Review them, then either accept: scripts/run-loop.sh --accept-local"
    say "     or set them aside: git update-ref refs/loop-rejected/manual-$RUN_ID HEAD && git reset --keep $(git rev-parse --short "$(echo "$un" | head -1)^" 2>/dev/null || echo '<commit>')"
    emit unaccounted "round#=$1" "commits#=$n" "first=$(echo "$un" | head -1 | cut -c1-12)"
    park_for_human "$n unreviewed local commit(s) on $LOOP_BRANCH$why" "review them, then scripts/run-loop.sh --accept-local"; return 1
  fi
  if [ -f "$INFLIGHT" ] && [ "$1" = 0 ] && [ -n "${fp:-}" ] && [ "$(protected_fp "$base" | tr -d ' ')" != "$fp" ]; then
    if [ -n "$who" ]; then why="since before $who of run $run"; else why="around an interrupted round"; fi
    say "  !! protected files differ from before ${who:-round $rnd} of run $run: $(protected_names "$base")"
    park_for_human "protected files changed $why ($(protected_names "$base"))" "$KEEP_FIX"; return 1
  fi
  return 0; }
accept_local() {
  [ "${LOOP_NO_PUSH:-}" != 1 ] || { echo "REFUSE: an agent the loop started may not accept its own commits."; exit 1; }
  local un; un=$(unaccounted)
  if [ -n "$un" ]; then echo "Accepting as reviewed by you (they go out with the next push of $LOOP_BRANCH):"
    for c in $un; do echo "  $(git log -1 --format='%h %an %ad %s' --date=short "$c")"; done
  else echo "No unreviewed commits on $LOOP_BRANCH."; fi
  changed_protected
  if [ -n "$CP_NAMES" ]; then
    echo "Protected files changed since $CP_SINCE. You accept them as they are now; an edit that is not committed can go out with a later round:"
    echo "$CP_NAMES" | sed 's/^/  /'
  fi
  git update-ref -m "accepted by hand" "$VERIFIED_REF" HEAD; rm -f "$INFLIGHT"; exit 0; }
[ "$ACCEPT" = 1 ] && accept_local

# --- the round's commits: pushed by the driver after its checks, or moved off the loop branch ---
# A round that does not count must not leave its commits on $LOOP_BRANCH, or the next push would
# carry them. They are kept on a local ref that is never pushed, for a human to inspect:
#   git log refs/loop-rejected/<run>-rNNN
# `reset --keep` (not --hard) keeps uncommitted work the round did not touch, e.g. a soft-field edit
# by autonomous node P. If it cannot reset, the run stops: the commits are still on the branch.
REJECT_FAILED=""; PUSH_ERR=""; UNPUSHED=(); PUSHED_HEAD=""
reject_round_commits() {  # $1 round, $2 why → 0 when nothing from this round is left on $LOOP_BRANCH
  # Never reset a branch other than the loop branch (a round that checked out DEPLOY_BRANCH, say).
  local br; br=$(git rev-parse --abbrev-ref HEAD)
  if [ "$br" != "$LOOP_BRANCH" ]; then
    REJECT_FAILED="round $1 left the loop branch (now on '$br'): nothing was reset and nothing pushed; check out '$LOOP_BRANCH' and inspect by hand"
    say "     !! $REJECT_FAILED"; return 1
  fi
  [ "$(git rev-parse HEAD)" = "$head_before" ] && return 0
  local ref n; ref="refs/loop-rejected/$RUN_ID-r$(pad "$1")"
  n=$(git rev-list --count "$head_before"..HEAD 2>/dev/null || echo "?")
  git update-ref "$ref" HEAD
  if git reset -q --keep "$head_before" >>"$LOGDIR/loop.log" 2>&1; then
    say "     not pushed: moved $n commit(s) off $LOOP_BRANCH to $ref ($2); $LOOP_BRANCH is back at $(git rev-parse --short HEAD)"
    emit rejected_commits "round#=$1" "ref=$ref" "commits#=$n" "why=$2"; return 0
  fi
  REJECT_FAILED="round $1: could not move its commits off $LOOP_BRANCH (git reset --keep $head_before failed: uncommitted changes in the way?). They are saved at $ref and were NOT pushed; reset $LOOP_BRANCH by hand before rerunning"
  say "     !! $REJECT_FAILED"; return 1; }
push_loop() {  # $1 round → 0 when origin has $LOOP_BRANCH at HEAD; sets PUSH_ERR otherwise
  local plog; plog="$LOGDIR/push-$(pad "$1").log"
  # The driver's own push: clear an inherited LOOP_NO_PUSH, or its own pre-push hook would refuse it.
  # The exact commit that was checked, not whatever the branch points at by now.
  local sha p; sha=$(git rev-parse "$VERIFIED_REF")
  if LOOP_NO_PUSH= GIT_TERMINAL_PROMPT=0 git push origin "$sha:refs/heads/$LOOP_BRANCH" </dev/null >"$plog" 2>&1; then
    say "     pushed origin $LOOP_BRANCH at $(git rev-parse --short "$sha")"; emit push "round#=$1" "ok#=1" "commit=$(git rev-parse --short "$sha")"
    PUSHED_HEAD=$sha
    for p in ${UNPUSHED[@]+"${UNPUSHED[@]}"}; do say "     round $p's verified commits went out with this push"; emit pushed_late "round#=$p"; done
    UNPUSHED=(); return 0
  fi
  PUSH_ERR=$(grep -v '^[[:space:]]*$' "$plog" | tail -1 | cut -c1-200)
  say "     !! push failed: git push origin $LOOP_BRANCH — ${PUSH_ERR:-no output} (full output: $plog). The verified commits stay on local $LOOP_BRANCH and go out with the next successful push."
  emit push "round#=$1" "ok#=0" "error=$PUSH_ERR"; return 1; }

# The one final word on a round, for the log, the events and the dashboard alike: written after every check
# and the push. The agent's own "-> LOOP_RESULT:" line above it is only its claim.
end_round() {  # $1 verdict, $2 why (may be empty), then extra key=value fields
  local v="$1" why="$2"; shift 2
  case "$v" in SHIPPED|UNVERIFIED|PUSH_FAILED) keep_shot "$i" ;; esac
  say "  == ROUND $i RESULT: $v${why:+ — $why}"
  emit round_end "round#=$i" "verdict=$v" "rejects#=$rj" "why=$why" "$@"
  # A protected edit that is still in the tree must not become the next start's "before".
  if [ "$v" = GUARD ] && ! protected_same; then
    echo "$RUN_ID $i $head_before $(echo "$guard_before" | tr -d ' ') round $i" > "$INFLIGHT"
  else rm -f "$INFLIGHT"; fi; }
# The round in hand left the protected files as they were (its own agent, or the re-validation after it).
protected_same() { [ "$(protected_fp "$head_before")" = "$guard_before" ]; }
stop_for_protected() {  # $1 round, $2 who, $3 the rule it broke (optional) → the round is GUARD, its commits leave the branch, the run parks
  local reason="$2 changed protected paths ($(protected_names "$head_before")) — ${3:-a round may not edit its gates, the harness or positioning}"
  say "=== STOP: $reason ==="
  reject_round_commits "$1" "protected paths changed" || reason="$reason; $REJECT_FAILED"
  end_round GUARD "$reason"; emit stop "round#=$1" "reason=$reason"
  park_for_human "$reason" "$KEEP_FIX"; }
START=$(git rev-parse HEAD); PUSHED_HEAD=$START
consec_reject=0; consec_noop=0; consec_maint=0; reset_flag=0; redirect_line=""
REJWIN=(); SHIPWIN=(); CATS=()
rm -f "$LOGDIR/state"
say "=== run-loop v3 START $(date '+%F %T') | N=$N model=$LOOP_MODEL branch=$LOOP_BRANCH window=$WINDOW plateau=${PLATEAU_REJ}/${PLATEAU_SHIP} audit_every=$AUDIT_EVERY traj_every=$TRAJ_EVERY auto_pos=$AUTONOMOUS_POSITIONING timeout=${ROUND_TIMEOUT}s jev=$JEV_MODE ==="
emit run_start "run=$RUN_ID" "n#=$N" "pid#=$$" "branch=$LOOP_BRANCH" "model=$LOOP_MODEL" "jev=$JEV_MODE" \
  "window#=$WINDOW" "plateau_rej#=$PLATEAU_REJ" "plateau_ship#=$PLATEAU_SHIP" "max_consec_rejected#=$MAX_CONSEC_REJECTED" \
  "max_noop#=$MAX_NOOP" "max_consec_maint#=$MAX_CONSEC_MAINT" "traj_every#=$TRAJ_EVERY" "audit_every#=$AUDIT_EVERY"
check_provenance 0
if [ -z "$END_HOW" ]; then
  rm -f "$INFLIGHT"
  # Verified commits an earlier run could not push (origin was down): retry now, they passed every check.
  if v=$(git rev-parse -q --verify "$VERIFIED_REF") && [ "$v" = "$START" ] \
     && [ -n "$(git rev-list -1 HEAD --not --remotes=origin)" ]; then
    say "  · verified commits are not on origin yet: retrying the push"; push_loop 0
  fi
  [ "${SKIP_START_AUDIT:-0}" = "1" ] || { shot_mark; run_audit 0; keep_shot 0; }
fi
[ -z "$END_HOW" ] && [ -n "$LIMIT_LINE" ] && stop_for_limit 0   # no round runs: END_HOW is set, so the loop below is skipped

i=0
while [ -z "$END_HOW" ] && [ "$i" -lt "$N" ]; do
  i=$((i+1)); STOP=""; early_traj=0; early_audit=0
  check_branch
  check_provenance "$i" || break
  rj=0; log="$LOGDIR/round-$(pad "$i").log"
  n=${#CATS[@]}; s=$(( n > 4 ? n - 4 : 0 )); recent="${CATS[*]:$s}"   # last 4, bash-3.2-safe
  note=""
  # Two different instructions: a TRAJ REDIRECT says where to go; a value-gate RESET says "not here".
  if [ -n "$redirect_line" ]; then
    note+="THIS IS A REDIRECT ROUND: the independent trajectory monitor reviewed the recent rounds and said: \"$redirect_line\". Work in the direction it names (the stage, angle or mechanism it points to) — not merely somewhere different. Value-critic still judges the idea as usual. "
  elif [ "$reset_flag" = "1" ]; then
    note+="THIS IS A RESET ROUND: the value gate rejected recent ideas — deliberately pick a DIFFERENT funnel stage / category from the recent ones and think from scratch. "
  fi
  [ "$maint_flag" = "1" ] && note+="THIS IS A MAINTENANCE ROUND: $STATE reports BROKEN — fix what it lists, do not add features (Step 1b). "
  [ "$JEV_MODE" != "off" ] && note+="JEV_MODE=$JEV_MODE: run the Jev pre-checks (spec Step 2b; validator step 3b; retry check Step 7b) — they can only fast-reject or cost one extra retry; never skip an LLM gate on a Jev pass. "
  say "--- ROUND $i/$N @ $(date '+%T') (reset=$reset_flag maint=$maint_flag) -> $log"
  head_before=$(git rev-parse HEAD); guard_before=$(protected_fp "$head_before")
  echo "$RUN_ID $i $head_before $(echo "$guard_before" | tr -d ' ')" > "$INFLIGHT"
  shot_mark; export LOOP_ROUND="$i"; emit round_start "round#=$i" "reset#=$reset_flag" "maint#=$maint_flag"

  run_claude "$log" "$LOOP_MODEL" "${note}Execute exactly ONE iteration of $LOOP_SPEC in this directory (git branch '$LOOP_BRANCH'). Read loop.config.env, $POSITIONING and $STATE first. Recently shipped categories (prefer a DIFFERENT one): ${recent:-none}. Rules: one small localized change; write a PRP every round; pass the value-critic gate (before building) AND the validator gate (after building, against the PRP) — both are independent subagents run in the foreground (never run_in_background), never self-approve; commit on $LOOP_BRANCH only and do NOT push (the driver pushes after its own checks); never touch $DEPLOY_BRANCH. End your reply with the LOOP_RESULT line exactly as the spec defines it."
  if [ -n "$LIMIT_LINE" ] && protected_same; then   # changed protected files are a GUARD, limit or not (below)
    # Cut short: the driver never checked this round, so whatever it committed is not pushed.
    # If they cannot be moved off, park instead: "rerun after the reset" would push them unchecked.
    if ! reject_round_commits "$i" "a usage limit ended the round before the driver could check it"; then
      end_round GUARD "$REJECT_FAILED"; emit stop "round#=$i" "reason=$REJECT_FAILED"
      park_for_human "$REJECT_FAILED"; break
    fi
    end_round LIMIT "a usage limit ended the round"; stop_for_limit "$i"; break
  fi
  maint_flag=0; redirect_line=""   # a redirect steers one round; later rounds follow the gates again

  RES=$(resline "$log" LOOP_RESULT); V=$(verdict "$log" LOOP_RESULT)
  say "  -> ${RES:-<no LOOP_RESULT emitted>}"
  rj=$(echo "$RES" | grep -oE 'rejects=[0-9]+' | cut -d= -f2); rj=${rj:-0}
  sh=0
  if [ "$V" = "SHIPPED" ] && [ "$(git rev-parse HEAD)" = "$head_before" ]; then
    say "     claimed SHIPPED but HEAD did not move — counting as NOOP"; V="NOOP"
  fi
  moved=""; [ "$(git rev-parse HEAD)" != "$head_before" ] && moved=$(git rev-parse HEAD)
  record_gates "$log" round "$i" "$RES" "$moved"

  br_now=$(git rev-parse --abbrev-ref HEAD)
  if [ "$br_now" != "$LOOP_BRANCH" ]; then
    reason="round $i left the loop branch (now on '$br_now') — nothing pushed; check out '$LOOP_BRANCH' and inspect by hand"
    say "=== STOP: $reason ==="
    end_round GUARD "$reason"; emit stop "round#=$i" "reason=$reason"
    park_for_human "$reason"; break
  fi
  if ! protected_same; then stop_for_protected "$i" "round $i"; break; fi

  read -r g_rej g_val g_pass g_all g_acc g_seen <<EOF
$(gate_counts "$i")
EOF
  if [ "$g_rej" -gt "$rj" ]; then
    say "     reported rejects=$rj but gate records show $g_rej $GATE_VALUE_AGENT REJECTs — counting $g_rej"; rj=$g_rej
  fi
  cat=$(echo "$RES" | grep -oE 'category=[A-Za-z0-9_-]+' | cut -d= -f2)
  no_gates=0
  if [ "$V" = "SHIPPED" ] && [ "$STREAM" = 1 ]; then
    if [ "$g_all" -eq 0 ]; then
      say "     claimed SHIPPED but no gate hand-backs were recorded for this round — cannot verify that $GATE_VALUE_AGENT / $GATE_VALIDATOR_AGENT ran — counting as NOOP"
      V="NOOP"; no_gates=1
    elif [ "$g_val" -eq 0 ] || [ "$g_pass" -ne 1 ]; then
      say "     claimed SHIPPED but the last $GATE_VALIDATOR_AGENT verdict is not PASS ($GATE_VALIDATOR_AGENT hand-backs=$g_val; agents recorded: $g_seen) — counting as NOOP"; V="NOOP"
    # A maintenance round skips research and the value gate (spec Step 1b); every other round needs an ACCEPT.
    elif [ "$g_acc" -eq 0 ] && [ "${cat:-}" != "maintenance" ]; then
      say "     claimed SHIPPED but no $GATE_VALUE_AGENT VALUE: ACCEPT was recorded this round (agents recorded: $g_seen) — counting as NOOP"; V="NOOP"
    fi
  elif [ "$V" = "SHIPPED" ]; then
    if [ "$PUSH_UNVERIFIED" = true ]; then
      say "     WARNING: gates UNVERIFIED — jq is not installed, so there are no gate records; PUSH_UNVERIFIED=true pushes this round on its own word. Install jq."
    else
      say "     gates UNVERIFIED — jq is not installed, so there are no gate records: the commits stay on local $LOOP_BRANCH and are NOT pushed. Install jq, or review and push them yourself."
      V="UNVERIFIED"
    fi
  fi
  if [ "$V" = "SHIPPED" ] && [ "$STREAM" = 1 ] && [ "$g_pass" = 1 ] && jev_claim_check "$i"; then
    revalidate "$i" || [ -n "$LIMIT_LINE" ] || { say "     re-validation did not PASS — counting as NOOP"; V="NOOP"; }
    # before anything the re-validation may have changed is run (product/checks) or pushed
    if ! protected_same; then stop_for_protected "$i" "round $i's re-validation"; break; fi
  fi
  if [ -n "$LIMIT_LINE" ]; then
    if ! reject_round_commits "$i" "a usage limit cut the driver's re-validation short"; then
      end_round GUARD "$REJECT_FAILED"; emit stop "round#=$i" "reason=$REJECT_FAILED"
      park_for_human "$REJECT_FAILED"; break
    fi
    end_round LIMIT "a usage limit cut the re-validation short"; stop_for_limit "$i"; break
  fi

  # --- what was learned, as checks: the human's own product checks, then the round's spec (docs/14-outcomes.md) ---
  check_why=""
  if [ "$V" = SHIPPED ] || [ "$V" = UNVERIFIED ]; then
    # Passed = it says so. An exit code of 0 from a script that never ran must not let a round through.
    clog="$LOGDIR/checks-$(pad "$i").log"; : > "$clog"
    checks() { LOOP_NO_PUSH=1 node "$ROOT/scripts/checks.mjs" "$@" >"$clog" 2>&1 </dev/null && grep -q '^CHECK: ok' "$clog"; }
    if [ -d product/checks ] && ! checks product; then
      check_why="a product check failed: $(grep '^CHECK: FAIL' "$clog" | cut -c13-200)"
    elif [ "$SPEC_CHECK" != off ] && ! checks round "$head_before" "${cat:-}"; then
      if [ "$SPEC_CHECK" = enforce ]; then check_why="the spec check failed: $(grep -m1 '^- ' "$clog" | cut -c3-200)"
      else say "     note: the spec check found something ($clog); SPEC_CHECK=enforce would stop this round"; fi
    fi
    [ -z "$check_why" ] || { say "     $check_why — counting as NOOP (all of it: $clog)"; V="NOOP"; }
    # Those scripts ran after the comparisons above; whatever they changed would be the next round's "before".
    if ! protected_same; then stop_for_protected "$i" "the product checks after round $i" "a check may only look; fix the one that writes there"; break; fi
  fi

  # --- D1: push only what passed every check above; anything else leaves the loop branch ---------
  push_why=""; kept=()
  if { [ "$V" = SHIPPED ] || [ "$V" = UNVERIFIED ]; } \
     && { [ "$(git rev-parse HEAD)" != "$moved" ] || ! git merge-base --is-ancestor "$head_before" HEAD; }; then
    say "     the commits are not the ones the gates saw (HEAD moved after the round, or history was rewritten) — counting as NOOP"; V="NOOP"
  fi
  if [ "$V" = SHIPPED ] || [ "$V" = UNVERIFIED ]; then
    kept=("category=${cat:-}" "step=$(echo "$RES" | grep -oE 'step=[^|]+' | cut -d= -f2- | sed 's/[[:space:]]*$//')" "base=$(git rev-parse --short "$head_before")" "commit=$(git rev-parse --short HEAD)" "subject=$(git log -1 --format=%s)")
  fi
  if [ "$V" = UNVERIFIED ]; then
    LOCAL_OK=$(git rev-parse HEAD); noop_note="no gate records (jq missing): kept local, not pushed"
  elif [ "$V" = "SHIPPED" ]; then
    git update-ref -m "run $RUN_ID round $i: $head_before..HEAD" "$VERIFIED_REF" HEAD
    emit verified "round#=$i" "base=$(git rev-parse --short "$head_before")" "commit=$(git rev-parse --short HEAD)"
    push_loop "$i" || { UNPUSHED+=("$i"); V="PUSH_FAILED"; push_why="push failed: ${PUSH_ERR:-see .loop/push-$(pad "$i").log}"; }
  elif ! reject_round_commits "$i" "the round does not count as SHIPPED (verdict ${V:-none})"; then
    end_round "${V:-NOOP}" "$REJECT_FAILED"; emit stop "round#=$i" "reason=$REJECT_FAILED"
    park_for_human "$REJECT_FAILED"; break
  fi
  if [ "$no_gates" = 1 ]; then
    reason="round $i claimed SHIPPED but recorded no gate hand-backs — the gates were skipped or recording broke; a human looks before more rounds run"
    say "=== STOP: $reason ==="
    end_round NOOP "no gate records"; emit stop "round#=$i" "reason=$reason"
    park_for_human "$reason"; break
  fi

  # Why a round ended without a result: a timeout reads differently depending on how far the round got.
  # Labels only — the round still counts as a NOOP toward MAX_NOOP. A failed push is its own outcome
  # (PUSH_FAILED), counted the same way: a push that keeps failing is structural.
  noop_why="${push_why:-$check_why}"; [ "$V" = UNVERIFIED ] && noop_why="$noop_note"
  if [ "$V" != "SHIPPED" ] && [ "$V" != UNVERIFIED ] && [ "$V" != "REJECTED" ] && grep -q '^TIMEOUT after' "$log" 2>/dev/null; then
    if [ "$g_val" -gt 0 ] && [ "$g_pass" -ne 1 ]; then
      noop_why="timeout mid-fix: the $GATE_VALIDATOR_AGENT had failed the slice and ROUND_TIMEOUT=${ROUND_TIMEOUT}s cut the fix loop off"
    elif [ "$g_val" -eq 0 ] && [ "$g_all" -gt 0 ]; then
      noop_why="timeout before validation: ROUND_TIMEOUT=${ROUND_TIMEOUT}s"
    else
      noop_why="timeout: ROUND_TIMEOUT=${ROUND_TIMEOUT}s"
    fi
  fi

  case "$V" in
    SHIPPED|UNVERIFIED)
      sh=1; consec_reject=0; consec_noop=0; reset_flag=0
      CATS+=("${cat:-?}")
      if [ "${cat:-}" = "maintenance" ]; then consec_maint=$((consec_maint+1)); else consec_maint=0; fi
      if [ "$V" = SHIPPED ]; then say "     shipped: $(git log --oneline -1)"; else say "     committed locally: $(git log --oneline -1)"; fi
      jev_same_tactic "$i" && early_traj=1
      [ "$consec_maint" -ge "$MAX_CONSEC_MAINT" ] && STOP="$MAX_CONSEC_MAINT consecutive maintenance rounds — research is dry" ;;
    REJECTED)
      consec_reject=$((consec_reject+1)); consec_noop=0
      if [ "$consec_reject" -ge "$MAX_CONSEC_REJECTED" ]; then
        STOP="value plateau — a RESET round was also fully rejected (round $i)"
      else
        reset_flag=1; say "     value gate found nothing above threshold — next round forced RESET"
      fi ;;
    *)
      consec_noop=$((consec_noop+1))
      say "     noop/no-result [consec=$consec_noop/$MAX_NOOP]${noop_why:+ — $noop_why}"
      if [ "$consec_noop" -ge "$MAX_NOOP" ]; then
        if [ "$V" = "PUSH_FAILED" ]; then
          what="rounds without a ship (the last: a verified round whose push failed)"; fix="Fix origin or its credentials (.loop/push-$(pad "$i").log); the verified commits are on local $LOOP_BRANCH"
        else
          what="build/validate failures"; fix="Fix the adapter or the product"
        fi
        say "=== STOP: $MAX_NOOP consecutive $what — structural, not a value problem. $fix, then rerun. ==="
        end_round "${V:-NOOP}" "$noop_why" ${kept[@]+"${kept[@]}"}
        emit stop "round#=$i" "reason=$MAX_NOOP consecutive $what (structural)"
        END_HOW="stopped: $MAX_NOOP consecutive $what"; break
      fi
      # A failed push has nothing to do with the round's log; Jev would only read a clean round.
      [ "$V" != "PUSH_FAILED" ] && jev_noop_cause "$i" && early_audit=1 ;;
  esac

  end_round "${V:-NOOP}" "$noop_why" ${kept[@]+"${kept[@]}"}

  # --- plateau on rolling rejection RATE (v2.1, window fixed for bash 3.2) -------------------
  REJWIN+=("$rj"); SHIPWIN+=("$sh")
  if [ "${#SHIPWIN[@]}" -gt "$WINDOW" ]; then REJWIN=("${REJWIN[@]:1}"); SHIPWIN=("${SHIPWIN[@]:1}"); fi
  if [ -z "$STOP" ] && [ "${#SHIPWIN[@]}" -ge "$WINDOW" ]; then
    sumr=0; for x in "${REJWIN[@]}"; do sumr=$((sumr+x)); done
    sums=0; for x in "${SHIPWIN[@]}"; do sums=$((sums+x)); done
    if [ "$sums" -gt 0 ] && [ $((PLATEAU_REJ*sumr)) -ge $((PLATEAU_SHIP*sums)) ]; then
      STOP="value plateau — rejection rate high over last $WINDOW rounds (rejected ideas=$sumr, shipped rounds=$sums)"
    fi
  fi

  # --- node C (deep) and node T, every K / N rounds ------------------------------------------
  if [ -z "$STOP" ]; then
    if [ $((i % AUDIT_EVERY)) -eq 0 ]; then run_audit "$i"
    elif [ "$early_audit" = "1" ]; then run_audit "$i" "early: Jev traced the NOOP to the environment or adapter"; fi
  fi
  [ -n "$END_HOW" ] && break   # the audit changed protected files: parked
  [ -n "$LIMIT_LINE" ] && { stop_for_limit "$i"; break; }
  if [ -z "$STOP" ]; then
    if [ $((i % TRAJ_EVERY)) -eq 0 ]; then run_traj "$i" ""
    elif [ "$early_traj" = "1" ]; then run_traj "$i" "early: Jev flagged a repeated tactic"; fi
  fi
  [ -n "$END_HOW" ] && break   # so did the trajectory check
  [ -n "$LIMIT_LINE" ] && { stop_for_limit "$i"; break; }

  # --- a value STOP hands control to node P --------------------------------------------------
  if [ -n "$STOP" ]; then
    say "=== STOP: $STOP ==="; emit stop "round#=$i" "reason=$STOP"
    if [ "$AUTONOMOUS_POSITIONING" = "true" ] && [ "$auto_pos" -lt "$MAX_AUTO_POSITIONING" ] && run_autonomous_positioning "$i"; then
      say "    positioning re-aimed by strategist+critic (pending human review) — resuming from node C"
      consec_reject=0; consec_noop=0; consec_maint=0; reset_flag=1; REJWIN=(); SHIPWIN=()
      run_audit "$i"
      [ -n "$END_HOW" ] && break
      [ -n "$LIMIT_LINE" ] && { stop_for_limit "$i"; break; }
      continue
    fi
    # a positioning call cut short by a usage limit is not a DISAGREE: stop for the limit, don't park for P
    [ -n "$LIMIT_LINE" ] && { stop_for_limit "$i"; break; }
    park_for_human "$STOP${pos_park_note:+ — $pos_park_note}"; break
  fi
done

if [ -z "$END_HOW" ]; then END_HOW="finished: round cap reached ($i/$N)"; emit done "rounds#=$i"; fi
say "=== run-loop v3 DONE $(date '+%F %T') · $END_HOW. Shipped this run: ==="
git log --oneline "$START".."$PUSHED_HEAD" | tee -a "$LOGDIR/loop.log"
if [ -n "$(git rev-list -1 "$PUSHED_HEAD"..HEAD 2>/dev/null)" ]; then
  say "--- on local $LOOP_BRANCH only, NOT pushed: ---"; git log --oneline "$PUSHED_HEAD"..HEAD | tee -a "$LOGDIR/loop.log"
fi
say "categories: ${CATS[*]:-none}"
