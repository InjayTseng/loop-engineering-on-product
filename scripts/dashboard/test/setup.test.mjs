// setup.mjs against small real repositories: npm really runs the scripts. Nothing is installed.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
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
  for (const b of ["rm -rf ../other", "rm -rf /", "vite build --outDir ../../x", "vite", "vite dev", "ng deploy", "jest -u", "tsup --onSuccess vercel", "eslint --fix .", "tsc > /etc/x"]) assert.equal(asks(b), true, b);
});
test("agreeing runs exactly what was shown; anything else is asked again", async () => {
  const files = { "package.json": pkg({ build: "npm run make", make: "node make.mjs" }), "make.mjs": "import{appendFileSync as a,mkdirSync as m}from'node:fs';m('.loop',{recursive:true});a('.loop/calls','made\\n')" };
  const d = repo(files), first = await setup(d), c = code(first.text);
  assert.deepEqual(calls(d), []); assert.match(first.text, /npm run make/); assert.match(first.text, /node make\.mjs/); assert.match(first.text, /file +make\.mjs/);
  assert.match((await setup(d, { agreed: ["000000000000"] })).text, /ASK/); assert.deepEqual(calls(d), []);
  await setup(d, { agreed: [c] }); assert.deepEqual(calls(d), ["made"]); assert.equal(cfg(d).BUILD_CMD, "CI=1 npm run build");
  assert.equal(code((await setup(d)).text), undefined, "agreed once is enough"); assert.equal(calls(d).length, 2);
  // the file it runs changes, then the script does
  sh(d, "add", "-A"); sh(d, "commit", "-qm", "setup");
  writeFileSync(join(d, "make.mjs"), files["make.mjs"] + "\n// more"); sh(d, "commit", "-qam", "x"); const second = code((await setup(d)).text);
  assert.ok(second && second !== c); assert.equal(calls(d).length, 2);
  await setup(d, { agreed: [second] }); assert.equal(calls(d).length, 3);
  writeFileSync(join(d, "package.json"), JSON.stringify(pkg({ build: "npm run make", make: "node make.mjs && vercel" }))); sh(d, "commit", "-qam", "y");
  assert.ok(code((await setup(d, { agreed: [c, second] })).text)); assert.equal(calls(d).length, 3);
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
test("main keeps its push protection until a person names another live branch", async () => {
  const make = () => { const d = tools(repo({ "package.json": pkg({ build: "vite build" }) }), ["vite"]); sh(d, "branch", "develop"); sh(d, "update-ref", "refs/remotes/origin/develop", "HEAD"); sh(d, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/develop"); return d; };
  const hook = (d) => readFileSync(join(d, ".git/hooks/pre-push"), "utf8");
  const d = make(); execFileSync("bash", [join(d, "scripts/install-hooks.sh")], { stdio: "ignore" });   // set up before, with main as live
  const r = await setup(d); assert.match(r.text, /ASK +which branch is live\?.*'develop'.*'main'/); assert.equal(cfg(d).DEPLOY_BRANCH, "main"); assert.match(hook(d), /refs\/heads\/main\)/);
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
