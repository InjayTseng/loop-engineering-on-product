# 14 Outcomes: did the change help?

The loop can tell that a change was built, passed its checks and was merged. None of that says it helped. This page is about the last step: looking at real use and feeding it back.

```
idea → build and check → you merge → people use it → you record what the numbers did → the next ideas start from that
```

## Two different words

| | Means | Where it comes from |
|---|---|---|
| **Made** | the change passed the loop's checks | git |
| **On the live branch** | you merged it (and did not revert it) | git |
| **Metric moved** | a person looked at the metric it was aimed at, and it had moved | `product/outcomes.jsonl`, written by you |

The dashboard, the command line and the agents all use these words the same way. A change nobody measured counts as unknown, not as a success.

## What you do

```bash
node scripts/outcomes.mjs           # every change, how far it got, and what is due for a look
```

A change is due after `OUTCOME_DAYS` (default 7) on the live branch. Look at the metric its spec names (`Expected metric`) in whatever you already use, then:

```bash
node scripts/outcomes.mjs record 1a2b3c4 --result moved --before 12% --after 15% \
     --source "GA4, activation funnel" --period 2026-01-05..2026-01-19
```

`--result` is `moved` (in the intended direction), `flat`, `worse` or `unclear`. The first three need both figures, the source and the period. `unclear` needs a `--note`. A later record for the same commit replaces the earlier one; both stay in the file. Commit the file on the loop branch and run `scripts/run-loop.sh --accept-local`.

The tool does not read your analytics. It asks you for the figures, because connecting to a source, and deciding whether a change in a number means anything, are both yours to do.

## What the loop does with it

- **Research** does not repeat a mechanism that was measured flat or worse, and builds on one that moved.
- **The strategist** (autonomous positioning) treats measured outcomes as stronger than any other signal, and has to say so when there are none. It can still change only the soft fields, and only if the positioning critic agrees.
- **`/position`** shows you the outcomes, and what is still unmeasured, before it asks for a direction.
- **The state audit** copies the totals into `product/state.md`.

Those four are advice, and an agent can skip advice. What matters most is therefore a check (next section). The value gate's prompt is unchanged on purpose: a change to a gate has to be measured on the seeded bench first ([11-eval](11-eval.md)), and that has not been done for this.

A round is not allowed to write an outcome: `record` refuses for agents the driver started, and `product/outcomes.jsonl` is a protected path, so a round that edits it is stopped.

## A lesson becomes a check

The order of trust here follows Lauren Tan (poteto, author of [pstack](https://github.com/cursor/plugins/tree/main/pstack)): fix the code so the mistake cannot be made; else catch it with a script; else verify the running product; written rules come after that, and a person's review last, because it scales worst. When you correct an agent twice, the second correction should be a script.

**What was measured has to be faced.** `scripts/checks.mjs spec` reads each spec before anything is built, and the driver reads it again before it pushes:

| The spec must have | Why |
|---|---|
| `Validator CLAIM` | something observable to test |
| `Expected metric: <number>, up\|down, read in <where>`, or `none` | a bet somebody can look up later |
| `Differs from: <commit> — <why>` when a change in the same category was measured flat or worse | the loop may try again, but not by accident |
| `Not verified: <what no check covered>` | you see the gap in the morning review instead of finding it later |

A failure says what to write, because the agent that made the mistake is the one reading it. The check sees that a reason is given, not that it is a good one: that is still for the value gate and for you. `SPEC_CHECK` is `enforce` in a new install. A config without the setting gets `warn`, so updating does not stop a running loop.

**Your corrections go in `product/checks/`.** Any executable file there runs in every round, during the build step and again in the driver before the push. Exit 0 is fine; anything else stops the round, and what it prints should say what to do instead:

```bash
#!/bin/sh
grep -qi 'people are focusing now' index.html || exit 0
echo "The page shows a live count. We have no such number: remove it, or say something true about this session."; exit 1
```

A check nobody has seen fail proves nothing, so try it on the commit you corrected:

```bash
node scripts/checks.mjs prove product/checks/no-invented-counts.sh 1a2b3c4     # must fail there and pass today
```

A check may only look: one that changes a protected file (a formatter, say) stops the run before the push. If an agent edits the folder, the run stops and waits for you ([what that comparison can miss](05-loop.md#run-it)). Commit your check on the loop branch, then `scripts/run-loop.sh --accept-local`.

**A change that made things worse should leave the product.** Agents copy what is already there. Until a later change says `Removes: <commit>`, or you revert it, it is listed as still in the product, and research is told to consider removing it first.

## Limits

- **A number that moved is evidence, not proof.** Several changes usually go live together, and other things change in the same weeks. To know that one change caused it you need an experiment, such as an A/B test.
- **Small products have noisy numbers.** With few visits, `unclear` is the honest result.
- **Grouping is by category, and coarse.** One failed idea asks every later spec in that category for a sentence, related or not.
- **Not yet tried on a real product.** The mechanism is tested; whether feeding outcomes back leads to better ideas is unknown.

Next: back to [00-pipeline](00-pipeline.md)
