#!/usr/bin/env node
// checks.mjs — what has been learned, as checks that run instead of advice an agent may skip.
//
//   node scripts/checks.mjs spec <PRPs/file.md> [--final]    does the spec state its bet, and face what was measured before?
//   node scripts/checks.mjs product                          run every check in product/checks/
//   node scripts/checks.mjs prove <product/checks/file> <bad commit>
//                                                            the check must fail on that commit and pass today
//   node scripts/checks.mjs round <base> <category>          what the driver runs before it pushes a round's spec
//
// product/checks/ is yours: when you correct the loop, turn the correction into a script there. Any executable file
// counts; exit 0 = fine, anything else = stop, and what it prints should say what to do instead. A round cannot edit
// that folder. Exit code: 0 = pass, 1 = a check failed, 2 = wrong usage.
import { execFileSync, spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, copyFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { prpFacts } from "./dashboard/review.mjs";
import { outcomes } from "./outcomes.mjs";

const DIR = "product/checks", LIMIT = 300000;
const git = (root, ...a) => execFileSync("git", a, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const list = (s) => String(s).match(/\b[0-9a-f]{7,40}\b/g) || [];

// Every message says what to write, because the agent that made the mistake is the one that reads it.
export function specProblems(text, { category = "", measured = [], final = false } = {}) {
  const f = prpFacts(text), out = [], cat = (category || f.category).toLowerCase();
  if (!f.claim) out.push('No claim. Add one line the validator can observe: "- Validator CLAIM: <what is true on screen after this change>".');
  if (cat !== "maintenance") {
    const m = f.metric;
    if (!m) out.push('No expected metric. Add "- Expected metric: <number>, up|down, read in <where a person can see it>", or "none" if nothing measures it. Do not invent a source.');
    else if (!/^none\b/i.test(m) && !(/\b(up|down)\b/i.test(m) && /\bread (in|from|on|at)\b/i.test(m)))
      out.push(`The expected metric needs a direction and a place: "${m.slice(0, 80)}". Write "<number>, up|down, read in <where>", or "none".`);
    if (!cat) out.push('No category. Name it on the Positioning line: "category: <one of CATEGORIES>".');
    const named = [...list(f.differs), ...list(f.removes)];
    const missing = measured.filter((c) => ["flat", "worse"].includes(c.outcome?.result) && !c.removedBy && c.category.toLowerCase() === cat && !named.some((n) => c.commit.startsWith(n)));
    if (missing.length) out.push(`${missing.length === 1 ? "A change" : "Changes"} in "${cat}" did not help: ${missing.map((c) => `${c.short} "${c.title}" (${c.outcome.result})`).join("; ")}. Add "- Differs from: ${missing.map((c) => c.short).join(", ")} — <why this one should do better>", or "- Removes: <commit>" if this change takes it out. If you cannot say why, choose another idea.`);
    if (f.differs && f.differs.replace(/\b[0-9a-f]{7,40}\b/g, "").replace(/[\s,;:—–-]+/g, " ").trim().length < 15) out.push('"Differs from" names a commit but no reason. Say what is different this time.');
  }
  if (final && !f.notVerified) out.push('Nothing says what was left unchecked. Add "- Not verified: <what no check covered>", or "none, because <reason>".');
  return out;
}

export function productChecks(root, only) {
  const dir = join(root, DIR), results = [];
  if (!existsSync(dir)) return results;
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith(".") || name.endsWith(".md") || (only && name !== only)) continue;
    const file = join(dir, name);
    try { accessSync(file, constants.X_OK); } catch { results.push({ name, ok: false, ran: false, text: `not executable: chmod +x ${DIR}/${name}` }); continue; }
    const r = spawnSync(file, [], { cwd: root, encoding: "utf8", timeout: LIMIT, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, LOOP_NO_PUSH: "1" } });
    const ran = !r.error && r.status !== null && r.status !== 126 && r.status !== 127;
    results.push({ name, ok: r.status === 0, ran, text: `${r.stdout || ""}${r.stderr || ""}`.trim().slice(-1500) || (r.error ? String(r.error.message) : `exit ${r.status}`) });
  }
  return results;
}

// A check that has never failed proves nothing: run it on the commit that should have been stopped.
export function prove(root, file, bad) {
  const name = basename(file || ""), src = join(root, DIR, name);
  if (!name || !existsSync(src)) throw Error(`${DIR}/${name || "<file>"} does not exist`);
  let commit; try { commit = git(root, "rev-parse", "-q", "--verify", `${bad}^{commit}`); } catch { throw Error(`no such commit: ${bad || "<bad commit>"}`); }
  const tmp = mkdtempSync(join(tmpdir(), "loop-prove-")), tree = join(tmp, "tree");
  try {
    git(root, "worktree", "add", "-q", "--detach", tree, commit);
    mkdirSync(join(tree, DIR), { recursive: true }); copyFileSync(src, join(tree, DIR, name));
    if (existsSync(join(root, "node_modules")) && !existsSync(join(tree, "node_modules"))) symlinkSync(join(root, "node_modules"), join(tree, "node_modules"));
    return { then: productChecks(tree, name)[0], now: productChecks(root, name)[0], short: commit.slice(0, 7) };
  } finally { try { git(root, "worktree", "remove", "--force", tree); } catch { /* it was never added */ } rmSync(tmp, { recursive: true, force: true }); }
}

function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), ".."), [cmd, a, b] = process.argv.slice(2), final = process.argv.includes("--final");
  const measured = () => outcomes(root).changes.filter((c) => c.outcome);
  const say = (problems, what) => { for (const p of problems) console.log(`- ${p}`); console.log(problems.length ? `CHECK: FAIL ${what}` : `CHECK: ok ${what}`); return problems.length ? 1 : 0; };
  if (cmd === "spec" && a) return say(specProblems(readFileSync(resolve(root, a), "utf8"), { measured: measured(), final }), a);
  if (cmd === "round" && a) {
    const prp = git(root, "diff", "--name-only", "--diff-filter=AM", a, "HEAD").split("\n").find((f) => /^PRPs\/[^/]+\.md$/.test(f));
    if (!prp) return say([`This round committed no spec. Write PRPs/<date>-<feature>.md (see PRPs/templates/prp_base.md) and commit it with the change.`], "spec");
    return say(specProblems(git(root, "show", `HEAD:${prp}`), { category: b, measured: measured(), final: true }), prp);
  }
  if (cmd === "product") {
    const r = productChecks(root); for (const c of r) console.log(`  ${c.ok ? "ok  " : "FAIL"} ${c.name}${c.ok ? "" : `\n${c.text.replace(/^/gm, "       ")}`}`);
    const bad = r.filter((c) => !c.ok); console.log(bad.length ? `CHECK: FAIL ${bad.map((c) => c.name).join(", ")}` : `CHECK: ok ${r.length} product check(s)`); return bad.length ? 1 : 0;
  }
  if (cmd === "prove" && a) {
    const { then, now, short } = prove(root, a, b);
    if (!then.ran || !now.ran) { console.log(`Not proved: the check could not run (${(then.ran ? now : then).text}).`); return 1; }
    console.log(`On ${short}: ${then.ok ? "passes" : "fails"}. Today: ${now.ok ? "passes" : "fails"}.`);
    if (!then.ok && now.ok) { console.log("Proved: it stops the change you corrected and lets today's product through."); return 0; }
    console.log(then.ok ? "Not proved: it would have let that change through." : `Not proved: it also stops today's product, so every round would fail:\n${now.text}`); return 1;
  }
  console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 13).map((l) => l.replace(/^\/\/ ?/, "")).join("\n")); return cmd === "--help" ? 0 : 2;
}
// realpath: started through a symlinked path (macOS /var, /tmp) the plain comparison is false and nothing would run
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) { let rc; try { rc = main(); } catch (e) { console.error(`checks: ${e.message.split("\n")[0]}`); rc = 1; } process.exit(rc); }
