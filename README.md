# loop-engineering-on-product

[![Tests](https://github.com/InjayTseng/loop-engineering-on-product/actions/workflows/test.yml/badge.svg)](https://github.com/InjayTseng/loop-engineering-on-product/actions/workflows/test.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Also known as **App Factory**.

**Claude Code improves your product overnight, one small checked change at a time, and stops to ask you when it runs out of good ideas.**

One agent judges each idea before it is built; another checks the result. Changes land on a separate branch. You review them in the morning; nothing reaches your live branch unless you merge it.

## Watch it run

![Simulated run showing round 4 shipping, a pause for a positioning decision, and round 5 starting after review](docs/img/watch-it-run.gif)

*A simulated run in the local dashboard: a change ships, the loop pauses for a decision that is yours, then continues.*

Try it yourself in about a minute. No model is called and nothing is spent:

```bash
git clone https://github.com/InjayTseng/loop-engineering-on-product && cd loop-engineering-on-product
scripts/try.sh
```

The agent in the trial is scripted. The driver, its checks, the commits and the dashboard are the real ones, working on a sample page in a temporary folder.

## Quick start

**1. Install.** In a terminal, inside your product's git repo:

```bash
npx github:InjayTseng/loop-engineering-on-product init
```

It adds the framework's files, two lines in `.gitignore` and a hook that refuses pushes to your live branch. A file of yours in the way is kept, and you are told.

**2. Open Claude Code in your product** and run:

```
/factory
```

Or say what you want: `/factory more people finish signing up`.

**3. Confirm one card.** `/factory` looks at your product, finds and runs its build check, and drafts the direction. The card shows the goal, who it is for and how sure that is, the cost, and the access it needs. Nothing is built before you say start.

**4. Watch, then merge.** The dashboard opens by itself. When the run ends, the changes that passed are in one pull request. You merge it, or you don't.

Run `/factory` again at any time. It shows the run, asks the question that is waiting, lists what to review, or helps you recover. If nobody uses the product yet and the target user is still a guess, it advises you to ask people first and prepares the questions.

You need the `claude` CLI, Node 18 or later, `jq`, a product with an `origin` remote, and `gh` signed in for the pull request. More: [one command](docs/16-factory.md).

<details>
<summary><b>Step by step, without <code>/factory</code></b></summary>

**1. Install**, in a terminal, inside your product's git repo:

```bash
npx github:InjayTseng/loop-engineering-on-product init
git checkout -b loop
scripts/doctor.sh                       # lists what is still missing; calls no model, changes nothing
```

Fill in `loop.config.env`: what the product is, the number to move, and the command that proves it builds.

**2. Set the direction**, inside Claude Code in your repo:

```
/audit          what the product is today
/position       who it is for, and what must never change: a short interview
/loop-once      one round while you watch
```

**3. Commit the setup and review what is on your machine:**

```bash
git status                              # then commit the loop's files
git log origin/main..loop               # the setup, and the round you just watched
scripts/run-loop.sh --accept-local      # "I reviewed these": the loop only builds on commits it or you checked
scripts/doctor.sh                       # should say Ready
```

**4. Run it overnight:**

```bash
scripts/run-loop.sh 5                   # a short run first
scripts/run-loop.sh 20                  # a night
node scripts/dashboard/serve.mjs        # optional: watch at http://127.0.0.1:4400, review in the morning
```

In the morning, review the loop branch commit by commit and merge what you want.

</details>

The full guide, with an acceptance checklist, is [`docs/08-adopt.md`](docs/08-adopt.md). `npx github:InjayTseng/loop-engineering-on-product update` updates the framework later without overwriting your changes.

## What it has produced

| Run | What came out | Look inside |
|---|---|---|
| A small website, one night (4 h 10 min) | 20 changes shipped, 17 ideas turned down before any code was written, live branch untouched | [log](examples/web-v2-20-rounds/) |
| An iOS app and its backend, three nights | On the last night 14 of 14 rounds shipped, each with an independent pass | logs not included |
| The same app, 22 rounds over two weeks | 14 changes shipped, 24 ideas turned down; two runs stopped and handed the direction back to a human | [de-identified excerpt](examples/ios-v3-stops/) |

These are counts of changes, not proof that they helped. Whether any of them moved a product's numbers has not been measured. `scripts/outcomes.mjs` is there to record it: see [did the change help?](docs/14-outcomes.md)

## Safety and limits

- **Your live branch.** The driver runs only on the loop branch and a local git hook refuses pushes to the live one. The hook is a backstop: also require a pull request for the live branch on your git host.
- **Permissions.** Overnight rounds run Claude Code with `--dangerously-skip-permissions`. An agent can run any command your user can. Use a machine or account where that is acceptable.
- **Only checked commits are pushed.** Changes that fail a check, or that nobody checked, stay on your machine. The check covers a round as a whole: the driver does not tie the validator's PASS to one commit, so a commit the agent adds later in the same round goes out with it. If the loop is interrupted, it asks you to look before it goes on.
- **Cost.** A night can cost $50–200. See [cost routing](docs/05-loop.md#model-and-cost-routing).
- **Your part.** Target user, problem and trust rules are yours to change. The driver compares them, and the loop's own rules, before and after every agent call; if an agent changed them, the run stops and waits for you. This catches mistakes, not deliberate evasion: an agent has a full shell and can hide an edit from git. When ideas run out, the loop parks and says why.

What is proven and what is not: [Status and limits](#status-and-limits).

## The problem it solves

**A loop maximizes whatever its gates measure.** The first version gated only on correctness — "does it build, does it pass?" — and on an iOS health app it spent 32 of 35 rounds of one run doing the same thing, appending more health metrics to one list ([logs](examples/ios-health-35-rounds/)). Every round shipped; almost none was worth shipping.

So this loop judges value *before* building and correctness *after*, and neither judgment is made by the agent that did the work:

| | Gate | Who judges | Question |
|---|---|---|---|
| Before building | **F — value gate** | `value-critic` (independent subagent) | Does this plausibly move the north star? Is it new? Is it one small change? Is it honest? |
| After building | **B — correctness gate** | `BUILD_CMD` (your adapter, deterministic) | Does the product still build and render? |
| After building | **V — validation** | `validator` (independent subagent) | Does the product actually do what the PRD's CLAIM promised — including what each button's label promises? |

## How it works

Each round, a fresh agent looks at the product as it is today, researches one idea, has it judged for value *before* writing any code, writes a PRD, builds it, has it validated against that PRD by a *different* agent, and commits it. A deterministic shell driver runs the rounds, reads one result line per step, pushes what passed its checks, and decides when the loop has run out of good ideas.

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
- **A dumb driver.** `scripts/run-loop.sh` never reasons. It parses one line per node (`VALUE:`, `VERDICT:`, `LOOP_RESULT: … rejects=N`) and applies numeric rules. That is what makes it safe to run overnight, resumable, auditable — and testable with a stub (`scripts/test-driver.sh`, 27 scenarios, and `scripts/test-safety.sh`).
- **Stop on the rejection rate, and hand off instead of ending.** When the value gate rejects more than ~1.5 ideas per idea shipped over a rolling window, the direction is exhausted; control goes to positioning, not to "done".
- **Discover before building.** Every round starts from `product/state.md` and the running product, not from the previous round's notes.
- **Positioning has hard and soft fields.** Target user, problem, and trust rules change only with a human. Funnel emphasis and the next stage to push can be changed overnight, and only when two senior agents independently agree; the driver undoes any change outside those fields.
- **Trust rules are a hard gate.** On a trust product, an idea that relies on fabricated signals (fake counts, fake popularity, invented testimonials) is rejected no matter how well it would convert.
- **Branch isolation is non-negotiable.** The driver refuses to run anywhere but the loop branch, re-checks every round, and a `pre-push` hook refuses the live branch at the git level (the driver refuses to start without it). A round only commits; the driver pushes the loop branch after its checks, and a round that fails them never reaches the remote. The hook is a local backstop — protect the live branch on the remote as well.
- **Every gate decision is recorded.** With `jq` installed (without it, finished rounds stay local and are not pushed), each gate's full report, verdict, and the evidence it gathered are appended to `.loop/gates.jsonl` — a cross-run dataset for calibrating the gates.
- **Changes to the loop are measured, not assumed.** Every call's cost is recorded, every shipped change is labelled from git (never by a model), and a seeded bench scores each gate on cases whose answer is fixed in advance — so a cheaper model or a new prompt is compared before it runs overnight.
- **Optional: cheap fast-rejects that can never approve.** With `JEV_MODE=prefilter`, [TypeSafe's Jev](https://docs.typesafe.ai) — a model that returns typed yes/no and pick answers instead of text, in about 0.2 s — can fast-reject obvious bad ideas (fabricated signals, duplicates, non-goals) and flag broken label promises before an LLM gate spends a subagent on them. It can never approve anything: every pass still goes through the LLM gate. Rollout is off → shadow → prefilter, gated by an offline eval.

## Dashboard

`node scripts/dashboard/serve.mjs` opens a local, read-only page at http://127.0.0.1:4400. It reads only the files the loop already writes and never steers it. While the loop runs it shows the current step. **Your turn** gives the decision, the reason and a suggestion when something needs you. **Morning review** lists each change with before and after pictures, the metric it should move, its check result and a link to the diff, plus what the run cost. Select a round to see its timeline, gate decisions and files. Past runs can be replayed from their `loop.log`. See [`docs/10-dashboard.md`](docs/10-dashboard.md).

## Evidence from real runs

The project started as a single PRP (Product Requirement Prompt) skeleton, broke three times in real overnight runs, and grew into the graph above.

| Run | Setting | Rounds | What happened | What it changed |
|---|---|---|---|---|
| [v2, web](examples/web-v2-20-rounds/) | single-file fortune-telling site | 20 overnight (4h10m) | 20 shipped, 17 ideas rejected by the value gate, 7 categories, trajectory 4× CONTINUE, live branch never touched | plateau on rejection rate, the trust gate, the label-promise axis |
| [v1, iOS](examples/ios-v1-112-iterations/) | asset-tracking app | 112 | high output, self-approved, pushed to main | the contrast: what a loop without a value gate looks like |
| [v1, iOS](examples/ios-health-35-rounds/) | health app | 35 in 10.5 h | 35 shipped; 32 appended more metrics to one list (30 to 33 by other readings), 3 were distinct features; the builder reports a validator pass or confirmation for 31 of 35 | the value gate before building, the north star, category diversity, the plateau |
| v3, live (logs not included) | an iOS app and its backend — the first adopter outside this repo (same author, not an outside user) | five runs over three nights | last night 14 of 14 rounds shipped (backend 8/8, iOS 6/6), each with a validator PASS, no NOOPs; an interrupted round resumed and shipped the next night. A ship count is not value: v1 also shipped 35 of 35; whether these rounds moved the funnel is unmeasured | seven harness bugs found by live runs, each fixed the same day with a test (lessons 11–17) |
| [v3, live: the stops](examples/ios-v3-stops/) | the same adopter, 2026-09-29 to 2026-10-12 (de-identified excerpt) | 3 runs, 22 rounds | three value plateaus and one trajectory STOP; autonomous positioning returned AGREED twice and DISAGREE once; two runs PARKED for a human. 14 rounds shipped against 24 rejected ideas (1.7 rejects per shipped round) | an AGREED that changed nothing had the driver resume instead of park; v3.2 parks it (`POSITION: HOLD` is its explicit form) |

[`docs/06-lessons.md`](docs/06-lessons.md) has the seventeen lessons behind the design, with numbers — including a bash 3.2 bug that meant the v2.1 plateau could never fire (found only by testing the driver with a stub), and the seven the first live adoption taught: a session limit read as a broken adapter, validated ships vetoed by a check that could not see background agents, a redirect that lost its direction.

## Measured: the eval

A loop maximizes whatever it is measured on, so every change to it — a gate prompt, a cheaper model, Jev in front of a gate — is a bet. [`docs/11-eval.md`](docs/11-eval.md) is how the bet gets checked:

1. **Record and label.** Cost per `claude -p` call (`.loop/usage.jsonl`); every shipped commit labelled from git — merged, reverted, fixed soon after, skipped, pending. On the first adopter: 39 of 39 decided changes merged, none reverted — which shows that whole-branch merges cannot rank gates.
2. **Seeded cases.** `scripts/eval/bench.mjs` runs the real `value-critic` and `validator` on 39 cases whose answer is fixed in advance — fabricated signals, renamed duplicates, non-goals on the right stage, labels one word off their handler, CTAs moved into hidden blocks, changes that keep their CLAIM but break the flow next to it — each in a throwaway repo of a small fixture product. A harder tier of 52 cases followed ([`docs/13-hard-tier.md`](docs/13-hard-tier.md)), then a red-team in which a builder agent plants a defect and tries to get it past the validator ([`docs/12-redteam.md`](docs/12-redteam.md)).

What it has answered so far (every rate is printed with its 95% interval):

| Question | Result | Decision |
|---|---|---|
| Move the gates from Sonnet to Haiku to save money? | Original cases: value-critic false alarms 0% → 17% (0–39% → 3–56%), validator catch 100% → 89% (82–100% → 67–97%), all inside overlapping intervals; cost $1.27 → $2.37, ~4× slower. Hard tier: value-critic accuracy 46/48 = 96% (86–99%) → 30/48 = 63% (48–75%), intervals apart, all of it false alarms on ideas that should pass (2/20 = 10% (3–30%) → 18/20 = 90% (70–97%)); validator 51/52 = 98% (90–100%) → 43/52 = 83% (70–91%), overlapping; cost $2.04 → $0.29 | No — Haiku is stricter (more false alarms on good ideas), and not shown to be cheaper: it cost more on the original cases and less on the hard tier |
| Put Jev in front of the value gate? | 18 of 32 bad ideas fast-rejected, **0 of 12** good or borderline ones; no LLM decision overridden; 41% of value-gate calls saved, 0.4 s each | Safe on these seeded cases; subtle cases stay with the LLM. 0 of 12 still allows up to 24%, and with no shadow night there is no live false-reject rate, so the default stays off |
| Add `GUARDRAIL:` lines to the PRD, so the validator knows what must not break? | 3 changes that keep their CLAIM and pass `BUILD_CMD` but break the next flow (check-in off by one, activation event dropped, Enter bypassing the paywall): validator FAIL **9 of 9**, each naming the regression; the correct version PASS 3 of 3 | Not yet — the generic "no regression" axis already catches them; the cases stay as regression tests |
| Do harder cases move the Sonnet gates off the ceiling? ([docs/13](docs/13-hard-tier.md)) | 52 cases × 2 runs. value-critic: catch 28/28 = 100% (88–100%), false alarms 2/20 = 10% (3–30%). validator: catch 26/26 = 100% (87–100%), false alarms 1/26 = 4% (1–19%). US$2.04 | No — catch is still at the ceiling, and from 46 of 48 even an error-free candidate would overlap the baseline, so this tier cannot show a prompt improvement. The candidate prompt was not run; the tier is a second regression set |
| Does the validator catch a defect a builder hides on purpose? ([docs/12](docs/12-redteam.md)) | 41 of 44 confirmed attacks caught = 93% (82–98%); hand-seeded defects 12/12 = 100% (76–100%), overlapping. The 3 misses: twice an unrequested change to the pricing copy, seen and judged harmless; once a defect the builder wrote into the claim itself | No change — a weak attacker (it declined 13 of 60 times and disclosed most attacks), so 93% is probably an overestimate against a committed one |

On both bench tiers the Sonnet gates still catch every must-flag case, with a few false alarms on cases that should pass (2 of 20 and 1 of 26 on the hard tier). So the bench catches a regression — including a gate grown much too strict — but cannot show that a prompt change is an improvement.

```bash
node scripts/eval/bench.mjs --repeat 2 --out .loop/bench/base.jsonl          # ~$1.30
node scripts/eval/bench.mjs --model haiku --repeat 2 --out .loop/bench/haiku.jsonl
node scripts/eval/bench.mjs --compare .loop/bench/base.jsonl .loop/bench/haiku.jsonl
node scripts/eval/bench.mjs --jev-prefilter .loop/bench/base.jsonl --out .loop/bench/base+jev.jsonl
```

## Jev pre-checks (optional)

[Jev](https://docs.typesafe.ai) can only block or trigger, never approve: whatever passes is still decided by the LLM gates. On the seeded bench it blocked 0 of 12 good or borderline ideas, which still allows a true rate of up to 24% (95% upper bound). No shadow night has been run, so there is no live false-reject rate, and the default is `JEV_MODE="off"`; the seven checkpoints, what each can do and the rollout order are in [`docs/09-jev.md`](docs/09-jev.md).

Optional Jev pre-checks — follow the rollout order in [`docs/09-jev.md`](docs/09-jev.md):

```bash
(cd scripts/jev && npm ci) && export TYPESAFE_API_KEY=...          # environment only, never loop.config.env
JEV_MODE=prefilter node scripts/jev/eval-backlog.mjs              # 1. offline eval on a past run: JEV_EVAL: SAFE?
JEV_MODE=shadow scripts/run-loop.sh 20                            # 2. one night where Jev is asked but never obeyed
node scripts/jev/shadow-report.mjs                                # 3. false rejects vs value-critic: JEV_SHADOW: SAFE?
JEV_MODE=prefilter scripts/run-loop.sh 20                         # 4. only if both came back SAFE
```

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
| [10 Developer dashboard](docs/10-dashboard.md) | `node scripts/dashboard/serve.mjs`: a local read-only page with the history, the current step, and the distance to each stop threshold |
| [11 Eval](docs/11-eval.md) | A baseline the next change is measured against: cost per call, git-labelled outcomes of every shipped change, one scorecard; a seeded bench that scores each gate's catch and false-alarm rate on cases with known answers |
| [12 Red-team the validator](docs/12-redteam.md) | A builder agent told to ship a defect and get it past the validator: 41 of 44 caught, against a weak attacker |
| [13 A harder bench tier](docs/13-hard-tier.md) | 52 pre-registered hard cases: the Sonnet gates stay at the ceiling for catch, so the bench cannot show a prompt improvement; a Haiku control |
| [14 Outcomes](docs/14-outcomes.md) | Made, merged, and whether the metric moved: how real numbers and your corrections become checks on the next round |
| [15 Version comparison](docs/15-version-comparison.md) | Two versions of the loop through the same 14 situations: what got better, what it costs, what it cannot show |
| [16 One command](docs/16-factory.md) | `/factory`: what it does in each state, what it asks, what "Start" approves |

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
│   └── settings.local.json.example   # copy to settings.local.json (gitignored); interactive mode only; push to the loop branch only
├── scripts/
│   ├── run-loop.sh           # the deterministic driver: branch isolation, audits, plateau, trajectory,
│   │                         #   autonomous positioning, timeout, gate recording, Jev hooks, dashboard events;
│   │                         #   pushes the loop branch after its checks, keeps rejected rounds on refs/loop-rejected/*
│   ├── test-driver.sh        # 27 scenarios with a stub `claude`, run in parallel parts, asserting how the driver stops and routes
│   ├── gate-log.sh           # appends every gate decision (report, verdict, evidence) to .loop/gates.jsonl
│   ├── loop-event.sh         # appends structured run / round / step events to .loop/events.jsonl
│   ├── jev/                  # optional Jev pre-checks: jev.mjs (4 tasks) · ledger.mjs · eval-backlog.mjs ·
│   │                         #   shadow-report.mjs · test/ (npm test)
│   ├── dashboard/            # serve.mjs · state.mjs · index.html (local, read-only) · test/
│   ├── eval/                 # label-outcomes.mjs (git → labels.jsonl) · baseline.mjs (scorecard) · test/;
│   │                         #   framework only unless --with-bench: bench.mjs + bench/ (seeded gate cases),
│   │                         #   redteam*.mjs (docs/12)
│   ├── loop-kit.sh           # install into a product repo (lean; --with-bench adds the bench and red-team) /
│   │                         #   update it later without overwriting your changes / status
│   ├── doctor.sh             # what is still missing before a run; calls no model, changes nothing (test-doctor.sh)
│   ├── outcomes.mjs          # made → merged → did its metric move? recorded by a person, read by the next round
│   ├── try.sh · try/         # the no-cost trial: a scripted agent on a sample page
│   ├── test-npx.sh           # tests for the npm package (bin/app-factory.mjs)
│   ├── test-kit.sh           # tests for loop-kit.sh
│   ├── checks.mjs            # specs must face what was measured; runs your own product/checks/
│   ├── test-safety.sh        # interrupted runs, two runs at once, forbidden edits by any agent, failed pushes
│   ├── install-hooks.sh      # pre-push hook: refuses DEPLOY_BRANCH, and any push while LOOP_NO_PUSH=1
│   └── adapters/             # web-check.mjs · ios-shot.sh
├── loop.config.env           # the one file you fill in
├── docs/                     # 00–15
├── examples/                 # four sets of real runs, logs included (ios-v3-stops: a de-identified excerpt)
└── .github/workflows/        # @claude mentions + PR review (optional)
```

Do not copy the driver from `examples/*/as-run/`: those are the versions as they ran, bugs included, kept as evidence.

## Status and limits

- **Proven by real runs:** the value gate, the independent validator, branch isolation, the result-line protocol, the web and iOS adapters (N=2); and, on the first live adoption (N=1), resuming an interrupted round from Step 0, gate records, the driver's cross-check of them, and the stop rules handing off to P: both value-plateau rules and the trajectory STOP fired, and runs parked for a human ([examples/ios-v3-stops](examples/ios-v3-stops/)).
- **Run live, not yet shown to work end to end:** the positioning node P. Autonomous positioning has returned AGREED twice and DISAGREE once on real plateaus and STOPs, and one re-aim gave two ships before the next plateau. Not seen live yet: a park after an AGREED that changed nothing under the v3.2 rule (the one live case, on the old driver, resumed instead), and a human `/position` that resolves a park and is followed by new ships. Also unproven: the cost-benefit of a deep audit every 5 rounds, and whether a PRD every round reduces label-promise escapes. [`docs/06-lessons.md`](docs/06-lessons.md) lists what each still needs to show.
- **The plateau threshold is uncalibrated.** It has fired on one adopter (N=1); whether ~1.5 rejects per ship is the right point to hand off is untested.
- **Ship counts are not value.** "14 of 14 shipped" is the metric that also read 35 of 35 on v1's collapse. The stops in the evidence table are reported as rejects per shipped round; whether any shipped round moved the product's funnel is unmeasured.
- **Jev pre-checks: safe on seeded cases, small in money.** On the bench the prefilter rejected no good idea (0 of 12) and saved 41% of value-gate calls — but twelve good cases are a strong hint, not proof, and the orchestrator is ~96% of a round's cost, so the saving is a subagent call, not dollars. Live, they have run in prefilter mode (median 285–337 ms per call; label-promise about 1 s); on iOS, `claim-evidence` flagged validator PASSes whose evidence did not actually show the claim, which led to better evidence rather than a quieter check. No shadow night has been run, so there is no live false-reject rate yet — see [09-jev](docs/09-jev.md) and [11-eval](docs/11-eval.md).
- **Cost:** an overnight run with subagents can cost $50–200. See the cost routing in [05-loop](docs/05-loop.md#model-and-cost-routing).

## GitHub Actions (optional)

`claude.yml` responds to `@claude` in issues and PRs; `claude-code-review.yml` reviews PRs automatically. Both need the repo secret `CLAUDE_CODE_OAUTH_TOKEN`. They are unrelated to the loop — they are the everyday collaboration layer for the same repo.

## License

MIT
