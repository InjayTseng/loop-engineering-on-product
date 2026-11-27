# loop-engineering-on-product

[![Tests](https://github.com/InjayTseng/loop-engineering-on-product/actions/workflows/test.yml/badge.svg)](https://github.com/InjayTseng/loop-engineering-on-product/actions/workflows/test.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**An autonomous product loop for Claude Code that keeps improving a real product overnight — and knows when to stop and ask.**

Each round, a fresh agent looks at the product as it is today, researches one idea, has it judged for value *before* writing any code, writes a PRD, builds it, has it validated against that PRD by a *different* agent, and commits it to an isolated branch, which the driver pushes once its own checks pass. A deterministic shell driver runs the rounds, reads one result line per step, and decides when the loop has run out of good ideas. Nothing reaches your live branch unless a human merges it.

It started as a single PRP (Product Requirement Prompt) skeleton, broke three times in real overnight runs, and grew into the graph below. Three real runs are in [`examples/`](examples/), with their logs.

## The problem it solves

**A loop maximizes whatever its gates measure.** The first version gated only on correctness — "does it build, does it pass?" — and on an iOS health app it spent 32 of 35 rounds of one run doing the same thing, appending more health metrics to one list ([logs](examples/ios-health-35-rounds/)). Every round shipped; almost none was worth shipping.

So this loop judges value *before* building and correctness *after*, and neither judgment is made by the agent that did the work:

| | Gate | Who judges | Question |
|---|---|---|---|
| Before building | **F — value gate** | `value-critic` (independent subagent) | Does this plausibly move the north star? Is it new? Is it one small change? Is it honest? |
| After building | **B — correctness gate** | `BUILD_CMD` (your adapter, deterministic) | Does the product still build and render? |
| After building | **V — validation** | `validator` (independent subagent) | Does the product actually do what the PRD's CLAIM promised — including what each button's label promises? |

## How it works

```mermaid
flowchart TB
  classDef gate fill:#fff3cd,stroke:#b58900,color:#000
  classDef slow fill:#e8f0fe,stroke:#1a56db,color:#000
  classDef file fill:#f6f8fa,stroke:#57606a,color:#000
  classDef human fill:#fde2e2,stroke:#c81e1e,color:#000

  subgraph ROUND["Every round (fresh agent, 10–20 min)"]
    direction LR
    C["C Current state<br/>product/state.md"]:::file
    R["R Research<br/>research/briefs/*.md"]:::file
    F{"F Value gate<br/>value-critic (independent)<br/>VALUE: ACCEPT|REJECT"}:::gate
    S["S PRD (every round)<br/>PRPs/*.md + one CLAIM"]:::file
    D["D Develop<br/>/execute-prp"]
    B{"B Correctness gate<br/>BUILD_CMD (adapter)<br/>BUILD: ok|fail"}:::gate
    V{"V Validate PRD<br/>validator (independent)<br/>VERDICT: PASS|FAIL"}:::gate
    Y["Y Ship<br/>commit; driver pushes loop branch<br/>LOOP_RESULT: … rejects=N"]
    C --> R --> F
    F -- ACCEPT --> S --> D --> B
    F -. "REJECT + REDIRECT ≤2" .-> R
    B -- ok --> V
    B -. "fail ≤3" .-> D
    V -- PASS --> Y
    V -. "FAIL: implementation ≤3" .-> D
    V -. "FAIL: the CLAIM itself" .-> S
  end

  subgraph DRIVER["Driver: scripts/run-loop.sh (deterministic; parses result lines only)"]
    direction LR
    T{"T Trajectory<br/>trajectory-monitor<br/>every N rounds"}:::gate
    K["C Deep audit<br/>state-auditor<br/>every K rounds"]:::file
    STOP{"Stop?<br/>rejection-rate plateau ·<br/>RESET still rejected · TRAJ STOP"}:::gate
  end

  subgraph SLOW["Slow node P: positioning (the only place the objective can change)"]
    direction LR
    P["P product/positioning.md<br/>hard fields: user / problem / trust rules<br/>soft fields: funnel / categories / next stage"]:::slow
    H(("Human<br/>/position, multi-round questions")):::human
    A(("strategist +<br/>positioning-critic<br/>change soft fields only if both agree")):::slow
  end

  Y --> STOP
  STOP -- no --> C
  STOP -. every N .-> T
  STOP -. every K .-> K
  T -- CONTINUE --> C
  T -- "REDIRECT (next round goes where it says)" --> C
  T -- STOP --> P
  K -- HEALTHY / GAPS --> C
  K -- "BROKEN (next round: fix only)" --> C
  STOP -- yes --> P
  H -- APPROVED --> P
  A -- "AGREED (a soft field changed)" --> P
  A -. "DISAGREE / HOLD / AGREED with no change → wait" .-> H
  P --> C
  H -. "external feedback / merge loop → live" .-> P
```

How to read it: yellow diamonds are **gates** — each judgment goes to an independent agent and comes back as one parseable line. Grey boxes are **artifacts in git** — every round starts with a fresh context, so all state lives in files. Dotted lines are **capped back-edges** — every round ends in bounded time. Blue is the one **slow node**: the loop has no end; "stopping" means handing control back to positioning (P). If a human is around, P converges through multi-round questions; if not, two senior agents argue until they agree; if they cannot, the loop stops and waits. The loop only ever runs on an isolated branch; a human merges to live.

## Key design choices

- **Two independent gates, placed on either side of the build.** Value is judged before any code exists; correctness and promise-keeping are judged after, against the PRD, by an agent that did not write the code.
- **A dumb driver.** `scripts/run-loop.sh` never reasons. It parses one line per node (`VALUE:`, `VERDICT:`, `LOOP_RESULT: … rejects=N`) and applies numeric rules. That is what makes it safe to run overnight, resumable, auditable — and testable with a stub (`scripts/test-driver.sh`, 21 scenarios).
- **Stop on the rejection rate, and hand off instead of ending.** When the value gate rejects more than ~1.5 ideas per idea shipped over a rolling window, the direction is exhausted; control goes to positioning, not to "done".
- **Discover before building.** Every round starts from `product/state.md` and the running product, not from the previous round's notes.
- **Positioning has hard and soft fields.** Target user, problem, and trust rules change only with a human. Funnel emphasis and the next stage to push can be changed overnight, and only when two senior agents independently agree.
- **Trust rules are a hard gate.** On a trust product, an idea that relies on fabricated signals (fake counts, fake popularity, invented testimonials) is rejected no matter how well it would convert.
- **Branch isolation is non-negotiable.** The driver refuses to run anywhere but the loop branch, re-checks every round, and a `pre-push` hook refuses the live branch at the git level (the driver refuses to start without it). A round only commits; the driver pushes the loop branch after its checks, and a round that fails them never reaches the remote. The hook is a local backstop — protect the live branch on the remote as well.
- **Every gate decision is recorded.** With `jq` installed, each gate's full report, verdict, and the evidence it gathered are appended to `.loop/gates.jsonl` — a cross-run dataset for calibrating the gates.
- **Changes to the loop are measured, not assumed.** Every call's cost is recorded, every shipped change is labelled from git (never by a model), and a seeded bench scores each gate on cases whose answer is fixed in advance — so a cheaper model or a new prompt is compared before it runs overnight.
- **Optional: cheap fast-rejects that can never approve.** With `JEV_MODE=prefilter`, [TypeSafe's Jev](https://docs.typesafe.ai) — a model that returns typed yes/no and pick answers instead of text, in about 0.2 s — can fast-reject obvious bad ideas (fabricated signals, duplicates, non-goals) and flag broken label promises before an LLM gate spends a subagent on them. It can never approve anything: every pass still goes through the LLM gate. Rollout is off → shadow → prefilter, gated by an offline eval.
- **Optional: watch it live.** `node scripts/dashboard/serve.mjs` serves a local, read-only page: run history, which node the current round is at, and how far each stop condition is from firing.

## What Jev can do

[Jev](https://docs.typesafe.ai) is a cheap, fast judgment model — about 0.2 s and roughly $0.02 per thousand calls. It only answers narrow typed questions (yes/no, pick one) and never sees the code. So the framework gives it one hard rule: **Jev can only block or trigger, never approve.** What passes is always decided by the full LLM gates — value-critic, validator, trajectory-monitor, state-auditor.

It has seven checkpoints in the loop, each with its own question and one possible effect:

```mermaid
flowchart LR
  classDef llm fill:#fff3cd,stroke:#b58900,color:#000
  classDef jev fill:#e8f0fe,stroke:#1a56db,color:#000,stroke-dasharray:4 3
  classDef step fill:#f6f8fa,stroke:#57606a,color:#000

  subgraph ROUND["One round: the LLM gates decide"]
    direction LR
    R["R research"]
    F{"F value-critic"}
    D["D build + fix loop"]
    V{"V validator"}
    Y["Y ship"]
    R --> F -- ACCEPT --> D --> V -- PASS --> Y
  end
  T{"T trajectory-monitor"}
  A{"C state-auditor"}
  RV{"a fresh validator<br/>re-validates"}

  J1(["pick<br/>which of 2–4 candidates<br/>moves the next stage?"])
  J2(["prefilter<br/>fabricated? duplicate?<br/>non-goal?"])
  J3(["same-failure<br/>same cause as last time,<br/>nothing changed?"])
  J4(["label-promise<br/>does the button do<br/>what its label says?"])
  J5(["claim-evidence<br/>do the validator's own outputs<br/>show the CLAIM?"])
  J6(["same-tactic<br/>same trick as<br/>recent ships?"])
  J7(["noop-cause<br/>environment? adapter?<br/>code? spec?"])

  J1 -. "PICK k: write k first" .-> R
  J2 -. "REJECT: back to R,<br/>no value-critic spent" .-> F
  J3 -. "SAME_FAILURE: counts as<br/>2 of the 3 attempts" .-> D
  J4 -. "MISMATCH: a blocker<br/>on axis 4" .-> V
  V -. "after PASS" .-> J5
  J5 -. "UNSUPPORTED / CONTRADICTED" .-> RV
  Y -. "after each ship" .-> J6
  J6 -. "SAME: run it now" .-> T
  D -. "round gave up (NOOP)" .-> J7
  J7 -. "AUDIT_NOW: audit now" .-> A

  class F,V,T,A,RV llm
  class J1,J2,J3,J4,J5,J6,J7 jev
  class R,D,Y step
```

| Checkpoint | What Jev is asked | What it can do |
|---|---|---|
| **pick** — research | Which of 2–4 candidate ideas most likely moves the next stage? | `PICK <key>`: write that one first — it still has to pass value-critic |
| **prefilter** — before value-critic | Does the idea rely on fabricated data, duplicate something already seen, or hit a non-goal? | `REJECT`: sent back to research, saving a value-critic run |
| **same-failure** — fix loops | Is this failure the same cause as the last one, with nothing materially changed? | `SAME_FAILURE`: this failure counts as two of the loop's three attempts |
| **label-promise** — inside the validator | Does the observed behavior deliver what the button's label promises? | `MISMATCH`: listed as a blocker |
| **claim-evidence** — after a validator PASS | Do the commands and outputs the validator actually ran show the PRD's CLAIM holding? | `UNSUPPORTED` / `CONTRADICTED`: a fresh validator re-validates, and its verdict decides |
| **same-tactic** — after each ship | Is the newest commit the same trick as the last few? | `SAME`: run the trajectory check now instead of waiting |
| **noop-cause** — after a round gives up | Is the cause the environment, the adapter, the code, or the spec? | `AUDIT_NOW`: environment or adapter trouble → run the deep state audit now |

Every checkpoint can also answer with one of three outcomes that **do nothing**, so the LLM gate decides exactly as it would without Jev:

- **`PASS`** — "not confident enough to block". This is not an approval.
- **`ESCALATE`** — Jev itself is unsure.
- **`UNAVAILABLE`** — no answer in time (15 s timeout). The only cost is the wait.

With `JEV_MODE=shadow` every answer is only a `SHADOW` line: logged, never acted on, so you can measure how often Jev would have been right before letting it block. In the first live `prefilter` run (12 rounds, about ten calls), Jev blocked or triggered nothing: mostly `PASS` and `DISTINCT`, one `ESCALATE`, two timeouts. Rollout order, safety rules and the evidence behind each checkpoint: [`docs/09-jev.md`](docs/09-jev.md).

## Watch it run

`node scripts/dashboard/serve.mjs` opens a local, read-only dashboard at http://127.0.0.1:4400. It reads only the files the loop already writes and never steers it.

![Loop dashboard, simulated run: round 4 is in D (develop) after a RESET; round 2 was fully rejected; in round 3 Jev flagged a repeated tactic and the early trajectory check returned REDIRECT](docs/img/dashboard-live.png)

- **Now:** the round, the node on C→R→F→S→D→B→V→Y it has reached, and how long the step and the round have taken.
- **History:** each round's result, with the number of ideas rejected inside it and the gate events (T / A / J / P).
- **Stop conditions:** how far each of the driver's four stop thresholds is from firing, computed with the same rules as `scripts/run-loop.sh`.
- **Ideas and Jev:** every idea in the ledger with its status, and the latest Jev calls.

Past runs can be replayed from their `loop.log`. See [`docs/10-dashboard.md`](docs/10-dashboard.md).

## Evidence from real runs

| Run | Setting | Rounds | What happened | What it changed |
|---|---|---|---|---|
| [v2, web](examples/web-v2-20-rounds/) | single-file fortune-telling site | 20 overnight (4h10m) | 20 shipped, 17 ideas rejected by the value gate, 7 categories, trajectory 4× CONTINUE, live branch never touched | plateau on rejection rate, the trust gate, the label-promise axis |
| [v1, iOS](examples/ios-v1-112-iterations/) | asset-tracking app | 112 | high output, self-approved, pushed to main | the contrast: what a loop without a value gate looks like |
| [v1, iOS](examples/ios-health-35-rounds/) | health app | 35 in 10.5 h | 35 shipped; 32 appended more metrics to one list (30 to 33 by other readings), 3 were distinct features; the builder reports a validator pass or confirmation for 31 of 35 | the value gate before building, the north star, category diversity, the plateau |
| v3, live (logs not included) | an iOS app and its backend — the first adopter outside this repo (same author, not an outside user) | five runs over three nights | last night 14 of 14 rounds shipped (backend 8/8, iOS 6/6), each with a validator PASS, no NOOPs; an interrupted round resumed and shipped the next night | seven harness bugs found by live runs, each fixed the same day with a test (lessons 11–17) |

[`docs/06-lessons.md`](docs/06-lessons.md) has the seventeen lessons behind the design, with numbers — including a bash 3.2 bug that meant the v2.1 plateau could never fire (found only by testing the driver with a stub), and the seven the first live adoption taught: a session limit read as a broken adapter, validated ships vetoed by a check that could not see background agents, a redirect that lost its direction.

## Measured: the eval

A loop maximizes whatever it is measured on, so every change to it — a gate prompt, a cheaper model, Jev in front of a gate — is a bet. [`docs/11-eval.md`](docs/11-eval.md) is how the bet gets checked:

1. **Record and label.** Cost per `claude -p` call (`.loop/usage.jsonl`); every shipped commit labelled from git — merged, reverted, fixed soon after, skipped, pending. On the first adopter: 39 of 39 decided changes merged, none reverted — which shows that whole-branch merges cannot rank gates.
2. **Seeded cases.** `scripts/eval/bench.mjs` runs the real `value-critic` and `validator` on 39 cases whose answer is fixed in advance — fabricated signals, renamed duplicates, non-goals on the right stage, labels one word off their handler, CTAs moved into hidden blocks, changes that keep their CLAIM but break the flow next to it — each in a throwaway repo of a small fixture product.

What it has answered so far (every rate is printed with its 95% interval):

| Question | Result | Decision |
|---|---|---|
| Move the gates from Sonnet to Haiku to save money? | value-critic false alarms 0% → 17%, validator catch 100% → 89%; cost **$1.27 → $2.37**, ~4× slower | No — on cost; the quality deltas sit inside overlapping intervals |
| Put Jev in front of the value gate? | 18 of 32 bad ideas fast-rejected, **0 of 12** good or borderline ones; no LLM decision overridden; 41% of value-gate calls saved, 0.4 s each | Safe to turn on; subtle cases stay with the LLM. 0 of 12 still allows up to 24% |
| Add `GUARDRAIL:` lines to the PRD, so the validator knows what must not break? | 3 changes that keep their CLAIM and pass `BUILD_CMD` but break the next flow (check-in off by one, activation event dropped, Enter bypassing the paywall): validator FAIL **9 of 9**, each naming the regression; the correct version PASS 3 of 3 | Not yet — the generic "no regression" axis already catches them; the cases stay as regression tests |

The Sonnet gates score 100% on every case so far, so the bench catches a regression but cannot yet show that a prompt change is an improvement — that needs harder cases.

```bash
node scripts/eval/bench.mjs --repeat 2 --out .loop/bench/base.jsonl          # ~$1.30
node scripts/eval/bench.mjs --model haiku --repeat 2 --out .loop/bench/haiku.jsonl
node scripts/eval/bench.mjs --compare .loop/bench/base.jsonl .loop/bench/haiku.jsonl
node scripts/eval/bench.mjs --jev-prefilter .loop/bench/base.jsonl --out .loop/bench/base+jev.jsonl
```

## Quick start

Requirements: a product that builds, an `origin` remote, the `claude` CLI, Node ≥ 18. Optional: `jq` (gate recording); a TypeSafe, OpenRouter or AI Gateway API key (Jev pre-checks).

```bash
scripts/loop-kit.sh install <your-repo> # from this checkout: framework files, starter files, pre-push hook
cd <your-repo> && git checkout -b loop  # never run on your live branch
# fill in loop.config.env: north star, funnel, categories, DEPLOY_BRANCH, BUILD_CMD
#   (unfilled placeholders make the first audit report BROKEN)
/audit                                  # rewrite product/state.md
/position                               # converge product/positioning.md through multi-round questions
/loop-once                              # one interactive round: watch VALUE / PRP_SCORE / BUILD / VERDICT / LOOP_RESULT
scripts/run-loop.sh 20                  # overnight; tail -f .loop/loop.log
```

In the morning: read `.loop/loop.log`, review the loop branch's commits one by one, and merge what you want. Later, `scripts/loop-kit.sh update <your-repo>` brings the framework up to date without overwriting anything you changed. Full installation guide with an acceptance checklist: [`docs/08-adopt.md`](docs/08-adopt.md).

Optional Jev pre-checks — follow the rollout order in [`docs/09-jev.md`](docs/09-jev.md):

```bash
(cd scripts/jev && npm ci) && export TYPESAFE_API_KEY=...          # environment only, never loop.config.env
JEV_MODE=prefilter node scripts/jev/eval-backlog.mjs              # 1. offline eval on a past run: JEV_EVAL: SAFE?
JEV_MODE=shadow scripts/run-loop.sh 20                            # 2. one night where Jev is asked but never obeyed
node scripts/jev/shadow-report.mjs                                # 3. false rejects vs value-critic: JEV_SHADOW: SAFE?
JEV_MODE=prefilter scripts/run-loop.sh 20                         # 4. only if both came back SAFE
```

Watch a run: `node scripts/dashboard/serve.mjs`, then open http://127.0.0.1:4400.

## Documentation

Start with [`docs/00-pipeline.md`](docs/00-pipeline.md): it defines the graph — the nine nodes (including T every N rounds), each one's artifact, gate, failure back-edges and cadence, the nine engineering conditions for a loop that never ends, the primitive behind each node, and the result-line protocol the driver reads. Everything else expands on it.

| Doc | Covers |
|---|---|
| [01 Current state and positioning](docs/01-state-and-positioning.md) | Node C (`product/state.md`, rewritten not appended) and node P (a human converging through questions, or two senior agents arguing) |
| [02 Research and the value gate](docs/02-research.md) | `/research` rotating four angles, `value-critic`'s three axes + trust gate, ledger dedup |
| [03 PRD](docs/03-prd.md) | A PRP every round, depth set by size; one observable CLAIM |
| [04 Build, test, validate, ship](docs/04-dev-and-validate.md) | The `BUILD_CMD` correctness gate + the independent `validator`'s 9 axes (including label-promise) |
| [05 The outer loop](docs/05-loop.md) | The driver, stop conditions (rejection-rate plateau), cadence, cost routing, gate records |
| [06 Seventeen hard lessons](docs/06-lessons.md) | v1 → v2 → v2.1 → v3 → the first live adoption, including the bash 3.2 bug that silently disabled the plateau |
| [07 Adapters](docs/07-adapters.md) | The web and iOS adapters + four questions for a new setting |
| [08 Install into your repo](docs/08-adopt.md) | Five steps and an acceptance checklist |
| [09 Jev pre-checks (optional)](docs/09-jev.md) | A typed-judgment model that fast-rejects in front of the LLM gates: off → shadow → prefilter, offline eval first |
| [11 Eval](docs/11-eval.md) | A baseline the next change is measured against: cost per call, git-labelled outcomes of every shipped change, one scorecard; a seeded bench that scores each gate's catch and false-alarm rate on cases with known answers |
| [10 Developer dashboard](docs/10-dashboard.md) | `node scripts/dashboard/serve.mjs`: a local read-only page with the history, the current step, and the distance to each stop threshold |

What changed and when, with commit ids: [`CHANGELOG.md`](CHANGELOG.md).

## Repository layout

```
.
├── product/
│   ├── positioning.md        # P: hard fields human-only, soft fields refinable overnight
│   └── state.md              # C: rewritten at every deep audit
├── research/
│   ├── TEMPLATE.md           # brief template
│   └── briefs/               # R: one per round, sourced, one candidate slice
├── PRPs/
│   ├── templates/prp_base.md # S: PRD template (Validator CLAIM, Level 4 independent validation)
│   └── EXAMPLE_multi_agent_prp.md
├── .claude/
│   ├── commands/             # /audit /position /research /generate-prp /execute-prp /loop-once
│   ├── agents/               # state-auditor · strategist · positioning-critic · value-critic · validator · trajectory-monitor
│   ├── tasks/
│   │   ├── innovation_loop.md    # the spec for one round (fed to a fresh agent every round)
│   │   ├── _idea_ledger.md       # dedup ledger: everything ever seen
│   │   └── _product_backlog.md   # full specs of ideas that passed the value gate
│   └── settings.local.json.example   # copy to settings.local.json (gitignored); push allowed to the loop branch only
├── scripts/
│   ├── run-loop.sh           # the deterministic driver: branch isolation, audits, plateau, trajectory,
│   │                         #   autonomous positioning, timeout, gate recording, Jev hooks, dashboard events
│   ├── test-driver.sh        # 15 scenarios with a stub `claude`, asserting how the driver stops and routes
│   ├── gate-log.sh           # appends every gate decision (report, verdict, evidence) to .loop/gates.jsonl
│   ├── loop-event.sh         # appends structured run / round / step events to .loop/events.jsonl
│   ├── jev/                  # optional Jev pre-checks: jev.mjs (4 tasks) · ledger.mjs · eval-backlog.mjs ·
│   │                         #   shadow-report.mjs · test/ (npm test)
│   ├── dashboard/            # serve.mjs · state.mjs · index.html (local, read-only) · test/
│   ├── eval/                 # label-outcomes.mjs (git → labels.jsonl) · baseline.mjs (scorecard) ·
│   │                         #   bench.mjs + bench/ (seeded gate cases on a fixture product) · test/
│   ├── loop-kit.sh           # install into a product repo / update it later without overwriting your changes
│   ├── test-kit.sh           # tests for loop-kit.sh
│   ├── install-hooks.sh      # pre-push hook: refuses DEPLOY_BRANCH
│   └── adapters/             # web-check.mjs · ios-shot.sh
├── loop.config.env           # the one file you fill in
├── docs/                     # 00–11
├── examples/                 # three real runs, logs included
└── .github/workflows/        # @claude mentions + PR review (optional)
```

Do not copy the driver from `examples/*/as-run/`: those are the versions as they ran, bugs included, kept as evidence.

## Status and limits

- **Proven by real runs:** the value gate, the independent validator, branch isolation, the result-line protocol, the web and iOS adapters (N=2); and, on the first live adoption (N=1), resuming an interrupted round from Step 0, gate records, and the driver's cross-check of them.
- **Designed but not yet proven by a real run:** the positioning node P and its autonomous mode (no live run has reached a plateau or a trajectory STOP), the cost-benefit of a deep audit every 5 rounds, and whether a PRD every round reduces label-promise escapes. [`docs/06-lessons.md`](docs/06-lessons.md) lists what each still needs to show.
- **The plateau rule is tested, not observed.** The stub tests prove it stops when it should; no real run has triggered it yet.
- **Jev pre-checks: safe on seeded cases, small in money.** On the bench the prefilter rejected no good idea (0 of 12) and saved 41% of value-gate calls — but twelve good cases are a strong hint, not proof, and the orchestrator is ~96% of a round's cost, so the saving is a subagent call, not dollars. Live, they have run in prefilter mode (median 285–337 ms per call; label-promise about 1 s); on iOS, `claim-evidence` flagged validator PASSes whose evidence did not actually show the claim, which led to better evidence rather than a quieter check. No shadow night has been run, so there is no live false-reject rate yet — see [09-jev](docs/09-jev.md) and [11-eval](docs/11-eval.md).
- **Cost:** an overnight run with subagents can cost $50–200. See the cost routing in [05-loop](docs/05-loop.md#model-and-cost-routing).

## GitHub Actions (optional)

`claude.yml` responds to `@claude` in issues and PRs; `claude-code-review.yml` reviews PRs automatically. Both need the repo secret `CLAUDE_CODE_OAUTH_TOKEN`. They are unrelated to the loop — they are the everyday collaboration layer for the same repo.

## License

MIT
