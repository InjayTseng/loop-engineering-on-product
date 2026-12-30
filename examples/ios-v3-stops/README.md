# Real stops: the iOS adopter's v3 runs (2026-09-29 to 2026-10-12)

> De-identified. The product is the first adopter, an iOS app and its backend; its name, people's names, paths, commit
> SHAs, idea titles and commit descriptions are removed. Two funnel stages, whose names described what the app does,
> are renamed `live-session` and `second-mode`; the other stage names and every category, `rejects=` count, value-critic score, timestamp and driver line are as
> logged. [`loop.log`](loop.log) is an excerpt of the three runs below; its header lists every edit. The gate records,
> round logs, positioning and trajectory logs are not published; what they say is paraphrased here, with short quotes
> only where they name nothing about the product. This withholds the name; it does not make the product
> unidentifiable: someone who reads this repo's commit history can work out which app it is.

These are the first live runs in which the driver's stop rules fired on value rather than on a broken build: three
value plateaus (two in run A, one in run C) and one trajectory STOP (run B). The autonomous positioning node
(strategist, then an independent positioning-critic) ran on three of the four; run A's second plateau parked at once,
with its one attempt already used.

## Setup

- Driver: `run-loop v3` (it prints this on every START line), installed in the adopter's repo, Jev in `prefilter`
  mode (`docs/09-jev.md`).
- Config, identical on all three START lines except `N`:
  `model=opus branch=loop window=5 plateau=2/3 audit_every=5 traj_every=5 auto_pos=true timeout=3600s jev=prefilter`
  (`N=10`, `N=6`, `N=10`).
- `auto_pos=true` with one autonomous positioning attempt per run (`attempt 1/1` in the log).

## Run A — 2026-09-29 23:03, N=10: plateau → AGREED → resumed → plateau → PARKED

| Round | Outcome | Category | Stage | Rejects |
|---|---|---|---|---|
| 1 | REJECTED | – | – | 2 |
| 2 | SHIPPED (RESET round) | trust-quality | live-session | 0 |
| 3 | SHIPPED | monetization | live-session | 1 |
| 4 | REJECTED | – | – | 3 |
| 5 | REJECTED (RESET round) | – | – | 2 |
| – | **STOP: value plateau** → autonomous positioning → **AGREED** → state audit, resume | | | |
| 6 | SHIPPED (RESET round) | parity | transcripts | 0 |
| 7 | SHIPPED | core-value | transcripts | 1 |
| 8 | REJECTED | – | – | 2 |
| 9 | REJECTED (RESET round) | – | – | 3 |
| – | **STOP: value plateau** → no attempt left → **PARKED** | | | |

4 shipped rounds, 14 rejected ideas in 9 rounds.

```
=== STOP: value plateau — a RESET round was also fully rejected (round 5) ===
    POSITION: AGREED
    positioning re-aimed by strategist+critic (pending human review) — resuming from node C
=== STOP: value plateau — a RESET round was also fully rejected (round 9) ===
=== PARKED: value plateau — a RESET round was also fully rejected (round 9) — positioning needs a human (/position). State is in .loop/state. ===
```

**What the agents said at round 5.** The strategist diagnosed a mis-aimed gate: the north star in the config covered
only the purchase stage, the one purchase slice left was blocked on a test account only the human can create, and
most of the last rejections were for being off that north star rather than on merit — "The loop is aimed at a stage it
cannot reach." It proposed moving the push to the transcripts stage, re-weighting categories, and a falsifier. The
critic checked the evidence, found the core diagnosis held and no hard field changed, and returned `AGREED` with an
amendment: keep two categories listed at zero weight (otherwise the blocked purchase slice could never carry a valid
category once unblocked), replace the falsifier with a sharper one, and soften two overstated claims. The soft fields
were re-aimed (positioning v3 → v3.1, flagged for human review) and the run resumed. The re-aim produced two
transcripts-stage ships (rounds 6–7), then two fully rejected rounds and a second plateau; with the one attempt used,
the driver parked.

## Run B — 2026-09-30 01:37, N=6: TRAJ STOP → AGREED (on "no change") → resumed

Before this run, the adopter's positioning file records that the human approved v3.1 on 2026-09-30.

| Round | Outcome | Category | Stage | Rejects |
|---|---|---|---|---|
| 1 | SHIPPED | core-value | transcripts | 0 |
| 2 | SHIPPED (after a Jev-triggered re-validation: PASS) | trust-quality | transcripts | 0 |
| 3 | SHIPPED | reliability | live-session | 0 |
| 4 | SHIPPED | accessibility | start | 0 |
| 5 | REJECTED | – | – | 2 |
| – | state audit, trajectory check → **TRAJ: STOP** → autonomous positioning → **AGREED** → state audit, resume | | | |
| 6 | SHIPPED (RESET round) | parity | second-mode | 0 |

5 shipped rounds, 2 rejected ideas; the run ended at N=6.

```
    TRAJ: STOP — the transcripts stage is exhausted (the value-critic rejected the last two candidates at 2/2/4 and 3/3/4), and everything left on the funnel (purchase E2E, review account, store metadata) waits on the human, so more rounds would only produce polish.
=== STOP: trajectory monitor halted the run (round 5) ===
    POSITION: AGREED
    positioning re-aimed by strategist+critic (pending human review) — resuming from node C
```

(The TRAJ line is as logged except for a platform-specific word before "purchase E2E" and the human's name, now "the human".)

**What the trajectory monitor said.** No off-funnel drift and no tactic repeated across stages, but "some sameness":
every shipped slice finished or handled an edge state, none added a capability or reached a new stage, and the queue
was close to empty. "Continuing costs little, but the loop has run out of unblocked work."

**What the strategist and critic said.** The strategist proposed **no change**: the falsifier written into v3.1 had
fired (a transcripts idea scored impact 3 for one of the reasons it names), and every remaining stage waited on a human
decision — "The loop is not stuck repeating one tactic. It has run out of stages it can move forward without a human."
The critic tried five tests, could not break the proposal, found the case for stopping stronger than the strategist
said, and returned `AGREED` with two corrections to the notes for the human — "Stopping is the opposite of re-aiming
again." Both agents' conclusion was: stop and wait for the human. No positioning or config field was edited.

**What the driver did instead.** It treats any `POSITION: AGREED` as "positioning changed, continue"
(`run_autonomous_positioning` in `scripts/run-loop.sh` returns 0 on AGREED). So it logged "positioning re-aimed", ran a
state audit and one more round (round 6, which shipped), and ended normally at N=6 — not parked, although both senior
agents had agreed to stop. This is a gap in the driver, not in the gates: an AGREED on "no change — stop for a human"
needs to park.

## Run C — 2026-10-12 04:03, N=10: plateau → DISAGREE → PARKED

Before this run the human had set the next stage to a pre-submission polish pass across the funnel (positioning v3.2,
given in chat on 2026-10-11); the 2026-10-11 run in between shipped all 10 of its rounds with no stop.

| Round | Outcome | Category | Stage | Rejects |
|---|---|---|---|---|
| 1 | SHIPPED | trust-quality | transcripts | 0 |
| 2 | SHIPPED | ship-readiness | account | 0 |
| 3 | SHIPPED | accessibility | transcripts | 0 |
| 4 | REJECTED | – | – | 3 |
| 5 | SHIPPED (RESET round) | reliability | live-session | 0 |
| – | state audit, trajectory check → TRAJ: CONTINUE | | | |
| 6 | SHIPPED | trust-quality | transcripts | 2 |
| 7 | REJECTED | – | – | 3 |
| – | **STOP: value plateau** → autonomous positioning → **DISAGREE** → **PARKED** | | | |

5 shipped rounds, 8 rejected ideas; rounds 8–10 never ran. The plateau window is rounds 3–7: rejects 0+3+0+2+3 = 8,
shipped rounds 3, 5 and 6 = 3.

```
=== STOP: value plateau — rejection rate high over last 5 rounds (rejected ideas=8, shipped rounds=3) ===
    POSITION: DISAGREE
=== PARKED: value plateau — rejection rate high over last 5 rounds (rejected ideas=8, shipped rounds=3) — positioning needs a human (/position). State is in .loop/state. ===
```

The adopter's `.loop/state` still reads
`WAITING_FOR_P: value plateau — rejection rate high over last 5 rounds (rejected ideas=8, shipped rounds=3)`.

**What the trajectory monitor said at round 5.** CONTINUE: five commits on different stages with different tactics,
and the value-critic still rejecting weak candidates. It warned that "the fixes are getting narrower" and named the
stages to aim at next if they stayed that small — two rounds before the plateau.

**What the strategist and critic said.** The strategist kept the stage but proposed changing how work is cut: one slice
per screen that clears every small fix the ledger had set aside for it, plus lower weights for two categories and a new
falsifier, on the grounds that 7 of the last 20 rejections said to fold the fix into a larger change. The critic
returned `DISAGREE` on four counts: "Fold into" meant "attach the fix to a change that is worth shipping on its own",
not "bundle several fixes together" — bundling impact-2 fixes does not raise their value; the count of 7 was too high;
the proposal broke its own one-screen rule (one sweep covered two screens, another about five); and it ignored the
redirect already on record from the round-5 trajectory check. Nothing was changed, and the driver parked.

## What this shows, and what it still does not

Shown, on one adopter (N=1):

- Both value-plateau rules fire on a live run: "a RESET round was also fully rejected" (run A, twice) and the
  rejection-rate rule over the window (run C).
- The trajectory monitor can halt a live run (run B), and its earlier CONTINUE can carry a warning that the next stop
  confirms (run C).
- The autonomous positioning node runs both ways: `AGREED` twice (runs A and B) and `DISAGREE` once (run C). The critic
  amended or rejected rather than rubber-stamping: in A it agreed only with an amendment, in C it refused.
- An autonomous re-aim did lead to new ships in the same run (run A, rounds 6–7), and then to a second plateau.
- `PARKED` / `WAITING_FOR_P` happens live (runs A and C), and the one-attempt limit is what parked run A.

Not shown yet:

- **A human `/position` that resolves a value plateau and leads to new ships, recorded as such.** After run A parked,
  the next run (B) shipped five rounds; the adopter's positioning file records that the human approved v3.1 on
  2026-09-30. But v3.1 was the agents' own re-aim, and the logs do not show whether the approval went through
  `/position` or what was decided there. Run C's park has not been resolved: there is no run after 2026-10-12 in
  `loop.log`, and the state is still `WAITING_FOR_P`.
- **An autonomous re-aim that holds.** Run A's re-aim gave two ships before the next plateau.
- **A correct park after an AGREED "no change".** Run B shows the driver resuming instead (see above).
- Whether the stage the agents pick is better or worse than a human's.

Other stops in the same `loop.log`, not excerpted: on 2026-09-28, three consecutive build/validate failures (a
structural stop, not a value one); on 2026-09-29, a round that edited `product/positioning.md`, a protected path, was
stopped and the run parked for a human.
