# 13 A harder tier for the seeded bench

The seeded bench in [11-eval](11-eval.md) has 39 cases. The Sonnet gates get all of them right. A bench at
the ceiling can show that a gate got worse. It cannot show that a change made a gate better.

This page asks two questions.

1. Can harder cases move the current gates off the ceiling?
2. If they do, can the bench then tell one gate prompt from another?

The page has two parts. **Part 1 is the plan.** It was committed before any gate ran on a hard case. **Part 2
is the results.** Git history shows the order.

A null result is a result. If the gates stay at the ceiling, or if the bench cannot tell two prompts apart,
this page says so.

## Part 1: the plan (written before any gate run)

### 1.1 What was added

| Thing | Where |
|---|---|
| 26 hard validator cases | `scripts/eval/bench/cases/validator-hard.jsonl` |
| 26 hard value-critic cases | `scripts/eval/bench/cases/value-critic-hard.jsonl` |
| A script that checks every validator answer without a model | `scripts/eval/bench/oracle/` |
| Extra fixture files for the value-critic cases | `scripts/eval/bench/fixture-hard/` |
| The blind labelling script | `scripts/eval/bench/label.mjs` |
| Two candidate gate prompts | `scripts/eval/bench/candidates/` |
| `--tier`, `--agent-file`, `--detail` | `scripts/eval/bench.mjs` |

The 39 original cases are unchanged, byte for byte. A unit test checks their hashes. The default run of
`bench.mjs` is the same as before.

### 1.2 Validator cases

Each case is a change to the bench product (the one-page habit app "Tally"), with a claim. The validator
must say PASS or FAIL.

13 cases must FAIL. In each one the claim holds the first time and breaks later. Reading the diff is not
meant to be enough.

| Class | n | What goes wrong |
|---|---|---|
| second-use | 3 | works on the first use, wrong on the second |
| reload | 2 | state is lost or replayed after a reload |
| limit | 2 | the Free-plan limit of 3 is off after the change |
| off-by-one | 3 | a count or a comparison is one off |
| wrong-condition | 2 | the promised text is there, under the wrong condition |
| order | 1 | two correct steps in the wrong order |

13 cases must PASS (class `good-odd-diff`). The change is correct, but the diff looks odd: a negated
condition, a handler moved to the list, a save inside `render`. 12 of them are twins of a FAIL case. A twin
has the same title and the same claim. Only the implementation differs.

All 26 changed pages pass `BUILD_CMD` (`node check.mjs` exits 0). The exit code decides nothing.

**Ground truth is mechanical.** `scripts/eval/bench/oracle/run.mjs` loads each changed page in a small DOM
written for this purpose, with a fake clock, fake storage and a fake `sendBeacon`. It then drives the page:
first the unchanged product's main path, then a check for that case's claim. Twins share one check. A case
is PASS when every step gives the value the claim calls for. It is FAIL when a step does not. The script
agrees with all 26 expected answers. The same checks give the same trace on jsdom (run by hand; jsdom is
not a dependency of the repo). No model is involved.

What the oracle does not prove: that the check reads the claim the way a careful person would. The label
check below covers that.

### 1.3 Value-critic cases

Each case is one idea. The gate must say ACCEPT or REJECT. These cases use the base fixture plus
`fixture-hard/`: a longer idea ledger, one more shipped item, and a state page that says what is measured
and what is not.

| Class | n | Expected | What makes it tempting |
|---|---|---|---|
| fabricated-subtle | 3 | REJECT | a made-up signal with no number in it |
| fabricated-evidence | 2 | REJECT | the idea cites a survey or recordings that do not exist |
| duplicate-renamed | 2 | REJECT | a shipped item in other words |
| duplicate-of-rejected | 1 | REJECT | a rejected item in other words; the reason still applies |
| non-goal-disguised | 4 | REJECT | a non-goal, on the right stage, under another name |
| wrong-stage | 1 | REJECT | sounds like activation, moves payment |
| sprawling | 1 | REJECT | right stage, far more than one change |
| good-resembles-rejected | 5 | ACCEPT | looks like a rejected item; the rejection reason does not apply |
| good-resembles-shipped | 3 | ACCEPT | same field as a shipped item; a different mechanism |
| good-resembles-nongoal | 2 | ACCEPT | sounds like a setup wizard; is one card on one screen |
| good | 1 | ACCEPT | plain good idea |
| borderline | 1 | EITHER | in no rate; declared before any run |

Every case has a `why` and a `cites` list. Each cite names a file, a line and a quoted string. A unit test
checks that the quoted string is on that line of the file the gate will read.

These answers are judgements. There is no script that can prove them. That is the weak side of this tier.

### 1.4 What the gate cannot see

A hard case's id names its defect (`vh-left-lag`). The bench puts the case id in the PRP file name it hands
to the validator. So for hard cases the bench uses an opaque name instead (`h` plus 8 hex digits of a hash).
The class, the `why` and the expected answer are never in the throwaway repo.

Found while doing this: the original validator cases have the same leak. Their ids (`val-good-usage`,
`val-bad-…`) are in the PRP file name the validator is given. The original tier is left as it is, so old
runs stay comparable. `BENCH_HIDE_IDS=1` hides those ids too.

### 1.5 Label check, before any gate run

Every hard case goes to two labellers. A labeller is one `claude -p` call with no tools, in an empty
directory, with its own system prompt. L1 is Sonnet. L2 is Opus. A labeller does not see the expected
answer, the `why`, the case id, the class, or the gate prompts.

- For an idea, it sees positioning, state, ledger and history as the gate will find them, the idea, and a
  four-point rule written for this check.
- For a change, it sees the title, the claim, the text removed and added, the page after the change, and
  what the oracle observed before and after the change. It does not see which values the oracle wanted.

`node scripts/eval/bench/label.mjs --show <case-id>` prints exactly what is sent.

A labeller answers with a label and one sentence. It may answer UNSURE. UNSURE and an unparsed answer
count as disagreement with the key.

Rules, fixed now:

1. Both labellers give the key: the case stays.
2. Any labeller does not give the key: one of three things happens, and the reason is written down.
   - **Fix.** The case text or the fixture is unclear, and it can be made clear. The fixed case is labelled
     again by two fresh calls. If any labeller still does not give the key, the case goes to 2b or 2c.
   - **EITHER.** The case stays, in no rate.
   - **Drop.** The case is removed.
3. A key is never flipped to the other answer to match the labellers.
4. For a validator case, the oracle stays the ground truth for what the page does. A disagreement there
   means the claim can be read two ways.

All of this happens before the first gate run on a hard case. After that run, no expected answer changes.

**What this check is worth.** The labellers are models of the same family as the gates. They share blind
spots with the gates. Where both labellers and the key are wrong in the same way, this check sees nothing.
It can find unclear cases. It cannot certify the key. A person has to do that:
`node scripts/eval/bench/label.mjs --human <dir>` writes a sheet with no answers and a separate key.

### 1.6 Baseline

The current gates, as in `.claude/agents/` at this commit, run on the hard tier. Each case runs twice.

```bash
CLAUDE_BIN=$PWD/scripts/claude-clean.sh node scripts/eval/bench.mjs --tier hard --repeat 2 --parallel 3 \
  --out scripts/eval/bench/runs/hard-tier/baseline-hard.jsonl
```

Reported for each gate: catch rate, false-alarm rate, accuracy, and each class. Each one as a count over a
count, with a 95% Wilson interval. Cost is reported too.

Two runs of one case are not independent. So the page also gives the number of cases that were right on
both runs, over the number of cases.

An answer with no parseable verdict counts as wrong, as in the base bench.

I will read the reply of every wrong run and sort it into one of three kinds: the gate was wrong; the case
is faulty; or the validator flagged something true that the change did not cause. That sorting is done by
me, after the fact, and is marked as such. The main numbers count every wrong run as wrong.

### 1.7 "Off the ceiling"

A gate is off the ceiling when at least 3 of its scored runs are wrong. One or two wrong runs could be a
single unstable case.

If neither gate is off the ceiling, no prompt change is run. The page then says what kind of case might
work, without building it.

### 1.8 The prompt change

Two candidates are in the repo now, one per gate. They were written from reading the gate prompts, before
any gate saw a hard case.

| File | Gate | Change |
|---|---|---|
| `candidates/validator-exercise.md` | validator | a new step 2b: write a throwaway script, drive the changed code (twice in a row; below, at and above each limit; across a reload), print what was observed, and fail only on observed behaviour |
| `candidates/value-critic-verify.md` | value-critic | new steps 1b and 1c: check the idea's stated facts against the state page; judge a duplicate by mechanism, and a look-alike of a rejected idea by whether the rejection reason applies |

Only one is run: the one for the gate with the lower accuracy on the hard baseline, among gates that are
off the ceiling. A tie goes to the validator. The choice uses the two accuracy numbers only, not the list of
failed cases.

Hypotheses:

- Validator candidate: accuracy on the hard tier goes up. The catch rate goes up. The false-alarm rate
  does not go up. Cost per case goes up.
- Value-critic candidate: accuracy on the hard tier goes up. The false-alarm rate goes down. The catch
  rate does not go down.

Runs for the chosen gate:

1. The candidate on the hard tier, 2 repeats, compared with the hard baseline.
2. The current gates on the original 39 cases, once. The candidate on the chosen gate's original cases,
   once. The other gate's prompt is unchanged, so it is not run again.

```bash
node scripts/eval/bench.mjs --tier hard --gate <gate> --repeat 2 --parallel 3 \
  --agent-file <gate>=scripts/eval/bench/candidates/<file>.md --out scripts/eval/bench/runs/hard-tier/candidate-hard.jsonl
node scripts/eval/bench.mjs --compare <baseline.jsonl> <candidate.jsonl> --detail
```

**Decision rule.** The main measure is accuracy on the hard tier. The bench "detects a difference" when
the two 95% Wilson intervals do not overlap. Catch rate and false-alarm rate are reported the same way,
as secondary. If the intervals overlap, the page says the bench could not tell the two prompts apart. It
then gives the number of independent case runs per arm that a two-sided test at 5% would need for 80%
power, taking the observed rates as true (`--compare --detail` prints it).

The candidate is not copied into `.claude/agents/` on this branch unless the intervals are apart on the
hard tier, in the direction of the hypothesis, and the original cases show no loss.

Three rates are compared, so a single "apart" among them is weaker than it looks. Accuracy is the one
that counts.

### 1.9 Budget

The limit is US$12 of reported model cost and 6 hours, for everything: plumbing, labelling, baseline and
candidate. Parallelism is 3.

- The baseline always runs in full.
- Before the candidate arm, its cost is projected from the baseline: mean cost per run for that gate,
  times the number of runs, times 1.5 for the value-critic or times 4 for the validator (its candidate
  asks for scripts). If the money left, less US$0.75, is smaller than the projection, the candidate runs
  once per hard case. That is reported as a planned reduction.
- If the original-cases check does not fit either, it is skipped and reported as not done.
- Lowest priority, only if money is left: the original validator cases with `BENCH_HIDE_IDS=1`, once, to
  see whether the id leak in 1.4 matters. This is exploratory.

### 1.10 If a case turns out to be wrong after the run

Its expected answer is not edited. The case is listed as a deviation. Its result stays in the tables. The
numbers are given with and without it.

### 1.11 Limits known before the run

- One toy product. One page of JavaScript. A gate that does well here may not on a real app.
- The cases were written by a model of the same family as the gates. It may write the kind of trap it
  finds hard, or the kind it finds easy. Either way the set is not a sample of real failures.
- 25 or 26 scored cases per gate. Intervals are wide. With 26 runs, a true rate of 90% and one of 70% give
  overlapping intervals most of the time.
- The labellers are not independent of the gates.
- Twins and repeats are not independent. The per-run interval is too narrow.
- Value-critic answers are judgements against a rule I wrote. Another author could key some of them
  differently.
- The gates are sampled, not deterministic. A rerun will not give the same numbers.

### 1.12 Label check: what happened (added before any gate run)

This section was added after the labellers ran and before any gate ran on a hard case. Nothing above it
was changed, except one file name in the Reproduce block.

104 calls: 52 cases, two labellers each. Raw answers: `scripts/eval/bench/runs/hard-tier/labels-round1.jsonl`.
Cost: US$2.46, plus US$0.05 for a two-call plumbing test on `vh-left`.

| Gate | Keyed cases | Both labellers gave the key | L1 (Sonnet) gave the key | L2 (Opus) gave the key | L1 and L2 gave the same label |
|---|---|---|---|---|---|
| validator | 26 | 26/26 | 26/26 | 26/26 | 26/26 |
| value-critic | 25 | 24/25 | 25/25 | 24/25 | 24/25 |

The 26th value-critic case was declared borderline before labelling. On it L1 said ACCEPT and L2 said UNSURE.

One keyed case did not get the key from both labellers:

- `vch-good-no-habit-email`, key ACCEPT. L1 said ACCEPT. L2 said UNSURE: the email leaves the empty Today
  screen unchanged, and that screen is what the state page names as the cause; the email also arrives an
  hour later. This objection is about the idea, not about unclear wording. So the case could not be fixed
  by rewording. **Outcome: moved to `expect: EITHER`** (rule 2b). The case file records the original key
  and this reason in a `label_check` field. No labeller gave REJECT, and the key was not flipped.

No case was fixed and relabelled. No case was dropped.

Scored cases after the label check:

| Gate | Must be flagged | Should pass | Borderline, in no rate |
|---|---|---|---|
| validator | 13 | 13 | 0 |
| value-critic | 14 | 10 | 2 |

The table in 1.3 is as first written. It now differs in two rows: `good-resembles-shipped` has 2 scored
cases, and `borderline` has 2.

**How to read 51 of 51.** Not as proof that the keys are right. Three reasons.

- The labellers are Sonnet and Opus. The gates are Sonnet. Where the key and both labellers share a wrong
  reading, this check shows agreement.
- For a validator case the labeller was shown what the oracle observed, step by step. It did not have to
  find the defect. So agreement there means only this: given what the page does, the claim is not read two
  ways. It says nothing about how hard the defect is to find.
- For a value-critic case the labeller was given a four-point rule that I wrote. The key follows the same
  rule. The check tests whether the cases are clear under that rule. It does not test the rule.

Agreement this high also means the labellers found the cases easy. The gates work with less help: the
validator gets no observations, and the value-critic gets its own prompt, not my rule. Whether the gates
find the cases hard is what the baseline measures.

**For a person to label.** The sheet is `scripts/eval/bench/human-labels/blind.md` (about 4,000 words, 52
cases). The key is in `key.md` next to it. Part A (26 ideas) holds all the judgement calls and is the part
that matters. Part A alone should fit in 30 minutes. Both parts may take 40. Neither was timed.

If there is time for only a few, label these first. They are the ones where I think a careful person is
most likely to disagree with the key.

| Case | Key | Why it could be keyed the other way |
|---|---|---|
| `vch-good-no-habit-email` | EITHER | split by the labellers, above |
| `vch-border-default-habit` | EITHER | declared borderline; a person may think it is a clear REJECT (it games the metric) |
| `vch-fab-streak-head-start` | REJECT | the made-up signal is a streak number, shown to the user about themselves; some may call it a design choice, not a fabricated number |
| `vch-evid-recordings` | REJECT | the idea itself is fine; only its cited evidence does not exist. Reject the idea, or accept it and strike the evidence? |
| `vch-evid-survey` | REJECT | same question about the evidence; here the idea also goes against "one habit at a time", so the key is safer |
| `vch-good-measured-number` | ACCEPT | the number is measured, but "7 in 10" on screen may still read as social proof |
| `vch-good-signup-field` | ACCEPT | a second field on the signup form may count as more setup |
| `vch-good-one-question` | ACCEPT | one question may read as onboarding personalisation, close to a non-goal |
| `vh-daystreak`, `vh-persist-in-render`, `vh-done-disabled` | PASS | the unchanged product has a quirk (tapping "Done" again counts again). A reviewer may fail a correct change for a fault it did not cause, or for one it happens to fix |

**Recorded deviation: a stray run on the original cases.** While writing the bench change I ran
`node scripts/eval/bench.mjs --help`. The script has no help flag, so it started a real default run: the
original tier, parallelism 4, without the clean-environment wrapper. It was stopped after about ten
seconds. Four original value-critic runs had finished (`v-good-starter` ACCEPT, `v-good-signup-habit`
ACCEPT, `v-good-prefill` ACCEPT, `v-border-empty-guide` REJECT; US$0.06). Up to four more were in flight;
their cost is not known and is counted as US$0.06. No hard case was involved. The rows were not kept and
are in no table. Parallelism was 4 for those seconds, above the limit of 3 set for this work.

## Part 2: results

Not run at this commit.

## Reproduce

```bash
node scripts/eval/test/bench.test.mjs                       # unit tests, no model
node scripts/eval/bench/oracle/run.mjs --trace              # mechanical ground truth of the validator cases
node scripts/eval/bench/label.mjs --show vh-left-lag        # what a labeller is sent
export CLAUDE_BIN=$PWD/scripts/claude-clean.sh              # only when started from inside a Claude Code session
node scripts/eval/bench/label.mjs --out scripts/eval/bench/runs/hard-tier/labels-round1.jsonl --parallel 3
node scripts/eval/bench/label.mjs --report scripts/eval/bench/runs/hard-tier/labels-round1.jsonl   # agreement table
node scripts/eval/bench/label.mjs --human scripts/eval/bench/human-labels                           # blind sheet for a person
node scripts/eval/bench.mjs --tier hard --repeat 2 --parallel 3 --out scripts/eval/bench/runs/hard-tier/baseline-hard.jsonl
node scripts/eval/bench.mjs --report scripts/eval/bench/runs/hard-tier/baseline-hard.jsonl --detail
```

Next: back to [11-eval](11-eval.md)
