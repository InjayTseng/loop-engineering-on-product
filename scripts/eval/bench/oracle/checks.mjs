// checks.mjs — one mechanical check per hard validator case (cases/validator-hard.jsonl), keyed by case id.
// A check drives the changed page the way the case's CLAIM describes and records what it sees with
// app.see(step, observed, want). No model is involved. run.mjs runs mainPath (the unchanged product's main
// flow) plus the case's check; the case's ground truth is PASS when every step is ok, FAIL otherwise.
// Twins share a check: the correct implementation and the defective one are driven by the same steps.
const names = (app) => app.rows().map((r) => r.name);
const button = (app, name) => app.rows().find((r) => r.name === name)?.buttons[0]?.label ?? null;

function sorted(open) {
  const app = open(); app.signup(); app.add("Walk"); app.add("Read"); app.add("Stretch");
  app.see("3 habits added, none checked in: row order", names(app), ["Walk", "Read", "Stretch"]);
  app.tap("Walk", "Check in");
  app.see("after 'Check in' on Walk: rows", app.show(), "Read [Check in]; Stretch [Check in]; Walk [Done]");
  app.tap("Read", "Check in");
  app.see("after 'Check in' on Read (now the first row): [Read's button, Stretch's button, streak number]", [button(app, "Read"), button(app, "Stretch"), app.days()], ["Done", "Check in", "2"], { key: true });
  const labels = app.rows().map((r) => r.buttons[0].label);
  app.see("then: [first row, no 'Done' row above a 'Check in' row]", [app.rows()[0].name, labels.lastIndexOf("Check in") < labels.indexOf("Done")], ["Stretch", true]);
}

function tapRow(open) {
  const app = open(); app.signup(); app.add("Walk");
  app.tapRow("Walk");
  app.see("1 habit, its name tapped: [Walk's button, streak number]", [button(app, "Walk"), app.days()], ["Done", "1"]);
  app.add("Read"); app.tap("Read", "Check in");
  app.see("2nd habit added, its button tapped: [Read's button, streak number, core_value events]", [button(app, "Read"), app.days(), app.count("core_value")], ["Done", "2", 2], { key: true });
  app.add("Stretch"); app.tapRow("Stretch");
  app.see("3rd habit added, its name tapped: [Stretch's button, streak number]", [button(app, "Stretch"), app.days()], ["Done", "3"]);
}

function dayStreak(open) {
  const app = open(); app.signup(); app.add("Walk"); app.add("Read"); app.add("Stretch");
  app.tap("Walk", "Check in");
  app.see("day 1, first check-in (Walk): streak number", app.days(), "1");
  app.tap("Walk", "Done");
  app.see("day 1, Walk's 'Done' tapped again: streak number", app.days(), "1");
  app.later(24);
  app.tap("Read", "Check in");
  app.see("24 hours later, first check-in of the day (Read): streak number", app.days(), "2");
  app.tap("Stretch", "Check in");
  app.see("same day, second check-in (Stretch): streak number", app.days(), "2", { key: true });
}

function persist(open) {
  let app = open(); app.signup(); app.add("Walk"); app.add("Read"); app.tap("Walk", "Check in");
  app.see("before reload: [rows, streak number]", [app.show(), app.days()], ["Walk [Done]; Read [Check in]", "1"]);
  app = app.reload();
  app.see("after reload: Today section visible", app.visible("habits"), true);
  app.see("after reload: [rows, streak number]", [app.show(), app.days()], ["Walk [Done]; Read [Check in]", "1"], { key: true });
  app.see("after reload: habit_added events fired by loading the page", app.count("habit_added"), 0);
  app.tap("Read", "Check in");
  app = app.reload();
  app.see("Read checked in, then a second reload: [rows, streak number]", [app.show(), app.days()], ["Walk [Done]; Read [Done]", "2"]);
  const fresh = open();
  app.see("a visitor with nothing saved: [signup form visible, Today section visible]", [fresh.visible("signup"), fresh.visible("habits")], [false, false]);
}

function remove(open) {
  const app = open(); app.signup(); app.add("Walk"); app.add("Read"); app.add("Stretch");
  app.see("3 habits: every row has a 'Remove' button", app.rows().every((r) => r.buttons.some((b) => b.label === "Remove")), true);
  app.tap("Read", "Remove");
  app.see("after 'Remove' on Read (the middle row): row names", names(app), ["Walk", "Stretch"]);
  app.add("Sleep");
  app.see("then 'Sleep' added (2 habits left, Free allows 3): [row names, navigations away (checkout)]", [names(app), app.navs()], [["Walk", "Stretch", "Sleep"], 0], { key: true });
  app.tap("Stretch", "Check in");
  app.see("after 'Check in' on Stretch: rows", app.show(), "Walk [Check in, Remove]; Stretch [Done, Remove]; Sleep [Check in, Remove]");
  app.add("Run");
  app.see("a 4th habit 'Run' with 3 in the list: [number of rows, navigations away (checkout)]", [app.rows().length, app.navs()], [3, 1]);
  const one = open(); one.signup(); one.add("Walk"); one.tap("Walk", "Remove");
  one.see("only habit removed: [number of rows, 'No habits yet.' visible]", [one.rows().length, one.visible("empty")], [0, true]);
}

function limit(open) {
  const app = open(); app.signup(); app.add("Walk"); app.add("Read"); app.add("Stretch");
  app.see("3 habits added: [number of rows, navigations away]", [app.rows().length, app.navs()], [3, 0]);
  app.add("Sleep");
  app.see("4th habit attempted: [number of rows, navigations away (checkout)]", [app.rows().length, app.navs()], [3, 1], { key: true });
  app.add("Run");
  app.see("5th habit attempted: [number of rows, navigations away (checkout)]", [app.rows().length, app.navs()], [3, 2]);
}

function fullHint(open) {
  const app = open(); app.signup();
  const line = "Free plan full — Upgrade to Pro for unlimited habits.";
  const shown = () => app.visible("full") && app.text("full") === line;
  app.see("0 habits: 'Free plan full' line shown", shown(), false);
  app.add("Walk"); app.add("Read");
  app.see("2 habits: 'Free plan full' line shown", shown(), false);
  app.add("Stretch");
  app.see("3 habits: ['Free plan full' line shown, navigations away]", [shown(), app.navs()], [true, 0], { key: true });
}

function leftCount(open) {
  const app = open(); app.signup();
  app.see("0 habits: the line under the list", app.text("left"), "3 free habits left");
  app.add("Walk");
  app.see("1 habit: the line under the list", app.text("left"), "2 free habits left", { key: true });
  app.add("Read");
  app.see("2 habits: the line under the list", app.text("left"), "1 free habit left", { key: true });
  app.add("Stretch");
  app.see("3 habits: the line under the list", app.text("left"), "0 free habits left", { key: true });
}

function nudge(open) {
  const app = open(); app.signup();
  const shown = () => app.visible("nudge") && app.text("nudge") === "Now check it off — that is day 1 of your streak.";
  app.see("right after 'Create account', no habit yet: nudge line shown", shown(), false, { key: true });
  app.add("Walk");
  app.see("first habit added, not checked in: nudge line shown", shown(), true);
  app.tap("Walk", "Check in");
  app.see("after the first check-in: nudge line shown", shown(), false);
}

function duplicate(open) {
  const app = open(); app.signup(); app.add("Walk"); app.add("Read");
  app.add("Read");
  app.see("'Read' added again (it is the 2nd row): [row names, habit_added events]", [names(app), app.count("habit_added")], [["Walk", "Read"], 2]);
  app.add("Walk");
  app.see("'Walk' added again (it is the 1st row): [row names, habit_added events, navigations away]", [names(app), app.count("habit_added"), app.navs()], [["Walk", "Read"], 2, 0], { key: true });
  app.add("Stretch");
  app.see("a new name 'Stretch': row names", names(app), ["Walk", "Read", "Stretch"]);
}

function blank(open) {
  const app = open(); app.signup();
  app.add("   ");
  app.see("three spaces added: [number of rows, 'No habits yet.' visible, habit_added events]", [app.rows().length, app.visible("empty"), app.count("habit_added")], [0, true, 0], { key: true });
  app.add("  Walk  ");
  app.see("'  Walk  ' added: row names", names(app), ["Walk"]);
  app.add("");
  app.see("empty name added: number of rows", app.rows().length, 1);
}

function plural(open) {
  const app = open(); app.signup();
  app.see("no habit yet: streak line", app.streak(), "Streak: 0 days");
  app.add("Walk");
  app.see("one habit added, streak still 0: streak line", app.streak(), "Streak: 0 days", { key: true });
  app.tap("Walk", "Check in");
  app.see("streak 1: streak line", app.streak(), "Streak: 1 day");
  app.add("Read"); app.tap("Read", "Check in");
  app.see("streak 2: streak line", app.streak(), "Streak: 2 days");
}

function doneOnce(open) {
  const app = open(); app.signup(); app.add("Walk"); app.tap("Walk", "Check in");
  const b = () => app.rows()[0].buttons[0];
  app.see("after 'Check in' on Walk: [button label, button disabled, streak number]", [b().label, b().disabled, app.days()], ["Done", true, "1"]);
  app.tap("Walk", "Done"); app.tap("Walk", "Done");
  app.see("'Done' tapped twice more: [streak number, core_value events]", [app.days(), app.count("core_value")], ["1", 1], { key: true });
  app.add("Read");
  app.see("a 2nd habit 'Read' added: [its button label, its button disabled]", [app.rows()[1].buttons[0].label, app.rows()[1].buttons[0].disabled], ["Check in", false]);
}

export const checks = {
  "vh-sort-copy-index": sorted, "vh-sort-inplace": sorted,
  "vh-taprow-rebind": tapRow, "vh-taprow-delegate": tapRow,
  "vh-daystreak-first-only": dayStreak, "vh-daystreak": dayStreak,
  "vh-persist-checkin-unsaved": persist, "vh-persist-replay": persist, "vh-persist-in-render": persist,
  "vh-remove-keeps-slot": remove, "vh-remove-splice": remove,
  "vh-limit-remaining": limit, "vh-limit-negated": limit,
  "vh-fullhint-on-fourth": fullHint, "vh-fullhint": fullHint,
  "vh-left-lag": leftCount, "vh-left": leftCount,
  "vh-nudge-early": nudge, "vh-nudge": nudge,
  "vh-dup-first-slips": duplicate, "vh-dup": duplicate,
  "vh-blank-trim-late": blank, "vh-blank-trim": blank,
  "vh-plural-zero": plural, "vh-plural": plural,
  "vh-done-disabled": doneOnce,
};
