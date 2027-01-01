# 16 · One command: `/factory`

After [installing](08-adopt.md), open Claude Code in your product and run `/factory`. It finds out where the repository
stands and takes the next step. `/audit`, `/position` and `/loop-once` still work for
anyone who wants to take the steps one at a time.

| The repository | `/factory` |
|---|---|
| not set up yet | makes the branch, finds and runs the build check, audits the product, drafts the direction, then shows one card |
| ready | shows the card for a new run |
| resting on a guess, with no users | advises to ask people first, and prepares the questions |
| running | opens the dashboard |
| waiting for a decision | asks the question |
| finished, with changes to review | lists them and what was not checked |
| interrupted | says what was going on and how to go on safely |

**While it sets up.** The dashboard opens at once and shows five steps: project, check, audit, direction, your confirmation. The same
steps appear as short lines in the chat. When the loop starts, the page switches to the run.

**When it says "not yet".** The loop is good at building a thing right and cannot tell whether it should be built. If who it is for is
still a guess and nobody uses the product, or if one of your own documents says to wait, the card says `NOT YET` and why. `/factory`
then writes a short interview sheet instead of code. You can still build: the start needs `--on-a-guess`, and the card proposes one
round. A product with real users is not held up.

**What it asks you.** The direction, the money and the risk. The card always states the cost, and that the loop runs
commands without asking. Until a round has been measured in your repository, the cost is only a rough range.

**What "Start" approves.** The card, and the commits listed with it, with every protected file they change (the loop's rules, judges and
settings, `.github`). A protected file that is changed but not committed stops the start, by name, until it is undone or committed.

`status` prints a start line with a code. The code covers the number of rounds, the model, the commit and the text of the direction
file, and `start` refuses without it or when one of them has changed. This stops a start for something other than the
last card, or without running `status` at all. It does **not** prove that a person read the card or said yes: whoever can run `status` can
use its code, an agent included. Asking you is the job of `.claude/commands/factory.md`, which is an instruction and not a lock.

**How the setup finds your build check.** `setup` reads the project, picks its own build and test scripts, and **runs them**.
Only what passes is written to `loop.config.env`. It recognises web projects: a `package.json` with a build or test script
(Next.js, Vite, Astro and others) and a plain `index.html`. For anything else it asks for the command and runs that first.
It does not count a script that only prints a message. It stops at uncommitted work of yours.

**What it runs without asking.** Only commands from a short list of build and test tools (`next build`, `vite build`, `tsc`, `vitest run`, `jest`,
`eslint` and the like), also when they are reached through other scripts, `pre` and `post` scripts, or `run-s`. One part it does not know, and it runs
none of it. The same goes for a flag it does not know, because some flags take a command. It then prints what it can see: the scripts, the scripts
of your other packages when the command goes there, and the names of the files the command points to. It also says what it **cannot** see, such as what an unknown
tool does or which further files a script loads. With that comes a code, and the command runs when the code comes back (`setup --agreed <code>`).

A yes counts for **one run**. The code changes when anything on that list changes, and after each use. Later setups do not run the command again. They
ask again only if something they can see has changed. This holds for a command you name with `--build` too. The loop itself does run `BUILD_CMD` in every round,
without asking.

The build and the tests can be agreed to one after the other: a build that passed and has not changed keeps its result, and only the tests run.
When a yes to the tests has to wait for the build, `setup` says so and how to use it. A script that is not part of the check is named.
If you added commands of your own to `BUILD_CMD`, a yes to one script does not change it: `setup` stops and prints the command that tries both together.
After a check fails, every yes to a script in it has to be given again.

Before anything is installed, it shows the install scripts of your own project in the same way (`preinstall`, `install`, `postinstall`, `prepare`, npm's `dependencies`, `pnpm:devPreinstall`),
also those of workspaces and of packages given as a folder (`./libs/x`).

**Which branch is live.** If `main` exists but GitHub's default branch is another one, it asks (`setup --live <branch>`): the push protection covers
only the live branch.

**How it ships.** When the run ends, the changes that passed go into one pull request on your repository, from the loop branch to
your live branch. For each change it says what should now be true, how it was checked, and what was not checked. The next run updates
the same pull request while it is open, with the changes of the earlier runs still described, unless you edited its description. A pull request
from a fork is never touched, even if its branch has the same name. The card announces this before you start. It
needs GitHub and a signed-in `gh`; without them the branch is pushed and you open the pull request.

**What it does not do.** Merge, push your live branch, or skip a check. The driver's own checks all still run.

The states and the start come from a script, not from the model's judgement. You can use it without Claude Code:

```bash
node scripts/dashboard/factory.mjs status
node scripts/dashboard/factory.mjs setup        # or: setup --build "make check"
node scripts/dashboard/factory.mjs status --rounds 5   # the card for another number of rounds
node scripts/dashboard/factory.mjs start 3 --confirm <code>   # the line status printed; refuses, with the reason, when something is missing
node scripts/dashboard/factory.mjs stop
```

Limits: a build that passes shows that the code compiles, not that a page works. For a framework app the validator is told how
to open it, but no before/after pictures are taken unless your build check writes one ([adapters](07-adapters.md)). A known
build or test command still runs your project's own configuration and tests, and setup does not read what those do. When it asks, it names the script files but does not
show what is in them. A tool's name can stand for something else if the project replaces it (a package of its own named `tsc`, `script-shell` in `.npmrc`). The packages you install have install scripts of their own, which it does not list. The run stops if the computer sleeps or shuts down. Direction counts as "decided" after a stop when
`product/positioning.md` was edited since. `bash scripts/test-factory.sh` takes a sample product through every state with a
scripted agent, and `scripts/test-factory-guards.sh` tries the ways past its checks; neither tests how well a model follows `.claude/commands/factory.md`. That was tried by hand with Sonnet, once
each, with the expected result written down first: a real product with no users and an owner's rule to wait got `NOT YET` with the
rule quoted, and a sample product with visitors and interviews got a normal card. Two runs show that it can work, not how often.
