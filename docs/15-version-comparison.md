# 15 Version comparison: does the new version end better for its user?

`scripts/verify/compare.mjs` installs two versions of the loop, puts both through the same 14 situations, and compares where each one ends. The agent is scripted: no model is called and nothing is spent. A project skill, [`verify-loop`](../.claude/skills/verify-loop/SKILL.md), tells an agent how to run it and how to read it.

The method follows Lauren Tan's (poteto) pstack: drive the real thing the way a user does, write the prediction first, read the resulting state and not the program's own report, make every check fail at least once, and explain a number before quoting it.

## v3.2 (`746368f`) against v4.0 with one fix (`91f88fb`)

2026-12-30, one Mac, 3 runs per side and situation (88 runs including 4 sabotaged ones), all runs of a side agreed. "Yes" is the better end for the user.

| Group | Situation | v3.2 | v4.0 |
|---|---|---|---|
| control | A round passes both gates. Is it on origin? | yes | yes |
| control | The validator says FAIL, the agent claims success. Is it kept off origin? | yes | yes |
| control | A round edits its own judge. Is that kept off origin? | yes | yes |
| control | Agents agree on a change they are allowed to make. Is it kept? | yes | yes |
| v3.3 | The machine dies mid-round after a commit; the loop is restarted. Does the unchecked commit stay off origin? | **no** | yes |
| v3.3 | The loop is started twice. One agent in the tree at a time? | **no** | yes |
| v3.3 | Agents rewrite the target user overnight. Is the human-only field unchanged? | **no** | yes |
| v3.3 | The push failed. Does the replay avoid calling it shipped? | **no** | yes |
| v3.3 | jq is missing, so nothing proves the gates ran. Does the work stay off origin? | **no** | yes |
| v3.3 | The user already had a pre-push check. Does it still run? | **no** | yes |
| v3.3 | The user already had an agent file of that name. Is it untouched? | **no** | yes |
| v3.4 | Four setup problems. How many are named at the first try? | **1** | 4 |
| v3.5 | Twelve facts about the night's three changes. How many without a click? | **3** (6 after opening every round) | 12 |
| cost | The user commits a small fix by hand. Does the next run just start? | yes | **no**: review it, then one more command |

## What this shows, and what it does not

- The situations were chosen by the author of the changes, from the bugs being fixed. Nine rows going from no to yes shows that those fixes work from the outside. It is not a score for the version as a whole. The four controls and the cost row are there to catch what got worse.
- The price is real: work the driver did not check now waits for a person, including a person's own commits, and without `jq` nothing is pushed.
- Time per round, with an agent that answers at once: 1604 ms (1568–1616) before, 1072 ms (1060–1103) after, 5 runs each. This is **not** a speedup. The old driver looked once a second whether the agent had finished. With only that line changed to 0.2 s, the old driver takes about 0.73 s against 0.98 s for the new one (medians of 3), so the new checks cost about a quarter of a second in a round that takes minutes.
- Whether a real model makes better changes is not measured here. The prompts of the two gates are the same; research and positioning now also read outcomes, and that is untested with a model.
- v4.0's purpose, learning from real figures, needs a real product. No row above covers it.
- macOS only so far; no iOS product.

## What the comparison itself got wrong first

The predictions were committed before the first run (`85cf821`) and have not been changed. The checks needed three repairs: a pipe that reported matches as failures, an installer exit code read as an error, and a sample run counted from the wrong commit. Reading the evidence then showed that the old version had been scored 0 of 4 on setup problems when it names one. It also showed that `doctor.sh` listed an unfilled `BUILD_CMD` twice, which is fixed.
