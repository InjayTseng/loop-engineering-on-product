# The morning after

The user opens the dashboard after a run and wants to know what changed, why, and what it looks like.

## Sub-features

- `morning`: twelve facts (title, expected metric, checked claim and picture for each of three changes), counted as the page opens and again after opening every round.

## How to get to it (user POV)

- `node scripts/dashboard/serve.mjs`, then the address it prints.

## Driving it with scenario.sh

Preconditions: Google Chrome.

- **The page.** `scripts/verify/scenario.sh . morning /tmp/evidence`; look at `page.png`, `round-1.png` and `page.txt`.

## Gotchas

- The run is the scripted trial, so the facts are known in advance. It shows whether the page tells you, not whether a person understands it.
- Versions before v3.5 keep no pictures, so three of the twelve facts cannot be there.
