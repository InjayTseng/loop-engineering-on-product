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

These are instructions to agents, not checks the driver enforces. The value gate's prompt is unchanged on purpose: a change to a gate has to be measured on the seeded bench first ([11-eval](11-eval.md)), and that has not been done for this.

No round can write an outcome: `record` refuses for agents the driver started, and `product/outcomes.jsonl` is a protected path, so a round that edits it is stopped.

## Limits

- **A number that moved is evidence, not proof.** Several changes usually go live together, and other things change in the same weeks. To know that one change caused it you need an experiment, such as an A/B test.
- **Small products have noisy numbers.** With few visits, `unclear` is the honest result.
- **Not yet tried on a real product.** The mechanism is tested; whether feeding outcomes back leads to better ideas is unknown.

Next: back to [00-pipeline](00-pipeline.md)
