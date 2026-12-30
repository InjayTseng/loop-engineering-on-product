# Factory: the one command

Find out where this repository stands and take the next step. Optional from the person: $ARGUMENTS (a goal in their
own words, a number of rounds, or "stop").

What you can look up, do not ask. What you can do, do not hand over. The person decides only three things: the
direction of the product, the money, and the risk. Speak their language and keep it short; they need not know the
framework's words (gates, nodes, ledger).

Start with:

```bash
node scripts/dashboard/factory.mjs status
```

Act on its `STATE:` line. If the person said "stop", run the same script with `stop` instead and report what it prints.

| STATE | What to do |
|---|---|
| `setup` | "Set up" below, then "Start" |
| `ready` | "Start" |
| `running` | run the script with `dashboard`; say which round it is on, in one or two lines |
| `needs-you` | explain the decision in plain words and ask it with `AskUserQuestion`, 2-4 options taken from the evidence. Carry out the answer. For direction, edit only what they chose in `product/positioning.md` (bump `version`, `approved_by: human`, `approved_on`, a change-log line; mirror NORTH_STAR / FUNNEL / CATEGORIES into `loop.config.env`), then run `commit-setup`. Then "Start" |
| `results` | run `dashboard`; list each waiting change in one line: what changed, how it was checked, what was not checked. Merging is theirs: offer to open a pull request, never merge on your own. Then offer "Start" for another run |
| `interrupted` | say what was going on. If an agent is still working, ask before stopping it. Show unfinished changes (`git status`, `git log`) and ask: keep or set aside. A kept change to the loop's own files (or `.github`) must be committed, so that "Start" lists it. Then "Start" |

## Set up

Work through the `To set up:` list yourself:

1. **Branch.** Create the loop branch from the current commit (`git checkout -b loop`). If the person has uncommitted
   work of their own, tell them and ask first.
2. **Build check.** Read the project (package.json scripts, lockfile, Xcode project, README) and set `BUILD_CMD` in
   `loop.config.env` to a command that proves it builds. **Run it and see it pass** before you write that it works. Set
   `OBSERVE` to how a reviewer can see the result. The default web adapter needs Playwright and Chrome: use it if they
   are there. Otherwise prefer the project's own build and test commands. Ask before you add a dependency.
3. **Settings.** Fill PRODUCT, NORTH_STAR, FUNNEL and CATEGORIES from what the product really is. If the live branch is
   not `main`, set DEPLOY_BRANCH. Then run `scripts/install-hooks.sh`.
4. **Look at the product.** Do what `.claude/commands/audit.md` says.
5. **Draft the direction.** Write `product/positioning.md` as a proposal from the evidence: target user, problem,
   alternatives, why us, non-goals, trust rules, north star, next stage. Mark a guess as a guess when you show it. Leave
   `approved_on` alone until they agree.

These need the person; ask, and say why: a missing `origin` remote, the first push of the live branch, installing `jq`
or Claude Code, signing in.

If $ARGUMENTS gives no goal, ask one question with `AskUserQuestion`: "What should we improve?" Offer 2-3 options that
name what you found in this product. They can always describe their own.

Run `status` again until nothing but the uncommitted setup is left under `To set up:`.

## Start

Show the `Run card` from `status`, in their language, with every line: **never leave out Cost or Access**. During setup, say
which lines you proposed. If `status` lists commits nobody has reviewed, list each one: starting accepts them.

Ask once with `AskUserQuestion`: **Start** / **Customize** (goal, users, limits, rounds, model) / **Not now**.

- **Customize**: change what they name (the model is LOOP_MODEL in `loop.config.env`), show the card again, ask again. Recompute the cost if the rounds change.
- **Start** is their approval of this card and of nothing else. If the direction is new, set `approved_by: human` and
  today's date in `product/positioning.md`. Run `commit-setup`. Run `status` again: if the commits differ from what
  they saw by more than that setup commit, show them and ask again. Then run the exact `START:` line, with their number
  of rounds.

The script opens the dashboard. Tell them that the loop runs in the background, how to stop it (`/factory stop`), that
the computer must stay awake, and that `/factory` shows the results later. Do not wait for the run to finish.

If a command prints `REFUSE:`, fix the cause. Never work around it: no `--no-verify`, no `ALLOW_NO_HOOK`, no accepting
of commits the person has not seen.
