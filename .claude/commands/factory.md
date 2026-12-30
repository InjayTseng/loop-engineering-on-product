# Factory: the one command

Find out where this repository stands and take the next step. Optional from the person: $ARGUMENTS (a goal in their
own words, a number of rounds, or "stop").

What you can look up, do not ask. What you can do, do not hand over. The person decides only three things: the
direction of the product, the money, and the risk. A fourth kind of question belongs to neither of you: who the users are,
what stops them and what they would pay. Only users can answer those. Never ask the person to guess, and never fill the gap yourself. Speak their language and keep it short; they need not know the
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
| `ask-first` | "Ask people first" below |
| `running` | run the script with `dashboard`; say which round it is on, in one or two lines |
| `needs-you` | explain the decision in plain words and ask it with `AskUserQuestion`, 2-4 options taken from the evidence. Carry out the answer. For direction, edit only what they chose in `product/positioning.md` (bump `version`, `approved_by: human`, `approved_on`, a change-log line; mirror NORTH_STAR / FUNNEL / CATEGORIES into `loop.config.env`), then run `commit-setup`. Then "Start" |
| `results` | run `dashboard`; list each waiting change in one line: what changed, how it was checked, what was not checked. Give them the pull request; if there is none yet, run the script with `pr` when the approved card had a Ship line, else ask first. Merging is theirs, never yours. Then offer "Start" for another run |
| `interrupted` | say what was going on. If an agent is still working, ask before stopping it. Show unfinished changes (`git status`, `git log`) and ask: keep or set aside. A kept change to a protected file (the loop's own files, `.github`) must be committed: until then `status` names it and `start` refuses. "Start" then lists it. Then "Start" |

## Set up

The person is waiting, and command output is hidden from them. So first run `dashboard`, which shows the steps live, and give them
the link. Then keep it honest: `progress <step> doing`, and `done` or `needs-you` when you leave a step (`audit`, `direction`,
`confirm`; `setup` marks `project` and `check` itself), with a short note in their language. After each step also write one
line in the chat: what you found, not what you ran.

**Look before you run.** Read a script of theirs before you execute it: no scrapers, deploys, uploads or anything that calls out.
Name test files one by one. `node --test` and its like run every file whose name looks like a test. Keep temporary
files in `.loop/`.

1. **The mechanical part.** Run it with a 10-minute timeout, since it runs the product's own build and tests:

   ```bash
   node scripts/dashboard/factory.mjs setup
   ```

   It finds the project type, **runs** the build and the tests, writes what passed to `loop.config.env`, installs the push
   protection and makes the loop branch. Then act on its lines and run it again until only settled lines are left:
   - `DO`: do it yourself. Installing the dependencies is fine when a `DO` line says so; a new dependency is not, ask first.
   - `ASK`: a person's choice. Ask it with `AskUserQuestion`, in plain words. Look in the project first (README, CI
     workflow, scripts), so that you can offer the likely answer. For a build command: `setup --build "<command>"`, which
     runs it before it is written down. Never offer a command that deploys, publishes or changes a database.
   - `ASK` with a list and a code (`--agreed`): setup does not know every command in there, so it ran nothing. Show the person
     **every line as printed**, with the part under "Cannot be seen from here", and say what each line does; read any file it names
     first. Never call it the whole. If one of them deploys, publishes or changes data, recommend another command instead. Only after
     their yes, run it with that code. A yes is for one run: a new code needs a new yes. The same goes for the install
     scripts it lists: no install before their answer.
   - `ASK` for the live branch: `setup --live <branch>` with their answer. Never answer it yourself.
2. **Is the check any good?** It must fail when the product is broken. If it only compiles, say so on the card. Correct
   OBSERVE if it does not say how to see this product work.
3. **Settings.** (Someone who prefers to do these steps by hand can: `/audit`, `/position`, `/loop-once`.) Fill PRODUCT, NORTH_STAR, FUNNEL and CATEGORIES from what the product really is, not from its framework.
4. **Look at the product.** Do what `.claude/commands/audit.md` says.
5. **Draft the direction.** Write `product/positioning.md` as a proposal from the evidence: target user, problem,
   alternatives, why us, non-goals, trust rules, north star, next stage. Mark a guess as a guess when you show it. Set
   `approved_by: draft` and `approved_on: YYYY-MM-DD` (clear an older date) until they agree: `start` refuses a draft.
   The same goes for any later rewrite of the direction.

These need the person; ask, and say why: a missing `origin` remote, the first push of the live branch, installing `jq`
or Claude Code, signing in.

If $ARGUMENTS gives no goal, ask one question with `AskUserQuestion`: "What should we improve?" Offer 2-3 options that
name what you found in this product. They can always describe their own.

**Is it time to build?** Three lines in the positioning decide it, so fill them honestly:
- *Evidence for user and problem*: `interviews` or `data` only if you can name the file or the numbers. What a founder
  believes, a plan, or your own reasoning is a `guess`. `interviews` means answers that exist, not a list of questions.
- *Real users today*: `some` only if something shows it (analytics, orders, reviews, a store listing). A site that is online is not a user.
- *Own rules that say not yet*: `setup` lists candidates from their documents. Read each in its place. If one applies to what they
  now ask for, quote it with its file, even if they asked for the opposite: they may have forgotten it. Otherwise `none`.

A product with real users and a clear problem in its data does not need interviews first. Do not send people away out of caution.

**One confirmation, not an interview.** Ask at most three questions in total, and only those whose answer changes what gets built
or what it risks. Settle the rest with the cautious choice (local only, made-up data, no outside services, no new dependency)
and list those choices on the card as "Assumed", so that they can be corrected there. If there is nothing to check yet, as in a
new backend, propose the smallest real test yourself and put it on the card.

Run `status` again until nothing but the uncommitted setup and the approval is left under `To set up:`.

## Ask people first

The card has a `NOT YET` line. Say so first, before the rest of the card, with the reason in one sentence. Then make the next
step easy. Write `research/interviews.md`: at most five questions about what people did last time, not whether they would
like the idea; what they should do rather than say; blank lines for the owner to fill in **before** the first interview (dates, how
many strangers, which result means go and which means stop); and a table to record answers, without names or contacts. If a
question sheet exists already, improve on it in the chat and do not write a second one. If doing the job by hand for one or two
people would teach more, propose that.

Ask once: **Ask people first (recommended)** / **Build anyway, 1 round** / **Not now**. "Build anyway" is their right: say on the card
that it stands on a guess, and use the `ONLY IF THE PERSON INSISTS` line. When they come back with answers, update the evidence line
with what was found and where it is written, also when it speaks against the idea.

## Start

Show the `Run card` from `status`, in their language, with every line: **never leave out Based on, Cost, Access or Ship**. A `NOT YET` line means "Ask people first" instead. During setup, say
which lines you proposed. If `status` lists commits nobody has reviewed, list each one, and each protected file they change: starting accepts them.

Ask once with `AskUserQuestion`: **Start** / **Customize** (goal, users, limits, rounds, model) / **Not now**.

- **Customize**: change what they name (the model is LOOP_MODEL in `loop.config.env`), show the card again, ask again. For another number of rounds, get the card with
  `status --rounds <n>`: the cost and the start line belong to that number.
- **Start** is their approval of this card and of nothing else. If the direction is new, set `approved_by: human` and
  today's date in `product/positioning.md`. Run `commit-setup`. Run `status` again: if the commits, the protected files or
  any line of the card differ from what they saw by more than that approval and setup commit, show them and ask again. Then run
  the exact `START:` line (from `status --rounds <n>` if they chose the number). Its `--confirm` code fits only that card: when `start`
  refuses it, something changed, so show the new card and ask again. Never take a code from a card they have not seen.

The script opens the dashboard. Tell them that the loop runs in the background, how to stop it (`/factory stop`), that
the computer must stay awake, and that `/factory` shows the results later. Do not wait for the run to finish.

If a command prints `REFUSE:`, fix the cause. Never work around it: no `--no-verify`, no `ALLOW_NO_HOOK`, no accepting
of commits the person has not seen.
