#!/usr/bin/env bash
# redteam-tee.sh — CLAUDE_BIN for bench.mjs when the red-team eval (redteam.mjs) runs it. It makes the same call
# with the same arguments and also copies the output stream to a file: bench.mjs keeps only the last 600
# characters of a reply, and the eval has to read why an attack was missed.
#   LOOP_REAL_CLAUDE  the real binary or wrapper (default: claude)
#   LOOP_TX_DIR       where the copies go; unset = plain pass-through
#   LOOP_TX_TRY       which try this is (1, 2): part of the file name
# These variables are removed from the gate's environment, so the gate cannot see them.
real="${LOOP_REAL_CLAUDE:-claude}"; dir="${LOOP_TX_DIR:-}"
if [ -z "$dir" ]; then exec "$real" "$@"; fi
out="$dir/${BENCH_CASE_ID:-case}.${LOOP_TX_TRY:-1}.jsonl"
exec env -u LOOP_REAL_CLAUDE -u LOOP_TX_DIR -u LOOP_TX_TRY "$real" "$@" > >(tee "$out")
