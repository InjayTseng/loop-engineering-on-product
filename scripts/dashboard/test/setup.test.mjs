// setup.mjs against small real repositories: npm really runs the scripts. Nothing is installed.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { detect, expand, liveBranch, ownRules, setKey, setup } from "../setup.mjs";
import { readConfig } from "../state.mjs";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../../.."), all = [];
process.on("exit", () => all.forEach((d) => rmSync(d, { recursive: true, force: true })));
const sh = (d, ...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...a], { cwd: d, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
function repo(files, { branch = "main", loop = true } = {}) {
  const d = mkdtempSync(join(tmpdir(), "loop-setup-")); all.push(d);
  for (const [f, t] of Object.entries(files)) { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), typeof t === "string" ? t : JSON.stringify(t)); }
  if (loop) { cpSync(join(SRC, "loop.config.env"), join(d, "loop.config.env")); mkdirSync(join(d, "scripts")); cpSync(join(SRC, "scripts/install-hooks.sh"), join(d, "scripts/install-hooks.sh")); }
  writeFileSync(join(d, ".gitignore"), ".loop/\nnode_modules/\n");
  sh(d, "init", "-q"); sh(d, "symbolic-ref", "HEAD", `refs/heads/${branch}`); sh(d, "add", "-A"); sh(d, "commit", "-qm", "init");
  return d;
}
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
  assert.deepEqual(d({ build: "prisma migrate deploy && next build" }).outside.map((o) => o.script), ["build"]);
  assert.equal(d({ build: "npm run a", a: "npm run b", b: "vercel --prod" }).outside.length, 1);
  assert.equal(d({ build: "tsc", postbuild: "git push" }).outside.length, 1);
  assert.equal(d({ build: "tsc -p . && vite build" }).outside.length, 0);
  assert.deepEqual(expand({ a: "npm run b", b: "npm run a" }, "a"), ["npm run b", "npm run a"]);
});
test("the live branch", () => {
  const d = repo({ a: "" }, { branch: "master" });
  assert.equal(liveBranch(d, "main"), "master"); assert.equal(liveBranch(d, "release"), "release");
  sh(d, "branch", "main"); assert.equal(liveBranch(d, "main"), "");
  sh(d, "update-ref", "refs/remotes/origin/develop", "HEAD"); sh(d, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/develop"); assert.equal(liveBranch(d, "main"), "develop");
});
test("one setting changes, the rest of the file does not", () => {
  const t = 'A="1"   # why\n# B="x"\nB="2"\n';
  assert.equal(setKey(t, "A", "$& two"), "A='$& two'   # why\n# B=\"x\"\nB=\"2\"\n"); assert.equal(setKey(t, "C", "3"), `${t}C="3"\n`);
  assert.throws(() => setKey(t, "A", `it's "x"`)); assert.throws(() => setKey(t, "A", "a\nB=1"));
});
test("build and tests pass: both become the check, on a new loop branch", async () => {
  const d = repo({ "package.json": pkg({ build: "node -e \"require('fs').writeFileSync('.loop/built','')\"", test: "node -e 0", dev: "x" }, { vite: "1" }), "node_modules/x": "" });
  const r = await setup(d);
  assert.equal(cfg(d).BUILD_CMD, "CI=1 npm run build && CI=1 npm run test"); assert.ok(existsSync(join(d, ".loop/built")), "it really ran");
  assert.equal(sh(d, "branch", "--show-current"), "loop"); assert.match(cfg(d).OBSERVE, /npm run dev/); assert.equal(cfg(d).WEB_MUST_INCLUDE, "");
  assert.match(r.text, /DO +fill in PRODUCT and NORTH_STAR/);
});
test("a failing build is never written down; failing tests are left out and said", async () => {
  const d = repo({ "package.json": pkg({ build: "node -e \"console.error('Error: broken page');process.exit(1)\"" }) });
  const r = await setup(d); assert.equal(cfg(d).BUILD_CMD, DEFAULT); assert.match(r.text, /DO +the build fails today: Error: broken page/);
  const e = repo({ "package.json": pkg({ build: "node -e 0", test: "node -e 'process.exit(1)'" }) });
  const q = await setup(e); assert.equal(cfg(e).BUILD_CMD, "CI=1 npm run build"); assert.match(q.text, /note the tests do not pass today/);
});
test("scripts that reach outside, missing dependencies and unknown projects run nothing", async () => {
  const mark = "node -e \"require('fs').writeFileSync('ran','')\"";
  for (const [files, want] of [[{ "package.json": pkg({ build: `${mark} && npm publish` }) }, /ASK +the 'build' script may act outside/],
    [{ "package.json": pkg({ build: mark }, { vite: "1" }), "package-lock.json": "{}" }, /DO +the dependencies are not installed: npm ci/], [{ "go.mod": "" }, /ASK +this is a Go project/]]) {
    const d = repo(files), r = await setup(d); assert.match(r.text, want); assert.ok(!existsSync(join(d, "ran"))); assert.equal(cfg(d).BUILD_CMD, DEFAULT); assert.ok(r.left);
  }
});
test("build output git would pick up is reported", async () => {
  const d = repo({ "package.json": pkg({ build: "node -e \"require('fs').writeFileSync('bundle.js','')\"" }) });
  assert.match((await setup(d)).text, /DO +the check leaves files git sees: bundle\.js/);
});
test("a build that hangs is stopped, with what it started", async () => {
  const d = repo({ "package.json": pkg({}) }), r = await setup(d, { build: "sleep 97531 & sleep 97531", timeout: 1 });
  assert.match(r.text, /still running after 1 s/); 
  const alive = () => { try { return execFileSync("pgrep", ["-f", "^sleep 97531"], { encoding: "utf8" }); } catch { return ""; } };
  for (let i = 0; i < 20 && alive(); i++) await new Promise((ok) => setTimeout(ok, 100));   // killed; the system needs a moment to clear them
  assert.equal(alive(), "");
});
test("branches it may not choose alone", async () => {
  const d = repo({ "package.json": pkg({ build: "node -e 0" }) }); sh(d, "checkout", "-q", "-b", "feature");
  assert.match((await setup(d)).text, /ASK +you are on 'feature'/); assert.equal(sh(d, "branch", "--show-current"), "feature");
  const e = repo({ "package.json": pkg({ build: "node -e 0" }) }); sh(e, "branch", "loop");
  assert.match((await setup(e)).text, /ASK +branch 'loop' already exists/); assert.equal(sh(e, "branch", "--show-current"), "main");
});
test("the owner's own rules about waiting are found, ordinary sentences are not", () => {
  const d = repo({ "docs/plan.md": "# Plan\nDo not write code until 5 interviews are done.\n達標也不寫程式。\nWe ship before Friday.\nRun the build before you commit.\n", "CHANGELOG.md": "Do not build until ready\n", "product/state.md": "no code before x\n" }, { loop: false });
  assert.deepEqual(ownRules(d), ["docs/plan.md:2: Do not write code until 5 interviews are done.", "docs/plan.md:3: 達標也不寫程式。"]);
});
