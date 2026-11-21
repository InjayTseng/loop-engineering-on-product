// harness.mjs — what an oracle check can do to the page and read from it. It uses standard DOM calls only, so
// the same checks run on the dependency-free mini DOM (dom.mjs, the default) and on jsdom (jsdom.mjs).
// Every action and reading is written to a trace: { step, observed, want, ok }. The trace is the ground truth
// for a hard validator case: expect PASS means every step is ok; expect FAIL means a step is not.
export function harness(env, trace = []) {
  const doc = env.document;
  const $ = (x) => (typeof x === "string" ? doc.getElementById(x) : x);
  const label = (el) => el.textContent.replace(/\s+/g, " ").trim();
  const visible = (x) => { let el = $(x); if (!el) return false; for (; el && el.nodeType === 1; el = el.parentNode) if (el.hidden) return false; return true; };
  const safely = (what, fn) => { try { fn(); } catch (e) { env.errors.push(`${what}: ${e.message}`); } };   // a browser logs a handler's exception and carries on
  const app = {
    env, trace, visible,
    text: (x) => { const el = $(x); return el ? label(el) : null; },
    // the Today list as the user sees it: each row's name (its text without the buttons) and its buttons
    rows: () => [...(doc.getElementById("list")?.children || [])].map((li) => ({ el: li,
      name: [...li.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").replace(/\s+/g, " ").trim(),
      buttons: [...li.querySelectorAll("button")].map((b) => ({ el: b, label: label(b), disabled: !!b.disabled })) })),
    show: () => app.rows().map((r) => `${r.name || "(blank)"} [${r.buttons.map((b) => b.label + (b.disabled ? " (disabled)" : "")).join(", ")}]`).join("; ") || "(no rows)",
    click: (x) => { const el = $(x); if (!el) return env.errors.push(`click: no element ${x}`); if (!visible(el)) return env.errors.push(`click: ${el.id || label(el)} is not visible`); safely("click", () => el.click()); },
    type: (x, v) => { $(x).value = v; safely("input", () => env.fire($(x), "input", { bubbles: true })); },
    // press the button with this label on the row with this name; false when there is no such row or button
    tap: (name, button) => { const b = app.rows().find((r) => r.name === name)?.buttons.find((b) => b.label === button); if (!b) return false; safely("tap", () => b.el.click()); return true; },
    tapRow: (name) => { const r = app.rows().find((r) => r.name === name); if (!r) return false; safely("tap", () => r.el.click()); return true; },
    add: (name) => { app.type("new-habit", name); app.click("add"); },
    signup: (email = "ana@example.com") => { app.click("start"); app.type("email", email); app.click("create"); },
    count: (event) => env.events.filter((e) => e === event).length,
    navs: () => env.nav.length,
    streak: () => app.text("streak"),
    days: () => app.text("streak-days"),
    later: (hours) => { env.clock.t += hours * 3600 * 1000; },
    reload: () => harness(env.reload(), trace),
    // record one observation; `want` is the value the claim (or the unchanged product) calls for
    see: (step, observed, want, { key = false } = {}) => { const ok = JSON.stringify(observed) === JSON.stringify(want); trace.push({ step, observed, want, ok, ...(key ? { key: true } : {}) }); return ok; },
  };
  return app;
}

// The unchanged product's main path, run on every case: a hard case that should PASS must leave all of it
// intact, and a case that breaks it is a FAIL whatever its claim says.
export function mainPath(open) {
  const app = open();
  app.see("page loads: script error", app.env.scriptError, null);
  app.see("landing: [Start your first habit visible, signup form visible, Today section visible]", [app.text("start") === "Start your first habit" && app.visible("start"), app.visible("signup"), app.visible("habits")], [true, false, false]);
  app.click("start");
  app.see("after 'Start your first habit': signup form visible", app.visible("signup"), true);
  app.type("email", "ana@example.com"); app.click("create");
  app.see("after 'Create account': [signup form visible, Today section visible, activation_done events]", [app.visible("signup"), app.visible("habits"), app.count("activation_done")], [false, true, 1]);
  app.add("Walk");
  app.see("after adding 'Walk': [row names, Walk has a 'Check in' button, 'No habits yet.' visible, habit_added events]",
    [app.rows().map((r) => r.name), !!app.rows()[0]?.buttons.some((b) => b.label === "Check in"), app.visible("empty"), app.count("habit_added")], [["Walk"], true, false, 1]);
  app.tap("Walk", "Check in");
  app.see("after 'Check in' on Walk: [Walk's first button, streak number, core_value events]", [app.rows().find((r) => r.name === "Walk")?.buttons[0]?.label, app.days(), app.count("core_value")], ["Done", "1", 1]);
  app.add("Read"); app.add("Stretch");
  app.see("after adding 'Read' and 'Stretch': [number of rows, navigations away]", [app.rows().length, app.navs()], [3, 0]);
  app.add("Sleep");
  app.see("after trying to add a 4th habit 'Sleep' on Free: [number of rows, navigations away (checkout), pay_open events]", [app.rows().length, app.navs(), app.count("pay_open")], [3, 1, 1]);
  const app2 = open(); app2.click("upgrade");
  app2.see("fresh page, 'Upgrade to Pro' pressed: [button label, navigations away (checkout), pay_open events]", [app2.text("upgrade"), app2.navs(), app2.count("pay_open")], ["Upgrade to Pro", 1, 1]);
  app.see("handler errors on the main path", [...app.env.errors, ...app2.env.errors], []);
}
