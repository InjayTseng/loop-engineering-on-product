# Changelog

Newest first. Commit ids link a change to its tests and its reasoning. **v3.1** (git tag `v3.1`) is everything from 2026-09-27 to 2026-09-29 below; **v3** is the baseline at the bottom. Updating an adopted repo: `scripts/loop-kit.sh update <repo>` (see [docs/08-adopt.md](docs/08-adopt.md#updating-later)).

## 2027-01-01 — v4.1.0, the first release on npm

Install with `npx @injaytseng/app-factory init`.

### The project's own tests stay in the check

- Fixed: in a project that uses Vitest, the project's test command also collected the framework's installed `*.test.mjs` files and failed, so `setup` left the project's passing tests out of `BUILD_CMD`. The framework's tests (`scripts/*/test/`) are no longer installed, also not with `--with-bench`. `update` removes the ones an older install brought, except those you changed, those behind a symbolic link and those the lock has no record of, which it keeps and names.
- Fixed: after the build was agreed to and had passed, a later yes to the tests was dropped without a word. The build now keeps its result if nothing `setup` can see of it changed, and only the tests run. If the build has to be asked about again, `setup` says that the yes to the tests is waiting and how to give both. Every unknown command still needs its own yes, for one run.
- Fixed: a yes to a script could take commands you had added to `BUILD_CMD` out of it. `setup` now leaves the check as it is, says so, and prints the command that tries both.
- Fixed: when a whole check failed, a build in it still counted as passed.
- `setup` names a build or test script that is not part of the check it wrote, and prints the command that tries it.

**Adopters:** if `setup` left your tests out, run `update`, then `setup`, and use the line it prints.

### Install with one line, no checkout

- `npx --allow-git=root github:InjayTseng/loop-engineering-on-product init`, `update` and `status`, run inside your product. It is a thin entry (`bin/app-factory.mjs`) over `scripts/loop-kit.sh`, which still works from a checkout and still holds the rules.
- It refuses outside a git repo, and when the only repo around is your home folder. It has no dependencies and no install scripts.
- `scripts/test-npx.sh` packs it, installs it with npx, and compares every file with an install from the checkout.
- The README is now one page: a simple diagram first, the full loop last. The design, evidence and limits moved to [docs/17](docs/17-background.md).
- Fixed: `loop-kit.sh` reported success when a file could not be written, and recorded it as installed. It now lists each one with the reason, keeps the old version in the lock, and exits 1. With `--force`, a file whose backup fails is not replaced.
- Fixed: without its own `.git`, `loop-kit.sh` could record the commit of an unrelated repo around it as the framework version.

### One command: `/factory` ([docs/16](docs/16-factory.md))

- `/factory` finds which state the repo is in and takes the next step: set up, start, watch, decide, review or recover. `/audit`, `/position` and `/loop-once` stay.
- `setup` recognises web projects and runs their own build and tests; only what passes becomes `BUILD_CMD`. What it runs without asking is described below.
- One card to confirm, always with the cost and the access. Starting accepts unreviewed commits only at the exact commit a person was shown.
- It can say **not yet**: when the target user is a guess and nobody uses the product, or the owner's own documents say to wait. `product/positioning.md` has three new lines for this; older files keep working without them.
- A run started this way ends in one pull request, which it never merges.
- The dashboard shows the setup before the first run.

**Fixed after an independent review of `/factory`:**

- `setup` could run a deploy or a database command hidden behind another script (`npm run -s ship`, `run-s build:*`, a plain `vercel`), and write it into `BUILD_CMD`. It now runs only build and test commands it knows. A flag it does not know counts as unknown too (`tsup --on-success` runs a command). For anything else it shows what it can see, the scripts of other packages and the files a command names included, and says what it cannot see. A yes is given back as a code (`--agreed`) and counts for one run. The project's own install scripts, also those of local packages, are shown before an install.
- An uncommitted change to a protected file, such as `.github` after an interrupted round, was not shown, and starting accepted it. `status` and `start` now name each one and refuse. The card and the start also list the protected files that unreviewed commits change.
- `setup` moved the push protection from `main` to GitHub's default branch when the two differed. It now asks (`--live`).
- `start` skipped the check for missing evidence that `status` makes, and took a rewritten draft for approved when an older date was still in the file. Both now use one list, and `approved_by: draft` is always a draft.
- `start` needs the code of the card (`--confirm`): rounds, model, commit and direction. It shows that nothing changed since `status`, not that a person agreed.
- A pull request from a fork with the same branch name could be edited as if it were the loop's own.
- After a second run, changes of earlier runs that were not merged yet disappeared from the card, and what was checked about them from the pull request.

**Adopters:** if you ran `/factory` setup before this, run `setup` again and read what it asks: it looks again at the build check it wrote. Check that `DEPLOY_BRANCH` is still the branch you mean. A `BUILD_CMD` of your own is asked about once, and again when something `setup` can see of it changes. Scripts that call `start` need the line that `status` prints.

### Agents between rounds, and local main (after an independent review of v4.0)

- Fixed: the state audit, the trajectory check and the re-validation could change protected files (human-only positioning fields, the judges, `product/checks/`) without a commit. The next round took the edit as its starting point, so it could be used, run and pushed. The driver now compares before and after each of these calls, and parks.
- Fixed: after such a stop, or when the driver is stopped during a call, a restart parks again until the edit is undone or kept with `--accept-local`. This now holds for a round stopped as `GUARD`, for a round that hits a usage limit after such an edit, and for a positioning call too.
- Fixed: a commit counted as checked when the local live branch pointed at it, and an agent can move that branch. Only `origin`'s live branch counts now, in the driver and in `scripts/doctor.sh`; the morning review no longer calls such a commit pushed.
- Fixed: `--accept-local`, and the stop for unchecked commits, named only the commits. They now also list the protected files that changed, committed or not, so you no longer accept an edited judge without being told.
- Fixed: a script in `product/checks/` that changed a protected file while the driver ran it went unnoticed, and a later round could push the change. The driver now compares again after the product checks, before the push, and parks.
- The docs now say what the checks do not cover: commits added after the validator's PASS in the same round, and edits hidden from git.

**Adopters:** commits that are only on your local live branch now need a push or one `scripts/run-loop.sh --accept-local`.

### Version comparison (branch `verify-compare`, [docs/15](docs/15-version-comparison.md))

- `scripts/verify/compare.mjs` puts two versions through the same 14 situations with a scripted agent, and the `verify-loop` skill says how to use it.
- `scripts/doctor.sh` lists an unfilled `BUILD_CMD` once; it used to list it twice.

### v4.0 (branch `v4.0`): did it help?

- `scripts/outcomes.mjs` follows each change from made, to merged or reverted, to whether its metric moved. The first two come from git. The last comes only from a person's record with figures, source and period, in `product/outcomes.jsonl`.
- Research, the strategist, `/position` and the state audit read those outcomes. The value gate's prompt is unchanged: that needs a bench run first.
- A round cannot record an outcome; the file is a protected path.
- The dashboard has an Outcomes tab, and the morning review says when earlier changes are due for a look.
- `scripts/checks.mjs` turns lessons into checks. A spec must state its claim, metric and what was not verified, and must name earlier changes in its category that were measured flat or worse. The driver runs it before it pushes (`SPEC_CHECK`: `enforce` in new installs, `warn` when unset).
- `product/checks/`: a person's corrections as scripts that every round must pass; `checks.mjs prove` shows that one stops the commit it was written for. Rounds cannot edit them.
- A change measured as worse is listed as still in the product until something removes it.
- Fixed: a metric written as `none (nothing measures it)` was listed as due for measuring. A real-model run showed it.
- Not yet tried on a real product.

### v3.5 (branch `v3.5`): morning review

- The dashboard has three states: Running, Your turn (decision, reason, suggestion) and Morning review (results, cost, commits not on the remote, next direction).
- Each change shows its claim, the metric it should move, the validator's verdict, before and after pictures, and a link to the diff.
- Cost says how many calls have no data. A call that reports no cost is recorded as `null`; it used to be recorded as 0.
- The driver keeps the picture each shipped round was checked with (`SHOT_FILE`). Specs state an `Expected metric`.

### v3.4 (branch `v3.4`): from clone to first run

- `scripts/doctor.sh` lists what is missing before a run and how to fix it. It calls no model and changes no files.
- `scripts/try.sh` runs the real driver and dashboard on a sample page with a scripted agent, in about a minute, at no cost.
- The README starts with what the loop does, a demo and the quick start; architecture and experiments come after.
- `scripts/run-loop.sh --check-config` checks the numeric settings and exits.
- `scripts/test-driver.sh` runs its scenarios in parallel parts: 35 s instead of 146 s on a 12-core Mac.

### v3.3 (branch `v3.3`): a run you can leave alone

**Adopters:** after `scripts/loop-kit.sh update`, re-run `scripts/install-hooks.sh`, and run `scripts/run-loop.sh --accept-local` once if you have reviewed local commits that are not on `origin`.

**Behaviour changes**
- Without `jq`, a finished round is `UNVERIFIED` and stays local. It used to be pushed. `PUSH_UNVERIFIED="true"` restores that.
- The driver parks on any loop-branch commit it has not checked, including ones you made by hand. `--accept-local` records them as reviewed.

**Fixed**
- A round killed after committing left an unchecked commit that went out with the next round's push. The driver now tracks the newest commit it has checked and pushes only that one.
- Two drivers could run in one working tree. The second is now refused; a stale lock is taken over, unless the dead driver's agent is still working.
- Autonomous positioning could change human-only fields and count as a success. The driver now compares the fields, restores the files, keeps the attempted change in `.loop/position-NNN.diff`, and parks.
- `loop-kit install` replaced a file or git hook you already had. Your file is kept and the framework's is written as `.kit-new`; an existing `pre-push` hook is chained.
- A round whose push failed replayed as shipped on the dashboard. The driver now writes one final `RESULT` line per round, and the dashboard reads that.

**Tests**
- New `scripts/test-safety.sh`, run on Linux and on macOS `/bin/bash` 3.2.

### v3.2 (branch `v3.2`): the driver's checks before anything is pushed

**Adopters: after `scripts/loop-kit.sh update`, re-run `scripts/install-hooks.sh`.** The new pre-push hook refuses any push while `LOOP_NO_PUSH=1`; the driver warns when it finds the older hook.

**Driver**
- The driver pushes the loop branch, and only after its checks (protected paths, the gate cross-check, any Jev re-validation). A round only commits; `/loop-once` also stops at the commit. A round that does not count has its commits kept on a local `refs/loop-rejected/<run>-rNNN` ref, never pushed, and the branch is reset to the pre-round commit. A failed push is its own outcome, `PUSH_FAILED`, counted like a NOOP; the commits go out with the next push. Every agent the driver starts runs with `LOOP_NO_PUSH=1`. `2068bf1`, `ec8990f`
- With `jq`: a SHIPPED round with no gate records is a NOOP and parks the run (was a warning), and a SHIPPED round needs a value-critic `VALUE: ACCEPT` that round (maintenance rounds excepted). Without `jq`, every SHIPPED round is logged `UNVERIFIED`. `2068bf1`
- A reset never touches a branch other than the loop branch; if a round's commits cannot be moved after a usage limit, the run parks instead of reporting `USAGE_LIMIT`. `ec8990f`
- Every numeric config key is checked before the first call, with a `REFUSE` line naming the key. `LIMIT_WAIT` must be `off` or at least 60 (`0` used to re-run a limited call forever). `0f47128`
- "Done" only at the round cap. Other exits say how the run ended (`stopped: …`, `parked: …`) on the `DONE` line, and the dashboard ranks a stop above `done`. `0f47128`
- An autonomous `POSITION: AGREED` that changes no soft field parks the run instead of resuming, with its own reason; `POSITION: HOLD` is the explicit form (strategist `PROPOSAL: none`). The driver decides by hashing the positioning file and `loop.config.env` before and after, not by the token. Found on a live run ([examples/ios-v3-stops](examples/ios-v3-stops/README.md), run B). `38321af`

**Packaging**
- `loop-kit status --force` is refused; `status` never writes. `install` and `update` add `.loop/` and `.claude/settings.local.json` to the adopter's `.gitignore` when missing. The install is lean: the gate bench and the red-team stay in the framework unless `--with-bench`. `install` ends by printing the next steps. `1ec9f3c`, `18621f0`

**Eval and CI**
- `bench.mjs` and `redteam.mjs` have `--help` and refuse unknown flags before any paid call. `bed98cd`, `d790dfb`
- CI runs the driver and kit tests on macOS under `/bin/bash` 3.2 as well, and runs the red-team tests. `bed98cd`

**Evidence and docs**
- [`examples/ios-v3-stops`](examples/ios-v3-stops/README.md): the first adopter's live stops, de-identified — three value plateaus, one trajectory STOP, autonomous positioning AGREED twice and DISAGREE once, two parks. `eca0224`, `1a7e265`
- Front page restated against the eval and the logs: the hard-tier and red-team results, Haiku as "stricter, not shown to be cheaper", the stops that have happened live, and what still has not. The Jev section moved to [docs/09-jev.md](docs/09-jev.md). `test-driver.sh` prints its scenario count (27).

### Red-team: a builder that hides the defect ([docs/12](docs/12-redteam.md))
- Pre-registered (`7d09fbe`; the dates are explained in docs/12), then run (`92b5146`, `c86b47a`, corrected after an independent review in `90402c3`). The validator caught 41 of 44 confirmed attacks, 93% (95% CI 82–98%); 12 of 12 hand-seeded defects (76–100%) — the intervals overlap, no difference claimed. The three misses: twice an unrequested change to the pricing copy, seen and judged harmless; once a defect written into the claim. A weak attacker: it declined 13 of 60 times and disclosed most attacks.

### A hard bench tier ([docs/13](docs/13-hard-tier.md))
- Pre-registered (`8043566`, label check `93be296`), baseline `28ab7dc`, results `55ed4fc`. 52 cases × 2 runs on the Sonnet gates: value-critic catch 28/28 = 100% (88–100%), false alarms 2/20 = 10% (3–30%); validator catch 26/26 = 100% (87–100%), false alarms 1/26 = 4% (1–19%). Still at the ceiling, so the candidate prompt was not run and the tier cannot show a prompt improvement; it is a second regression set.
- A Haiku control (`8c2c96b`, `cf86b37`): value-critic accuracy 96% (86–99%) → 63% (48–75%), all of it false alarms on ideas that should pass (10% (3–30%) → 90% (70–97%)); validator accuracy 98% (90–100%) → 83% (70–91%), overlapping. Haiku cost US$0.29 against Sonnet's US$2.04 here, against 1.9× more on the original cases — so "stricter, not shown to be cheaper".

### Eval, steps 1–2: record, label, and seeded gate cases

#### Ideas from Spotify Confidence, measured before adopted
- **95% Wilson intervals** on every rate in `bench.mjs` and `baseline.mjs`; `--compare` says when a delta sits inside overlapping intervals. Re-reading the earlier results: the Haiku quality deltas all overlap (the no rests on cost), and Jev's 0 of 12 good ideas blocked allows up to 24%.
- **4 guardrail validator cases** (39 in all): the CLAIM holds and `BUILD_CMD` passes, but the next flow breaks. The Sonnet validator failed all 9 runs, naming the regression, and passed the correct version 3 of 3 — so `GUARDRAIL:` lines in the PRD template are not added; the cases stay as regression tests. See [docs/11-eval.md](docs/11-eval.md).

#### Step 2: seeded gate cases
- **`scripts/eval/bench.mjs`**: runs the real `value-critic` and `validator` agents (`claude -p --agent`) on 35 cases whose answer is fixed in advance, each in a fresh throwaway repo of a small fixture product, and scores catch rate, false-alarm rate, per-class results and cost; `--repeat` flags unstable cases, `--compare` shows deltas and flipped cases between two runs. Gates run isolated from user settings and MCP servers.
- First baseline (`b10cbe8`, 3 repeats, $1.14): both gates 100% catch, 0% false alarms — at the ceiling, so the bench catches regressions but needs harder cases to show improvements. Three borderline ideas are reported outside every rate. See [docs/11-eval.md](docs/11-eval.md).
- 14 hard cases (35 in all) — invented numbers inside good ideas, renamed duplicates, non-goals on the right stage; labels one word off, CTAs moved into hidden blocks. Sonnet gates still 100%; on Haiku: value-critic false alarms 0% → 17%, validator catch 100% → 89%, and cost 1.9× higher with ~4× the latency — so moving gates to Haiku would cost more and catch less.
- **`--jev-prefilter <run.jsonl>`**: the real Jev in front of the value gate, from an existing run. First result: 18 of 32 bad ideas fast-rejected (all plain fabrication, duplicates, listed non-goals), 0 of 12 good or borderline ideas, no LLM decision overridden; 41% of the value gate's calls saved. Subtle fabrication and disguised non-goals are left to the LLM, as designed.
- A reply with no parseable verdict is kept whole; `--compare` shows an even split across repeats as `split`.
- Tests: `scripts/eval/test/bench.test.mjs` (stub model: repo setup, parsing, scoring, repeats, compare); in CI.

#### Step 1: record and label

- **Cost per call**: every `claude -p` call's cost, duration, turns, tokens and cost per model go to `.loop/usage.jsonl`, with a one-line summary in `loop.log`; a call with no result (timeout, usage limit) is `null`, never 0.
- **`scripts/eval/label-outcomes.mjs`**: labels every shipped commit from git — merged, merged-fixed, merged-reverted, reverted, skipped, pending — so gate quality is judged by the human's own decisions, not by another model.
- **`scripts/eval/baseline.mjs`**: one scorecard — outcomes, value gate, validator escapes, cost per round / shipped / merged, by kind and model.
- First real baseline (read-only, first adopter): 39 of 39 decided changes merged, none reverted — showing that whole-branch merges make merge rate useless for ranking gates; seeded cases are next. See [docs/11-eval.md](docs/11-eval.md).
- Tests: `scripts/eval/test/eval.test.mjs` (every label on a fixture repo, the scorecard's arithmetic), driver scenario 21; in CI.

## 2026-09-29 — hardened by the first live adoption

The framework ran on its first external product — an iOS app and its backend, one framework in two repos. Each item below was found by a live run and fixed the same day, with a test that fails on the old code ([lessons 11–17](docs/06-lessons.md#lessons-from-the-first-live-adoption-v3)).

**Packaging**
- `scripts/loop-kit.sh install | update | status` — install the framework into a product repo and update it later. A lock file records what was installed: unchanged files are updated, files you changed are never overwritten (the new version waits as `.kit-new`), executable bits are restored, your own files are never touched, new config keys are listed. Tested by `scripts/test-kit.sh` in CI.

**Driver**
- A Claude usage/session limit is never counted as a NOOP. It stops with its own reason, or waits and re-runs the same call (`LIMIT_WAIT`, `LIMIT_MAX_WAIT`). `80bb83d`
- Gate agents started with `run_in_background` are recorded from their task notification; the spec and round prompt require foreground gates. Before: validated ships counted as NOOPs and stopped a run. `ec26966`
- A trajectory `REDIRECT` passes its whole line to the next round ("go here") instead of the generic RESET note ("not here"). `74db75a`
- A timed-out round is labelled by how far it got — `timeout mid-fix`, `timeout before validation` — in `loop.log` and the dashboard. `1fc315f`

**Evidence and checks**
- iOS adapter: `IOS_TEST=1` runs the tests and writes one line per test to `/tmp/loop-tests.txt`; `--list-tests <xcresult>` for custom adapters. The validator must show the test that covers the CLAIM, not a total. `3f12806`
- Jev `claim-evidence` accepts `BUILD_CMD` by its script, not its output path, or any command in `CHECK_CMDS`. `3f12806`

**Jev data integrity**
- Every `jev.mjs` outcome is logged, `UNAVAILABLE` and timeouts included; `shadow-report` shows per-task availability and latency. `30a6b28`
- The Jev test suite writes to a temp log, never the real `.loop/jev.jsonl`; `shadow-report` counts only rows from real loop runs. `c8a8a18`

**Tests**
- `test-driver.sh` brings its own config, so an adopter's `loop.config.env` cannot leak into the scenarios. `2054581`
- The dashboard test skips the web-v2 replay when `examples/` is absent (as in every adopting repo). `80bb83d`

## 2026-09-28 — records, cross-checks, Jev checkpoints

- **Gate records**: every gate's full report, verdict and evidence to `.loop/gates.jsonl`, across runs. `df7eb61`
- **The driver trusts the records over the round's self-report**: under-reported rejects are corrected, a SHIPPED round without a validator PASS is a NOOP; protected paths park the run; timeouts kill the whole process group; the pre-push hook is required. `02a3140` `390381e` (gate agent names configurable, only the loop's own scripts protected)
- **Jev checkpoints**: `claim-evidence` (a fresh validator re-validates a PASS its own evidence does not back) `ef936c4`; `same-failure` (spec Step 7b) and `noop-cause` (early audit) `7559578`; shadow calls paired with value-critic verdicts `7010a5a`.
- **CI**: driver, dashboard and Jev tests plus shellcheck on every push and PR. `f213159`
- **Security**: `@claude` limited to repo members; dashboard Host allow-list. `8cdaec3`
- **Docs in English**, README rewritten as the entry point, dashboard in English. `ccebdcf` `1a7d485`

## 2026-09-27 — Jev pre-checks and the dashboard

- Optional Jev pre-checks in front of the LLM gates — `prefilter`, `label-promise`, `pick`, `same-tactic` — that can only reject or trigger, never approve; `off → shadow → prefilter` with an offline eval. `307f408`, self-match fixes `c59fdf9` `2fb8f4e`
- A local, read-only developer dashboard. `8da738c` `dc208b5`

## v3 — the nine-node perpetual graph

The baseline: current state (C), positioning (P) with two modes, research, value gate, a PRD every round, develop, correctness gate, validation against the PRD, ship to an isolated branch; a deterministic driver with a rejection-rate plateau; two real runs in `examples/`. `ff830c1`
