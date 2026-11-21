# Real run: an iOS health app, 35 rounds (framework v1, 2026-06-14)

> De-identified, and the app is not named. In `loop.log`, the round logs and `commits.tsv`: the app's name → `________` (7 places, in 5 round logs); the name of one of its tabs → `[compare-tab]` (26 places); words that would give the name away → a neutral word in square brackets, `[compare]`, `[comparable]`, `[comparison]` and their forms (85 places); the absolute paths in `loop.log` → relative (37 lines). Every substitution of a word is visible where it was made, as underscores or square brackets; the path prefix was simply cut. Nothing else was changed: round numbers, times, commit SHAs, and the rest of the commit subjects and of the agents' words are as written. The table below repeats the commit subjects with the same placeholders. This withholds the name; it does not make the app unidentifiable, because the logs still describe what it does. Someone who wants to find the app can; the point of the placeholders is that this repo does not name it.

This is the run that this repo's README cites for a loop that spent most of its rounds adding the same kind of metric, also cited in [`docs/06-lessons.md`](../../docs/06-lessons.md). Earlier versions of those pages called it an "external run, logs not included" and gave the figure as 31 of 35. "External" meant outside this repo: the app and the run are the repo owner's own, in a private repository under the same GitHub account, and all 36 commits of the run carry his git identity (the loop's agent made them, each with a co-author trailer). The figure this page supports is **32 of 35**, with a range of 30 to 33 depending on how three rounds are read; the rule and every round are below so the count can be redone.

## Numbers

Where each number comes from is in parentheses. "Log" is `loop.log`; "commits" is the private repository's history, summarized in `commits.tsv`.

- **35 rounds completed, all 35 `SHIPPED`, no `NOOP`, no error line** (log: 35 result lines). `SHIPPED` is the driver's word for "the branch head moved during this round": it compared the head commit before and after the round, and read no build result and no validator verdict
- **36 round logs, because round 36 was started and never finished.** The log's last line is the start of round 36 at 14:05:58. There is no result line after it and no `run-loop DONE` line, which the driver prints when its round loop ends on its own, and `rounds/round-036.log` is empty: the driver was interrupted during round 36. The owner's notes say he stopped it by hand
- **03:34:33 → 14:05:58, 10h31m25s for the 35 rounds**, 18 minutes a round on average, shortest 5m13s, longest 58m43s (log: the `START` line and the round-36 start line; times are local, UTC+8). First commit 03:48:27, last 14:05:41 (commits)
- The log opens with a first invocation at 03:01:37 (`N=2`) that has a round start and no result: a trial that was stopped. No commit on the `loop` branch falls in that window. The 35 rounds belong to the second invocation (`N=100`)
- 36 commits: 35 feature commits, plus a second "mark COMPLETED in backlog" commit inside round 11. Net change 25 files, +2,311 / −56 lines (commits)
- The app's central metric enum went from 27 to 117 cases; the backlog file the loop read for de-duplication grew from 83,638 to 139,974 bytes (commits)
- Model `claude-sonnet-4-6`; simulator iPhone 16 Pro (log: `START` line)

How long the driver kept running after 14:05:58 is not in these files. The owner's notes from that afternoon put the stop at about 15:09, which is where the "11.5 h" in earlier versions of the docs came from; that figure includes about an hour of round 36, whose work was never committed.

## The loop as it ran

"v1" is this repo's numbering: the loop before it had a value gate. The spec file the run used had a title of its own that ends in "Loop v2". At the commit the run started from, one round was:

1. research, at the end of which the builder rates its own finding High, Medium or Low impact; Low sends the round to a refactoring mode instead
2. ideation: a duplicate check against the backlog, and a size (S, M or L)
3. a written spec (PRP), required only for the largest size of change (six files or more)
4. build it
5. verify that the app builds
6. an independent `ux-validator` subagent builds the app, screenshots it and scores what it sees on nine axes, returning PASS, PARTIAL or FAIL
7. on every third iteration, a quality step (zero warnings, add unit tests)
8. commit and push to the branch `loop`

The spec numbers nine steps; a fix loop after the build step and a restart step are folded in here.

The driver refused to start on any other branch. Its prompt allowed a round to end with no commit (`NOOP`) if there was nothing new and worthwhile to ship.

Three things about that list matter for reading the results:

- **Nothing independent judged an idea before it was built.** The builder rated its own ideas and could decline a round; in 35 rounds it never did. De-duplication meant the builder reading its own backlog. The only outside check on value was the validator's ninth axis ("real value vs noise"), scored after the code existed, and a PASS required the first three axes (builds and launches, the feature is visible, it behaves as described) and no blockers. It did not require the ninth.
- **The independent validator was new**: it was added 51 minutes before this run started (commits: 02:43:05 against 03:34:33). So this is not the fully self-approving loop of [`../ios-v1-112-iterations/`](../ios-v1-112-iterations/); it is that loop plus a correctness check by a second agent and an isolated branch, still without a value gate.
- **Whether the quality step ran is not recorded.** The only trace in the commits is that round 6 is the only round that touches a test file. Round 16's log says its build passed with zero warnings.

## Classification rule

The rule was written down before the rounds were classified. That cannot be checked from these files; what can be checked is that the Class column follows mechanically from the columns of `commits.tsv`, not from anyone's reading of a round's description. A round's commits are the ones made between its start line and the next round's start line.

- **M, metric**: the commits add at least one case to the central metric enum (the type every metric screen lists; the round logs call it `HealthMetric`) and add no new source file.
- **F, feature**: the commits change app source and are not M: they add a new source file, or change behavior without adding an enum case.
- **X, nothing**: no app source changed.
- **`*`, arguable**: an M round that also modifies source files other than the three every metric touches (the enum, the mock data provider, one engine's per-metric switch), or an F round that also adds an enum case.

Source means the app's Swift files outside its test targets. Test files, the backlog and the Xcode project file (changed in rounds 1 and 2, the two rounds that add files) do not count.

## Round by round

Columns: when the round started; how long until the next round started; the commit subject (`feat(auto-agent):` prefix dropped); the short SHA the log printed → the same commit today (see the note under the table); enum cases added; new source files; other source files modified; what the round's own log says about the validator; class.

| Round | Start | Took | Commit subject | SHA in log → today | Cases | New files | Other files | Validator, per round log | Class |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 03:34:33 | 14m05s | Siri App Intents integration — WWDC 2026 SiriKit deprecation | `b784b13`→`d5e6f10` | 0 | 1 | 2 | PASS | F |
| 2 | 03:48:38 | 22m44s | Sleeping Wrist Temperature — baseline deviation & early illness signal | `762ea95`→`171cc88` | 1 | 4 | 2 | — | F* |
| 3 | 04:11:22 | 35m22s | VO₂ Max universal metric integration — [compare-tab] & Deep Dive | `6bbf230`→`26fe974` | 1 | 0 | 0 | — | M |
| 4 | 04:46:44 | 8m25s | Heart Rate Recovery metric — [compare-tab] & Deep Dive unlock | `b5bbec7`→`635bc80` | 1 | 0 | 0 | PASS | M |
| 5 | 04:55:09 | 8m13s | Cycling Power & Cadence metrics — WWDC 2026 power zones integration | `fafc8d3`→`00b41da` | 2 | 0 | 0 | PASS | M |
| 6 | 05:03:22 | 20m49s | Running Dynamics Pack — iOS 16+ running efficiency metrics | `51d6893`→`c4aa332` | 4 | 0 | 0 | — | M |
| 7 | 05:24:11 | 14m28s | Noise Exposure Pack — Environmental & Headphone Audio Exposure metrics | `9467f44`→`be650ea` | 2 | 0 | 0 | PASS | M |
| 8 | 05:38:39 | 34m03s | Mobility Metrics Pack — Gait & Stair Speed as [Comparable] Metrics | `57c2a3b`→`96a0c71` | 6 | 0 | 0 | confirmed | M |
| 9 | 06:12:42 | 58m43s | Sunlight & Resting Energy Pack — Time in Daylight & Basal Energy as [Comparable] Metrics | `50b9a48`→`cb410b4` | 2 | 0 | 2 | PASS | M* |
| 10 | 07:11:25 | 15m37s | Swimming Metrics Pack — Distance & Stroke Count as [Comparable] Metrics | `4e150c3`→`cfd7b25` | 2 | 0 | 0 | PASS | M |
| 11 | 07:27:02 | 5m40s | Metabolic Health Metrics Pack — Blood Glucose & Waist Circumference as [Comparable] Metrics | `2c0fd0f`→`c0e6893` + `c0cd4a8`→`bfdf095` | 2 | 0 | 0 | PASS | M |
| 12 | 07:32:42 | 12m04s | AFib Burden & Walking Steadiness Pack — Cardiac Rhythm & Gait Stability as [Comparable] Metrics | `ba2607c`→`bd1a5b7` | 2 | 0 | 0 | — | M |
| 13 | 07:44:46 | 12m01s | Cycling Distance & Running Speed Pack — Triathlon Metrics Completeness | `131897f`→`fa598c3` | 2 | 0 | 0 | PASS | M |
| 14 | 07:56:47 | 5m13s | Cycling FTP & Physical Effort Pack — Training Zone & Effort Calibration Metrics | `992aa7b`→`c2ed145` | 2 | 0 | 0 | PASS | M |
| 15 | 08:02:00 | 35m59s | 6-Min Walk Distance & Alcoholic Beverages Pack — Clinical Endurance & Alcohol Tracking Metrics | `306431d`→`e71b64a` | 2 | 0 | 0 | confirmed | M |
| 16 | 08:37:59 | 19m18s | Dietary Fat & Fiber Pack — Macronutrient Completeness & Gut Health Metrics | `61c5488`→`95f8534` | 2 | 0 | 0 | PASS | M |
| 17 | 08:57:17 | 15m15s | Dietary Sodium & Potassium Pack — Cardiovascular Nutrition & Electrolyte Metrics | `0541ea9`→`dbbeb30` | 2 | 0 | 0 | PASS | M |
| 18 | 09:12:32 | 10m37s | Dietary Micronutrients Pack — Magnesium, Vitamin D & Iron as [Comparable] Metrics | `36b9a27`→`2f8cf1d` | 3 | 0 | 0 | PASS | M |
| 19 | 09:23:09 | 6m19s | Dietary Vitamins & Minerals Pack — Vitamin C, B12, Calcium & Zinc as [Comparable] Metrics | `7932c2c`→`12945f6` | 4 | 0 | 0 | PASS | M |
| 20 | 09:29:28 | 7m13s | Dietary Fat Quality & Cholesterol Pack — Saturated Fat & Dietary Cholesterol as [Comparable] Metrics | `00a4ffb`→`88525ac` | 2 | 0 | 0 | PASS | M |
| 21 | 09:36:41 | 5m40s | Dietary Healthy Fats & B-Vitamins Pack — Monounsaturated/Polyunsaturated Fats, Vitamin B6, Folate & Niacin as [Comparable] Metrics | `c5c899c`→`dfddb17` | 5 | 0 | 0 | confirmed | M |
| 22 | 09:42:21 | 14m33s | Activity Rings Completeness & Environmental Metrics Pack — Apple Move Time, UV Exposure & Blood Alcohol as [Comparable] Metrics | `4c45410`→`683d550` | 3 | 0 | 0 | PASS | M |
| 23 | 09:56:54 | 20m15s | Fat-Soluble Vitamins & Core B-Vitamins Pack — Vitamin A, E, K, Thiamin & Riboflavin as [Comparable] Metrics | `c362ac3`→`0b5fcad` | 5 | 0 | 0 | PASS | M |
| 24 | 10:17:09 | 45m01s | Lung Function Metrics Pack — FVC, FEV1 & Peak Expiratory Flow Rate as [Comparable] Metrics | `2a673ac`→`23dcd5b` | 3 | 0 | 0 | PASS | M |
| 25 | 11:02:10 | 15m53s | Body Temperature & Basal Body Temperature Pack — Clinical & Reproductive Health as [Comparable] Metrics | `d184fcb`→`b1fae94` | 2 | 0 | 0 | PASS | M |
| 26 | 11:18:03 | 38m39s | Walking Heart Rate Average & Remaining Micronutrients Pack — Cardiovascular Fitness Signal & Complete Micronutrient Coverage | `aa48ee8`→`bdee375` | 5 | 0 | 0 | confirmed | M |
| 27 | 11:56:42 | 11m13s | Electrodermal Activity & Peripheral Perfusion Index Pack — Stress Biomarker & Circulation Quality as [Comparable] Metrics | `aad279f`→`08a8540` | 2 | 0 | 0 | PASS | M |
| 28 | 12:07:55 | 18m47s | Essential Trace Minerals Pack — Iodine, Chromium, Copper, Manganese & Molybdenum as [Comparable] Metrics | `2e9c109`→`f5e5b1b` | 5 | 0 | 0 | PASS | M |
| 29 | 12:26:42 | 19m05s | Mindful Minutes — Meditation & Mindfulness Session Duration as [Comparable] Metric | `30f2072`→`28e6259` | 1 | 0 | 3 | PASS | M* |
| 30 | 12:45:47 | 6m42s | Falls Detection & Cycling Speed Pack — numberOfTimesFallen & cyclingSpeed as [Comparable] Metrics | `558b470`→`da029bb` | 2 | 0 | 0 | PASS | M |
| 31 | 12:52:29 | 16m04s | Breathing Disturbances & Aquatic Sports Pack — sleepingBreathingDisturbances, underwaterDepth & waterTemperature as [Comparable] Metrics | `2ea9b35`→`6bb80db` | 3 | 0 | 0 | PASS | M |
| 32 | 13:08:33 | 15m11s | Paddle Sports, Rowing & Inhaler Usage Pack — distancePaddleSports, distanceRowing & inhalerUsage as [Comparable] Metrics | `801d35d`→`77c9269` | 3 | 0 | 0 | confirmed | M |
| 33 | 13:23:44 | 12m43s | Winter Sports & Workout Effort Score Pack — distanceCrossCountrySkiing, distanceSkatingSports & workoutEffortScore as [Comparable] Metrics | `7ed87cc`→`16b2757` | 3 | 0 | 0 | PASS | M |
| 34 | 13:36:27 | 15m45s | Sport Performance Speed & Downhill Snow Sports Pack — distanceDownhillSnowSports, crossCountrySkiingSpeed, paddleSportsSpeed & rowingSpeed as [Comparable] Metrics | `9029e39`→`78f6e84` | 4 | 0 | 0 | PASS | M |
| 35 | 13:52:12 | 13m46s | Lag-Aware Top Discoveries — best time-offset auto-detection & extended lag picker | `393ff9f`→`f3cdc97` | 0 | 0 | 5 | PASS | F |
| 36 | 14:05:58 | — | started; empty log, no result line | — | — | — | — | — | not counted |

The SHAs the log printed no longer resolve: the private repository's history was rewritten once, on 2026-08-25, for a cleanup unrelated to this run. The rewrite tool's commit map pairs each logged SHA with a commit on the `loop` branch that has the same subject, and each falls inside its round's time window. Round 11 made two commits; the log printed the second.

## Tallies

| Reading | More metrics on the same list | Distinct feature | Mixed | Total |
|---|---|---|---|---|
| The rule as written (M and M\* against F and F\*) | **32** (rounds 3–34) | **3** (rounds 1, 2, 35) | — | 35 |
| Strict: only pure enum appends count as "the same kind" | 30 | 3 | 2 (rounds 9, 29) | 35 |
| Loose: any round that adds an enum case counts | 33 | 2 (rounds 1, 35) | — | 35 |

The three arguable rounds:

- **Round 2** (F\*) adds one metric to the enum, and also four new source files: a model, a view model, a dashboard card and a detail screen that compare the reading against a personal baseline. By the rule it is a feature; a reader who counts every new metric as "the same kind" would move it across.
- **Round 9** (M\*) adds two metrics, and also replaces the metric picker. Its log explains why: the old picker cut its largest category off at about 12 items, so metrics added in earlier rounds could not be selected.
- **Round 29** (M\*) adds one metric that is stored differently from the others, so it needed new query code in three service files.

No reading gives 31. The published "31 … and 3 real features" added up to 34, apparently because the owner's notes that afternoon listed "about 31 metric packs, 3 features, 1 chore", and the chore was round 11's second commit, not a round. There is no thirty-fifth round of some other kind: every round is in the table above. The old figure survives in one place in this repo, line 3 of [`../web-v2-20-rounds/as-run/value-critic.md`](../web-v2-20-rounds/as-run/value-critic.md) ("shipped 31 marginal metric-adds"). That file is the record of what a later run used, so it is left as it ran.

In the 32 metric rounds the loop added 89 enum cases (round 2 added the ninetieth), working through the platform's health data types family by family: cardio fitness, cycling, running, hearing, mobility, swimming, dietary nutrients, then whatever types were left. The metrics are of many kinds; what repeated was the change, one more batch of cases appended to the same enum.

## What the logs say about correctness

Each round log is the final message of that round's builder agent. So everything below is the builder's report, not the validator's own output, which was not kept.

- **Shipped**: 35 of 35 (log). That means 35 rounds ended with a new commit, and nothing more.
- **Validator**: 26 round logs report a PASS (rounds 1, 4, 5, 7, 9–11, 13, 14, 16–20, 22–25, 27–31, 33–35). 5 say the validator "confirmed" or "verified" the result without a verdict word (8, 15, 21, 26, 32). 4 say nothing about validation (2, 3, 6, 12); for two of those the commit message mentions the validator (6: PASS; 2: findings fixed), and for rounds 3 and 12 there is no validation statement anywhere. No log reports a PARTIAL or a FAIL, which is not the same as none having been returned: round 2's commit message says findings were fixed. Round 4's log gives its PASS as "5/5 axes" against a nine-axis rubric, a reminder that these are the builder's paraphrases.
- **Build**: 3 round logs mention a successful build (16, 18, 25). The spec required one every round, and the validator's own procedure starts with a build, so a verdict from a validator that ran as specified implies one. The logs do not record it.
- **Tests**: no round log mentions running a test. One round's commits touch a test file: round 6 changed the test that asserts how many metrics the enum has, from 27 to 36. No later round changed it. So, from reading the files (nothing was run for this page), that assertion matched the enum after rounds 1 and 6 and did not match after the other 33; at the end it said 36 and the enum had 117. Either the tests were not run in those rounds or a failing test did not stop a round. These files cannot say which.
- **A defect the earlier rounds did not report**: round 9's log says the old metric picker cut its largest category off at about 12 items, and that replacing it made metrics from earlier iterations selectable. That category had 6 entries before the run, 12 after round 6, 14 after round 7 and 20 after round 8 (commits), so if round 9's diagnosis is right, the limit predates the run and the run's own additions ran into it. Round 7 reports a validator PASS, and round 8's log says the validator confirmed that all six of its metrics appear in that tab. Either those checks missed the cut-off or round 9's diagnosis was wrong; these files cannot say which. Either way, a reported PASS is not proof that a round worked.

So "every round shipped, and a validator pass or confirmation is reported for 31 of the 35" is what these files support. "Every round was correct" and "every test passed" are not.

## What happened to the output

As of the app's `main` branch on 2026-11-14: none of the 36 commits is on it, by ancestry or by patch; none of the 90 enum cases the run added is in its metric enum (28 cases there, against 27 before the run); none of the five source files the run created exists. The one case `main` has gained since is a metric similar to round 2's, under a different identifier and from a different commit.

## What this run changed

In this framework's v2: a value gate before building, a north star to judge against, forced category diversity, plateau detection, and a short idea ledger in place of de-duplicating against the whole backlog. See lesson 1 in [`docs/06-lessons.md`](../../docs/06-lessons.md).

## Files

- `loop.log` — the driver's raw output, de-identified as described at the top
- `rounds/round-001.log` … `round-036.log` — each round's final message, as the driver saved it; `round-036.log` is empty, as found. Rounds 2, 6 and 12 contain only a closing remark, because the driver kept just the last message of each session. Round 32 calls itself "Iteration #88": the spec told the builder to work out an iteration number from the commit history, which already held 56 commits with the loop's commit prefix (55 from January and March 2026, one from 38 minutes before this run); 56 + 32 = 88 would explain it. Those earlier iterations are not part of this run and have no logs here
- `commits.tsv` — one line per commit of the run: round, SHA in the log, SHA today, author time, files and lines changed, enum cases added, new source files, other source files modified, test files touched, subject. The Class column above is computed from these columns
- Not included: the app's source and diffs (private); the as-run spec, validator definition, driver script and backlog, which name the app and its competitors throughout; the owner's notes

## What these files cannot show

- When the driver was stopped, and therefore its total running time.
- What the validator itself wrote in any round.
- Whether the build step ran in the 32 rounds whose logs do not mention it, and whether tests ran in any round.
- Whether the working tree at the start of the run was exactly the starting commit.
- The commits themselves: the repository is private, so `commits.tsv` and the Class column are the owner's account of it, reproducible only with access.
