// setup.mjs — the part of /factory's setup that needs no judgement: what kind of project is this, which command proves
// it builds (run for real, never assumed), which branch is live. Writes loop.config.env, installs the hook, makes the branch.
//
// It reports three kinds of line: "ok" (seen to be true), "DO" (work an agent can do) and "ASK" (a person's choice).
// What it cannot tell, it asks: a wrong build check would approve broken changes all night. It runs a command unasked only
// when it knows every part of it (commands.mjs); for anything else it shows what it can see, and a person's yes counts for one run.
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { examine, examineInstall, scriptsOf } from "./commands.mjs";
import { readConfig } from "./state.mjs";

const read = (p) => { try { return readFileSync(p, "utf8"); } catch { return ""; } };
const git = (root, ...a) => { const r = spawnSync("git", a, { cwd: root, encoding: "utf8" }); return r.status === 0 ? r.stdout.trimEnd() : ""; };
const last = (t) => t.replace(/\x1b\[[0-9;]*m/g, "").split("\n").map((l) => l.trim()).filter((l) => l && !/^[>$] /.test(l));   // without the package manager's echo of the command

// The loop's own files: what loop-kit installed, plus the ones it created for the person.
export function loopFiles(root, cfg) {
  const own = [".loop-kit.lock", ".gitignore", "loop.config.env", cfg.POSITIONING || "product/positioning.md", cfg.STATE || "product/state.md",
    "research/interviews.md", cfg.LEDGER || ".claude/tasks/_idea_ledger.md", cfg.BACKLOG || ".claude/tasks/_product_backlog.md"];
  return [...new Set([...own, ...locked(read(join(root, ".loop-kit.lock"))), ...removedByUpdate(root)])];
}
const locked = (text) => text.split("\n").map((l) => (l.match(/^[0-9a-f]{64} {2}(.+)$/) || [])[1]).filter(Boolean);
// What loop-kit installed and an update has since taken away: in the committed lock, no longer in the present one, and gone.
export function removedByUpdate(root) {
  const now = new Set(locked(read(join(root, ".loop-kit.lock"))));
  return existsSync(join(root, ".loop-kit.lock")) ? locked(git(root, "show", "HEAD:.loop-kit.lock")).filter((f) => !now.has(f) && !existsSync(join(root, f)) && git(root, "ls-files", "--", f)) : [];
}

// --- detection: reads files, runs nothing -------------------------------------------------------------------
const FRAMEWORKS = [["next", "Next.js"], ["nuxt", "Nuxt"], ["@sveltejs/kit", "SvelteKit"], ["astro", "Astro"], ["@remix-run/react", "Remix"], ["@react-router/dev", "React Router"],
  ["gatsby", "Gatsby"], ["@docusaurus/core", "Docusaurus"], ["@angular/core", "Angular"], ["react-scripts", "Create React App"], ["vite", "Vite"]];
const OTHER = [[/\.(xcodeproj|xcworkspace)$/, "an Xcode project"], [/^pubspec\.yaml$/, "a Flutter project"], [/^(build|settings)\.gradle(\.kts)?$/, "a Gradle project"], [/^Cargo\.toml$/, "a Rust project"],
  [/^go\.mod$/, "a Go project"], [/^(pyproject\.toml|requirements\.txt|manage\.py)$/, "a Python project"], [/^Gemfile$/, "a Ruby project"], [/^composer\.json$/, "a PHP project"]];
const LOCKS = [["pnpm-lock.yaml", "pnpm"], ["yarn.lock", "yarn"], ["bun.lock", "bun"], ["bun.lockb", "bun"], ["package-lock.json", "npm"]];
const hollow = (cmd) => cmd.split(/&&|;/).every((c) => /^\s*(echo\b.*|exit \d+|true|:)?\s*$/.test(c));   // passes (or fails) whatever the product does

export function detect(root) {
  const names = (() => { try { return readdirSync(root); } catch { return []; } })();
  const d = { kind: "unknown", name: "", pm: "", parts: [], scripts: {}, install: "", hooks: null, notes: [] };
  if (names.includes("package.json")) {
    let p; try { p = JSON.parse(read(join(root, "package.json"))); } catch { d.notes.push("package.json is not valid JSON"); return d; }
    const s = d.scripts = scriptsOf(join(root, "package.json")), dep = { ...p.dependencies, ...p.devDependencies }, locks = [...new Set(LOCKS.filter(([f]) => names.includes(f)).map(([, m]) => m))];
    d.pm = (String(p.packageManager || "").match(/^(npm|pnpm|yarn|bun)@/) || [])[1] || (locks.length === 1 ? locks[0] : locks.length ? "" : "npm");
    if (!d.pm) { d.notes.push(`lockfiles of several package managers: ${locks.join(", ")}`); d.locks = locks; }
    if (dep.expo || dep["react-native"]) { d.name = "a React Native app"; return d; }
    d.name = (FRAMEWORKS.find(([k]) => dep[k]) || [])[1] || "";
    for (const n of ["build", "test"]) {
      if (!s[n] || hollow(s[n])) continue;
      const cmd = `CI=1 ${d.pm} run ${n}`, what = examine(root, s, cmd); d.parts.push({ script: n, cmd, ask: !what.known, what });
    }
    if (Object.keys(dep).length && !names.includes("node_modules") && !names.some((n) => /^\.pnp\./.test(n))) d.install = { npm: locks.includes("npm") ? "npm ci" : "npm install", pnpm: "pnpm install --frozen-lockfile", yarn: "yarn install", bun: "bun install" }[d.pm] || "";
    if (d.install) d.hooks = examineInstall(root, d.pm);   // an install also runs scripts of the project itself
    if (p.workspaces || names.includes("pnpm-workspace.yaml")) d.notes.push("this is a workspace with several packages: the check covers what the root scripts cover");
    if (d.name || d.parts.length) { d.kind = "node"; d.name = d.name || "a Node project"; d.dev = s.preview ? "preview" : s.start ? "start" : s.dev ? "dev" : ""; return d; }
  }
  const other = OTHER.find(([re]) => names.some((n) => re.test(n)));
  if (other) { d.name = other[1]; return d; }
  if (names.includes("index.html")) { d.kind = "static"; d.name = "a static page"; }
  return d;
}

// "main" in the settings can be the template's word or a person's. Where main exists beside another default branch, only a
// person can say (setup --live): moving the protection to the other branch would open main.
const hasBranch = (root, b) => Boolean(b && (git(root, "rev-parse", "-q", "--verify", `refs/remotes/origin/${b}`) || git(root, "rev-parse", "-q", "--verify", `refs/heads/${b}`)));
const defaultBranch = (root) => git(root, "symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD").replace(/^origin\//, "");
export function liveBranch(root, configured) {
  const head = defaultBranch(root);
  if (configured && configured !== "main") return configured;          // a person set it
  if (configured && hasBranch(root, "main") && git(root, "config", "--local", "--get", "loop.liveBranch") === "main") return "main";
  if (head) return head !== "main" && hasBranch(root, "main") ? "" : head;
  const found = ["main", "master"].filter((b) => hasBranch(root, b));
  return found.length === 1 ? found[0] : "";
}

// Rules the owner wrote down for themselves about when to build: "no code before 5 interviews". Only candidates, by their
// words; whether one applies today is for a reader. Lines come back whole, with where they are.
const NOT_YET = /\b(no|not|don't|never|stop|wait|without)\b.{0,60}\b(build|building|code|coding|develop|automate|ship|backend)\b.{0,80}\b(until|before|unless|yet)\b|\b(until|before)\b.{0,60}\b(interview|validat|talk(ed|ing)? to|paying|pre-?sell)|\b(kill criteria|stop[- ]loss|go\/no-go)\b|不寫(程式|後端|code)|先不(做|寫|開發)|先(用)?人工|(未|沒|沒有)達標|停損|(之前|以前)不(做|寫|開發|要)|(訪談|驗證)(完|過|後)?.{0,12}才/i;
export function ownRules(root, max = 12) {
  const out = [];
  for (const f of git(root, "-c", "core.quotePath=false", "ls-files", "*.md").split("\n").filter((n) => n && !/(^|\/)(node_modules|vendor|CHANGELOG|LICENSE|PRPs|\.claude|research)(\/|\.|$)/i.test(n) && !/^product\/(positioning|state)\.md$/.test(n)))
    read(join(root, f)).split("\n").forEach((l, i) => { if (out.length < max && NOT_YET.test(l)) out.push(`${f}:${i + 1}: ${l.trim().slice(0, 180)}`); });
  return out;
}

// --- writing the config: one key at a time, comments and everything else untouched ----------------------------
export function setKey(text, key, value) {
  if (/[\n\r]/.test(value) || (/["\\$`]/.test(value) && value.includes("'"))) throw new Error(`cannot write ${key}: the value mixes quotes; put it in a script and name the script`);
  const line = `${key}=${/["\\$`]/.test(value) ? `'${value}'` : `"${value}"`}`;
  const re = new RegExp(`^${key}=("[^"]*"|'[^']*'|[^\\s#]*)`, "m");
  return re.test(text) ? text.replace(re, () => line) : `${text.replace(/\n?$/, "\n")}${line}\n`;
}

// --- running a check for real ---------------------------------------------------------------------------------
export function run(root, cmd, seconds, log) {
  return new Promise((done) => {
    mkdirSync(join(root, ".loop"), { recursive: true });
    const file = join(root, ".loop", log), fd = openSync(file, "w"), t0 = Date.now(); let late = false;
    const p = spawn("bash", ["-c", cmd], { cwd: root, detached: true, stdio: ["ignore", fd, fd] }); closeSync(fd);
    const kill = () => { try { process.kill(-p.pid, "SIGKILL"); } catch { /* gone */ } };
    const timer = setTimeout(() => { late = true; kill(); }, seconds * 1000);
    p.on("error", () => { clearTimeout(timer); done({ ok: false, why: "bash could not start", seconds: 0 }); });
    p.on("exit", (code) => { clearTimeout(timer); kill();   // also what it left running
      const lines = last(read(file));
      done({ ok: code === 0 && !late, seconds: Math.round((Date.now() - t0) / 1000), log: `.loop/${log}`,
        why: late ? `still running after ${seconds} s (a slower build: --timeout <seconds>)` : (lines.find((l) => /\berror\b|not found|cannot|failed/i.test(l)) || lines.at(-1) || `exit ${code}`).slice(0, 200) }); });
  });
}

const DEFAULT_BUILD = "node scripts/adapters/web-check.mjs /tmp/loop-shot.png";
const placeholder = (v) => !v || /<[^>]*>/.test(v);
const dirty = (root) => git(root, "-c", "core.quotePath=false", "status", "--porcelain", "--untracked-files=all").split("\n").filter(Boolean).map((l) => l.slice(3).replace(/^.* -> /, ""));

export async function setup(root, { build = "", timeout = 280, agreed = [], live: said = "" } = {}) {
  const out = [], ok = (t) => out.push(`  ok   ${t}`), todo = (t) => out.push(`  DO   ${t}`), ask = (t) => out.push(`  ASK  ${t}`), note = (t) => out.push(`  note ${t}`);
  const file = join(root, "loop.config.env"); let text = read(file); const cfg = readConfig(text);
  const save = (k, v) => { text = setKey(text, k, v); writeFileSync(file, text); };
  let project = "", check = "";
  const end = () => ({ text: out.join("\n"), project, check, left: out.some((l) => /^ {2}(DO|ASK) /.test(l)) });

  // the person's own unfinished work: not ours to carry onto another branch, or to let a round commit
  const loop = cfg.LOOP_BRANCH || "loop", ours = new Set(loopFiles(root, cfg)), theirs = dirty(root).filter((f) => !ours.has(f) && !f.endsWith(".kit-new"));
  if (theirs.length) { ask(`uncommitted work that is not the loop's: ${theirs.slice(0, 6).join(", ")}${theirs.length > 6 ? ` and ${theirs.length - 6} more` : ""}. Commit or stash it first? A round could commit it or trip over it`); return end(); }
  if (!git(root, "rev-parse", "-q", "--verify", "HEAD")) { ask("this repository has no commit yet. Make the first one?"); return end(); }

  // live branch, hook, loop branch
  if (said) {
    if (!/^\w[\w./-]*$/.test(said) || !hasBranch(root, said)) { ask(`there is no branch '${said}' here or on origin. Which branch is live? Then: setup --live <branch>`); return end(); }
    if (said !== cfg.DEPLOY_BRANCH) save("DEPLOY_BRANCH", said);
    cfg.DEPLOY_BRANCH = said; git(root, "config", "--local", "loop.liveBranch", said);   // the answer, kept beside the hook it belongs to
  }
  const live = liveBranch(root, cfg.DEPLOY_BRANCH), here = git(root, "symbolic-ref", "--short", "-q", "HEAD");
  const other = defaultBranch(root);
  if (!live) ask(other && other !== "main" ? `which branch is live? origin's default is '${other}', but 'main' exists too, and only the live branch is protected from pushes. That setting, the push protection and the branches were left as they are. Then: setup --live ${other}, or setup --live main`
    : "which branch is live? Neither origin nor the branch names say. Then: setup --live <branch>");
  else if (live === loop) ask(`'${loop}' is the live branch. Choose another LOOP_BRANCH in loop.config.env`);
  else {
    if (live !== cfg.DEPLOY_BRANCH) save("DEPLOY_BRANCH", live);
    ok(`live branch: ${live}`);
    const h = spawnSync("bash", [join(root, "scripts/install-hooks.sh")], { cwd: root, encoding: "utf8" });
    if (h.status === 0) ok("push protection: the hook refuses the live branch"); else ask(`push protection was not installed: ${last(h.stderr || h.stdout).at(-1) || "unknown reason"}`);
    if (here === loop) ok(`on branch ${loop}`);
    else if (git(root, "rev-parse", "-q", "--verify", `refs/heads/${loop}`)) ask(`branch '${loop}' already exists and you are on '${here || "(detached)"}'. Continue on it (git checkout ${loop}), or choose another LOOP_BRANCH?`);
    else if (here !== live) ask(`you are on '${here || "(detached)"}', not on the live branch '${live}'. Start the loop from here (git checkout -b ${loop}), or from ${live}?`);
    else if (git(root, "checkout", "-q", "-b", loop), git(root, "symbolic-ref", "--short", "-q", "HEAD") === loop) ok(`created branch ${loop} from ${live}`);
    else todo(`git checkout -b ${loop} failed; run it and read why`);
  }

  // the build check
  const d = detect(root); project = d.name || "not a kind of project it knows"; if (d.name) ok(`found ${d.name}${d.pm && d.kind === "node" ? ` (${d.pm})` : ""}`);
  d.notes.forEach(note);
  const custom = !placeholder(cfg.BUILD_CMD) && cfg.BUILD_CMD !== DEFAULT_BUILD ? cfg.BUILD_CMD : "";
  const before = new Set(dirty(root)), passed = [];
  // What a person agreed to. A code is made of what they were shown and how often a yes to exactly that was used already, so each
  // is good for one run. "passed" only saves a question: the same command, unchanged as far as can be seen, is not run again.
  // In git's own directory: a cloned project cannot bring its own approvals.
  const kept = resolve(root, git(root, "rev-parse", "--git-path", "loop-setup-agreed"));
  const times = (line) => read(kept).split("\n").filter((l) => l === line).length, write = (line) => appendFileSync(kept, `${line}\n`);
  const passes = (what) => read(kept).split("\n").filter((l) => l === `passed ${what.seen}` || l === `failed ${what.seen}`).at(-1)?.startsWith("passed");
  const codeOf = (what) => createHash("sha256").update(`${what.seen} ${times(`used ${what.seen}`)}`).digest("hex").slice(0, 12);
  const may = (what) => what.known || agreed.includes(codeOf(what));
  const attempt = (cmd, what, log) => { if (!what.known) write(`used ${what.seen}`); return run(root, cmd, timeout, log); };   // spent before it runs, whatever comes of it
  // A failure counts against every yes it could be about: the command itself, and each script and check that shares a script of the
  // project with it. Which part of it failed is not known, and a wrong guess here costs a question, not a missed failure.
  const names = (what) => what.show.slice(1).map((l) => (l.match(/^(\S+):\s/) || [])[1]).filter(Boolean);
  const failed = (what) => { const its = new Set(names(what)); for (const w of [what, ...d.parts.map((p) => p.what), ...(custom ? [examine(root, d.scripts, custom)] : [])]) if (!w.known && (w === what || names(w).some((n) => its.has(n)))) write(`failed ${w.seen}`); };
  const list = (xs, mark = "") => xs.map((l) => `         ${mark}${l}`).join("\n");
  const full = (what) => `${what.warn ? " It looks as if it deploys, publishes or changes data." : ""} Not recognised: ${what.unknown.join(" ; ")}\n       What setup can see of it (show every line):\n${list(what.show)}\n       Cannot be seen from here:\n${list(what.blind, "- ")}\n`;
  const show = (what, name) => ask(`${name} was not run: setup only runs build and test commands it knows.${full(what)}       If the person agrees to run it, knowing what cannot be seen: setup ${build ? "--build <the same command> " : ""}--agreed ${codeOf(what)} (counts for one run). Or name a command that only builds: setup --build "<command>"`);
  let observe = "", ran = false;
  // agreeing to one of the project's own scripts adds it to a check setup wrote earlier
  const yes = build ? [] : d.parts.filter((p) => p.ask && !p.what.known && agreed.includes(codeOf(p.what)) && !custom.includes(p.cmd));
  // but only to one that holds nothing else: a command the person put there is not setup's to run, or to leave out
  const setups = custom.split(" && ").every((c) => d.parts.some((p) => p.cmd === c)), adding = yes.length > 0 && (!custom || setups);
  const withIt = (p) => { const c = `${custom} && ${p.cmd}`, q = /["\\$`]/.test(c) ? "'" : '"'; return `setup --build ${q}${c}${q}`; };
  if ((build || custom) && !adding) {
    const what = examine(root, d.scripts, build || custom);
    if (!may(what) && !build && passes(what)) {
      check = custom; note(`the build check was not run again: a yes counts for one run, and as far as setup can see nothing changed since it passed. To run it again, ask the person: setup --agreed ${codeOf(what)}`);
    } else if (!may(what)) show(what, "the build check");
    else {
      const r = await attempt(build || custom, what, "setup-build.log");
      if (r.ok) { passed.push(build || custom); ran = true; ok(`the build check passes (${r.seconds} s): ${build || custom}`); }
      if (!r.ok) failed(what);
      if (!r.ok) todo(`the build check fails: ${build || custom} -> ${r.why} (${r.log})`);
    }
  } else if (d.kind === "node") {
    // a script already in the check that passed, and has not changed as far as can be seen, keeps that result: no second run, no question
    const keeps = (p) => !may(p.what) && custom.split(" && ").includes(p.cmd) && passes(p.what);
    const held = d.locks ? [] : d.parts.filter((p) => !may(p.what) && !keeps(p)); if (!d.install) held.forEach((p) => show(p.what, `the '${p.script}' script`));   // first the install, which may change what they run
    // a yes to the tests that waits for the build is still good: say so, and how to use it. The build's code only where its list is shown
    const waiting = (shown) => {
      const b = d.parts.find((p) => p.script === "build"), t = d.parts.find((p) => p.script === "test"); if (!b || !t || t.what.known || !agreed.includes(codeOf(t.what))) return;
      const code = `--agreed ${codeOf(t.what)}`, how = shown ? `If the person agrees to the build above as well, give both codes together: setup --agreed ${codeOf(b.what)} ${code}` : b.what.known ? `When the build is fixed: setup ${code}` : `When the build is fixed, run setup again and give ${code} together with the code it prints for the build`;
      note(`the 'test' script was agreed to but not run, because the build comes first. That yes still counts, as long as nothing setup can see of the script changes. ${how}`);
    };
    if (d.locks) ask(`which package manager does this project use: ${d.locks.join(" or ")}? Then: setup --build "CI=1 <it> run build"`);
    else if (d.install && d.hooks && !d.hooks.known) ask(`the dependencies are not installed, and installing them also runs scripts of this project that setup does not recognise.${full(d.hooks)}       If the person agrees: ${d.install}. Without them: ${d.install} --ignore-scripts${d.pm === "yarn" ? " (Yarn 2 and later: --mode=skip-build)" : ""}, which also skips the install scripts of the packages. Then run setup again`);
    else if (d.install) todo(`the dependencies are not installed: ${d.install}, then run setup again`);
    else if (d.pm && spawnSync(d.pm, ["--version"], { cwd: root }).status !== 0) ask(`this project uses ${d.pm}, which does not run here. Install it?`);
    else if (!held.some((p) => p.script === "build")) {
      if (!d.parts.length) ask("no script here proves the product works (no build, no test). What command would show that it is broken?");
      for (const p of d.parts.filter((x) => !held.includes(x))) {
        if (keeps(p)) { passed.push(p.cmd); note(`the '${p.script}' script was not run again: it passed, and as far as setup can see nothing changed since`); continue; }
        const r = await attempt(p.cmd, p.what, `setup-${p.script}.log`);
        if (!r.ok) failed(p.what); else ran = true;
        if (r.ok) { passed.push(p.cmd); ok(`${p.script} passes (${r.seconds} s)`); }
        else if (p.script === "build") { todo(`the build fails today: ${r.why} (${r.log}). Fix that first, or no round can ship`); waiting(false); break; }
        else if (passed.length) note(`the tests do not pass today, so they are not part of the check: ${r.why} (${r.log})`);
        else todo(`the tests are the only check, and they fail today: ${r.why} (${r.log})`);
      }
      if (passed.length) observe = d.dev ? `start it with '${d.pm} run ${d.dev}' on a free port, open the changed page in a headless browser, then stop it` : "the output of the build check; exercise the changed behaviour directly";
    } else waiting(true);
  } else if (d.kind === "static") {
    const chrome = ["/Applications/Google Chrome.app", join(process.env.HOME || "/", "Applications/Google Chrome.app")].some(existsSync) || ["google-chrome", "google-chrome-stable"].some((c) => spawnSync("which", [c]).status === 0);
    if (spawnSync("node", ["-e", "require.resolve('playwright')"], { cwd: root }).status !== 0) ask("checking the page in a browser needs Playwright. Add it (npm i -D playwright), or name another command that shows the page is broken?");
    else if (!chrome) ask("checking the page needs Google Chrome. Install it?");
    else {
      const title = (read(join(root, "index.html")).match(/<title[^>]*>([^<&,"\\$`]+)<\/title>/i) || [])[1]?.trim() || "";
      const cmd = "node scripts/adapters/web-check.mjs .loop/shot.png";
      if (placeholder(cfg.WEB_MUST_INCLUDE)) { save("WEB_MUST_INCLUDE", title); note(`the page must contain: ${title || "(nothing yet)"}. Add the text of the main button to WEB_MUST_INCLUDE`); }
      const r = await run(root, cmd, timeout, "setup-build.log");
      if (r.ok) { passed.push(cmd); observe = "screenshot at .loop/shot.png"; ok(`the page renders without errors (${r.seconds} s)`); } else todo(`the page check fails today: ${r.why} (${r.log})`);
    }
  } else ask(`${d.name ? `this is ${d.name}; only web projects are recognised so far` : "no known kind of project here"}. Which command proves it builds? Then: setup --build "<command>"`);

  // a check made of the project's own scripts, without one of them: the tests failed that day, or nobody agreed to them
  if (!build && !adding && custom) for (const p of d.parts.filter((x) => !custom.includes(x.cmd))) {
    if (yes.includes(p)) ask(`the '${p.script}' script was agreed to, but it was not run or added: the check has commands that setup did not put there, and it does not leave them out or run them on this yes. BUILD_CMD is as it was. To try the check with it: ${withIt(p)}`);
    else if (d.parts.some((x) => custom.split(" && ").includes(x.cmd))) note(`the '${p.script}' script is not part of the check. To try the check with it: ${withIt(p)}`);
  }

  if (passed.length) {
    const cmd = passed.join(" && "); check = cmd;
    const whole = examine(root, d.scripts, cmd); if (!whole.known && ran) write(`passed ${whole.seen}`);
    if (cmd !== cfg.BUILD_CMD) save("BUILD_CMD", cmd);
    if (observe && (placeholder(cfg.OBSERVE) || cfg.OBSERVE === "screenshot at /tmp/loop-shot.png")) save("OBSERVE", observe);
    else if (!observe && cfg.OBSERVE === "screenshot at /tmp/loop-shot.png" && cmd !== DEFAULT_BUILD) { save("OBSERVE", "the output of BUILD_CMD"); note("OBSERVE says only 'the output of BUILD_CMD': describe how to look at the product"); }
    // not the web adapter: its required strings mean nothing
    if (!/web-check\.mjs/.test(cmd) && placeholder(readConfig(text).WEB_MUST_INCLUDE)) save("WEB_MUST_INCLUDE", "");
    const made = dirty(root).filter((f) => !before.has(f) && !ours.has(f));
    if (made.length) todo(`the check leaves files git sees: ${made.slice(0, 5).join(", ")}${made.length > 5 ? ` and ${made.length - 5} more` : ""}. Add build output to .gitignore, or every round would commit it`);
  }
  const rules = ownRules(root);
  if (rules.length) { note("this project's own documents may say when NOT to build. Read each in its place:"); rules.forEach((x) => out.push(`         ${x}`)); }
  const now = readConfig(read(file)), gaps = ["PRODUCT", "NORTH_STAR"].filter((k) => placeholder(now[k]));
  if (gaps.length) todo(`fill in ${gaps.join(" and ")} in loop.config.env, and make FUNNEL and CATEGORIES fit this product`);
  return end();
}
