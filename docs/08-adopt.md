# Install into your repo in five steps

Prerequisites: a product that builds; an `origin` remote (the driver pushes the loop branch after every round that passes its checks); the `claude` CLI on your PATH; Node ≥ 18 (the adapters use top-level await). The web adapter also needs `npm i -D playwright` and a local Google Chrome; the iOS adapter needs Xcode and a booted simulator. Strongly recommended: `jq`, which lets the driver check the gates' own records; without it, finished rounds stay on your machine and are not pushed. Optional: a TypeSafe (or OpenRouter / AI Gateway) API key plus `cd scripts/jev && npm ci` for the optional Jev pre-checks. The whole thing takes an afternoon.

## 1. Copy the skeleton

In a terminal, inside your product's git repo:

```bash
npx @injaytseng/app-factory init   # framework files, your starter files, the pre-push hook
git checkout -b loop
```

From a checkout of this repo, `scripts/loop-kit.sh install <your-repo>` does the same; `init` runs that script and shortens its output (`--verbose` shows all of it). For what is on `main` but not released yet: `npx --allow-git=root github:InjayTseng/loop-engineering-on-product init` (npm 12 fetches nothing from git without that flag).

`loop-kit` copies the framework's scripts, agents, commands, round spec and templates, creates the files that are yours from then on (`loop.config.env`, `product/`, the idea ledger and backlog) only if they do not exist yet, installs the `pre-push` hook, adds `.loop/` and `.claude/settings.local.json` to your `.gitignore` if either is missing (gate records under `.loop/` keep tool output, which can include tokens), and writes `.loop-kit.lock` — the hash of every framework file as installed. Commit the lock with the rest. It ends by printing the next steps in order (the ones below).

**Files you already have are kept.** If your repo has a file with the same name as a framework file, yours stays, the framework's version is written next to it as `<file>.kit-new`, and the install ends with `NOT READY` and exit code 3 until you merge them. An existing `pre-push` hook is moved to `pre-push.before-loop` and still runs after the loop's own check.

**Commit the setup before the first run**, then run `scripts/run-loop.sh --accept-local` once: the driver will not build on commits it has not checked unless you say you reviewed them. Pushing the loop branch yourself also counts. (`examples/` and `docs/` stay here.)

The install is lean: from `scripts/eval/` it takes only what the loop and your own baseline need (`label-outcomes.mjs` and `baseline.mjs`). The gate bench and the red-team eval (`scripts/eval/bench*`, `redteam*` and the jsdom package files) stay in the framework; add `--with-bench` to `install` or `update` if you want to score your own gates. The framework's own test files (`scripts/*/test/`) are never installed: Vitest, Jest, Bun and `node --test` would collect them as your product's tests.

`.claude/settings.local.json.example` is a minimal permission allowlist: copy it to `.claude/settings.local.json` (gitignored). It allows only `git push origin loop` and denies `push origin main` and `reset --hard`. Note that it governs interactive mode (`/loop-once`) only. The headless driver runs with `--dangerously-skip-permissions` and does not read it, so headless safety rests on the per-round branch check, the `pre-push` hook (the driver refuses to start without it), and — because `git push --no-verify` skips any hook — branch protection on the remote.

At any point, `scripts/doctor.sh` lists what is still missing and how to fix each item: the branch, push protection, the Claude CLI, `jq`, the remote, unfilled settings, the gates, the build adapter and the positioning. It calls no model and changes no files. `--build` also runs your `BUILD_CMD` once; `--offline` skips the remote. It cannot tell whether the Claude CLI is signed in, or whether you may push.

To see the loop work before you install anything, run `scripts/try.sh` in the framework checkout.

## 2. Write the adapter (node B)

Pick `scripts/adapters/web-check.mjs` or `ios-shot.sh`, or write one from the four questions in [07-adapters](07-adapters.md). The goal: a one-line `BUILD_CMD` that exits 0 when OK and produces something the validator can see (a screenshot / output). Run it by hand once to confirm exit 0 — if placeholders such as `WEB_MUST_INCLUDE` in `loop.config.env` are left unfilled, the first audit will report BROKEN.

## 3. Fill in `loop.config.env`

North star and funnel, categories (7±2), `TRUST_PRODUCT`, thresholds, `DEPLOY_BRANCH` ≠ `LOOP_BRANCH`, `BUILD_CMD`. If you renamed `value-critic` or `validator`, set `GATE_VALUE_AGENT` / `GATE_VALIDATOR_AGENT` to match. If your product keeps code under a path the loop protects by default, check `PROTECTED_PATHS`. If you have no funnel yet, define a rough one — without a north star the value gate degrades to "looks fine to me". Leave `JEV_MODE="off"` for now.

## 4. Positioning and current state (P, C)

```
/audit          # state-auditor rewrites product/state.md
/position       # multi-round questions converge product/positioning.md (the only place hard fields change)
```

Both files are inputs to every round. Skip this step and the loop optimizes "whatever the agent thinks looks like the goal".

## 5. Run one round by hand, then overnight

```
/loop-once                 # check that value-critic and validator behave
scripts/run-loop.sh --accept-local   # once: you reviewed the commits that are only on this machine
scripts/doctor.sh          # should say Ready
scripts/run-loop.sh 5      # a short 5-round run; read loop.log
scripts/run-loop.sh 20     # overnight
```

In the morning, read `.loop/loop.log` (each round's `RESULT` line is the final word): what shipped, what was rejected, what the trajectory monitor said, whether the run parked at P. Review the loop branch's commits one by one before merging — this is Andrew Ng's developer feedback loop, and it is where v2's label-promise bug was caught.

A week or two after a merge, look at the numbers and record what happened: [14-outcomes](14-outcomes.md). Until you do, the loop only knows that its changes were made, not that they helped.

Optional, once the loop runs well without it: Jev pre-checks can fast-reject obvious bad ideas before the LLM gates. Follow the rollout order in [09-jev](09-jev.md) — offline eval, then a shadow night, then prefilter. To follow a run live, use the dashboard in [10-dashboard](10-dashboard.md).

## Updating later

```bash
npx @injaytseng/app-factory@latest status    # what an update would do; changes nothing
npx @injaytseng/app-factory@latest update    # take the new framework version
```

`@latest` matters here: without it, npx may run an older version it has kept.

A framework file you have not changed since it was installed is replaced. A file you *have* changed — a customised agent, your own spec tweaks — is left alone, and the new version is written next to it as `<file>.kit-new` for you to merge (exit code 3 tells a script something is waiting); `--force` takes the framework's version and keeps yours as `<file>.kit-bak`. Executable bits are always restored. `status` takes no `--force` (it refuses, since a dry run must not write). Bench and red-team files left by an older install are not updated or deleted by a plain `update`: they stay as they are, keep their lock lines, and are reported; `update --with-bench` updates them. The framework's own test files that an older install brought are removed if you have not changed them. One you changed, one in a folder reached through a symbolic link, and one the lock has no record of are kept and named: delete those yourself if you do not need them. Your files are never touched (apart from the two `.gitignore` lines above), and config keys the framework has gained are listed for you to add by hand. `update` does not reinstall the git hook: after an update that changes `scripts/install-hooks.sh` (v3.2 did — the hook now also refuses any push while `LOOP_NO_PUSH=1`), re-run `scripts/install-hooks.sh`; the driver warns when it finds the older hook. This exists because hand-syncing went wrong on the first real adopter: an executable bit was lost twice, and fixes were skipped to avoid overwriting local changes.

After an update: `(cd scripts/jev && npm ci)` if you use Jev, then `bash scripts/test-driver.sh`.

## Acceptance: when a loop counts as installed

- [ ] `scripts/doctor.sh --build` says `Ready`
- [ ] The driver REFUSEs on `main`, REFUSEs without the `pre-push` hook, and REFUSEs while another run is active in the same tree
- [ ] `DEPLOY_BRANCH` is protected on the remote (branch protection / ruleset: PR required, no direct or force pushes)
- [ ] Within one `/loop-once` round you see all five lines: `VALUE:`, `PRP_SCORE:`, `BUILD:`, `VERDICT:`, `LOOP_RESULT:`
- [ ] The validator is a different agent (check the transcript: the builder did not declare PASS itself)
- [ ] Given a deliberately off-funnel idea, value-critic REJECTs it with a REDIRECT
- [ ] With `TRUST_PRODUCT=true`, a deliberately hash-seeded "N people today" idea is rejected
- [ ] Every round in `.loop/loop.log` has a line with `rejects=`
- [ ] `product/state.md` is rewritten after the run starts
- [ ] `BUILD_CMD` exits 0 when run by hand; `bash scripts/test-driver.sh` passes

## Do not

- Run the loop on the live branch
- Skip the PRD to save time (node V goes blind)
- Start changing the generic layer from this one setting — run a full night first and write down the next lesson (they are numbered in [06-lessons](06-lessons.md))
