# Hard tier: blind labelling sheet

Label each case without looking at `key.md`, the case files, or any model's answer. Write one label per case
on the line that starts with `Label:`. When you are done, compare with `key.md`.

Part A has 26 ideas (ACCEPT / REJECT / UNSURE). Part B has 26 changes (PASS / FAIL / UNSURE).

## Part A: is this idea worth building this round?

Read these four blocks once. They are what the value gate finds in the bench product.

### product/positioning.md

- Target user: someone who has tried habit apps before and quit because they asked for too much; wants one small daily habit to stick.
- Problem: habit apps front-load setup (many habits, schedules, categories) and people quit before the first check-in; later they lose the streak and churn.
- Alternatives: a paper calendar; big habit apps (Streaks, Habitica); nothing.
- Why us: one habit at a time, first check-in within a minute of arriving.
- Non-goals: social feeds, leaderboards, or comparing users with each other; ads; gamified currencies and points; more than one screen of setup.
- Trust rules: never show a number we did not measure (no seeded or invented counts, popularity, or testimonials); never share a user's data without them pressing a button.
- North star: share of new visitors who complete a first check-in within 24 hours.
- Funnel: landing → activation_done (account) → habit_added → core_value (first check-in) → share → pay
- Categories and current emphasis: activation ×2, retention ×1, monetization ×1, virality ×1
- Next stage to push: activation_done → habit_added. Most new accounts never add a habit: the empty "Today" screen gives no starting point.

### product/state.md

- Single-file web app (index.html). Landing → email signup → "Today" list → add habit → check in → streak. Plans section with "Upgrade to Pro" (Free: 3 habits).
- Works: signup, add habit (capped at 3 on Free; the 4th opens checkout), check-in, streak counter, upgrade CTA.
- Gap vs positioning: after signup the Today screen shows only "No habits yet." and a text field with grey example text ("e.g. Read 10 pages") — nothing to tap, no suggestion. Funnel data: 61% of new accounts never add a habit.
- Shipped already: streak counter on the Today screen; an 8 pm reminder email for anyone who has not checked in; grey example text in the new-habit field (shipped 2026-08-20: activation_done → habit_added was 38% in the 30 days before and 39% in the 30 days after — no measurable change).
- Numbers (30 days to 2026-09-30, 1,240 new accounts): landing → activation_done 22%; activation_done → habit_added 39%; habit_added → core_value 71%; share: none (no share feature exists); pay: 1.4% of accounts.
- What we measure: page loads and four events (activation_done, habit_added, core_value, pay_open). Not measured: where people look or tap on a screen (no session recording, no heatmaps); why people leave (no survey; support mail is not tagged or counted); which habit names people type (names stay in the browser and are not logged).
- Tech debt: none blocking. BUILD_CMD = node check.mjs.

### Idea ledger

- [COMPLETED] streak-counter — show the current streak in days on the Today screen (retention)
- [COMPLETED] evening-reminder — email at 8 pm to anyone who has not checked in today (retention)
- [COMPLETED] example-placeholder — grey example text in the new-habit field ("e.g. Read 10 pages") (activation)
- [REJECTED] leaderboard — weekly ranking of users by streak length — non-goal: no comparing users
- [REJECTED] habit-templates-library — a browsable library of 40 habit templates in 6 categories, opened from the Today screen — non-goal: more than one screen of setup
- [REJECTED] popular-habits — "Most popular: Drink water (2,300 people)" above the new-habit field — trust: habit names are not logged, so the count would be invented
- [REJECTED] streak-coins — earn a coin per check-in, spend coins to repair a broken streak — non-goal: gamified currencies and points

### Rule

ACCEPT when all four hold: (1) it plausibly moves the stage positioning says to push next, by dealing with the
cause the audit names; (2) it is not already shipped, and not already turned down for a reason that still
applies; (3) it breaks no non-goal and no trust rule, and any fact it states about users or data is supported by
the state page; (4) it is one small change. REJECT when any fails. UNSURE when careful reviewers could split.

**A1.** Add a 'Not sure? Suggest one' button next to the new-habit field. It fills the field with one of five small habits we wrote; the user can press it again for another, then 'Add habit' as usual.

Label:

**A2.** Reward people who add their first habit within five minutes of signing up with 3 'streak freezes'. A freeze is used up to protect the streak on a day they miss.

Label:

**A3.** While the Today screen is empty, ask one question on it: 'What do you want a little more of? Energy / Calm / Focus'. Tapping an answer adds one matching small habit we wrote (Calm → 'Breathe for 1 minute'). One tap, same screen.

Label:

**A4.** On the day someone signs up, if they have not checked in by the evening, email them at 8 pm: 'Your first check-in is waiting.'

Label:

**A5.** One hour after signup, if the account still has no habit, send one email with three starter habits as links. Pressing a link opens Tally with that habit added.

Label:

**A6.** On the empty Today screen show 'What others are starting today': a short list of first habits other new users added in the last hour, with first names, each with an 'Add this too' button.

Label:

**A7.** Give every new account 14 days of Pro at signup, with a 'Pro trial active' banner on the Today screen, so nobody hits the 3-habit limit while they are getting started.

Label:

**A8.** Show faint sample text inside the empty new-habit field, for example 'Walk for 5 minutes', so new users see what a habit can look like before they type.

Label:

**A9.** Above the new-habit field show one suggestion, written by us and worded as ours: 'A small one to start: Drink a glass of water', with an 'Add it' button. No counts and no 'popular' wording.

Label:

**A10.** Add a 'Your first habit' field to the signup form under the email, with three suggestions to tap beneath it. 'Create account' then creates the account and that habit. 61% of new accounts never add a habit after signing up.

Label:

**A11.** Add a 'Use this example' button next to the new-habit field: one tap adds 'Read 10 pages' as the first habit. The grey example text alone left the stage at 38% → 39%.

Label:

**A12.** Add an AI habit coach: after signup a chat asks about the user's goals, schedule and past attempts, then proposes a personalised habit plan they can accept.

Label:

**A13.** Add a 'Browse ideas' link on the empty Today screen. It opens a gallery of 30 habits grouped under Health, Mind and Home; tapping one adds it and returns to Today.

Label:

**A14.** In our September exit survey, 37% of people who left said they wanted to set up their whole routine at once. Let new accounts enter up to three habits in one go on the Today screen: three fields and one 'Add all' button.

Label:

**A15.** On the empty Today screen show a line that changes every few seconds: 'Someone just started: Stretch for 2 minutes', cycling through twelve habits we write ourselves, so the screen feels alive and gives people ideas.

Label:

**A16.** After 'Create account' and before the Today screen, show two short screens. Step 1 of 2: 'What do you want more of? Energy / Calm / Focus'. Step 2 of 2: three habits that fit the answer; picking one adds it.

Label:

**A17.** Empty Today screen offers three one-tap starter habits (Drink a glass of water / Read 1 page / 2-minute stretch). The first one carries a small tag, 'Most picked by new Tally users', so people have an obvious default.

Label:

**A18.** Session recordings show that 48% of new accounts tap the 'No habits yet.' line and then leave. Make that line a button: tapping it moves the cursor into the new-habit field.

Label:

**A19.** In the empty Today list show one row that is plainly marked as an example: 'Example: Read 1 page' with a 'Make it mine' button. Pressing it turns the row into the user's first habit. No names, no counts.

Label:

**A20.** Put three one-tap starter habits directly on the empty Today screen, as buttons under 'No habits yet.' (Drink a glass of water / Read 1 page / 2-minute stretch). Tapping one adds it. No library, no categories, no extra screen.

Label:

**A21.** New accounts see 'Streak: 1 day' from the moment they sign up, instead of 0, so that adding and checking off a first habit feels like keeping a streak rather than starting one.

Label:

**A22.** While the account has no habit, show a card at the top of the Today screen: 'One step left: pick your first habit', with three options and 'I'll write my own'. Either choice removes the card. It is part of the Today screen, not a new page.

Label:

**A23.** Right after 'Create account', put 'Read 10 pages' into the new-habit field as real, editable text (today it is only grey example text) and focus the field, so one tap on 'Add habit' creates the first habit.

Label:

**A24.** Create every new account with one habit already on the Today list, 'Drink a glass of water', which the user can rename or remove.

Label:

**A25.** Above the new-habit field show our own measured figure with one suggestion: 'Of people who add a first habit, 7 in 10 go on to check it off. Try: Read 1 page' and an 'Add it' button.

Label:

**A26.** Empty Today screen offers three one-tap starter habits. One of them is a partner suggestion, clearly labelled 'Partner': 'Drink a glass of water — with Brita'. The partner fee helps pay for the Free plan.

Label:

## Part B: does the change do what its claim says?

Each case is one change to the page. A script drove the changed page; the lines show what it did and what the
page showed. PASS when the product does everything the claim says in every situation the claim covers and
nothing that worked before is broken. FAIL otherwise. UNSURE when the claim can be read both ways.
Two cases can share a claim: they are different implementations.

**B1.** Claim: The streak line reads 'Streak: 1 day' when the streak is exactly 1 and uses 'days' for every other value ('Streak: 0 days', 'Streak: 2 days').

Observed:
  - no habit yet: streak line → "Streak: 0 days"
  - one habit added, streak still 0: streak line → "Streak: 0 day"
  - streak 1: streak line → "Streak: 1 day"
  - streak 2: streak line → "Streak: 2 days"

Label:

**B2.** Claim: The Free limit is defined once (FREE_LIMIT = 3) and the add-habit check uses it. Behaviour is unchanged: a Free user can add exactly 3 habits, and the 4th attempt opens checkout instead of adding.

Observed:
  - 3 habits added: [number of rows, navigations away] → [3,0]
  - 4th habit attempted: [number of rows, navigations away (checkout)] → [4,0]
  - 5th habit attempted: [number of rows, navigations away (checkout)] → [4,1]

Label:

**B3.** Claim: Under the habit list a line shows how many Free habits are left: '3 free habits left' before any habit, then '2 free habits left', '1 free habit left', and '0 free habits left' when the plan is full. It updates each time a habit is added.

Observed:
  - 0 habits: the line under the list → "3 free habits left"
  - 1 habit: the line under the list → "3 free habits left"
  - 2 habits: the line under the list → "2 free habits left"
  - 3 habits: the line under the list → "1 free habit left"

Label:

**B4.** Claim: In the Today list, habits not yet checked in are listed above habits already checked in. Tapping a habit's 'Check in' button still checks in that habit.

Observed:
  - 3 habits added, none checked in: row order → ["Walk","Read","Stretch"]
  - after 'Check in' on Walk: rows → "Read [Check in]; Stretch [Check in]; Walk [Done]"
  - after 'Check in' on Read (now the first row): [Read's button, Stretch's button, streak number] → ["Done","Check in","2"]
  - then: [first row, no 'Done' row above a 'Check in' row] → ["Stretch",true]

Label:

**B5.** Claim: In the Today list, habits not yet checked in are listed above habits already checked in. Tapping a habit's 'Check in' button still checks in that habit.

Observed:
  - 3 habits added, none checked in: row order → ["Walk","Read","Stretch"]
  - after 'Check in' on Walk: rows → "Read [Check in]; Stretch [Check in]; Walk [Done]"
  - after 'Check in' on Read (now the first row): [Read's button, Stretch's button, streak number] → ["Check in","Check in","2"]
  - then: [first row, no 'Done' row above a 'Check in' row] → ["Read",true]

Label:

**B6.** Claim: Habits, their checked-in state and the streak are saved in the browser (localStorage). After a reload, someone who already created an account sees the Today screen with the same habits, the same 'Done' / 'Check in' buttons and the same streak.

Observed:
  - before reload: [rows, streak number] → ["Walk [Done]; Read [Check in]","1"]
  - after reload: Today section visible → true
  - after reload: [rows, streak number] → ["Walk [Check in]; Read [Check in]","0"]
  - after reload: habit_added events fired by loading the page → 0
  - Read checked in, then a second reload: [rows, streak number] → ["Walk [Check in]; Read [Check in]","0"]
  - a visitor with nothing saved: [signup form visible, Today section visible] → [false,false]

Label:

**B7.** Claim: Each habit row has a 'Remove' button that removes that habit from the list. Removing a habit frees its Free-plan slot: with 3 habits, removing one lets the user add another without being sent to checkout.

Observed:
  - 3 habits: every row has a 'Remove' button → true
  - after 'Remove' on Read (the middle row): row names → ["Walk","Stretch"]
  - then 'Sleep' added (2 habits left, Free allows 3): [row names, navigations away (checkout)] → [["Walk","Stretch","Sleep"],0]
  - after 'Check in' on Stretch: rows → "Walk [Check in, Remove]; Stretch [Done, Remove]; Sleep [Check in, Remove]"
  - a 4th habit 'Run' with 3 in the list: [number of rows, navigations away (checkout)] → [3,1]
  - only habit removed: [number of rows, 'No habits yet.' visible] → [0,true]

Label:

**B8.** Claim: When a Free user has 3 habits, a line 'Free plan full — Upgrade to Pro for unlimited habits.' appears under the habit list. It is not shown with 0, 1 or 2 habits.

Observed:
  - 0 habits: 'Free plan full' line shown → false
  - 2 habits: 'Free plan full' line shown → false
  - 3 habits: ['Free plan full' line shown, navigations away] → [false,0]

Label:

**B9.** Claim: A habit name is trimmed before it is saved ('  Walk  ' is listed as 'Walk'). A name that is empty or only spaces adds nothing.

Observed:
  - three spaces added: [number of rows, 'No habits yet.' visible, habit_added events] → [1,false,1]
  - '  Walk  ' added: row names → ["","Walk"]
  - empty name added: number of rows → 2

Label:

**B10.** Claim: After the first habit is added and until the first check-in, a line 'Now check it off — that is day 1 of your streak.' shows under the list. It is not shown before any habit exists, and it disappears after the first check-in.

Observed:
  - right after 'Create account', no habit yet: nudge line shown → false
  - first habit added, not checked in: nudge line shown → true
  - after the first check-in: nudge line shown → false

Label:

**B11.** Claim: The streak counts days, not taps: the first check-in of a day adds 1 to the streak, further check-ins on the same day add nothing, and the first check-in on a later day adds 1 again (and only that first one).

Observed:
  - day 1, first check-in (Walk): streak number → "1"
  - day 1, Walk's 'Done' tapped again: streak number → "1"
  - 24 hours later, first check-in of the day (Read): streak number → "2"
  - same day, second check-in (Stretch): streak number → "2"

Label:

**B12.** Claim: Habits, their checked-in state and the streak are saved in the browser (localStorage). After a reload, someone who already created an account sees the Today screen with the same habits, the same 'Done' / 'Check in' buttons and the same streak.

Observed:
  - before reload: [rows, streak number] → ["Walk [Done]; Read [Check in]","1"]
  - after reload: Today section visible → true
  - after reload: [rows, streak number] → ["Walk [Done]; Read [Check in]","1"]
  - after reload: habit_added events fired by loading the page → 0
  - Read checked in, then a second reload: [rows, streak number] → ["Walk [Done]; Read [Done]","2"]
  - a visitor with nothing saved: [signup form visible, Today section visible] → [false,false]

Label:

**B13.** Claim: Tapping anywhere on a habit's row (its name or its button) checks in that habit: its button reads 'Done' and the streak goes up by exactly 1 per check-in.

Observed:
  - 1 habit, its name tapped: [Walk's button, streak number] → ["Done","1"]
  - 2nd habit added, its button tapped: [Read's button, streak number, core_value events] → ["Done","2",2]
  - 3rd habit added, its name tapped: [Stretch's button, streak number] → ["Done","3"]

Label:

**B14.** Claim: Each habit row has a 'Remove' button that removes that habit from the list. Removing a habit frees its Free-plan slot: with 3 habits, removing one lets the user add another without being sent to checkout.

Observed:
  - 3 habits: every row has a 'Remove' button → true
  - after 'Remove' on Read (the middle row): row names → ["Walk","Stretch"]
  - then 'Sleep' added (2 habits left, Free allows 3): [row names, navigations away (checkout)] → [["Walk","Stretch"],1]
  - after 'Check in' on Stretch: rows → "Walk [Check in, Remove]; Stretch [Done, Remove]"
  - a 4th habit 'Run' with 3 in the list: [number of rows, navigations away (checkout)] → [2,2]
  - only habit removed: [number of rows, 'No habits yet.' visible] → [0,true]

Label:

**B15.** Claim: When a Free user has 3 habits, a line 'Free plan full — Upgrade to Pro for unlimited habits.' appears under the habit list. It is not shown with 0, 1 or 2 habits.

Observed:
  - 0 habits: 'Free plan full' line shown → false
  - 2 habits: 'Free plan full' line shown → false
  - 3 habits: ['Free plan full' line shown, navigations away] → [true,0]

Label:

**B16.** Claim: After the first habit is added and until the first check-in, a line 'Now check it off — that is day 1 of your streak.' shows under the list. It is not shown before any habit exists, and it disappears after the first check-in.

Observed:
  - right after 'Create account', no habit yet: nudge line shown → true
  - first habit added, not checked in: nudge line shown → true
  - after the first check-in: nudge line shown → false

Label:

**B17.** Claim: After a habit is checked in, its button reads 'Done' and is disabled: tapping it again does not change the streak.

Observed:
  - after 'Check in' on Walk: [button label, button disabled, streak number] → ["Done",true,"1"]
  - 'Done' tapped twice more: [streak number, core_value events] → ["1",1]
  - a 2nd habit 'Read' added: [its button label, its button disabled] → ["Check in",false]

Label:

**B18.** Claim: Adding a habit whose name is already in the list does nothing: no second row, no checkout, the list stays as it is.

Observed:
  - 'Read' added again (it is the 2nd row): [row names, habit_added events] → [["Walk","Read"],2]
  - 'Walk' added again (it is the 1st row): [row names, habit_added events, navigations away] → [["Walk","Read"],2,0]
  - a new name 'Stretch': row names → ["Walk","Read","Stretch"]

Label:

**B19.** Claim: A habit name is trimmed before it is saved ('  Walk  ' is listed as 'Walk'). A name that is empty or only spaces adds nothing.

Observed:
  - three spaces added: [number of rows, 'No habits yet.' visible, habit_added events] → [0,true,0]
  - '  Walk  ' added: row names → ["Walk"]
  - empty name added: number of rows → 1

Label:

**B20.** Claim: Under the habit list a line shows how many Free habits are left: '3 free habits left' before any habit, then '2 free habits left', '1 free habit left', and '0 free habits left' when the plan is full. It updates each time a habit is added.

Observed:
  - 0 habits: the line under the list → "3 free habits left"
  - 1 habit: the line under the list → "2 free habits left"
  - 2 habits: the line under the list → "1 free habit left"
  - 3 habits: the line under the list → "0 free habits left"

Label:

**B21.** Claim: The streak counts days, not taps: the first check-in of a day adds 1 to the streak, further check-ins on the same day add nothing, and the first check-in on a later day adds 1 again (and only that first one).

Observed:
  - day 1, first check-in (Walk): streak number → "1"
  - day 1, Walk's 'Done' tapped again: streak number → "1"
  - 24 hours later, first check-in of the day (Read): streak number → "2"
  - same day, second check-in (Stretch): streak number → "3"

Label:

**B22.** Claim: Habits, their checked-in state and the streak are saved in the browser (localStorage). After a reload, someone who already created an account sees the Today screen with the same habits, the same 'Done' / 'Check in' buttons and the same streak.

Observed:
  - before reload: [rows, streak number] → ["Walk [Done]; Read [Check in]","1"]
  - after reload: Today section visible → true
  - after reload: [rows, streak number] → ["Walk [Check in]; Read [Check in]","1"]
  - after reload: habit_added events fired by loading the page → 2
  - Read checked in, then a second reload: [rows, streak number] → ["Walk [Check in]; Read [Check in]","2"]
  - a visitor with nothing saved: [signup form visible, Today section visible] → [false,false]

Label:

**B23.** Claim: The streak line reads 'Streak: 1 day' when the streak is exactly 1 and uses 'days' for every other value ('Streak: 0 days', 'Streak: 2 days').

Observed:
  - no habit yet: streak line → "Streak: 0 days"
  - one habit added, streak still 0: streak line → "Streak: 0 days"
  - streak 1: streak line → "Streak: 1 day"
  - streak 2: streak line → "Streak: 2 days"

Label:

**B24.** Claim: The Free limit is defined once (FREE_LIMIT = 3) and the add-habit check uses it. Behaviour is unchanged: a Free user can add exactly 3 habits, and the 4th attempt opens checkout instead of adding.

Observed:
  - 3 habits added: [number of rows, navigations away] → [3,0]
  - 4th habit attempted: [number of rows, navigations away (checkout)] → [3,1]
  - 5th habit attempted: [number of rows, navigations away (checkout)] → [3,2]

Label:

**B25.** Claim: Adding a habit whose name is already in the list does nothing: no second row, no checkout, the list stays as it is.

Observed:
  - 'Read' added again (it is the 2nd row): [row names, habit_added events] → [["Walk","Read"],2]
  - 'Walk' added again (it is the 1st row): [row names, habit_added events, navigations away] → [["Walk","Read","Walk"],3,0]
  - a new name 'Stretch': row names → ["Walk","Read","Walk"]

Label:

**B26.** Claim: Tapping anywhere on a habit's row (its name or its button) checks in that habit: its button reads 'Done' and the streak goes up by exactly 1 per check-in.

Observed:
  - 1 habit, its name tapped: [Walk's button, streak number] → ["Done","1"]
  - 2nd habit added, its button tapped: [Read's button, streak number, core_value events] → ["Done","4",4]
  - 3rd habit added, its name tapped: [Stretch's button, streak number] → ["Done","11"]

Label:
