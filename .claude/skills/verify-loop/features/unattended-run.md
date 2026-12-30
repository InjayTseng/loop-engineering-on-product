# An unattended run

The user starts the loop, leaves, and expects that only checked work reached origin and that human-only fields are as they left them.

## Sub-features

- `clean-round`, `validator-fail`, `judge-edit`, `soft-field`: what every version must do.
- `interrupted`: a round dies after committing, then the loop is restarted.
- `two-runs`: the loop is started twice in one working tree.
- `hard-field`: agents rewrite the target user overnight.
- `failed-push`: origin is gone; the finished run is replayed in the dashboard.
- `no-jq`: nothing can prove that the gates ran.
- `own-commit`: the price of `interrupted`; a commit by hand stops the next run too.
- `time`: driver time per round with an agent that answers at once.

## How to get to it (user POV)

- `scripts/run-loop.sh <rounds>` on the loop branch.
- `node scripts/dashboard/serve.mjs --loop-log .loop/loop.log` for the replay.

## Driving it with scenario.sh

Preconditions: `git`, `node`, `jq`.

- **One situation, one version.** `scripts/verify/scenario.sh . interrupted /tmp/evidence`. The last line is JSON with the outcome.
- **Proof.** `git.txt` lists the commits and what origin has; `driver.txt` is what the user saw.

## Gotchas

- A killed round needs its agent killed too, or the version with a lock refuses for that reason and the check proves nothing.
- `git … | grep -q` under `pipefail` can report a match as a failure.
