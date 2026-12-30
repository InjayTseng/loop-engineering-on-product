# loop-engineering-on-product

[![Tests](https://github.com/InjayTseng/loop-engineering-on-product/actions/workflows/test.yml/badge.svg)](https://github.com/InjayTseng/loop-engineering-on-product/actions/workflows/test.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Claude Code improves your product while you sleep. You review one pull request in the morning.**

```mermaid
flowchart LR
  A["Find an idea"] --> B{"Worth building?"}
  B -- yes --> C["Build it"]
  B -- no --> A
  C --> D{"Does it work?"}
  D -- no --> C
  D -- yes --> E["Pull request"]
  E --> F(["You decide"])
```

One agent judges the idea, another builds it, a third checks the result. When good ideas run out, it stops and asks you.

![Simulated run: a change ships, the loop pauses for a decision, then continues](docs/img/watch-it-run.gif)

*A simulated run in the local dashboard.*

## Quick start

**1.** In your product's git repo:

```bash
npx --allow-git=root github:InjayTseng/loop-engineering-on-product init
```

(`--allow-git=root`: npm 12 fetches nothing from GitHub without it.)

**2.** Open Claude Code there and run:

```
/factory
```

**3.** Read the card: the goal, who it is for, the cost, the access. Say start, or don't.

**4.** Merge the pull request, or don't.

Run `/factory` again whenever you want to know where things stand.

Prefer to take the steps yourself?

```
/audit          what the product is today
/position       who it is for, and what must never change
/loop-once      one round while you watch
```

**You need** macOS or Linux, the `claude` CLI, Node 18 or later, `jq`, an `origin` remote, and `gh` signed in.

**Just looking?** This runs a scripted agent on a sample page. It calls no model and costs nothing:

```bash
git clone https://github.com/InjayTseng/loop-engineering-on-product && cd loop-engineering-on-product && scripts/try.sh
```

## Before you run it

- **It runs commands without asking.** Rounds use `--dangerously-skip-permissions`. Use a machine or account where that is acceptable.
- **It costs money.** A night can cost $50–200. Start with a few rounds.
- **It never merges.** It works on its own branch, and a local hook refuses pushes to your live one. Protect the live branch on GitHub too.
- **A shipped change is not a proven one.** The loop checks that a change works. Whether it helped your users is [yours to measure](docs/14-outcomes.md), and we have not measured it yet.

## Learn more

| | |
|---|---|
| [`/factory`](docs/16-factory.md) | what it does in each state, and what "start" approves |
| [Install and update](docs/08-adopt.md) | step by step, without `/factory` |
| [Dashboard](docs/10-dashboard.md) | watch a run, review in the morning |
| [Costs and models](docs/05-loop.md#model-and-cost-routing) | which model does what |
| [Real runs](examples/) | logs, including the ones that went wrong |
| [Background](docs/17-background.md) | the design, the evidence, and what is not proven |
| [How the pipeline works](docs/00-pipeline.md) | every step in detail; the other [docs](docs/) expand on it |
| [Changelog](CHANGELOG.md) | what changed |

## The full loop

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
    H(["You<br/>/position"]):::human
    A(["strategist + positioning-critic<br/>soft fields, only if both agree"]):::slow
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
  STOP -- "out of good ideas" --> P
  H -- APPROVED --> P
  A -- "AGREED (a soft field changed)" --> P
  A -. "DISAGREE / HOLD / AGREED with no change → wait" .-> H
  P --> C
  START(["/factory<br/>set up, one card, you say start"]):::human --> C
  STOP -- "run ends" --> PR["One pull request<br/>loop branch → live branch"]:::file
  PR --> M(["You merge, or you don't"]):::human
  M -. "what users did next" .-> P
```

- **Yellow:** a gate. An independent agent or your build command decides, in one line the driver can read.
- **Grey:** a file or a commit in git. Every round starts fresh, so nothing lives in an agent's memory.
- **Blue:** the direction. It changes slowly, and the target user and trust rules change only through you.
- **Red:** you.
- **Dotted:** a retry with a limit, a periodic check, or feedback.

## License

[MIT](LICENSE)
