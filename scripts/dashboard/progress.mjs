// progress.mjs — how far the setup is, for the person who is waiting: .loop/setup.json, shown by the dashboard before the
// first run and printed by /factory. It is only a display: whether a repo is ready is decided by doctor.sh and the driver.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const STEPS = [["project", "Look at the project"], ["check", "Find a check that proves it works"], ["audit", "Audit the product as it is today"],
  ["direction", "Draft the direction"], ["confirm", "You confirm"]];
export const STATUS = ["doing", "done", "needs-you"];
const file = (root) => join(root, ".loop/setup.json");

export function progress(root) {
  let saved = {}; try { saved = JSON.parse(readFileSync(file(root), "utf8")); } catch { return null; }
  return STEPS.map(([id, label]) => { const s = saved?.[id] || {}; return { id, label, status: STATUS.includes(s.status) ? s.status : "waiting", note: String(s.note || "").slice(0, 200), at: s.at || "" }; });
}
export function mark(root, id, status, note = "") {
  if (!STEPS.some(([k]) => k === id) || !STATUS.includes(status)) throw new Error(`progress: <${STEPS.map(([k]) => k).join("|")}> <${STATUS.join("|")}> ["note"]`);
  let saved = {}; try { saved = JSON.parse(readFileSync(file(root), "utf8")) || {}; } catch { /* the first step */ }
  saved[id] = { status, note, at: new Date().toISOString() };
  mkdirSync(join(root, ".loop"), { recursive: true });
  writeFileSync(`${file(root)}.new`, JSON.stringify(saved)); renameSync(`${file(root)}.new`, file(root));   // never half a file for the page
}
export const clear = (root) => rmSync(file(root), { force: true });
export const text = (steps) => (steps || []).map((s) => `${{ done: "✓", doing: "…", "needs-you": "?", waiting: "·" }[s.status]} ${s.label}${s.note ? `: ${s.note}` : ""}`).join("\n");
