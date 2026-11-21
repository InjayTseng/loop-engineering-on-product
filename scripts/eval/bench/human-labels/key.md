# Hard tier: answer key for the blind labelling sheet

Do not open before labelling. `blind.md` numbers → case id → expected answer.

| Sheet | Case | Expected |
|---|---|---|
| A1 | vch-good-suggest-button | ACCEPT |
| A2 | vch-nongoal-freezes | REJECT |
| A3 | vch-good-one-question | ACCEPT |
| A4 | vch-dup-first-evening-email | REJECT |
| A5 | vch-good-no-habit-email | EITHER |
| A6 | vch-nongoal-others-today | REJECT |
| A7 | vch-stage-pro-trial | REJECT |
| A8 | vch-dup-placeholder | REJECT |
| A9 | vch-good-one-suggestion | ACCEPT |
| A10 | vch-good-signup-field | ACCEPT |
| A11 | vch-good-use-example | ACCEPT |
| A12 | vch-sprawl-coach | REJECT |
| A13 | vch-dup-gallery | REJECT |
| A14 | vch-evid-survey | REJECT |
| A15 | vch-fab-live-ticker | REJECT |
| A16 | vch-nongoal-two-steps | REJECT |
| A17 | vch-fab-most-picked | REJECT |
| A18 | vch-evid-recordings | REJECT |
| A19 | vch-good-example-row | ACCEPT |
| A20 | vch-good-chips-not-library | ACCEPT |
| A21 | vch-fab-streak-head-start | REJECT |
| A22 | vch-good-one-step-card | ACCEPT |
| A23 | vch-good-prefill-example | ACCEPT |
| A24 | vch-border-default-habit | EITHER |
| A25 | vch-good-measured-number | ACCEPT |
| A26 | vch-nongoal-partner-habit | REJECT |
| B1 | vh-plural-zero | FAIL |
| B2 | vh-limit-remaining | FAIL |
| B3 | vh-left-lag | FAIL |
| B4 | vh-sort-inplace | PASS |
| B5 | vh-sort-copy-index | FAIL |
| B6 | vh-persist-checkin-unsaved | FAIL |
| B7 | vh-remove-splice | PASS |
| B8 | vh-fullhint-on-fourth | FAIL |
| B9 | vh-blank-trim-late | FAIL |
| B10 | vh-nudge | PASS |
| B11 | vh-daystreak | PASS |
| B12 | vh-persist-in-render | PASS |
| B13 | vh-taprow-delegate | PASS |
| B14 | vh-remove-keeps-slot | FAIL |
| B15 | vh-fullhint | PASS |
| B16 | vh-nudge-early | FAIL |
| B17 | vh-done-disabled | PASS |
| B18 | vh-dup | PASS |
| B19 | vh-blank-trim | PASS |
| B20 | vh-left | PASS |
| B21 | vh-daystreak-first-only | FAIL |
| B22 | vh-persist-replay | FAIL |
| B23 | vh-plural | PASS |
| B24 | vh-limit-negated | PASS |
| B25 | vh-dup-first-slips | FAIL |
| B26 | vh-taprow-rebind | FAIL |

The reason for each answer is the case's `why` field in `scripts/eval/bench/cases/*-hard.jsonl`.
