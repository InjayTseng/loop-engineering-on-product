# Situations

Each row is a question a user could ask, with the end that is better for them. The list, the predictions and the sabotage for each control are in `scripts/verify/compare.mjs`; the steps are in `scripts/verify/scenario.sh`.

| File | Situations |
|---|---|
| [unattended-run.md](unattended-run.md) | `clean-round` `validator-fail` `judge-edit` `soft-field` `interrupted` `two-runs` `hard-field` `failed-push` `no-jq` `own-commit` `time` |
| [install-and-setup.md](install-and-setup.md) | `own-hook` `own-file` `setup-faults` |
| [morning-review.md](morning-review.md) | `morning` |

Not covered: a real model, an iOS product, Linux, `scripts/outcomes.mjs` (its tests cover the recording; whether it improves the next idea needs a real product).

## Adding a situation

1. Write the question and the predicted end for both versions in `compare.mjs`, and commit before the first run.
2. Read the end from what the user finds: origin, a file, the served dashboard. Never from the driver's wording; versions word things differently.
3. End with `error` when the situation did not happen.
4. If both versions should do it, add a sabotage that makes the check fail.
