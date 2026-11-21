#!/usr/bin/env bash
# claude-clean.sh — run the `claude` CLI with the parent Claude Code session's env stripped.
# Needed when scripts/run-loop.sh is launched from inside an interactive Claude Code session:
# the CLI refuses/behaves differently when CLAUDECODE & friends are inherited.
# Usage: CLAUDE_BIN=scripts/claude-clean.sh scripts/run-loop.sh 5
unset_args=()
while IFS= read -r name; do unset_args+=(-u "$name"); done < <(env | sed -n 's/^\(CLAUDE[A-Z0-9_]*\)=.*/\1/p')
exec env "${unset_args[@]}" claude "$@"
