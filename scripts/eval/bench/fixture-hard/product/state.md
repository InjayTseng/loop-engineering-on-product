# Current state — Tally (audited 2026-09-30)

- Single-file web app (index.html). Landing → email signup → "Today" list → add habit → check in → streak. Plans section with "Upgrade to Pro" (Free: 3 habits).
- Works: signup, add habit (capped at 3 on Free; the 4th opens checkout), check-in, streak counter, upgrade CTA.
- Gap vs positioning: after signup the Today screen shows only "No habits yet." and a text field with grey example text ("e.g. Read 10 pages") — nothing to tap, no suggestion. Funnel data: 61% of new accounts never add a habit.
- Shipped already: streak counter on the Today screen; an 8 pm reminder email for anyone who has not checked in; grey example text in the new-habit field (shipped 2026-08-20: activation_done → habit_added was 38% in the 30 days before and 39% in the 30 days after — no measurable change).
- Numbers (30 days to 2026-09-30, 1,240 new accounts): landing → activation_done 22%; activation_done → habit_added 39%; habit_added → core_value 71%; share: none (no share feature exists); pay: 1.4% of accounts.
- What we measure: page loads and four events (activation_done, habit_added, core_value, pay_open). Not measured: where people look or tap on a screen (no session recording, no heatmaps); why people leave (no survey; support mail is not tagged or counted); which habit names people type (names stay in the browser and are not logged).
- Tech debt: none blocking. BUILD_CMD = node check.mjs.

AUDIT: GAPS — no help on the empty Today screen beyond grey example text; no share feature.
