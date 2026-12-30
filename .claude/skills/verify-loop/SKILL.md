---
name: verify-loop
description: Drive the loop (driver, installer, doctor, dashboard) the way its user does, and compare two versions of it on the same situations. Use before claiming that a change to scripts/run-loop.sh, loop-kit.sh, doctor.sh or the dashboard works, or that one version is better than another.
---

# Verify the loop

The method follows Lauren Tan's (poteto) pstack skills `create-verification-skill`, `benchmark-checklist` and the principles "prove it works" and "explain the number": drive the real thing, write the expected result down first, look at the resulting state and not at what the program says about itself, and trust no check that has never failed.

## Launch

Commit first: both sides come from git, so uncommitted changes are not compared.

```bash
node scripts/verify/compare.mjs                                   # origin/main against HEAD, 3 runs per side, about two minutes
node scripts/verify/compare.mjs --base v3.1 --head HEAD           # any two commits
node scripts/verify/compare.mjs --only interrupted,two-runs       # some situations, no timing
```

With a real model, one round per version and pair (about US$1.10 a pair with Sonnet; ask the person who pays first):

```bash
scripts/verify/real.sh origin/main HEAD 3 20 "$(mktemp -d)"      # 3 pairs, at most US$20; keep the folder outside this repo
```

There is no server to keep alive. Every run installs its own version into its own temporary product with a local folder as origin, so runs can go side by side. No model is called and nothing leaves the machine.

## Doctor

`git status --short` is empty for the files under test; `jq`, `node` (22 or later, for its built-in WebSocket) and Google Chrome are installed. `compare.mjs` stops by itself if a sabotaged copy no longer matches the driver.

## Drive

`scripts/verify/scenario.sh <framework dir> <scenario> <evidence dir>` runs one situation on one version. The situations and how to add one are in [features/](features/README.md).

## Evidence

In `.loop/verify/<base>-<head>/` (git-ignored): `report.md`, `results.json`, and per run the driver's output, git state, dashboard state and pictures. An earlier comparison of the same pair is renamed, never overwritten.

Before you report:

1. Open the evidence of every row that says **no**, on both sides. Suspect the check before the version. The first comparison had four such mistakes.
2. "could not run" says nothing about a version. Fix the scenario and run again.
3. If a result differs from `expect`, report it. Do not edit `expect` to match.
4. Report the `cost` rows and the time per round next to the improvements.
5. Say what this cannot show: the agent is scripted, so it says nothing about the quality of a real model's ideas or code. `scripts/eval/bench.mjs` measures the gates (paid); `product/outcomes.jsonl` is for whether a change helped.

## Cleanup

Each run removes its temporary product and stops only the processes it started. The evidence stays.
