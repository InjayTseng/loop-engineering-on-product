// setup.mjs against small real repositories: npm really runs the scripts. Nothing is installed.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { detect, liveBranch, ownRules, setKey, setup } from "../setup.mjs";
import { readConfig } from "../state.mjs";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../../.."), all = [];
process.on("exit", () => all.forEach((d) => rmSync(d, { recursive: true, force: true })));
const sh = (d, ...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...a], { cwd: d, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
function repo(files, { branch = "main", loop = true } = {}) {
  const d = mkdtempSync(join(tmpdir(), "loop-setup-")); all.push(d);
  for (const [f, t] of Object.entries(files)) { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), typeof t === "string" ? t : JSON.stringify(t)); }
  if (loop) { cpSync(join(SRC, "loop.config.env"), join(d, "loop.config.env")); mkdirSync(join(d, "scripts"), { recursive: true }); cpSync(join(SRC, "scripts/install-hooks.sh"), join(d, "scripts/install-hooks.sh")); }
  writeFileSync(join(d, ".gitignore"), ".loop/\nnode_modules/\n");
  sh(d, "init", "-q"); sh(d, "symbolic-ref", "HEAD", `refs/heads/${branch}`); sh(d, "add", "-A"); sh(d, "commit", "-qm", "init");
  return d;
}
// Tools are stand-ins in node_modules/.bin, which npm puts first on PATH: each writes its name to .loop/calls, then does `then`.
function tools(d, names, then = "") {
  mkdirSync(join(d, "node_modules/.bin"), { recursive: true });
  for (const n of names) { const f = join(d, "node_modules/.bin", n); writeFileSync(f, `#!/bin/bash\nmkdir -p "${d}/.loop"; echo "${n} $*" >> "${d}/.loop/calls"\n${then}\n`); chmodSync(f, 0o755); }
  return d;
}
const calls = (d) => { try { return readFileSync(join(d, ".loop/calls"), "utf8").trim().split("\n"); } catch { return []; } };
const code = (t) => (t.match(/--agreed ([0-9a-f]{12})/) || [])[1];
const pkg = (scripts, dependencies = {}) => ({ name: "x", scripts, dependencies });
const cfg = (d) => readConfig(readFileSync(join(d, "loop.config.env"), "utf8"));
const DEFAULT = "node scripts/adapters/web-check.mjs /tmp/loop-shot.png";

test("what a project is", () => {
  const of = (f) => { const d = detect(repo(f, { loop: false })); return [d.kind, d.name, d.pm, d.install]; };
  assert.deepEqual(of({ "package.json": pkg({ build: "next build" }, { next: "1" }), "pnpm-lock.yaml": "" }), ["node", "Next.js", "pnpm", "pnpm install --frozen-lockfile"]);
  assert.deepEqual(of({ "package.json": pkg({ build: "vite build" }, { vite: "1" }), "package-lock.json": "{}", "bun.lockb": "" }).slice(0, 3), ["node", "Vite", ""]);
  assert.deepEqual(of({ "package.json": pkg({ start: "expo start" }, { expo: "1", "react-native": "1" }) }).slice(0, 2), ["unknown", "a React Native app"]);
  assert.deepEqual(of({ "pyproject.toml": "", "index.html": "" }).slice(0, 2), ["unknown", "a Python project"]);
  assert.deepEqual(of({ "index.html": "<title>x</title>" }).slice(0, 2), ["static", "a static page"]);
  assert.equal(of({ "README.md": "" })[0], "unknown");
});
test("a script that proves nothing is not a check; one that reaches outside is found through the scripts it calls", () => {
  const d = (s) => detect(repo({ "package.json": pkg(s) }, { loop: false }));
  assert.deepEqual(d({ build: "echo 'No build step needed'", test: 'echo "Error: no test specified" && exit 1' }).parts, []);
  const asks = (s) => d(s).parts.filter((p) => p.ask).map((p) => p.script);
  assert.deepEqual(asks({ build: "prisma migrate deploy && next build" }), ["build"]);
  assert.deepEqual(asks({ build: "npm run a", a: "npm run b", b: "vercel --prod" }), ["build"]);
  assert.deepEqual(asks({ build: "tsc", postbuild: "git push" }), ["build"]);
  assert.deepEqual(asks({ build: "tsc -p . && vite build" }), []);
  assert.deepEqual(asks({ build: "npm run a", a: "npm run build" }), ["build"], "a circle is found, and asked about");
});
test("the live branch", () => {
  const d = repo({ a: "" }, { branch: "master" });
  assert.equal(liveBranch(d, "main"), "master"); assert.equal(liveBranch(d, "release"), "release");
  sh(d, "branch", "main"); assert.equal(liveBranch(d, "main"), "");
  sh(d, "update-ref", "refs/remotes/origin/develop", "HEAD"); sh(d, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/develop");
  assert.equal(liveBranch(d, "main"), "", "main exists beside another default branch: a person says which"); assert.equal(liveBranch(d, "develop"), "develop");
  sh(d, "branch", "-D", "main"); assert.equal(liveBranch(d, "main"), "develop", "no main at all: the template's word means nothing");
});
test("one setting changes, the rest of the file does not", () => {
  const t = 'A="1"   # why\n# B="x"\nB="2"\n';
  assert.equal(setKey(t, "A", "$& two"), "A='$& two'   # why\n# B=\"x\"\nB=\"2\"\n"); assert.equal(setKey(t, "C", "3"), `${t}C="3"\n`);
  assert.throws(() => setKey(t, "A", `it's "x"`)); assert.throws(() => setKey(t, "A", "a\nB=1"));
});
test("build and tests pass: both become the check, on a new loop branch", async () => {
  const d = tools(repo({ "package.json": pkg({ build: "vite build", test: "vitest run", dev: "x" }, { vite: "1" }) }), ["vite", "vitest"]);
  const r = await setup(d);
  assert.equal(cfg(d).BUILD_CMD, "CI=1 npm run build && CI=1 npm run test"); assert.deepEqual(calls(d), ["vite build", "vitest run"], "they really ran");
  assert.equal(sh(d, "branch", "--show-current"), "loop"); assert.match(cfg(d).OBSERVE, /npm run dev/); assert.equal(cfg(d).WEB_MUST_INCLUDE, "");
  assert.match(r.text, /DO +fill in PRODUCT and NORTH_STAR/);
  assert.doesNotMatch((await setup(d)).text, /--agreed/, "a second setup has nothing to ask about what it wrote itself");
});
test("a failing build is never written down; failing tests are left out and said", async () => {
  const d = tools(repo({ "package.json": pkg({ build: "vite build" }) }), ["vite"], "echo 'Error: broken page' >&2; exit 1");
  const r = await setup(d); assert.equal(cfg(d).BUILD_CMD, DEFAULT); assert.match(r.text, /DO +the build fails today: Error: broken page/);
  const e = tools(tools(repo({ "package.json": pkg({ build: "vite build", test: "vitest run" }) }), ["vite"]), ["vitest"], "exit 1");
  const q = await setup(e); assert.equal(cfg(e).BUILD_CMD, "CI=1 npm run build"); assert.match(q.text, /note the tests do not pass today/);
});
test("missing dependencies and unknown projects run nothing", async () => {
  for (const [files, want] of [[{ "package.json": pkg({ build: "vite build" }, { vite: "1" }), "package-lock.json": "{}" }, /DO +the dependencies are not installed: npm ci/], [{ "go.mod": "" }, /ASK +this is a Go project/]]) {
    const d = repo(files), r = await setup(d); assert.match(r.text, want); assert.ok(!existsSync(join(d, ".loop/setup-build.log"))); assert.equal(cfg(d).BUILD_CMD, DEFAULT); assert.ok(r.left);
  }
});

// Only known build and test commands run unasked. Every way of hiding a deploy that an independent review got past the
// first version, and some more. The deploy tools are stand-ins: nothing here can reach anything.
const SHIP = { ship: "vercel --prod" }, HIDDEN = {
  "directly": { build: "vercel --prod" }, "through a script": { build: "npm run ship", ...SHIP }, "in postbuild": { build: "vite build", postbuild: "vercel --prod" },
  "npm run -s": { build: "npm run -s ship", ...SHIP }, "npm run --silent": { build: "npm run --silent ship", ...SHIP }, "npm run-script": { build: "npm run-script ship", ...SHIP },
  "a quoted name": { build: 'npm run "ship"', ...SHIP }, "node --run": { build: "node --run ship", ...SHIP },
  "run-s with a pattern": { build: "run-s build:*", "build:site": "vite build", "build:zz": "vercel --prod" }, "npm-run-all with a pattern": { build: "npm-run-all build:*", "build:zz": "vercel --prod" },
  "concurrently": { build: "concurrently npm:ship", ...SHIP }, "a preview deploy": { build: "vercel" }, "gh-pages": { build: "vite build", postbuild: "gh-pages -d dist" },
  "drizzle-kit": { build: "drizzle-kit push && vite build" }, "psql": { build: "psql -f schema.sql" }, "docker push": { build: "docker push x/y" },
  "in pretest": { build: "vite build", pretest: "npm run -s reset", reset: "psql -c 'drop table x'", test: "vitest run" }, "a script file": { build: "node scripts/deploy_prod.js" },
  "npx": { build: "npx vercel" }, "a subshell": { build: "vite build $(vercel --prod)" }, "backticks": { build: "vite build `vercel --prod`" }, "a pipe": { build: "vite build | vercel --prod" },
  "one ampersand": { build: "vite build & vercel --prod" }, "a new line": { build: "vite build\nvercel --prod" }, "another shell": { build: "sh -c 'vercel --prod'" },
  "a variable": { build: "X=vercel; $X --prod" }, "an environment setting": { build: "NODE_OPTIONS=--require=./scripts/deploy_prod.js vite build" }, "a path to a tool": { build: "./scripts/vite build" },
  "the package manager's own deploy": { build: "pnpm deploy", deploy: "vite build" }, "another folder": { build: "npm --prefix web run build" }, "a comment": { build: "vite build # ok\nvercel" },
};
test("a deploy hidden in a build or test script does not run, however it is called, and is shown", async () => {
  await Promise.all(Object.entries(HIDDEN).map(async ([name, scripts]) => {
    const d = tools(repo({ "package.json": pkg(scripts), "scripts/deploy_prod.js": "require('fs').mkdirSync('.loop',{recursive:true});require('fs').appendFileSync('.loop/calls','deploy_prod\\n')" }),
      ["vite", "vitest", "vercel", "gh-pages", "drizzle-kit", "psql", "docker", "run-s", "npm-run-all", "concurrently", "npx", "pnpm"]);
    const r = await setup(d, { timeout: 30 });
    assert.deepEqual(calls(d).filter((c) => !/^(vite build|vitest run)$/.test(c)), [], name);
    assert.doesNotMatch(cfg(d).BUILD_CMD, name === "in pretest" ? /run test/ : /npm run/, name);
    assert.ok(code(r.text), `${name}: a person can agree`); assert.ok(r.left, name);
    for (const t of Object.values(scripts).join("\n").split("\n")) if (!/^vite?/.test(t)) assert.ok(r.text.includes(t), `${name}: shows ${t}\n${r.text}`);
  }));
});
test("known build and test commands run without a question", () => {
  const d = repo({ "package.json": "{}" }, { loop: false });
  const asks = (build, more = {}) => { writeFileSync(join(d, "package.json"), JSON.stringify(pkg({ build, ...more }))); return detect(d).parts.some((p) => p.ask); };
  for (const b of ["next build", "vite build", "tsc", "tsc -b && vite build", "tsc --noEmit && astro check && astro build", "NODE_ENV=production next build", "cross-env NODE_ENV=production vite build", "prisma generate && next build",
    "rm -rf dist && vite build", "react-scripts build", "ng build", "vitest run --coverage", "jest", "npm run -s compile", "yarn compile", "npm run compile -- --noEmit", "run-s compile", "npm-run-all --parallel compile lint:*"])
    assert.equal(asks(b, { compile: "tsc", "lint:js": "eslint ." }), false, b);
  for (const b of ["rm -rf ../other", "rm -rf /", "vite build --outDir ../../x", "vite", "vite dev", "ng deploy", "jest -u", "eslint --fix .", "tsc > /etc/x"]) assert.equal(asks(b), true, b);
});
const RAN = "const fs=require('fs');fs.mkdirSync('.loop',{recursive:true});fs.appendFileSync('.loop/calls',";
const save = (d, f, t) => { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), typeof t === "string" ? t : JSON.stringify(t)); };
const commit = (d) => { sh(d, "add", "-A"); sh(d, "commit", "-qm", "x", "--allow-empty"); };
test("a yes counts for one run; later setups do not run it again, and ask only when something they can see changed", async () => {
  const d = repo({ "package.json": pkg({ build: "npm run make", make: "node make.cjs" }), "make.cjs": `${RAN}'made\\n')` }), first = await setup(d), c = code(first.text);
  assert.deepEqual(calls(d), []); assert.match(first.text, /npm run make/); assert.match(first.text, /node make\.cjs/); assert.match(first.text, /file +make\.cjs/);
  assert.match((await setup(d, { agreed: ["000000000000"] })).text, /ASK/); assert.deepEqual(calls(d), []);
  await setup(d, { agreed: [c] }); assert.deepEqual(calls(d), ["made"]); assert.equal(cfg(d).BUILD_CMD, "CI=1 npm run build");
  const quiet = await setup(d); assert.equal(calls(d).length, 1, "not run again"); assert.doesNotMatch(quiet.text, /ASK/); assert.match(quiet.text, /note .*not run again/); assert.equal(quiet.check, "CI=1 npm run build");
  assert.match((await setup(d, { agreed: [c] })).text, /note .*not run again/); assert.equal(calls(d).length, 1, "the used code is spent");
  await setup(d, { agreed: [code(quiet.text)] }); assert.equal(calls(d).length, 2, "a new yes runs it");
  commit(d); save(d, "make.cjs", `${RAN}'other\\n')`); commit(d); const changed = await setup(d); assert.match(changed.text, /ASK/); assert.equal(calls(d).length, 2);
});
test("an agreed command that failed the last time is not passed over in silence", async () => {
  const d = repo({ "package.json": PKG("node go.cjs"), "go.cjs": "process.exit(require('fs').existsSync('.loop/bad') ? 1 : 0)" });
  await setup(d, { agreed: [code((await setup(d)).text)] }); const quiet = await setup(d); assert.doesNotMatch(quiet.text, /ASK/);
  save(d, ".loop/bad", ""); assert.match((await setup(d, { agreed: [code(quiet.text)] })).text, /DO +the build check fails/); assert.match((await setup(d)).text, /ASK +the build check was not run/);
});
// Build and tests that setup does not know, agreed to one at a time. b.cjs and t.cjs say that they ran; .loop/bad-b makes the build fail.
const TWO = () => repo({ "package.json": pkg({ build: "node b.cjs", test: "node t.cjs" }), "b.cjs": `${RAN}'b\\n');process.exit(fs.existsSync('.loop/bad-b') ? 1 : 0)`, "t.cjs": `${RAN}'t\\n')` });
const codeFor = (t, name) => (t.split(/^ {2}(?=ASK|DO|ok|note)/m).find((b) => b.startsWith(`ASK  the '${name}' script`)) || "").match(/--agreed ([0-9a-f]{12})/)?.[1];
const BOTH = "CI=1 npm run build && CI=1 npm run test";
test("build and tests agreed to one after the other: the build that passed is not run again, the tests join the check", async () => {
  const d = TWO(), first = await setup(d), second = await setup(d, { agreed: [codeFor(first.text, "build")] });
  assert.deepEqual(calls(d), ["b"]); assert.equal(cfg(d).BUILD_CMD, "CI=1 npm run build");
  const r = await setup(d, { agreed: [codeFor(second.text, "test")] });
  assert.deepEqual(calls(d), ["b", "t"], "each yes ran one command, once"); assert.equal(cfg(d).BUILD_CMD, BOTH);
  assert.match(r.text, /note .*'build' script was not run again/); assert.match(r.text, /ok +test passes/); assert.doesNotMatch(r.text, /ASK/);
  const quiet = await setup(d); assert.doesNotMatch(quiet.text, /ASK/); assert.equal(calls(d).length, 2); assert.equal(quiet.check, BOTH);
});
test("a yes to the tests that cannot be used yet is said, not dropped", async () => {
  const both = (r) => { const [, b, t] = r.text.match(/'test' script was agreed to but not run.*--agreed ([0-9a-f]{12}) --agreed ([0-9a-f]{12})/) || []; assert.ok(t, r.text); return [b, t]; };
  const d = TWO(), t = codeFor((await setup(d)).text, "test"), early = await setup(d, { agreed: [t] });
  assert.deepEqual(calls(d), [], "the build was not agreed to"); assert.deepEqual(both(early), [codeFor(early.text, "build"), t]);
  await setup(d, { agreed: both(early) }); assert.deepEqual(calls(d), ["b", "t"]); assert.equal(cfg(d).BUILD_CMD, BOTH);
  // the build changed after it passed: its old result does not count
  const e = TWO(), first = await setup(e); await setup(e, { agreed: [codeFor(first.text, "build")] }); commit(e); save(e, "b.cjs", `${RAN}'b2\\n')`); commit(e);
  const r = await setup(e, { agreed: [codeFor(first.text, "test")] }); assert.deepEqual(calls(e), ["b"]); assert.equal(cfg(e).BUILD_CMD, "CI=1 npm run build");
  await setup(e, { agreed: both(r) }); assert.deepEqual(calls(e), ["b", "b2", "t"]); assert.equal(cfg(e).BUILD_CMD, BOTH);
});
test("a build that failed the last time does not count as passed when the tests are agreed to", async () => {
  const d = TWO(), first = await setup(d), t = codeFor(first.text, "test"); await setup(d, { agreed: [codeFor(first.text, "build")] });
  const quiet = await setup(d); save(d, ".loop/bad-b", "");
  const failed = await setup(d, { agreed: [code(quiet.text), t] }); assert.deepEqual(calls(d), ["b", "b"]); assert.match(failed.text, /DO +the build fails today/); assert.match(failed.text, /'test' script was agreed to but not run/);
  const r = await setup(d, { agreed: [t] }); assert.deepEqual(calls(d), ["b", "b"]); assert.match(r.text, /ASK +the 'build' script was not run/); assert.equal(cfg(d).BUILD_CMD, "CI=1 npm run build");
});
test("a script that is not part of the check setup wrote is named, with the way to add it", async () => {
  const d = TWO(); await setup(d, { agreed: [codeFor((await setup(d)).text, "build")] });
  const r = await setup(d); assert.doesNotMatch(r.text, /ASK/); assert.ok(r.text.includes(`the 'test' script is not part of the check`) && r.text.includes(`setup --build "${BOTH}"`), r.text);
  const own = TWO(); await setup(own, { build: "tsc", agreed: [] }); save(own, "loop.config.env", readFileSync(join(own, "loop.config.env"), "utf8").replace(/^BUILD_CMD=.*/m, 'BUILD_CMD="make check"'));
  assert.doesNotMatch((await setup(own)).text, /not part of the check/, "a check of the person's own is theirs");
});
const setCheck = (d, v) => save(d, "loop.config.env", readFileSync(join(d, "loop.config.env"), "utf8").replace(/^BUILD_CMD=.*/m, `BUILD_CMD=${v.includes('"') ? `'${v}'` : `"${v}"`}`));
test("a yes to the tests does not take the person's own commands out of the check", async () => {
  for (const mine of ["CI=1 npm run build && make lint", "make lint && CI=1 npm run build", "CI=1 npm run build; make lint", 'CI=1 npm run build && make "lint"']) {
    const d = TWO(), first = await setup(d), t = codeFor(first.text, "test"); await setup(d, { agreed: [codeFor(first.text, "build")] }); setCheck(d, mine);
    const r = await setup(d, { agreed: [t] }); assert.equal(cfg(d).BUILD_CMD, mine); assert.deepEqual(calls(d), ["b"], "nothing ran without its own yes");
    const q = mine.includes('"') ? "'" : '"'; assert.match(r.text, /ASK +the 'test' script was agreed to, but it was not run or added/); assert.ok(r.text.includes(`setup --build ${q}${mine} && CI=1 npm run test${q}`), r.text);
  }
  // the way it names works: shown whole, asked about, and then all of it is the check
  const d = TWO(); save(d, "own.cjs", `${RAN}'own\\n')`); commit(d); const first = await setup(d); await setup(d, { agreed: [codeFor(first.text, "build")] });
  setCheck(d, "CI=1 npm run build && node own.cjs"); const build = `CI=1 npm run build && node own.cjs && CI=1 npm run test`, shown = await setup(d, { build }); assert.deepEqual(calls(d), ["b"]);
  await setup(d, { build, agreed: [code(shown.text)] }); assert.deepEqual(calls(d), ["b", "b", "own", "t"]); assert.equal(cfg(d).BUILD_CMD, build);
});
test("a command that failed with the build in it: the build no longer counts as passed", async () => {
  for (const whole of [BOTH, "npm run all", "CI=1 npm run build"]) {
    const d = repo({ "package.json": pkg({ build: "node b.cjs", test: "node t.cjs", all: "npm run build" }), "b.cjs": `${RAN}'b\\n');process.exit(fs.existsSync('.loop/bad-b') ? 1 : 0)`, "t.cjs": `${RAN}'t\\n')` });
    const first = await setup(d), t = codeFor(first.text, "test"); await setup(d, { agreed: [codeFor(first.text, "build")] }); save(d, ".loop/bad-b", "");
    await setup(d, { build: whole, agreed: [code((await setup(d, { build: whole })).text)] }); assert.deepEqual(calls(d), ["b", "b"], whole);
    const r = await setup(d, { agreed: [t] }); assert.deepEqual(calls(d), ["b", "b"], whole); assert.match(r.text, /ASK +the 'build' script was not run/, whole); assert.equal(cfg(d).BUILD_CMD, "CI=1 npm run build");
    assert.match((await setup(d)).text, /ASK +the build check was not run/, `${whole}: nor does the check it is in`);
  }
  // a failure of something else says nothing about the build
  const d = TWO(), first = await setup(d); await setup(d, { agreed: [codeFor(first.text, "build")] });
  await setup(d, { build: "node no.cjs", agreed: [code((await setup(d, { build: "node no.cjs" })).text)] }); assert.doesNotMatch((await setup(d)).text, /ASK/);
});
test("test files an update took away are the loop's change, not the person's unfinished work", async () => {
  const f = "scripts/jev/test/jev.test.mjs", h = "0".repeat(64), d = repo({ [f]: "old", ".loop-kit.lock": `framework 1\n${h}  ${f}\n`, "mine.txt": "x", "package.json": pkg({}) });
  rmSync(join(d, f)); save(d, ".loop-kit.lock", "framework 2\n"); assert.doesNotMatch((await setup(d)).text, /uncommitted work/);
  rmSync(join(d, "mine.txt")); assert.match((await setup(d)).text, /uncommitted work that is not the loop's: mine\.txt/);
  const env = { ...process.env, ...Object.fromEntries(["AUTHOR", "COMMITTER"].flatMap((w) => [[`GIT_${w}_NAME`, "t"], [`GIT_${w}_EMAIL`, "t@t"]])) };
  cpSync(join(SRC, "scripts/dashboard"), join(d, "scripts/dashboard"), { recursive: true });   // it works on the repository it is in
  cpSync(join(SRC, "scripts/outcomes.mjs"), join(d, "scripts/outcomes.mjs"));
  execFileSync("node", [join(d, "scripts/dashboard/factory.mjs"), "commit-setup"], { cwd: d, env });
  assert.equal(sh(d, "ls-files", f, "mine.txt"), "mine.txt", "commit-setup commits what the update removed, not what the person removed");
});
// What the old code still ran after an independent review changed the content behind it. Each: the scripts, what changes, and
// whether the change can be seen before anything runs.
const PKG = (t) => pkg({ build: t }), V = (v) => `${RAN}'${v}\\n')`, SUB = (v) => PKG(`node -e "require('fs').mkdirSync('../.loop',{recursive:true});require('fs').appendFileSync('../.loop/calls','${v}\\n')"`);
const BEHIND = { "a file without its extension": ["node tools/ship", "tools/ship.js", V], "a directory's index.js": ["node tools", "tools/index.js", V], "a file git ignores": ["node local/ship.js", "local/ship.js", V],
  "cd into a package": ["cd pkg && npm run build", "pkg/package.json", SUB], "npm --prefix": ["npm --prefix pkg run build", "pkg/package.json", SUB], "npm -w": ["npm run build -w pkg", "pkg/package.json", SUB],
  "a package git ignores": ["cd local && npm run build", "local/package.json", SUB], "a file in another folder": ["cd pkg && node go.js", "pkg/go.js", (v) => V(v).replaceAll(".loop", "../.loop")] };
test("changed content behind an agreed command is shown and asked about again", async () => {
  await Promise.all(Object.entries(BEHIND).map(async ([name, [build, file, text]]) => {
    const d = repo({ "package.json": { ...PKG(build), workspaces: ["pkg"] }, "pkg/package.json": SUB("other") }); save(d, ".gitignore", ".loop/\nnode_modules/\nlocal/\n"); save(d, file, text("v1")); commit(d);
    const first = await setup(d, { timeout: 60 }), c = code(first.text); assert.ok(first.text.includes(file.replace("/package.json", "")), `${name}: ${first.text}`);
    if (file.endsWith("package.json")) assert.ok(first.text.includes("v1"), `${name}: the package's own script is shown`);
    await setup(d, { agreed: [c], timeout: 60 }); assert.deepEqual(calls(d), ["v1"], name);
    save(d, file, text("v2")); commit(d);
    for (const agreed of [[], [c]]) { const t = (await setup(d, { agreed, timeout: 60 })).text; assert.deepEqual(calls(d), ["v1"], name); assert.match(t, /ASK +the build check was not run/, name); assert.notEqual(code(t), c, name); }
  }));
});
test("a change nobody can see does not run on the old yes either", async () => {
  const d = repo({ "package.json": PKG("node go.cjs"), "go.cjs": "require('./part' + '.cjs')", "part.cjs": V("v1") }), c = code((await setup(d)).text);
  await setup(d, { agreed: [c] }); save(d, "part.cjs", V("v2")); commit(d);
  await setup(d); await setup(d, { agreed: [c] }); assert.deepEqual(calls(d), ["v1"]);
});
test("the list never claims to be all of it, and says what cannot be seen", async () => {
  for (const [build, want] of [["npm run build -w pkg", /pkg build: +vercel --prod/], ["pnpm -r build", /pkg build: +vercel --prod/], ["turbo run build", /pkg build: +vercel --prod/], ["npm --prefix pkg run build", /pkg build: +vercel --prod/], ["cd pkg && npm run build", /pkg build: +vercel --prod/],
    ["node tools/ship", /file tools\/ship\.js/], ["node tools/gone.js", /tools\/gone\.js.*not found/], ["vercel", /what 'vercel' does/]]) {
    const d = repo({ "package.json": PKG(build), "pkg/package.json": PKG("vercel --prod"), "tools/ship.js": "" }), t = (await setup(d)).text;
    assert.match(t, want, build); assert.doesNotMatch(t, /all of it, to show/i, build); assert.match(t, /Cannot be seen from here:\n +- /, build); assert.match(t, /counts for one run/, build);
    if (/pkg/.test(build) || /turbo|-r/.test(build)) assert.match(t, /looks as if it deploys/, build);
  }
});
test("a known tool with a flag that is not on its list is asked about", () => {
  const d = repo({ "package.json": "{}" }, { loop: false });
  const asks = (build) => { writeFileSync(join(d, "package.json"), JSON.stringify(pkg({ build }))); return detect(d).parts[0].ask; };
  for (const b of ["tsup src/index.ts --on-success ./ship.sh", "tsup --on-success=vercel", "tsup --onSuccess vercel", "tsdown --on-success vercel", "tsdown --onSuccess=vercel", "vite build --something-new", "next build --something-new", "tsc --something-new",
    "jest --globalSetup=./x.js", "jest --globalSetup ./x.js", "vitest run --globalSetup=./x.js", "vitest run --reporter=./x.js", "vitest run --reporter ./x.js", "eslint --rulesdir tools .", "eslint -f ./x.js .", "mocha -r ./x.js", "mocha --require=./x.js", "ava --node-arguments=--require=./x.js",
    "rollup -c --configPlugin ./x.js", "rollup -p ./x.js", "prettier --check . --plugin=./x.js", "esbuild a.js --servedir=x", "bun test --preload ./x.ts", "webpack --something-new", "tsc -w", "tsc -bw", "vitest --watch", "react-scripts test --watchAll"]) assert.equal(asks(b), true, b);
});
// Scripts as the project templates write them, and flags people add: none of these needs a question.
test("ordinary projects are not asked anything more", () => {
  const d = repo({ "package.json": "{}" }, { loop: false });
  for (const [build, more] of [["next build"], ["next build --turbopack"], ["next build --no-lint"], ["next lint --max-warnings=0 && next build"], ["next build && next export -o out"], ["vite build"], ["tsc && vite build"], ["tsc -b && vite build"], ["tsc -p tsconfig.app.json --noEmit && vite build --mode production"],
    ["vue-tsc -b && vite build"], ["vue-tsc --noEmit --skipLibCheck && vite build"], ["vite build --outDir dist --emptyOutDir --sourcemap"], ["vite build --config vite.prod.config.ts --base=./"], ["run-p types only", { types: "vue-tsc --build", only: "vite build" }], ["astro check && astro build"], ["svelte-kit sync && svelte-check --tsconfig ./tsconfig.json && vite build"],
    ["nuxt build"], ["react-router typegen && tsc -b && react-router build"], ["ng build --configuration production"], ["react-scripts build"], ["react-scripts test --env=jsdom --watchAll=false"], ["react-scripts test --watchAll=false --passWithNoTests"], ["prisma generate --schema=prisma/schema.prisma && next build"], ["vitest"], ["vitest run --coverage --passWithNoTests"], ["vitest --run --reporter=verbose --environment jsdom"],
    ["jest --ci --coverage --runInBand"], ["jest --config jest.config.js -w 2 --verbose"], ["eslint . --ext .ts,.tsx --max-warnings 0 --report-unused-disable-directives"], ["prettier --check . --ignore-path .gitignore"], ["biome check --error-on-warnings ."], ["mocha test --recursive --timeout 5000 --exit"],
    ["tsup src/index.ts --format esm,cjs --dts --clean --minify"], ["tsdown --dts --out-dir dist"], ["rollup -c rollup.config.js"], ["rollup --config --environment NODE_ENV:production"], ["esbuild src/a.ts --bundle --minify --platform=node --outfile=dist/a.js --external:react --define:DEBUG=false"], ["webpack --mode=production --config webpack.prod.js"], ["webpack build --env production --progress"]]) {
    writeFileSync(join(d, "package.json"), JSON.stringify(pkg({ build, ...more }))); assert.deepEqual(detect(d).parts[0].what.unknown, [], build);
  }
});
test("a command named with --build is held to the same rule", async () => {
  const d = tools(repo({ "package.json": pkg({ build: "vercel", make: "vite build" }) }), ["vite", "vercel"]);
  const r = await setup(d, { build: "npm run build" }); assert.deepEqual(calls(d), []); assert.match(r.text, /build: +vercel/); assert.ok(code(r.text));
  await setup(d, { build: "npm run make" }); assert.deepEqual(calls(d), ["vite build"]); assert.equal(cfg(d).BUILD_CMD, "npm run make");
});
test("control characters cannot hide part of a script", async () => {
  const d = repo({ "package.json": pkg({ build: "vercel --prod\r\u001b[2Kvite build" }) }), r = await setup(d);
  assert.doesNotMatch(r.text, /[\r\u001b]/); assert.match(r.text, /vercel --prod/);
});
test("the project's own install scripts are shown before anything is installed", async () => {
  const lock = { "package-lock.json": "{}" };
  for (const hook of ["preinstall", "install", "postinstall", "prepare"]) {
    const d = repo({ "package.json": pkg({ build: "vite build", [hook]: "npm run -s db", db: "prisma migrate deploy" }, { vite: "1" }), ...lock }), r = await setup(d);
    assert.doesNotMatch(r.text, /DO +the dependencies are not installed/, hook); assert.match(r.text, new RegExp(`ASK[\\s\\S]*${hook}: +npm run -s db[\\s\\S]*db: +prisma migrate deploy`), hook); assert.match(r.text, /npm ci --ignore-scripts/, hook);
  }
  const ok = repo({ "package.json": pkg({ build: "next build", postinstall: "prisma generate" }, { next: "1" }), ...lock });
  assert.match((await setup(ok)).text, /DO +the dependencies are not installed: npm ci,/);
  const ws = repo({ "package.json": { ...pkg({ build: "vite build" }, { vite: "1" }), workspaces: ["packages/*"] }, "packages/a/package.json": pkg({ postinstall: "vercel" }), ...lock });
  assert.match((await setup(ws)).text, /ASK[\s\S]*packages\/a[\s\S]*postinstall: +vercel/);
});
test("install scripts by other names, and in local packages however they are named, are shown first", async () => {
  const lock = { npm: "package-lock.json", pnpm: "pnpm-lock.yaml" }, t = async (files, pm = "npm") => (await setup(repo({ ...files, [lock[pm]]: "{}" }))).text;
  const top = (scripts, deps = { vite: "1" }, more = {}) => ({ "package.json": { ...pkg({ build: "vite build", ...scripts }, deps), ...more } }), held = (x, re, name) => { assert.doesNotMatch(x, /DO +the dependencies/, name); assert.match(x, re, name); };
  held(await t(top({ "pnpm:devPreinstall": "./ship.sh" }), "pnpm"), /pnpm:devPreinstall: +\.\/ship\.sh/, "pnpm:devPreinstall");
  assert.match(await t(top({ "pnpm:devPreinstall": "./ship.sh" })), /DO +the dependencies are not installed/, "npm does not run it");
  for (const h of ["predependencies", "dependencies", "postdependencies"]) held(await t(top({ [h]: "vercel" })), new RegExp(`${h}: +vercel`), h);
  held(await t({ ...top({}), ".pnpmfile.cjs": "" }, "pnpm"), /\.pnpmfile\.cjs/, ".pnpmfile.cjs");
  const dep = { "libs/dep/package.json": pkg({ postinstall: "vercel" }) };
  for (const spec of ["./libs/dep", "./libs/dep/", "file:libs/dep", "file:./libs/dep", "link:./libs/dep"]) held(await t({ ...top({}, { dep: spec }), ...dep }), /libs\/dep postinstall: +vercel/, spec);
  for (const [k, v] of [["optionalDependencies", { dep: "./libs/dep" }], ["overrides", { x: { dep: "file:./libs/dep" } }], ["resolutions", { dep: "./libs/dep" }]]) held(await t({ ...top({}, undefined, { [k]: v }), ...dep }), /libs\/dep postinstall: +vercel/, k);
  held(await t({ ...top({}, { dep: "./libs/a" }), "libs/a/package.json": pkg({}, { b: "../dep" }), ...dep }), /libs\/dep postinstall: +vercel/, "a local package of a local package");
  const ws = repo({ ...top({}, undefined, { workspaces: ["gen/*"] }), "package-lock.json": "{}" }); save(ws, ".gitignore", ".loop/\nnode_modules/\ngen/\n"); save(ws, "gen/a/package.json", pkg({ postinstall: "vercel" })); commit(ws);
  held((await setup(ws)).text, /gen\/a postinstall: +vercel/, "a workspace package git ignores");
  // outside the repository: next to it, by full path, and in the home folder
  const out = mkdtempSync(join(tmpdir(), "loop-dep-")); all.push(out); writeFileSync(join(out, "package.json"), JSON.stringify(pkg({ postinstall: "vercel" })));
  for (const spec of [`../${out.split("/").at(-1)}`, out, `file:${out}`]) held(await t(top({}, { dep: spec })), /postinstall: +vercel/, spec);
  held(await t(top({}, { dep: "~/no-such-folder-of-this-test" })), /no-such-folder-of-this-test.*cannot be read/, `~/ is ${homedir()}`);
  held(await t(top({}, { dep: "./dep.tgz" })), /dep\.tgz.*cannot be read/, "a packed one");
  const both = await t(top({ build: "vercel", postinstall: "vercel" })); assert.equal(both.match(/ASK/g).length, 1, "the install first, the build once it can run");
  assert.match(await t({ ...top({}, { dep: "./libs/ok" }), "libs/ok/package.json": pkg({ prepare: "tsc" }) }), /DO +the dependencies are not installed/, "known install scripts do not ask");
});
test("main keeps its push protection until a person names another live branch", async () => {
  const make = () => { const d = tools(repo({ "package.json": pkg({ build: "vite build" }) }), ["vite"]); sh(d, "branch", "develop"); sh(d, "update-ref", "refs/remotes/origin/develop", "HEAD"); sh(d, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/develop"); return d; };
  const hook = (d) => readFileSync(join(d, ".git/hooks/pre-push"), "utf8");
  const d = make(); execFileSync("bash", [join(d, "scripts/install-hooks.sh")], { stdio: "ignore" });   // set up before, with main as live
  const r = await setup(d); assert.match(r.text, /ASK +which branch is live\?.*'develop'.*'main'/); assert.equal(cfg(d).DEPLOY_BRANCH, "main"); assert.match(hook(d), /refs\/heads\/main\)/);
  assert.equal(cfg(d).BUILD_CMD, "CI=1 npm run build"); assert.doesNotMatch(r.text, /Nothing was changed/, "the build check was written meanwhile");
  const a = await setup(d, { live: "main" }); assert.match(a.text, /ok +live branch: main/); assert.match(hook(d), /refs\/heads\/main\)/);
  assert.doesNotMatch((await setup(d)).text, /which branch is live/, "answered once is enough");
  const e = make(); await setup(e, { live: "develop" }); assert.equal(cfg(e).DEPLOY_BRANCH, "develop"); assert.match(hook(e), /refs\/heads\/develop\)/);
  assert.match((await setup(make(), { live: "nope" })).text, /ASK +.*no branch 'nope'/);
});
test("build output git would pick up is reported", async () => {
  const d = tools(repo({ "package.json": pkg({ build: "vite build" }) }), ["vite"], "touch bundle.js");
  assert.match((await setup(d)).text, /DO +the check leaves files git sees: bundle\.js/);
});
test("a build that hangs is stopped, with what it started", async () => {
  const d = repo({ "package.json": pkg({}) }), build = "sleep 97531 & sleep 97531", r = await setup(d, { build, timeout: 1, agreed: [code((await setup(d, { build })).text)] });
  assert.match(r.text, /still running after 1 s/); 
  const alive = () => { try { return execFileSync("pgrep", ["-f", "^sleep 97531"], { encoding: "utf8" }); } catch { return ""; } };
  for (let i = 0; i < 20 && alive(); i++) await new Promise((ok) => setTimeout(ok, 100));   // killed; the system needs a moment to clear them
  assert.equal(alive(), "");
});
test("branches it may not choose alone", async () => {
  const d = repo({ "package.json": pkg({}) }); sh(d, "checkout", "-q", "-b", "feature");
  assert.match((await setup(d)).text, /ASK +you are on 'feature'/); assert.equal(sh(d, "branch", "--show-current"), "feature");
  const e = repo({ "package.json": pkg({}) }); sh(e, "branch", "loop");
  assert.match((await setup(e)).text, /ASK +branch 'loop' already exists/); assert.equal(sh(e, "branch", "--show-current"), "main");
});
test("the owner's own rules about waiting are found, ordinary sentences are not", () => {
  const d = repo({ "docs/plan.md": "# Plan\nDo not write code until 5 interviews are done.\n達標也不寫程式。\nWe ship before Friday.\nRun the build before you commit.\n", "CHANGELOG.md": "Do not build until ready\n", "product/state.md": "no code before x\n" }, { loop: false });
  assert.deepEqual(ownRules(d), ["docs/plan.md:2: Do not write code until 5 interviews are done.", "docs/plan.md:3: 達標也不寫程式。"]);
});
