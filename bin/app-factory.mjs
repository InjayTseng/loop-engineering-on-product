#!/usr/bin/env node
// app-factory — install the framework into the product you are standing in, and update it later.
//   app-factory init   [dir] [--verbose] [--force]   copy the framework in; your own files are never replaced
//   app-factory update [dir] [--verbose] [--force]   bring the framework files up to date
//   app-factory status [dir] [--verbose]             what an update would do; changes nothing
// scripts/loop-kit.sh does the work and holds the rules. This finds the repo, checks what the kit needs, and
// keeps the output short: the kit's full output is shown with --verbose, or when it fails.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const USAGE = `Usage, inside your product's git repo:
  app-factory init   [dir]    install the framework, then run /factory in Claude Code
  app-factory update [dir]    bring the framework files up to date
  app-factory status [dir]    what an update would do; changes nothing

  --verbose      show every file
  --force        replace framework files you changed (yours is kept as <file>.kit-bak)
  --with-bench   also install the bench for the gates (framework research)
  --version`;

const stop = (why, code = 2) => { console.error(`app-factory: ${why}`); process.exit(code); };
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...opts });
const onPath = (cmd) => run("sh", ["-c", 'command -v "$1"', "sh", cmd]).status === 0;

const args = process.argv.slice(2);
if (args.includes("--version")) { console.log(JSON.parse(readFileSync(join(SRC, "package.json"), "utf8")).version); process.exit(0); }
if (!args.length || args.includes("--help") || args.includes("-h")) { console.log(USAGE); process.exit(0); }

const KNOWN = ["--verbose", "--force", "--with-bench"];
const flags = args.filter((a) => a.startsWith("-"));
const [cmd, dir = ".", ...extra] = args.filter((a) => !a.startsWith("-"));
const unknown = flags.find((f) => !KNOWN.includes(f));
if (unknown) stop(`unknown option: ${unknown}\n\n${USAGE}`);
if (!["init", "update", "status"].includes(cmd)) stop(`unknown command: ${cmd || "(none)"}\n\n${USAGE}`);
if (extra.length) stop(`one folder at a time, got: ${[dir, ...extra].join(" ")}`);
if (cmd === "status" && flags.includes("--force")) stop("status never changes anything, so it does not take --force");

if (Number(process.versions.node.split(".")[0]) < 18) stop(`needs Node 18 or later; this is ${process.version}`);
if (process.platform === "win32") stop("needs bash: run it inside WSL");
for (const tool of ["git", "bash"]) if (!onPath(tool)) stop(`needs ${tool}, which is not on your PATH`);

const asked = resolve(dir);
if (!existsSync(asked)) stop(`no such folder: ${asked}`);
const top = run("git", ["-C", asked, "rev-parse", "--show-toplevel"]);
if (top.status !== 0) stop(`${asked} is not a git repo. The loop works through commits, so it needs one:\n  1. git init\n  2. list what must stay private or out of git, such as .env, in .gitignore\n  3. git status, then commit the rest`);
const repo = top.stdout.replace(/\n$/, "");
// A home folder kept in git would otherwise swallow every folder below it that is not a repo itself.
if (repo === realpathSync(homedir())) stop(`the git repo around ${asked} is your home folder. Run "git init" in the product's own folder first.`);
if (repo === realpathSync(SRC)) stop("this is the framework itself; run it in your product's repo");
if (cmd !== "init" && !existsSync(join(repo, ".loop-kit.lock"))) stop(`not installed in ${repo} yet; run init first`);

if (repo !== realpathSync(asked)) console.log(`Using the top of the git repo: ${repo}`);

const kit = run("bash", [join(SRC, "scripts/loop-kit.sh"), cmd === "init" ? "install" : cmd, repo, ...flags.filter((f) => f !== "--verbose")]);
const out = `${kit.stdout || ""}${kit.stderr || ""}`;
const summary = out.match(/^loop-kit \w+ → .* @ framework (.+?): (.+)$/m);
// 0 = done, 3 = done but something needs the person. Anything else, or no summary line, is a failure: show it all.
if (![0, 3].includes(kit.status) || !summary) {
  // the kit marks what it could not write with an X; a long list usually has one cause, so the first few will do
  const lines = out.split("\n"), lost = lines.filter((l) => /^ {2}X /.test(l));
  if (lost.length && !flags.includes("--verbose")) {
    console.error([...lost.slice(0, 8), ...(lost.length > 8 ? [`  … and ${lost.length - 8} more (--verbose shows all)`] : []), ...lines.filter((l) => /^FAILED/.test(l))].join("\n"));
  } else console.error(out);
  stop(`${cmd} did not finish${kit.error ? ` (${kit.error.message})` : ""}; the output is above`, 1);
}
// a hook that could not be installed explains itself over several lines, so show those in full too
if (flags.includes("--verbose") || /pre-push hook was not installed/.test(out)) process.stdout.write(out);
else {
  const lines = out.split("\n");
  // what a person should know: files of theirs in the way, replaced, moved (a hook) or added to, and new config keys
  const notable = lines.filter((l) => /^ {2}([?!]|kept|\+ \.gitignore:) /.test(l) || /^NOT READY/.test(l));
  const keys = lines.findIndex((l) => /config keys to consider/.test(l));
  if (keys >= 0) { notable.push(lines[keys]); for (let i = keys + 1; /^ {4}\S/.test(lines[i] || ""); i++) notable.push(lines[i]); }
  console.log(`${{ init: "Installed in", update: "Updated", status: "Checked (nothing changed)" }[cmd]} ${repo}`);
  console.log(`  framework ${summary[1]}: ${summary[2]}`);
  if (notable.length) console.log(notable.join("\n"));
  if (kit.stderr) console.error(kit.stderr.trimEnd());
}

if (cmd === "init") {
  const missing = [["claude", "Claude Code"], ["jq", "jq"], ["gh", "gh, for the pull request at the end"]].filter(([c]) => !onPath(c)).map(([, name]) => name);
  if (missing.length) console.log(`\nStill to install on this machine: ${missing.join("; ")}`);
  if (kit.status === 0) console.log("\nNext: open Claude Code in that folder and run\n\n  /factory\n");
  else console.log("\nNot ready yet: sort out the lines above, then run init again.");
}
process.exit(kit.status);
