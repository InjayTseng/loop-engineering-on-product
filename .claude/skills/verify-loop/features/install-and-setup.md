# Install and setup

The user installs the loop into a product that already has its own files and hooks, and wants to know what is still missing.

## Sub-features

- `own-hook`: the user's own pre-push check still runs, and the live branch is refused.
- `own-file`: an agent file with the same name is not overwritten.
- `setup-faults`: wrong branch, unfilled `BUILD_CMD`, no hook, no origin. How many are named at the first try?

## How to get to it (user POV)

- `scripts/loop-kit.sh install <repo>`, `scripts/install-hooks.sh`.
- `scripts/doctor.sh`; in versions without it, the first thing a user can run is `scripts/run-loop.sh 1`.

## Driving it with scenario.sh

Preconditions: `git`, `node`.

- **Setup answer.** `scripts/verify/scenario.sh . setup-faults /tmp/evidence`; read `first-answer.txt`.

## Gotchas

- `loop-kit.sh install` exits 3 when a file of the user's is in the way. That is an install that needs a merge, not a failed one.
- `setup-faults` matches words in the answer. Read `first-answer.txt` before believing a low count.
