# 10 Developer dashboard: history, what is happening now, how far along

A local, read-only web page. It reads only the files the loop already writes, and it never starts, stops, or changes any decision of the loop.

```bash
node scripts/dashboard/serve.mjs            # opens http://127.0.0.1:4400, refreshes every 3 seconds
```

![A run in progress (simulated data): round 4 is in D (develop); in round 3 Jev flagged a repeated tactic and the early trajectory check returned REDIRECT](img/dashboard-live.png)

## What is on the screen

The headline shows the current step, round and elapsed time. The strands tighten and highlights move around the loop while it runs. When the driver pauses or finishes, the strands settle into a slower idle motion. Turn on reduced motion in your system settings for a still image.

**Your turn** shows why the driver parked. For a positioning review, open the positioning document and copy `/position` to run in your agent. Restart the driver after the review. For a branch or gate problem, inspect the reported issue before restarting. The dashboard never executes a command.

![Simulated pause for a positioning review](img/dashboard-park.png)

- **Rounds** shows the newest round first. Select a row for step durations, gate decisions, commits and files. Switch to the table to compare rejection counts and funnels.
- **Stop conditions** shows the four thresholds computed from events using the driver's rules.
- **Ideas** groups ledger entries by status. **Jev** shows up to 30 recent calls when available.
- **Run info** lists the branch, model, average round duration and available documents.

## Where "which step is it on now" comes from

The driver only sees a round start and end: each round is one `claude -p`, which prints only when it finishes, so `round-NNN.log` is empty mid-round. So the spec has a rule (Progress events in `innovation_loop.md`): each time the round agent enters a step, it first runs

```bash
scripts/loop-event.sh step <C|R|F|S|D|B|V|Y|M> "<one sentence: what it is doing, which slice>"
```

That appends one JSON line to `.loop/events.jsonl`. The driver writes run / round / gate events with the same script (it exports `LOOP_ROUND` and `LOOP_EVENTS`, so the agent does not need to know the round number). This is not a result line: no gate or stop condition reads it, and a failed write does not affect the round. An agent on an older spec does not report steps; the page then shows "the round agent has not reported a step yet", and everything else works as usual.

## Replaying past runs

An older run without `events.jsonl` (such as web-v2) is read from `loop.log` instead:

```bash
node scripts/dashboard/serve.mjs --loop-log examples/web-v2-20-rounds/loop.log \
     --ledger examples/web-v2-20-rounds/as-run/_backlog.md
```

![Replaying web-v2: all 20 rounds shipped, 17 ideas rejected, 4 trajectory checks, all CONTINUE](img/dashboard-replay.png)

During a replay the model, branch, and Jev mode all come from that log, never filled in from today's `loop.config.env`. Older logs have no step events, so they show results but no step timeline.

## Safety and limits

- Binds to `127.0.0.1` only and accepts GET only. A round log can contain anything; do not expose this port.
- File views go through an allow-list: `PRPs/*.md`, `research/briefs/*.md`, `product/state.md`, `product/positioning.md`, `.loop/{round,audit,traj,position}-NNN.log`. Every other path returns 403 (including `..` and `loop.config.env`).
- No dependencies; Node 18 or later. The data lives on the machine that runs the loop, so this is a local tool, not a hosted page.
- The stop conditions are **recomputed**, not the driver's internal state. The rules are the same and tests compare them, but the driver is the only thing that ever stops the loop.

## Tests

```bash
node scripts/dashboard/test/state.test.mjs   # replay numbers match the README; running / interrupted / parked; stop rules; server allow-list
bash scripts/test-driver.sh                  # scenario 4: events written by the real driver → the dashboard reads the same result
node scripts/dashboard/test/fixture.mjs /tmp/x && node scripts/dashboard/serve.mjs --root /tmp/x   # look at a fake run in progress
```

Next: back to [00-pipeline](00-pipeline.md)
