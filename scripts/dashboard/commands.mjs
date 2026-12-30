// commands.mjs — may setup run this command without asking? Only when every part of it, through every script it calls, is a
// build or test command on the list below. The list says what is known, never what is dangerous: a command nobody thought
// of is asked about, not run. What is asked about is shown in full, and agreed to by a code that covers exactly that text.
//
// A known command still runs the project's own configuration and tests (vite.config.js, *.test.js). This does not read those.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p) => { try { return readFileSync(p, "utf8"); } catch { return ""; } };
export const INSTALL_HOOKS = ["preinstall", "install", "postinstall", "prepublish", "preprepare", "prepare", "postprepare"];
// Only words the shell takes as they stand: no variables, substitutions, redirects, pipes, background jobs or comments.
const PLAIN = /^[\w@%+=:,./*;&|\s"'-]*$/;
const ARG = /^[\w@%+=:,./*-]+$/, OUTSIDE_ARG = /(^|[=:,/])\.\.(\/|$)|(^|[=:,])\/|:\/\//;
const BAD_FLAG = /^--?(w$|u$|update|fix|write|watch|serve|open|ui\b|record|onsuccess)|upload|deploy|publish/i;
const OUTPUT = /^(\.\/)?((dist|build|out|coverage|\.next|\.nuxt|\.output|\.astro|\.svelte-kit|\.turbo|\.cache|\.vite|\.parcel-cache)\/?|[\w.-]+\.tsbuildinfo)$/;
// tool → the first words it may have; "" = none, or a flag first
const TOOLS = { next: "build export lint typegen", vite: "build", nuxt: "build generate prepare typecheck", nuxi: "build generate prepare typecheck", astro: "build check sync", "svelte-kit": "sync",
  remix: "build vite:build", "react-router": "build typegen", gatsby: "build", docusaurus: "build", ng: "build lint", "react-scripts": "build test", "vue-cli-service": "build", parcel: "build", rsbuild: "build",
  rspack: "build", storybook: "build", prisma: "generate validate", biome: "check lint ci", webpack: ["", "build", "bundle"], vitest: ["", "run"] };
const FREE = new Set(["tsc", "vue-tsc", "svelte-check", "eslint", "stylelint", "oxlint", "jest", "mocha", "ava", "tsup", "tsdown", "unbuild", "rollup", "esbuild"]);   // any plain arguments
const SHORT = /^(build|test|lint|check|types?|typecheck|type-check|compile)(:[\w:-]+)?$/;   // `yarn build` is the script, `pnpm deploy` is not
const RUN_FLAGS = /^(-s|--silent|--if-present)$/, MULTI_FLAGS = /^(-[spclnr]|--(silent|sequential|serial|parallel|continue-on-error|print-name|print-label|race|aggregate-output))$/;
const ADAPTER = /^(node scripts\/adapters\/web-check\.mjs|(bash )?(\.\/)?scripts\/adapters\/ios-shot\.sh)( [\w./-]+)?$/;   // the loop's own
const LOOKS = /\b(deploy|publish|release|migrate|migration|seed|upload|reset|drop|rsync|scp|ssh|terraform|kubectl|firebase|aws|gcloud|vercel|netlify|wrangler|surge|gh-pages|docker|psql|mysql|curl|wget)|\bdb\b|\bgit\s|-kit push|--prod\b/i;

// commands of words, or null when the text holds anything beyond plain words joined by && || ;
function split(text) {
  if (!PLAIN.test(text) || /[\n\r]/.test(text)) return null;
  const out = [[]]; let word = null, m; const end = () => { if (word !== null) out.at(-1).push(word); word = null; };
  for (let i = 0; i < text.length; i += m[0].length) {
    m = text.slice(i).match(/^(&&|\|\||;|\s+|"[^"]*"|'[^']*'|[^\s"';&|]+)/); if (!m) return null;
    if (/^(&&|\|\||;)$/.test(m[0])) { end(); out.push([]); } else if (/^\s/.test(m[0])) end();
    else word = (word || "") + (/^["']/.test(m[0]) ? m[0].slice(1, -1) : m[0]);
  }
  end(); return out.filter((c) => c.length);
}
const matching = (scripts, pattern) => { const re = new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*+/g, (s) => (s.length > 1 ? ".*" : "[^:]*"))}$`); return Object.keys(scripts).filter((k) => re.test(k)); };

// Every simple command that is not known, as text; none = all of it is known.
function unknown(scripts, text, inside = []) {
  const commands = split(text); if (!commands) return [text];
  return commands.flatMap((w) => one(scripts, w, inside));
}
function script(scripts, name, args, inside, hooks = true) {
  if (!Object.hasOwn(scripts, name) || inside.includes(name)) return [`${name} (${inside.includes(name) ? "calls itself" : "no such script"})`];
  const deeper = [...inside, name], more = args.length ? ` ${args.join(" ")}` : "";
  return [...(hooks && scripts[`pre${name}`] ? unknown(scripts, scripts[`pre${name}`], deeper) : []), ...unknown(scripts, scripts[name] + more, deeper), ...(hooks && scripts[`post${name}`] ? unknown(scripts, scripts[`post${name}`], deeper) : [])];
}
function one(scripts, words, inside) {
  const no = [words.join(" ")]; let w = [...words];
  for (let first = true; ; first = false) {
    if (first && w[0] === "cross-env") w.shift();
    const m = (w[0] || "").match(/^(\w+)=(.*)$/); if (!m) break;
    if (!/^(CI|NODE_ENV|BABEL_ENV|TZ|FORCE_COLOR|NO_COLOR|GENERATE_SOURCEMAP|\w*TELEMETRY\w*)$/.test(m[1]) && !(m[1] === "NODE_OPTIONS" && /^--max[-_]old[-_]space[-_]size=\d+$/.test(m[2]))) return no;
    w.shift(); if (w[0] === "cross-env") return no;
  }
  if (!w.length) return [];
  const [tool, ...args] = w;
  if (/^(echo|true|false|:|exit)$/.test(tool) || ADAPTER.test(w.join(" "))) return [];
  if (tool === "rm" || tool === "rimraf") return args.every((a) => /^-[rf]+$/.test(a) || OUTPUT.test(a)) ? [] : no;
  if (/^(run-s|run-p|npm-run-all)$/.test(tool)) {
    const names = args.filter((a) => !MULTI_FLAGS.test(a)).map((a) => matching(scripts, a));
    return names.length && names.every((n) => n.length) ? names.flat().flatMap((n) => script(scripts, n, [], inside)) : no;
  }
  if (!args.every((a) => a === "--" || ARG.test(a))) return no;
  if (tool === "node") return args[0] === "--run" && args.length === 2 ? script(scripts, args[1], [], inside, false) : no;
  if (/^(npm|pnpm|yarn|bun)$/.test(tool)) {
    const run = /^run(-script)?$/.test(args[0]); let rest = run ? args.slice(1) : args;
    while (RUN_FLAGS.test(rest[0])) rest = rest.slice(1);
    const [name, ...tail] = rest, cut = tail.indexOf("--"), own = (cut < 0 ? tail : tail.slice(0, cut)).filter((a) => !RUN_FLAGS.test(a)), pass = [...own, ...(cut < 0 ? [] : tail.slice(cut + 1))];
    if (!name) return no;
    if (tool === "bun" && !run && /^(test|build)$/.test(name)) return known([name, ...tail], () => true) ? [] : no;
    if (Object.hasOwn(scripts, name)) return (run || (tool === "npm" ? name === "test" : SHORT.test(name))) && !own.some((a) => a.startsWith("-")) ? script(scripts, name, pass, inside) : no;
    if (tool === "npm") return no;
    return one(scripts, name === "exec" ? tail : rest, inside).length ? no : [];   // a tool by its name: `yarn vite build`
  }
  if (tool === "prettier") return known(args, () => args.some((a) => /^(-c|--check|-l|--list-different)$/.test(a))) ? [] : no;
  if (FREE.has(tool)) return known(args, () => true) ? [] : no;
  const first = Object.hasOwn(TOOLS, tool) && [TOOLS[tool]].flat().join(" ").split(" ");
  return first && known(args, () => first.includes(!args[0] || args[0].startsWith("-") ? "" : args[0])) ? [] : no;
}
const known = (args, more) => args.every((a) => a !== "--" && !OUTSIDE_ARG.test(a) && !BAD_FLAG.test(a)) && more();

// For the eye: every script the text could mean, by name or pattern. Too many is fine, one too few is not.
function mentioned(scripts, text, seen) {
  const add = (n) => { for (const k of [`pre${n}`, n, `post${n}`]) if (Object.hasOwn(scripts, k) && !seen.has(k)) { seen.add(k); mentioned(scripts, scripts[k], seen); } };
  for (const t of text.split(/[\s"'`;&|()<>=,\\$]+/).map((x) => x.replace(/^npm:/, "")).filter(Boolean)) {
    if (t.includes("*")) matching(scripts, t).forEach(add); else add(t);
    if (/^(install|ci|i)$/.test(t)) INSTALL_HOOKS.forEach(add);
  }
  return seen;
}
// Nothing in a script may move the cursor or reverse the text of what a person is asked to read.
// eslint-disable-next-line no-control-regex
export const visible = (s) => String(s).replace(/\n/g, "\\n").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

function judge(root, unknowns, lines, extra) {
  const tracked = new Set((spawnSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 }).stdout || "").split("\0")), files = new Set();
  for (const [, t] of lines) for (const w of t.split(/[\s"'`;&|()<>=,\\$]+/).map((x) => (x === "make" ? "Makefile" : x.replace(/^\.\//, "")))) if (w && tracked.has(w) && existsSync(join(root, w))) files.add(w);
  const hash = (x) => createHash("sha256").update(x).digest("hex");
  const listed = [...files].map((f) => [f, hash(read(join(root, f)))]);
  const width = Math.max(...lines.map(([n]) => n.length), 0);
  return { known: !unknowns.length, unknown: [...new Set(unknowns)].map(visible), warn: lines.some(([, t]) => LOOKS.test(t.replace(/_/g, " "))),
    show: [...lines.map(([n, t]) => `${`${visible(n)}:`.padEnd(width + 1)} ${visible(t)}`), ...listed.map(([f]) => `file ${visible(f)} (its contents are not shown here: read it first)`)],
    code: hash(JSON.stringify([extra, lines, listed])).slice(0, 12) };
}
// What a shell command would run.
export function examine(root, scripts, cmd) {
  const s = mentioned(scripts, cmd, new Set());
  return judge(root, unknown(scripts, cmd), [["command", cmd], ...[...s].map((n) => [n, scripts[n]])], "command");
}
// What installing the dependencies runs of the project's own. packages: [{ at: "packages/a/", scripts }], "" = the root.
export function examineInstall(root, packages) {
  const lines = [], unknowns = [];
  for (const { at, scripts } of packages) {
    const hooks = INSTALL_HOOKS.filter((h) => typeof scripts[h] === "string"), seen = new Set(hooks);
    for (const h of hooks) { unknowns.push(...unknown(scripts, scripts[h], [h])); mentioned(scripts, scripts[h], seen); }
    lines.push(...[...seen].map((n) => [`${at ? `${at} ` : ""}${n}`, scripts[n]]));
  }
  return lines.length ? judge(root, unknowns, lines, "install") : null;
}
