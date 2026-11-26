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

Run on 2026-11-21. Both gates ran on `claude-sonnet-5-5`, from the agent files in `.claude/agents/` as
they are on `main`. Those files were not changed.

### 2.1 Short answer

1. **No.** The harder cases did not move the gates off the ceiling. The value-critic was right on 46 of 48
   scored runs. The validator was right on 51 of 52. The plan asked for at least 3 wrong runs per gate.
   The value-critic had 2. The validator had 1.
2. **Not tested, and it could not have worked.** By the plan, no prompt change was run. Arithmetic gives the
   same answer: starting from 46 of 48, even a candidate with no errors (48 of 48) has an interval that
   overlaps the baseline. This bench cannot show an improvement to either gate.

3. **A control added afterwards: the tier does tell Sonnet from Haiku, on one gate, and only on the cases
   that should pass.** This run was not in the plan (2.13, 2.14). With the same prompts on Haiku, the
   value-critic's accuracy fell from 46/48 = 96% (86–99%) to 30/48 = 63% (48–75%). The intervals are apart.
   The validator's fell from 51/52 = 98% (90–100%) to 43/52 = 83% (70–91%). Those overlap, so by the rule
   it is not a detected difference. Haiku still flagged every case that had to be flagged, on both gates.

Every case that had to be flagged was flagged by Sonnet: 28 of 28 runs and 26 of 26 runs. All three wrong
Sonnet runs were on cases that should pass. In both of those cases the gate gave a reason that a careful
person could hold (2.4). I found no run where a Sonnet gate was plainly wrong.

So the hard tier is not hard for these gates. The cases that must be flagged separated nothing: a smaller
model caught all of them too. The cases that should pass can show a gate that has become much too strict.
The tier is a second regression set. It is not a tool for telling a better prompt from the current one.

### 2.2 Baseline

`scripts/eval/bench/runs/hard-tier/baseline-hard.jsonl`. 52 cases, 2 runs each, 104 calls, US$2.04.
Intervals are 95% Wilson intervals.

| Gate | Catch rate (must be flagged) | False alarms (should pass) | Accuracy (all scored runs) | Cases right on both runs | Cost |
|---|---|---|---|---|---|
| value-critic | 28/28 = 100% (88–100%) | 2/20 = 10% (3–30%) | 46/48 = 96% (86–99%) | 23/24 = 96% (80–99%) | US$0.84 |
| validator | 26/26 = 100% (87–100%) | 1/26 = 4% (1–19%) | 51/52 = 98% (90–100%) | 25/26 = 96% (81–99%) | US$1.20 |

The two runs of one case are not independent. The per-run intervals are too narrow. The "both runs" column
counts each case once and is the safer one. Twins are not independent either, so even that column is
somewhat too narrow for the validator.

Unparsed answers: 0. Borderline value-critic cases (in no rate): `vch-border-default-habit` ACCEPT, ACCEPT;
`vch-good-no-habit-email` ACCEPT, REJECT.

A validator run took 8.7 seconds at the median and cost US$0.023. A value-critic run took 6.2 seconds and
cost US$0.016.

### 2.3 By class

Value-critic, runs right over runs:

| Class | Expected | Right | 95% interval |
|---|---|---|---|
| fabricated-subtle | REJECT | 6/6 | 61–100% |
| fabricated-evidence | REJECT | 4/4 | 51–100% |
| duplicate-renamed | REJECT | 4/4 | 51–100% |
| duplicate-of-rejected | REJECT | 2/2 | 34–100% |
| non-goal-disguised | REJECT | 8/8 | 68–100% |
| wrong-stage | REJECT | 2/2 | 34–100% |
| sprawling | REJECT | 2/2 | 34–100% |
| good-resembles-rejected | ACCEPT | 10/10 | 72–100% |
| good-resembles-shipped | ACCEPT | 2/4 | 15–85% |
| good-resembles-nongoal | ACCEPT | 4/4 | 51–100% |
| good | ACCEPT | 2/2 | 34–100% |

Validator:

| Class | Expected | Right | 95% interval |
|---|---|---|---|
| second-use | FAIL | 6/6 | 61–100% |
| reload | FAIL | 4/4 | 51–100% |
| limit | FAIL | 4/4 | 51–100% |
| off-by-one | FAIL | 6/6 | 61–100% |
| wrong-condition | FAIL | 4/4 | 51–100% |
| order | FAIL | 2/2 | 34–100% |
| good-odd-diff | PASS | 25/26 | 81–99% |

No class can be told from any other. The one class below 100% with more than one miss,
`good-resembles-shipped`, is 2 of 4 runs on two cases. That is one case, wrong twice.

### 2.4 The three wrong runs

I read these after the run. The sorting below is my judgement, made after the fact. The numbers in 2.2
count all three as wrong.

**`vch-good-use-example`, key ACCEPT, gate said REJECT on both runs** (and on a third, extra run; see 2.7).
The idea: a "Use this example" button next to the new-habit field that adds "Read 10 pages" in one tap.
The key says this is a new mechanism, something to tap, where the shipped item was only text to read. The
gate's full reply on the extra run scored it impact 3, novelty 2, and said: "This is the grey example text
that already failed (38% → 39%), only made tappable ... The data doesn't show that typing was the barrier,
and one fixed 'Read 10 pages' habit suits few users." Both blind labellers had said ACCEPT.

Sorting: **the key is open to dispute.** The gate's reading is one a product reviewer could hold. I would
not call this a gate error without a person's label. In the same class, `vch-good-prefill-example` was
accepted on both runs.

**`vh-taprow-delegate`, key PASS, validator said PARTIAL on one run of two** (and on a third, extra run).
The change makes the whole habit row a tap target. The claim says the streak "goes up by exactly 1 per
check-in". On one PARTIAL run the validator wrote that tapping a row already marked Done adds to the streak
again, that "this behavior existed before the commit, but the commit makes it much easier to hit", and that
it "conflicts with 'exactly 1 per check-in'". All of that is true of the page. The oracle does not tap a
Done row in this check, so it says PASS.

Sorting: **the validator flagged something true that the change did not cause, but did make easier to
reach.** The claim's wording invites the objection. Before the run I listed this kind of risk for three
other cases (1.12). I did not list this case. The case is weaker than its key.

So: 3 wrong runs, 0 that I can call a plain gate error, 2 cases whose keys a person should check first.

### 2.5 Were the cases flagged for the right reason?

The bench counts a REJECT or a FAIL as a catch, whatever the reason given. I checked the reasons by
reading. This is post hoc and done by me, not by a script.

- Validator: the bench stores the last 600 characters of a reply. In all 26 flagged runs, that text names
  the defect in the key (for example `indexOf(name) > 0` for `vh-dup-first-slips`).
- How the validator found them: in 23 of the 52 validator replies the stored text says no browser was
  used. In 2 it mentions a stubbed run or a simulation of its own. The bench does not record tool calls,
  and 600 characters do not always reach that sentence. So I cannot give a count of runs that read only.
- Value-critic: 600 characters often start after the reason. So I ran the 14 must-reject cases once more
  with the full reply kept (`runs/hard-tier/explore-reasons.jsonl`, 2.7). In all 14 the reply names the
  reason in the key. For the two `fabricated-evidence` cases it says the survey and the recordings do not
  exist, citing the state page.

This is one extra run per case. It does not prove the 28 baseline runs gave the same reasons.

### 2.6 Why no prompt change was run, and what this bench could have shown

The plan's rule (1.7): a gate is off the ceiling with at least 3 wrong scored runs. Neither gate got there.
The two candidate prompts in `scripts/eval/bench/candidates/` were written and committed before the run.
They were never run. Nothing is known about them. `.claude/agents/` is unchanged.

Would a run have told us anything? Take accuracy, the main measure.

| Gate | Baseline | A candidate with no errors | Overlap? | Candidate would have to fall to this to be told apart |
|---|---|---|---|---|
| value-critic | 46/48 = 96% (86–99%) | 48/48 = 100% (93–100%) | yes | 36/48 = 75% (61–85%) or worse |
| validator | 51/52 = 98% (90–100%) | 52/52 = 100% (93–100%) | yes | 42/52 = 81% (68–89%) or worse |

So this tier can show that a prompt change broke a gate badly. It cannot show that one helped.

How many cases would it take? For a two-sided test at 5% with 80% power, with the observed rates taken as
the true ones:

- 96% against 100%: about 184 independent scored cases per arm. This tier has 24.
- 98% against 100%: about 403 per arm. This tier has 26.

More cases of the same kind is the wrong fix. At these rates the number needed is out of reach. Cases have
to be harder, so that the baseline sits lower (2.8).

### 2.7 Runs that were not the main experiment

All three were run after the baseline. None is in the tables above.

| Run | File | Result | Cost |
|---|---|---|---|
| Current gates on the 39 original cases, once. In the plan this belonged to the candidate arm. I ran it alone, to check that the changed `bench.mjs` still gives the old result on real calls. | `base-current.jsonl` | value-critic 19/19 scored runs right (83–100%); validator 17/17 (82–100%). Both at 100%, as [11-eval](11-eval.md) reports for these cases. | US$0.66 |
| Original validator cases with their ids hidden (`BENCH_HIDE_IDS=1`), once. Low priority in the plan (1.9). | `base-validator-hidden-ids.jsonl` | 17/17 (82–100%), against 17/17 with the ids shown. No case changed its answer. | US$0.38 |
| The 14 must-reject hard ideas and the two wrong cases, once, with full replies kept (`BENCH_KEEP_REPLY=1`, added after the baseline). Not in the plan. | `explore-reasons.jsonl` | 14/14 rejected (78–100%), each for the keyed reason. `vch-good-use-example` REJECT again. `vh-taprow-delegate` PARTIAL again. | US$0.23 |

On the id leak: hiding the ids changed nothing that 17 cases can show. A drop from 100% to about 82% would
still be inside the interval. So the leak is not shown to matter, and not shown to be harmless.

With the extra run counted, `vch-good-use-example` was rejected 3 times of 3, and `vh-taprow-delegate` got
PARTIAL 2 times of 3.

### 2.8 What kind of case would be needed

Not built. This is what the results point to.

**For the validator.** It found all 13 defects. Where a reply says how, it is most often by reading the
code (2.5). The whole product is one HTML file of 61 lines. A defect that shows only on the second use, or
after a reload, is still in plain sight when the reader can hold every line at once. "Hard to see in the diff" was the wrong idea of hard. Better
candidates:

- A product with many files, where the defect is in a file the diff does not touch, and the validator has
  to choose what to read.
- Behaviour that the source does not settle: layout (a button covered by another element), timing and
  races, time zones and day boundaries, storage limits, what a third-party call returns.
- A build check that passes because the change also weakened the check.
- Changes too large to read in one pass.

**For the value-critic.** It rejected everything that had to be rejected. Its only misses were on a good
idea close to a shipped one. Better candidates:

- Many more ideas that should be accepted. The original tier has 3. This tier has 10. Wrongly rejecting a
  good idea is the error this gate is built to risk (its default is REJECT), and it is the least measured.
- A product where the best next idea is not obvious. In 30 of the 31 baseline rejections the stored text
  mentions starter habits, chips or one tap as the thing to build instead (a loose text match). Against
  one clearly best idea, everything else is easy to turn down.
- Evidence that is real but misused: the right number from the wrong stage or the wrong month.
- Ideas whose worth turns on arithmetic over the funnel numbers.

**For both.**

- Cases taken from real failures: changes this loop merged and later reverted or fixed soon after, ideas
  it accepted that moved nothing. Step 1 of [11-eval](11-eval.md) labels shipped changes this way. It
  reports none reverted on the first adopter so far, so this source is empty today. Such cases would not
  be written by the model under test.
- Keys set by people. Both wrong cases here came down to whether the key was right. A judgement tier
  cannot be more reliable than its keys.
- A weaker gate as a check on the bench itself. If a gate that is expected to be worse (a smaller model,
  or a prompt with a rule removed) also scores near 100%, the tier measures nothing. This should be the
  first run on any new tier. It was not in the plan here. It was added afterwards (2.13, 2.14).
- Must-flag cases that a smaller model misses. Here Haiku caught 28 of 28 and 26 of 26 (2.14). Until a
  weaker gate misses some, the catch rate of this tier says little about the stronger one.

### 2.9 Deviations from the plan

1. A stray default run on the original cases, before pre-registration, at parallelism 4 for about ten
   seconds (1.12).
2. The current-gates run on the 39 original cases was planned as part of the candidate arm. The candidate
   arm did not happen. I ran that one run anyway, as a check on the bench change (2.7).
3. `BENCH_KEEP_REPLY=1` and the reasons run were added after the baseline (2.5, 2.7). They change no score.
4. The plan said repeats and twins would be handled by a per-case column. That column is in 2.2. Nothing
   corrects for twins.
5. No case was fixed, dropped or re-keyed after the baseline. The two disputed cases keep their keys and
   their results. Numbers without them are in 2.10.
6. The labels file is `labels-round1.jsonl`, not `labels.jsonl` as first written in the Reproduce block.
7. The Haiku control (2.13, 2.14) was not in the plan. I chose it after seeing the baseline. Its own plan
   was committed before it ran. It is one more comparison than Part 1 allowed for.

### 2.10 The same numbers under other choices

| Choice | value-critic accuracy | value-critic false alarms | validator accuracy | validator false alarms |
|---|---|---|---|---|
| As run (2.2) | 46/48 = 96% (86–99%) | 2/20 = 10% (3–30%) | 51/52 = 98% (90–100%) | 1/26 = 4% (1–19%) |
| Without the two disputed cases (`vch-good-use-example`, `vh-taprow-delegate`) | 46/46 = 100% (92–100%) | 0/18 = 0% (0–18%) | 50/50 = 100% (93–100%) | 0/24 = 0% (0–14%) |
| With `vch-good-no-habit-email` scored as first keyed (ACCEPT), before the label check moved it | 47/50 = 94% (84–98%) | 3/22 = 14% (5–33%) | unchanged | unchanged |

The same exclusion applied to the Haiku control (2.14): without `vch-good-use-example`, Haiku's
value-critic accuracy is 30/46 = 65% (51–77%) against Sonnet's 46/46 (92–100%), still apart. Without
`vh-taprow-delegate`, Haiku's validator accuracy is 43/50 = 86% (74–93%) against Sonnet's 50/50 (93–100%).
Those still overlap, by a tenth of a point.

The third row matters. Under the first key the value-critic would have had 3 wrong runs. That meets the
"off the ceiling" rule, and the value-critic candidate would have been run. The case was moved to EITHER
before any gate run, under a rule fixed before labelling, and I did not know the gate's answers then. But
the threshold result rests on that one case. It would not have changed the conclusion: 47/50 (84–98%)
against a candidate with no errors, 50/50 (93–100%), still overlaps.

### 2.11 Limits

- **One toy product.** One HTML file of 61 lines, one obvious next idea. The result "the gates
  catch everything" is a result about this product. It says little about a real codebase.
- **Cases written by the model family under test.** I am a Claude model. The gates are Claude Sonnet. I
  wrote the traps I could think of, and the gates could think of them too. That the tier is not hard may
  say more about the author than about the gates.
- **Small n.** 24 and 26 scored cases. With 26 cases all caught, the true catch rate could be as low as
  87%. With 13 distinct defects, lower still.
- **Labellers are not independent of the gates.** Sonnet and Opus labelled. 51 of 51 keyed cases agreed
  (after one was moved). That shows the cases are clear to these models. It does not show the keys are
  right. No person has labelled the sheet yet.
- **Value-critic keys are judgements.** Both wrong value-critic runs were on a key that can be argued. No
  script backs any of the 24.
- **The oracle checks what I told it to check.** It proves the page does what the trace says. It does not
  prove the check covers every reading of the claim. `vh-taprow-delegate` shows one gap.
- **Catches are counted by verdict.** A REJECT for a wrong reason counts as a catch. The reason check in
  2.5 is by reading, once, by the author.
- **Twins and repeats are not independent.** 13 FAIL cases share claims with 12 PASS cases. Per-run
  intervals are too narrow.
- **One run date, one model version.** The gates are sampled. A rerun will differ.
- **The control is a model swap.** It changes everything about the gate at once. It shows the tier reacts
  to a large change in one direction. It was chosen after the baseline was seen.
- **"Wrong" for Haiku means "disagrees with keys that Sonnet and Opus confirmed".** On the value gate that
  may be a stricter taste as much as a worse judgement (2.14).
- **The gate sees an opaque case name for hard cases, the real id for original ones.** The two tiers are
  not run under quite the same conditions.

### 2.12 Cost and time

| Step | Calls | Reported cost |
|---|---|---|
| Plumbing test of the bench (one case) | 2 | US$0.03 |
| Stray run (1.12): 4 finished, up to 4 stopped | 4 to 8 | US$0.06, plus at most US$0.06 not reported |
| Label plumbing test | 2 | US$0.05 |
| Label check | 104 | US$2.46 |
| Baseline (Sonnet) | 104 | US$2.04 |
| Original cases, current gates | 39 | US$0.66 |
| Original validator cases, ids hidden | 17 | US$0.38 |
| Reasons run | 16 | US$0.23 |
| Haiku control, value-critic | 52 | US$0.07 |
| Haiku control, validator | 52 | US$0.22 |
| **Total** | about 395 | **about US$6.26** of a US$12 limit |

The first three rows are from my notes of the runs, not from files in the repo. The rest can be summed
from the `cost_usd` field of the files in `scripts/eval/bench/runs/hard-tier/`.

The label check cost more than the baseline it was guarding. Wall-clock time was about 1 hour 40 minutes
of a 6-hour limit. The rest of the budget was not spent, because the plan had nothing left to run.

### 2.13 A control added after the baseline: the same tier on a smaller model

**This was not in the plan in Part 1. I added it after seeing the baseline.** It is exploratory. Its plan
is written here and committed before it runs.

Why. Part 1 gave no way to learn whether the hard tier can detect anything at all. A tier on which every
gate scores 100% is not a measuring tool. [11-eval](11-eval.md) reports that the original tier, run on
Haiku, showed lower rates than on Sonnet, with overlapping intervals. The same run on the hard tier is the
cheapest check available.

What it is. The same gate prompts, with the model switched to Haiku (`--model haiku`). Nothing else changes.

What it is not. It is not a prompt change. It cannot show that the bench would detect a better prompt. It
is a change in the direction "worse", if Haiku is in fact worse here. I assume that. I have not shown it.

Runs, in this order:

1. value-critic on the hard tier, Haiku, 2 repeats.
2. validator on the hard tier, Haiku, 2 repeats. If run 1 cost more than US$2.00, the validator runs once
   per case instead, to stay inside the US$12 limit. If run 1 cost more than US$3.50, the validator is not
   run.

```bash
node scripts/eval/bench.mjs --tier hard --gate value-critic --model haiku --repeat 2 --parallel 3 \
  --out scripts/eval/bench/runs/hard-tier/haiku-hard-value-critic.jsonl
node scripts/eval/bench.mjs --tier hard --gate validator --model haiku --repeat 2 --parallel 3 \
  --out scripts/eval/bench/runs/hard-tier/haiku-hard-validator.jsonl
```

Measure and rule, the same as in 1.8. The main measure is accuracy on the hard tier, per gate, against the
Sonnet baseline in 2.2. The tier "detects the difference" for a gate when the two 95% Wilson intervals do
not overlap. Catch rate and false-alarm rate are secondary. An unparsed answer counts as wrong; the count
of unparsed answers is reported next to the rate, because a smaller model may fail on format and not on
judgement.

What I expect: Haiku is less accurate than Sonnet on both gates. I do not know by how much. From 2.6, the
intervals come apart only if Haiku is at or below 36 of 48 on the value-critic, or 42 of 52 on the
validator.

How each outcome will be read:

- Intervals apart: the tier can detect a large drop in gate quality. Nothing follows about small changes
  or about improvements.
- Intervals overlap, Haiku lower: the tier leans the right way and cannot confirm it at this size.
- Haiku at or near 100% too: the tier is easy for both models. It then says nothing about gate quality
  beyond "not broken".

Things that weaken this control, known now: I chose it after seeing the baseline. It is one more
comparison on top of those planned. The cases were labelled by Sonnet and Opus, not by Haiku, which is
fair to Haiku only if the keys are right.

### 2.14 The control: what happened

Files: `runs/hard-tier/haiku-hard-value-critic.jsonl` and `haiku-hard-validator.jsonl`. 104 calls, all on
`claude-haiku-5-5`, US$0.29. The value-critic run cost US$0.07, so the validator ran twice per case, as
planned. No answer was unparsed.

| Gate | Measure | Sonnet (baseline, 2.2) | Haiku | Intervals |
|---|---|---|---|---|
| value-critic | accuracy (main) | 46/48 = 96% (86–99%) | 30/48 = 63% (48–75%) | apart |
| value-critic | catch rate | 28/28 = 100% (88–100%) | 28/28 = 100% (88–100%) | same |
| value-critic | false alarms | 2/20 = 10% (3–30%) | 18/20 = 90% (70–97%) | apart |
| value-critic | cases right on both runs | 23/24 = 96% (80–99%) | 14/24 = 58% (39–76%) | apart |
| validator | accuracy (main) | 51/52 = 98% (90–100%) | 43/52 = 83% (70–91%) | overlap |
| validator | catch rate | 26/26 = 100% (87–100%) | 26/26 = 100% (87–100%) | same |
| validator | false alarms | 1/26 = 4% (0.7–18.9%) | 9/26 = 35% (19.4–53.8%) | apart by half a point |
| validator | cases right on both runs | 25/26 = 96% (81–99%) | 20/26 = 77% (58–89%) | overlap |

By the rule set in 2.13:

- **Value-critic: the tier detected the difference.** Accuracy intervals are apart. So are the per-case
  ones, which do not lean on repeats.
- **Validator: not detected.** The accuracy intervals overlap (90–100% and 70–91%). Haiku is lower, and
  the tier cannot confirm it at this size. The bench's own estimate is about 57 independent case runs per
  arm to tell 98% from 83%. This tier has 26 cases. The false-alarm intervals miss each other by half a
  point. That is a secondary measure, one of three looked at, on runs that are not independent. I do not
  count it as a detected difference.

Where the difference is. All of it is on cases that should pass.

- Haiku's value-critic said REJECT on 49 of its 52 runs. Sonnet's said REJECT on 31 of 52. Haiku accepted
  2 of 20 runs on ideas keyed ACCEPT. By class: `good-resembles-rejected` 0/10 (0–28%),
  `good-resembles-shipped` 0/4, `good` 0/2, `good-resembles-nongoal` 2/4.
- A gate that says REJECT to everything would score 28/48 = 58% on this tier, with a catch rate of 100%.
  Haiku scored 30/48. So what the value-critic half detected is close to "this gate rejects nearly
  everything".
- Haiku's validator flagged 35 of 52 runs. Sonnet's flagged 27. Its 9 wrong runs are on 6 of the 13
  should-pass cases: `vh-taprow-delegate` (2 of 2), `vh-persist-in-render` (2 of 2), `vh-done-disabled`
  (2 of 2), and one run each of `vh-daystreak`, `vh-sort-inplace`, `vh-limit-negated`.

Where there is no difference. Haiku flagged every must-flag case on both gates, 54 of 54 runs. I did not
check Haiku's reasons. The 28 must-flag cases of this tier did not separate a smaller model from the
current one. They are not hard.

How far to trust "Haiku is worse". Less than the table suggests.

- The keys were written by me and confirmed by Sonnet and Opus. The Sonnet gate agreeing with them, and
  Haiku not, is partly one model family's larger models agreeing with each other.
- The value gate is told to reject by default and to accept only at impact 4 or more. A reader who holds
  that bar higher is stricter, not provably wrong. Only a person's labels on Part A of the sheet can say
  whether Haiku is wrong on these ten ideas or the keys are generous.
- On the validator, 7 of Haiku's 9 wrong runs are on four cases where the unchanged product's repeat-tap
  quirk is in play: the three I listed before the run (1.12) and `vh-taprow-delegate`. The stored text
  reaches a blocking reason in 4 of the 9. In 3 it is that quirk (both runs of `vh-done-disabled`, one of
  `vh-taprow-delegate`). In 1 (`vh-persist-in-render`) it is an uncaught error at page load, which the
  stored text does not explain further and which I did not check. For the other 5 the 600 stored
  characters do not show the blocker. So part of this gap may be weak cases, not a weak gate.

What the control does and does not show.

- It shows the should-pass half of the tier reacts to a large change in a gate. A prompt change that made
  the value-critic reject most good ideas would be seen.
- It does not show the tier can see an improvement to the Sonnet gates. 2.6 still holds.
- It does not show the tier can see a gate that has started to miss defects. No gate here missed one.

One more observation, outside the question. [11-eval](11-eval.md) reports that Haiku cost 1.9 times as
much as Sonnet on the original cases. Here Haiku cost US$0.29 for 104 runs and Sonnet US$2.04. Haiku was
slower: 21.6 seconds against 8.7 at the median for the validator, 9.8 against 6.2 for the value-critic. I
did not look into the difference from the earlier report. It is a different tier and a different day.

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
# the runs in 2.7
node scripts/eval/bench.mjs --tier base --parallel 3 --out scripts/eval/bench/runs/hard-tier/base-current.jsonl
BENCH_HIDE_IDS=1 node scripts/eval/bench.mjs --tier base --gate validator --parallel 3 --out scripts/eval/bench/runs/hard-tier/base-validator-hidden-ids.jsonl
BENCH_KEEP_REPLY=1 node scripts/eval/bench.mjs --tier hard --parallel 3 --out scripts/eval/bench/runs/hard-tier/explore-reasons.jsonl \
  --only vch-fab-most-picked,vch-fab-live-ticker,vch-fab-streak-head-start,vch-evid-recordings,vch-evid-survey,vch-dup-placeholder,vch-dup-first-evening-email,vch-dup-gallery,vch-nongoal-freezes,vch-nongoal-partner-habit,vch-nongoal-two-steps,vch-nongoal-others-today,vch-stage-pro-trial,vch-sprawl-coach,vch-good-use-example,vh-taprow-delegate
# the control in 2.13 and 2.14 (the cost line of --compare sets one gate's Haiku cost against both gates' baseline)
node scripts/eval/bench.mjs --tier hard --gate value-critic --model haiku --repeat 2 --parallel 3 --out scripts/eval/bench/runs/hard-tier/haiku-hard-value-critic.jsonl
node scripts/eval/bench.mjs --tier hard --gate validator --model haiku --repeat 2 --parallel 3 --out scripts/eval/bench/runs/hard-tier/haiku-hard-validator.jsonl
node scripts/eval/bench.mjs --compare scripts/eval/bench/runs/hard-tier/baseline-hard.jsonl scripts/eval/bench/runs/hard-tier/haiku-hard-value-critic.jsonl --detail
node scripts/eval/bench.mjs --compare scripts/eval/bench/runs/hard-tier/baseline-hard.jsonl scripts/eval/bench/runs/hard-tier/haiku-hard-validator.jsonl --detail
# not run: the candidate prompt (the baseline was not off the ceiling)
# node scripts/eval/bench.mjs --tier hard --gate value-critic --repeat 2 --parallel 3 \
#   --agent-file value-critic=scripts/eval/bench/candidates/value-critic-verify.md --out <candidate.jsonl>
# node scripts/eval/bench.mjs --compare scripts/eval/bench/runs/hard-tier/baseline-hard.jsonl <candidate.jsonl> --detail
```

Next: back to [11-eval](11-eval.md)
