# The outer loop: driver, stopping, cadence, cost

`scripts/run-loop.sh` is the only deterministic control flow in the whole graph. It does not reason. It parses the one result line each node prints, then decides the next round's flags, whether to stop, and who takes over when it does.

## The shape of one run

```
gate 0   on LOOP_BRANCH? if not, REFUSE
lock     another run in this working tree? REFUSE (.loop/lock)
commits  any commit on the loop branch the driver has not checked? list them and park
C deep   state-auditor rewrites product/state.md (BROKEN → next round is MAINTENANCE)
for round in 1..N:
  a fresh `claude -p` runs one iteration of innovation_loop.md
    (the prompt carries: the last 4 categories, RESET, MAINTENANCE)
  parse LOOP_RESULT → SHIPPED / REJECTED / NOOP, and rejects=N
  update: category sequence, consecutive REJECTED, consecutive NOOP, rolling window
  record every gate decision → .loop/gates.jsonl        (with jq)
  JEV_MODE≠off and shipped → Jev claim-evidence check   (optional; prefilter UNSUPPORTED → fresh re-validation decides)
  JEV_MODE≠off and NOOP    → Jev noop-cause check        (optional; prefilter AUDIT_NOW → state audit this round)
  JEV_MODE≠off and shipped → Jev same-tactic check      (optional; prefilter SAME → run T early)
  plateau? (see below)
  every AUDIT_EVERY rounds → C deep; every TRAJ_EVERY rounds → T (REDIRECT → next round is told where to go; STOP → stop)
  value STOP → P: AUTONOMOUS_POSITIONING and under quota → strategist+critic; AGREED that changed positioning.md's
                                                           fields or its mirror in loop.config.env → reset counters, C deep, continue
                                                           otherwise (DISAGREE, HOLD, AGREED with no change, no line)
                                                           → park (.loop/state = WAITING_FOR_P), exit and wait
```

Fresh context every round: a broken round does not contaminate the next, context does not grow with rounds, and after a crash the loop resumes from the ledger's `[IN_PROGRESS]`.

## Stop conditions (all numbers; no agent gets to decide)

| Condition | Signal | Meaning | Goes to |
|---|---|---|---|
| Plateau (rejection rate) | Over a rolling `WINDOW` of rounds, `PLATEAU_REJ×rejects ≥ PLATEAU_SHIP×ships` (default 2/3 ≈ 0.6) | The value gate rejects more than 1.5 ideas per idea shipped — this direction is exhausted | P |
| Hard exhaustion | A RESET round is also fully REJECTED (`MAX_CONSEC_REJECTED`) | A new angle found nothing either | P |
| Research exhaustion | `MAX_CONSEC_MAINT` rounds in a row ship only `category=maintenance` | Nothing new to do | P |
| Trajectory STOP | trajectory-monitor returns STOP | The loop is optimizing something other than the north star | P |
| Structural failure | `MAX_NOOP` rounds in a row fail build/validate | The adapter or the product is broken — not a value problem | exit; fix the tooling |
| Cap | `ROUNDS` or budget | One night's worth | exit |
| Usage limit | the CLI's reply is only its limit notice ("You've hit your session limit · resets …") | Not a product or harness failure — **never counted as a NOOP** | `LIMIT_WAIT=off` (default): exit with `.loop/state` = `USAGE_LIMIT: …`; `LIMIT_WAIT=<s>` (60 or more): wait and re-run the same call, up to `LIMIT_MAX_WAIT` |

**The v2 → v2.1 fix.** v2's plateau only fired on "2 fully REJECTED rounds in a row". In the 20-round web-v2 run the value gate rejected 17 ideas inside rounds (0–2 per round; retries always found one that passed), and a fully REJECTED round never happened — so the plateau never fired. v2.1 reads the rolling rejection rate from `rejects=N` instead. That is why every `LOOP_RESULT` line must carry `rejects=`, 0 included.

**Test the driver with a stub.** `scripts/run-loop.sh` consumes only the result lines `CLAUDE_BIN` prints, so a fake `claude` that prints one scripted line per call can run full scenarios (plateau fires, a RESET round is rejected again, autonomous positioning AGREES and the run continues, BROKEN forces maintenance, the main branch is refused). That is how the v2.1 plateau was found to be unable to fire at all (lesson 10). `bash scripts/test-driver.sh` runs 27 such scenarios (its last line prints the count), and `bash scripts/test-safety.sh` covers interrupted runs, two runs at once, forbidden positioning edits and failed pushes; CI (`.github/workflows/test.yml`) runs them with the dashboard, Jev, bench and red-team tests and shellcheck on Linux, and runs the driver, safety and kit tests again on macOS under `/bin/bash` 3.2, the shell lesson 10's bug needed.

**A usage limit is not a structural failure.** Found on a live run: three rounds hit the session limit, each reply was only the CLI's notice, and the driver counted three NOOPs and stopped as "structural — fix the adapter". Only a *short* reply that matches the notice counts as a limit, since a normal round can mention limits in product text. After a limit stop, rerun the driver after the reset: an unfinished round resumes from the ledger's `[IN_PROGRESS]` in Step 0.

**RESET and REDIRECT are different instructions.** A round fully rejected by the value gate makes the next round a RESET: "not here — pick a different stage and category". A trajectory `REDIRECT` names where to go instead, so the driver passes the monitor's whole `TRAJ:` line into the next round's prompt as a REDIRECT ROUND. It steers one round; later rounds follow the gates again. (Found on a live run: the generic reset note let a round pick "something different" and skip the stage the monitor had named.)

**Stop = hand to P, not "done".** A high rejection rate means the low-hanging fruit under this positioning is picked, not that there is nothing left to do. Autonomous mode lets two senior agents try another soft-field angle; if that fails, the loop waits for a human. Only a run that reaches its round cap emits the `done` event; the final `DONE` log line is written on every exit and says how the run ended (`finished: round cap reached`, `stopped: …` or `parked: …`).

**Numbers are checked before the first call.** Every numeric key (`ROUNDS`, `WINDOW`, `PLATEAU_*`, `MAX_*`, `TRAJ_EVERY`, `AUDIT_EVERY`, `ROUND_TIMEOUT`, `LIMIT_WAIT`, `LIMIT_MAX_WAIT`, `JEV_REJECT_P`, `GATE_EVIDENCE_CHARS`) must be a plain whole number at or above its minimum (`JEV_REJECT_P` a probability); otherwise the driver prints `REFUSE: <KEY> …` and exits. `LIMIT_WAIT` is `off` or at least 60: `LIMIT_WAIT=0` used to re-run the same call forever.

## Cadence

| Loop | Scale | Measured |
|---|---|---|
| D ⇄ B ⇄ V | minutes | — |
| One round | 10–20 min | web-v2 test site: 20 rounds in 4h10m, 12.5 min/round on average (sonnet) |
| T | every 5 rounds | 4 checks, all CONTINUE |
| P | on STOP | — |
| Human | hours–weeks | a human review the next day caught the label-promise bug |

## Model and cost routing

| Role | Default | Why |
|---|---|---|
| Per-round orchestrator + builder | sonnet | bulk codegen, cheap |
| value-critic / validator / trajectory / state-auditor | sonnet (pinned in agent frontmatter) | judgment + reading screenshots; sonnet is enough |
| strategist / positioning-critic | opus (pinned in agent frontmatter) | one decision steers the next 20 rounds |

An overnight loop plus subagents can cost $50–200 a night. The cost levers, in order: effort (mostly medium), keeping the builder on sonnet, the `ROUNDS` cap. Move the per-round orchestrator to opus (about 2×) only when you need stronger ideation.

## Run it

```bash
git checkout loop                       # never run on main
# fill in loop.config.env: north star, funnel, categories, DEPLOY_BRANCH, BUILD_CMD
scripts/install-hooks.sh                # pre-push hook: refuses the live branch at the git level
/audit                                  # look at the current state first (optional; the driver does it too)
/position                               # converge the positioning if a human is around
/loop-once                              # run one round interactively; watch both gates behave
scripts/run-loop.sh 20                  # overnight
tail -f .loop/loop.log
kill $(cat .loop/run.pid)               # stop
```

The driver runs `claude -p` with `--dangerously-skip-permissions`, which bypasses permission checks — so the allowlist in `settings.local.json` does not constrain a headless round. That is acceptable only because of branch isolation — the branch is re-checked every round, the driver refuses to start unless the `pre-push` hook is installed, only the driver pushes and only the loop branch, after its checks — so anything broken on the loop branch cannot reach live.

The hook also refuses any push while `LOOP_NO_PUSH=1`, which the driver sets for every agent it starts, so a round cannot push its own commit before the driver has checked it (re-run `scripts/install-hooks.sh` after upgrading; the driver warns about an older hook). The hook is a local backstop, not a boundary: an agent with a shell can run `git push --no-verify`. The authoritative control is on the remote — a branch protection rule or ruleset on `DEPLOY_BRANCH` that requires a reviewed PR and blocks direct and force pushes. Set it up before the first overnight run.

**What stops the run when an agent edits its own judges.** Before and after each round the driver fingerprints `PROTECTED_PATHS` (default: `.claude/agents`, `.claude/commands`, `LOOP_SPEC`, `.github`, `loop.config.env`, `POSITIONING`, `product/outcomes.jsonl`, `product/checks`, and the loop's own scripts — `run-loop.sh`, `gate-log.sh`, `loop-event.sh`, `install-hooks.sh`, `test-driver.sh`, `test-safety.sh`, `doctor.sh`, `outcomes.mjs`, `checks.mjs`, `adapters/`, `jev/`, `dashboard/`, `eval/`). The rest of `scripts/` is left alone, because the product this loop is copied into may keep its own code there. Setting `PROTECTED_PATHS` replaces the default, so list everything you want guarded. If the round changed any of them — committed or not — the run stops and parks for a human: a round must not edit value-critic's criteria, the harness, or the objective it is judged against. The agents that run around the rounds are held to the same rule: the state audit, the trajectory check and the re-validation are each compared before and after, and a difference parks the run before another round starts, before `product/checks/` runs, and before anything more is pushed. Your own checks in `product/checks/` run last, so the driver compares once more after them, before the push. The edit is left in place for you to see. Undo it, or keep it with `scripts/run-loop.sh --accept-local`; until then a restart parks again. Positioning soft fields are still re-aimed by autonomous node P, which runs outside a round. The driver checks that change too: it compares the positioning file and `loop.config.env` before and after, and only the soft fields may differ (north star, funnel, categories, next stage, falsifier). If anything else changed, or the two agents did not agree, both files are restored, the attempted change is kept in `.loop/position-NNN.diff`, and the run parks for you.

The comparison sees what git reports. An agent has a full shell, so one that sets out to evade it can: an ignore rule hides a new file, and `git update-index --assume-unchanged` hides an edit to a tracked one. Read it as a guard against mistakes and drift, not as a sandbox. For a hard boundary, use the remote's branch protection and a machine or account where an agent can do no harm.

**Timeouts.** Each `claude -p` runs in its own process group; on `ROUND_TIMEOUT` (and when a call ends) the whole group is terminated, so subagents, browsers, simulators, and dev servers it started do not outlive it. A timed-out round is still a NOOP, but `loop.log` and the dashboard say how far it got, from its gate records: `timeout mid-fix` (the validator had failed the slice and the fix loop was cut off — usually a sign `ROUND_TIMEOUT` is too tight for this adapter), `timeout before validation`, or plain `timeout`.

## What may be pushed: checked commits only

A push sends every commit on the branch, not only the last round's. So the driver keeps a local ref, `refs/loop-verified/<LOOP_BRANCH>`, at the newest commit it has checked, and pushes that exact commit, never "whatever HEAD is".

What was checked is the round, not each commit in it. The driver requires that the round's last validator verdict is `PASS` and that HEAD has not moved since the round ended. It does not record which commit the validator looked at, so a commit the round agent adds after the `PASS`, before it ends, is pushed too.

- **At start, and before every round**, it looks for commits on the loop branch that are in none of these: the verified ref, `origin`'s loop branch, `origin`'s deploy branch. (Your local deploy branch does not count, because an agent can move it: push it, or accept the commits.) If it finds any (a round that was killed after committing, or a commit you made by hand), it lists them and parks. It also lists the protected files that changed, committed or not: since before the interrupted round if there was one, else since the last checked commit. Review both, then run `scripts/run-loop.sh --accept-local` to record them as reviewed and continue; it prints the same two lists. An edit you accept without committing it can go out with a later round. An agent cannot do this for itself: the option is refused while `LOOP_NO_PUSH=1`.
- **An interrupted round** (or audit, trajectory check or positioning call) also leaves a fingerprint of the protected files as they were when it began. If they differ at the next start, the run parks.
- **Checked but not pushed** (the push failed): the next start, or the next push, sends them, and the log says so.

## One run per working tree

`.loop/lock/` is taken before anything else is written. A second `run-loop.sh` in the same working tree prints `REFUSE` with the first one's pid and changes nothing. After a crash or a reboot the lock is stale: the next start sees that the process is gone (pid *and* start time) and takes over. If the driver died but the agent it started is still working, the start is refused until that agent ends. To run two loops, use two clones or two git worktrees.

## How a round is recorded

Each round ends with one line written by the driver after all its checks, including the push:

```
  == ROUND 7 RESULT: PUSH_FAILED — commit abc1234 passed its checks but is not on origin
```

The agent's own `LOOP_RESULT` line appears earlier in `loop.log` and is only a claim. The dashboard and any script should read the `RESULT` line.

| Result | Meaning | Where the commit is |
|---|---|---|
| `SHIPPED` | passed every check and was pushed | `origin` |
| `PUSH_FAILED` | passed every check, the push failed | local loop branch; retried |
| `UNVERIFIED` | no `jq`, so the gates could not be checked | local loop branch; not pushed |
| `REJECTED` | the value gate accepted nothing | none |
| `NOOP` | failed, timed out, or did not pass the driver's checks | `refs/loop-rejected/…`, never pushed |

## Gate records: `.loop/gates.jsonl`

The driver parses one line per node (`VALUE:`, `VERDICT:`, `TRAJ:` …). Before this, each gate's scores, reasoning, and whatever it checked were thrown away after the run; the two runs then in `examples/` retain only 6 verdict lines between them.

With `jq` installed, every `claude -p` runs with `--output-format stream-json` and the full transcript is kept as `.loop/round-NNN.jsonl` (the driver still rebuilds `round-NNN.log` from the transcript's final `result` and parses that). `scripts/gate-log.sh` appends one record to `.loop/gates.jsonl` for **every finished subagent** in the transcript — a foreground hand-back, or, for an agent started with `run_in_background`, the `task_notification` that later carries its report (`background: true`). Records are written in transcript order, because the driver routes on a round's *last* validator verdict:

| Field | Content |
|---|---|
| `agent` · `kind` · `round` · `run` | who judged, at which node (round / audit / traj / position), which round, which run |
| `prompt` | what the orchestrator handed the gate (the idea being judged, the CLAIM) |
| `report` · `verdict` | the gate's full reply, and the verdict parsed by the driver's own rule; `null` when the line is malformed, rather than dropping the record |
| `evidence` | every tool call the gate made, with its output (each truncated to `GATE_EVIDENCE_CHARS`, default 4000) |
| `outcome` · `commit` | how the round ended; a commit only when HEAD actually moved |

The file **accumulates across runs**: `round-NNN.*` is overwritten by the next run, `gates.jsonl` is not, so every record carries its own evidence instead of pointing at other files. It is the dataset for calibrating the gates — for example, Jev's shadow report ([09-jev](09-jev.md)) pairs each Jev call with the value-critic verdict recorded here. It lives under `.loop/`, so it is never committed: it contains product ideas that have not shipped. Screen it yourself before publishing any of it — evidence keeps up to `GATE_EVIDENCE_CHARS` of every tool output a gate saw, which can include file contents, environment values, or tokens. Treat `.loop/` as sensitive and prune it on your own retention schedule.

**The driver trusts these records over the round's self-report.** For each round it counts value-critic `REJECT` hand-backs in `gates.jsonl`: if the round's `LOOP_RESULT` reports fewer `rejects=`, the recorded count feeds the plateau window. A `SHIPPED` round whose last validator hand-back is not `VERDICT: PASS` (or that has no validator hand-back at all) is counted as NOOP, and so is one with no value-critic `VALUE: ACCEPT` this round (maintenance rounds are exempt: they have no value gate). If a SHIPPED round recorded no hand-backs at all, it is a NOOP and the run parks: either the gates were skipped or the transcript format changed, and a human should look before more rounds run. In every one of these cases the round's commits are moved off the loop branch and never pushed.

The spec requires both gates to run in the foreground — a round routes on their verdict, so it has to have it. A round agent that backgrounds them anyway is still read correctly: found on a live run, where three validated ships were counted as NOOPs (and the run stopped as "structural") because background validators' reports only arrive as task notifications. A validator that was backgrounded and never reported back still leaves the round without a PASS.

The cross-check matches subagents by name: `GATE_VALUE_AGENT` (default `value-critic`) and `GATE_VALIDATOR_AGENT` (default `validator`) in `loop.config.env`. If you rename either agent in `.claude/agents/`, set these too — otherwise every SHIPPED round becomes a NOOP and the run stops as a structural failure after `MAX_NOOP` rounds. When the driver downgrades a round for a missing validator, its log line lists the agent names it did record, so a mismatch is visible at once.

Without `jq` all of this switches off and the driver runs in plain-text mode. It cannot check the gates, so a SHIPPED round ends as `UNVERIFIED`: the commit stays on your local loop branch and is not pushed. It still counts as a ship for the stop conditions. Set `PUSH_UNVERIFIED="true"` in `loop.config.env` to push such rounds anyway.

## Optional: Jev pre-checks and the dashboard

- **Jev pre-checks** (`JEV_MODE=off | shadow | prefilter`): a typed-judgment model that can fast-reject obvious bad ideas in front of the LLM gates and can never approve anything. Rollout order, safety rules, and the offline eval are in [09-jev](09-jev.md). In shadow mode, `node scripts/jev/shadow-report.mjs` pairs every Jev call with the value-critic verdict recorded in `gates.jsonl`.
- **Dashboard**: `node scripts/dashboard/serve.mjs` — a local, read-only page showing the run's history, the node the current round is at, and how far each stop condition is from firing. See [10-dashboard](10-dashboard.md).

## Safety

- The driver checks the branch at the start of every round and REFUSEs anything but `LOOP_BRANCH`; `scripts/install-hooks.sh` installs a `pre-push` hook that refuses the live branch at the git level; SHIPPED only counts if HEAD actually moved and, with `jq`, the gate records show a value-critic ACCEPT (maintenance rounds exempt) and a final validator PASS; a SHIPPED round with no gate records at all is a NOOP and parks the run; without `jq` a SHIPPED round is `UNVERIFIED` and stays local; a round, audit, trajectory check or re-validation that edits `PROTECTED_PATHS` parks the run. The round only commits: the driver pushes the loop branch after these checks, and moves the commits of a round that does not count to a local `refs/loop-rejected/<run>-rNNN` ref, never pushed. A failed push is its own outcome (`PUSH_FAILED`, counted like a NOOP).
- Every round has a `ROUND_TIMEOUT` (default 1800s); a hung round is killed and counted as NOOP. `kill $(cat .loop/run.pid)` also stops the `claude -p` in flight.
- The spec only runs `git add <specific files>`; failures use `git checkout -- <files>` or `git stash push -m`, never `reset --hard`.
- No automatic merges; no credential files touched; fabricated signals on a trust product are blocked at F.

Next: [06-lessons](06-lessons.md)
