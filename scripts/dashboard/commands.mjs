// commands.mjs — may setup run this command without asking? Only when every part of it, through every script it calls, is a
// build or test command on the list below. The list says what is known, never what is dangerous: a command nobody thought
// of is asked about, not run. The same goes for a flag of a known tool: some take a command or a file to run.
//
// Nobody can tell from here everything an unknown command does. So the list a person gets shows and fingerprints what can be
// seen, names what cannot, and never says "all"; and setup.mjs lets their yes count for one run only.
//
// A known command still runs the project's own configuration and tests (vite.config.js, *.test.js). This does not read those.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

const read = (p) => { try { return readFileSync(p, "utf8"); } catch { return ""; } };
export const INSTALL_HOOKS = ["preinstall", "install", "postinstall", "prepublish", "preprepare", "prepare", "postprepare"];
const ROOT_HOOKS = { npm: ["predependencies", "dependencies", "postdependencies"], pnpm: ["pnpm:devPreinstall"] };   // of the root package only
// Only words the shell takes as they stand: no variables, substitutions, redirects, pipes, background jobs or comments.
const PLAIN = /^[\w@%+=:,./*;&|\s"'-]*$/;
const ARG = /^[\w@%+=:,./*-]+$/, OUTSIDE_ARG = /(^|[=:,/])\.\.(\/|$)|(^|[=:,])\/|:\/\//;
// The flags each tool may have. One that is missing costs a question; one too many could run something. So: none that takes a
// command, or a module to load (plugins, reporters, setup files), except the project's own config file.
const FLAGS = Object.fromEntries(Object.entries({
  next: "-d --debug --profile --turbo --turbopack --webpack --lint --mangling --dir --max-warnings --quiet --strict -o --outdir --experimental-build-mode",
  vite: "-m --mode -c --config --base --outDir --assetsDir --assetsInlineLimit --ssr --ssrManifest --manifest --sourcemap --minify --emptyOutDir --logLevel -l --clearScreen --force -f --app --configLoader",
  nuxt: "--prerender --preset --dotenv --envName --logLevel", astro: "--mode --config --outDir --site --base --verbose --silent --minimumSeverity --minimumFailingSeverity --tsconfig --sync --force",
  "svelte-kit": "--mode", remix: "--sourcemap --minify -m --mode -c --config", "react-router": "--sourcemapClient --sourcemapServer --minify -m --mode -c --config --logLevel -l --emptyOutDir",
  gatsby: "--prefix-paths --uglify --profile --log-pages", docusaurus: "--out-dir --config --minify -l --locale --dev",
  ng: "-c --configuration --prod --aot --output-path --base-href --source-map --optimization --progress --stats-json --named-chunks --output-hashing --quiet --max-warnings",
  "react-scripts": "--ci --coverage --silent --passWithNoTests --verbose --runInBand -i --bail --profile --stats", "vue-cli-service": "--mode --dest --modern --clean --report --target --name --module",
  parcel: "--dist-dir --public-url --source-maps --optimize --cache --target --log-level --scope-hoist", rsbuild: "-m --mode -c --config --env-mode --env-dir --log-level", rspack: "-m --mode -c --config --env --node-env --devtool -d",
  storybook: "-o --output-dir -c --config-dir --quiet --disable-telemetry --test --loglevel --docs", prisma: "--schema --engine --hints --generator --data-proxy --accelerate",
  biome: "--max-diagnostics --error-on-warnings --errors-on-unmatched --config-path --diagnostic-level --verbose --colors --changed --since --linter-enabled --formatter-enabled --assist-enabled --files-ignore-unknown",
  webpack: "--mode -c --config --env --node-env --config-node-env --progress --devtool -d --stats --bail --color --target -t --output-path -o --profile",
  vitest: "--run -c --config --mode --coverage --coverage.enabled --passWithNoTests --silent --bail --retry --testTimeout --hookTimeout --maxWorkers --minWorkers --project --dir --globals --isolate --fileParallelism --shard -t --testNamePattern --typecheck --logHeapUsage",
  tsc: "-p --project -b --build --noEmit --emitDeclarationOnly --declaration -d --skipLibCheck --pretty --strict --outDir --rootDir --target -t --module -m --incremental --tsBuildInfoFile --sourceMap --declarationMap --listFiles --listEmittedFiles --extendedDiagnostics --diagnostics --force -f --verbose -v --clean --noEmitOnError --esModuleInterop --resolveJsonModule --allowJs --checkJs --jsx --lib --moduleResolution --removeComments --composite",
  "svelte-check": "--tsconfig --workspace --output --threshold --fail-on-warnings --ignore --compiler-warnings --incremental",
  eslint: "--ext --max-warnings --quiet --cache --cache-location --cache-strategy -c --config --ignore-path --ignore-pattern --error-on-unmatched-pattern --report-unused-disable-directives --report-unused-disable-directives-severity --color --eslintrc --inline-config --warn-ignored --debug --concurrency",
  stylelint: "--config --cache --max-warnings --quiet -q --allow-empty-input --aei --ignore-path", oxlint: "-c --config --deny-warnings --max-warnings --quiet --type-aware --tsconfig -D -W -A --ignore-path --ignore-pattern",
  jest: "-c --config --ci --coverage --passWithNoTests --runInBand -i --silent --verbose --bail -b -w --maxWorkers --testPathPattern --testPathPatterns --testNamePattern -t --testPathIgnorePatterns --forceExit --detectOpenHandles --selectProjects --ignoreProjects --cache --colors --shard --watchman -o --onlyChanged --testTimeout --logHeapUsage --workerIdleMemoryLimit",
  mocha: "--recursive --timeout -t --exit --bail -b --extension -g --grep --spec --config -p --parallel -j --jobs --colors --check-leaks --forbid-only --forbid-pending --retries -s --slow",
  ava: "--verbose -v -T --timeout -s --serial -c --concurrency --fail-fast -m --match -t --tap --config",
  tsup: "--format --dts --dts-only --minify --sourcemap --clean -d --out-dir --target --external --treeshake --splitting --config --tsconfig --platform --entry --silent --global-name --legacy-output --shims --cjsInterop --metafile --keep-names",
  tsdown: "-f --format --dts --minify --sourcemap --clean -d --out-dir --target --external --treeshake -c --config --tsconfig --platform --silent --shims --logLevel --unbundle", unbuild: "--minify --sourcemap --parallel",
  rollup: "-c --config -i --input -o --file -d --dir -f --format -m --sourcemap --environment --silent --bundleConfigAsCjs --external -e --name -n --failAfterWarnings --treeshake --forceExit",
  esbuild: "--bundle --minify --sourcemap --outfile --outdir --outbase --platform --target --format --external --loader --define --packages --tree-shaking --splitting --jsx --jsx-factory --jsx-fragment --jsx-import-source --alias --log-level --entry-names --asset-names --chunk-names --main-fields --conditions --legal-comments --global-name --keep-names --metafile --allow-overwrite --color --charset --drop --tsconfig --public-path",
  prettier: "-c --check -l --list-different --cache --cache-location --log-level --loglevel --ignore-path --config --ignore-unknown -u --error-on-unmatched-pattern", bun: "--coverage --timeout --bail --rerun-each -t --outdir --outfile --target --format --minify --sourcemap --splitting --external --define",
}).map(([tool, flags]) => [tool, new Set(flags.split(" ").map(spelled))]));
FLAGS.nuxi = FLAGS.nuxt; FLAGS["vue-tsc"] = FLAGS.tsc;
// Flags that name something to load, allowed with these built-in values only.
const VALUES = { reporter: "default|verbose|dot|json|junit|basic|tap|tap-flat|html|spec|min|list|github-actions|github|summary|gitlab|checkstyle", reporters: "default|summary|github-actions", format: "stylish|json|html|compact|unix|tap|checkstyle|junit",
  formatter: "string|verbose|compact|json|tap|unix|github", environment: "node|jsdom|happy-dom|edge-runtime", env: "node|jsdom", testenvironment: "node|jsdom", pool: "threads|forks|vmThreads|vmForks", "coverage.provider": "v8|istanbul" };
const NAMED = { "react-scripts": "env", vitest: "reporter environment pool coverage.provider", jest: "reporters env testenvironment", mocha: "reporter", eslint: "format", stylelint: "formatter", biome: "reporter" };
// One spelling: tools take --out-dir for --outDir. A single letter stays as it is: -w and -W differ.
function spelled(flag) { return /^--/.test(flag) ? flag.slice(2).replace(/-/g, "").toLowerCase() : flag; }
function allowed(tool, args) {
  for (let i = 0; i < args.length; i++) {
    const a = args[i]; if (OUTSIDE_ARG.test(a) || /upload|deploy|publish/i.test(a)) return false;
    if (!a.startsWith("-") || /^--(watch|watchAll)=false$/.test(a)) continue;
    const [, flag, value] = a.match(/^([^=:]*)(?:[=:](.*))?$/), name = spelled(flag);
    if ((NAMED[tool] || "").split(" ").includes(name)) { if (!new RegExp(`^(${VALUES[name]})$`).test(value ?? args[++i] ?? "")) return false; continue; }
    if (!FLAGS[tool]?.has(name) && !(/^--no-/.test(flag) && FLAGS[tool]?.has(name.slice(2)))) return false;
  }
  return true;
}
const OUTPUT = /^(\.\/)?((dist|build|out|coverage|\.next|\.nuxt|\.output|\.astro|\.svelte-kit|\.turbo|\.cache|\.vite|\.parcel-cache)\/?|[\w.-]+\.tsbuildinfo)$/;
// tool → the first words it may have; "" = none, or a flag first
const TOOLS = { next: "build export lint typegen", vite: "build", nuxt: "build generate prepare typecheck", nuxi: "build generate prepare typecheck", astro: "build check sync", "svelte-kit": "sync",
  remix: "build vite:build", "react-router": "build typegen", gatsby: "build", docusaurus: "build", ng: "build lint", "react-scripts": "build test", "vue-cli-service": "build", parcel: "build", rsbuild: "build",
  rspack: "build", storybook: "build", prisma: "generate validate", biome: "check lint ci", webpack: ["", "build", "bundle"], vitest: ["", "run"] };
const FREE = new Set(["tsc", "vue-tsc", "svelte-check", "eslint", "stylelint", "oxlint", "jest", "mocha", "ava", "tsup", "tsdown", "unbuild", "rollup", "esbuild"]);   // any plain files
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
    if (tool === "bun" && !run && /^(test|build)$/.test(name)) return allowed("bun", tail) ? [] : no;
    if (Object.hasOwn(scripts, name)) return (run || (tool === "npm" ? name === "test" : SHORT.test(name))) && !own.some((a) => a.startsWith("-")) ? script(scripts, name, pass, inside) : no;
    if (tool === "npm") return no;
    return one(scripts, name === "exec" ? tail : rest, inside).length ? no : [];   // a tool by its name: `yarn vite build`
  }
  if (tool === "prettier") return allowed(tool, args) && args.some((a) => /^(-c|--check|-l|--list-different)$/.test(a)) ? [] : no;
  if (FREE.has(tool)) return allowed(tool, args) ? [] : no;
  const first = Object.hasOwn(TOOLS, tool) && [TOOLS[tool]].flat().join(" ").split(" ");
  return first && allowed(tool, args) && first.includes(!args[0] || args[0].startsWith("-") ? "" : args[0]) ? [] : no;
}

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

const words = (t) => [...new Set([...t.split(/[\s"'`;&|()<>=,\\$]+/), ...(split(t) || []).flat()])].filter(Boolean);
const isFile = (p) => { try { return statSync(p).isFile(); } catch { return false; } }, isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };
const list = (p) => { try { return readdirSync(p).filter((n) => n !== "node_modules"); } catch { return []; } };
const EXT = ["", ...[".js", ".mjs", ".cjs", ".ts", ".mts", ".cts", ".jsx", ".tsx", ".json", ".sh"], ...["js", "mjs", "cjs", "ts", "json"].map((e) => `/index.${e}`), "/package.json"];
export const scriptsOf = (file) => { try { return Object.fromEntries(Object.entries(JSON.parse(readFileSync(file, "utf8")).scripts || {}).filter(([, t]) => typeof t === "string")); } catch { return {}; } };
export const tracked = (root, ...globs) => (spawnSync("git", ["ls-files", "-z", "--", ...globs], { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 }).stdout || "").split("\0").filter((f) => f && !/(^|\/)node_modules\//.test(f));
// Commands that go on in another package: every package's scripts are shown then.
const ELSEWHERE = /(^|[\s"'(;&|])(cd|pushd|turbo|nx|lerna|rush|moon|wireit|ultra|workspaces?|foreach)(?=$|[\s"');&|])|\s(-w|-ws|-r|-C|-F|--(workspaces?|recursive|filter|prefix|cwd|dir|scope))(?=$|[\s="'])/;

// lines: { at, name, text }, at = the package's folder ("" = the root). Shows what can be seen, names what cannot, and gives
// a fingerprint of the former.
function judge(root, unknowns, lines, extra, blind = []) {
  const all = [...lines], files = new Map();
  // the folders a package's own scripts could be run in: its own, and every folder they name (`cd site && node build`)
  const near = (at) => { const out = [resolve(root, at)]; for (const l of all) if (l.at === at) for (const w of words(l.text)) for (const b of [...out]) { const p = resolve(b, w); if (p !== "/" && !out.includes(p) && isDir(p)) out.push(p); } return out; };
  if (unknowns.length) {
    if (all.some((l) => ELSEWHERE.test(l.text))) {
      const have = new Set(all.map((l) => `${l.at}\0${l.name}`)), named = [...new Set(all.map((l) => l.at))].flatMap(near).map((p) => relative(root, p));
      for (const at of new Set([...tracked(root, "*/package.json").map((f) => dirname(f)), ...named])) if (at) for (const [name, text] of Object.entries(scriptsOf(join(root, at, "package.json")))) if (!have.has(`${at}\0${name}`)) all.push({ at, name, text });
      for (const f of ["turbo.json", "nx.json", "lerna.json", "pnpm-workspace.yaml"]) if (isFile(join(root, f))) files.set(f, join(root, f));
    }
    for (const at of new Set(all.map((l) => l.at))) {
      const folders = near(at);
      for (const w of new Set(all.filter((l) => l.at === at).flatMap((l) => words(l.text)))) {
        const names = w === "make" ? ["Makefile", "makefile", "GNUmakefile"] : EXT.map((e) => w.replace(/\/$/, "") + e); let found = folders.includes(resolve(root, at, w));
        for (const b of folders) for (const n of names) { const p = resolve(b, n); if (isFile(p)) { found = true; files.set(relative(root, p), p); } }
        if (!found && /^[\w@./~-]+$/.test(w) && (/^(\.{0,2}|~)\//.test(w) || /\/[\w.-]+\.\w+$/.test(w) || /\.(sh|[cm]?[jt]s|py|rb)$/.test(w))) blind.push(`${visible(w)}: not found, so its contents cannot be shown`);
      }
    }
    for (const u of unknowns) blind.push(`what '${visible(u)}' does, and every file or setting it loads that is not listed above`);
  }
  const hash = (x) => createHash("sha256").update(x).digest("hex"), print = (p) => { try { return hash(readFileSync(p)); } catch { return "unreadable"; } };
  const label = ({ at, name }) => `${at ? `${visible(at)} ` : ""}${visible(name)}:`, width = Math.max(...all.map((l) => label(l).length), 0);
  const listed = [...files].sort(([a], [b]) => (a < b ? -1 : 1)).map(([f, p]) => [f, print(p)]);
  return { known: !unknowns.length, unknown: [...new Set(unknowns)].map(visible), warn: all.some((l) => LOOKS.test(l.text.replace(/_/g, " "))),
    show: [...all.map((l) => `${label(l).padEnd(width)} ${visible(l.text)}`), ...listed.map(([f]) => `file ${visible(f)} (its contents are not shown here: read it first)`)],
    blind: [...new Set(blind)], seen: hash(JSON.stringify([extra, all, listed, blind])) };
}
// What a shell command would run.
export function examine(root, scripts, cmd) {
  const s = mentioned(scripts, cmd, new Set());
  return judge(root, unknown(scripts, cmd), [{ at: "", name: "command", text: cmd }, ...[...s].map((n) => ({ at: "", name: n, text: scripts[n] }))], "command");
}

// The packages of this project that an install links in, and so runs the install scripts of: its workspaces, and every
// dependency given as a folder, wherever that is and however deep.
const LOCAL = /^(?:(?:file|link|portal):(?:\/\/)?|(?=\.|~\/|\/|[a-zA-Z]:[\\/]))(.*)$/;
function localPackages(root) {
  const found = new Set([""]), unread = [], strings = (x) => (typeof x === "string" ? [x] : x && typeof x === "object" ? Object.values(x).flatMap(strings) : []);
  const walk = (at) => {
    let p; try { p = JSON.parse(readFileSync(join(root, at, "package.json"), "utf8")); } catch { return; }
    if (p.workspaces || (!at && isFile(join(root, "pnpm-workspace.yaml")))) {
      for (const f of tracked(root, `${at ? `${at}/` : ""}*/package.json`)) add(dirname(f));
      // and the folders the setting names, which git may ignore
      const yaml = at ? "" : read(join(root, "pnpm-workspace.yaml")), globs = [...strings(p.workspaces), ...[...yaml.matchAll(/^\s*-\s*["']?([^"'\s#]+)/gm)].map((m) => m[1])];
      for (const g of globs) { const dir = resolve(root, at, g.replace(/\/?\*.*$/, "")); for (const d of g.includes("*") ? list(dir).map((n) => join(dir, n)) : [dir]) if (isFile(join(d, "package.json"))) add(relative(root, d)); }
    }
    for (const spec of strings([p.dependencies, p.devDependencies, p.optionalDependencies, p.overrides, p.resolutions, p.pnpm?.overrides])) {
      if (/^exec:/.test(spec)) unread.push(spec);   // Yarn runs a script to make the package
      const m = spec.match(LOCAL); if (!m) continue;
      const dir = resolve(root, at, m[1].replace(/^~(?=\/)/, homedir()));
      if (isFile(join(dir, "package.json"))) add(relative(root, dir)); else unread.push(spec);
    }
  };
  const add = (at) => { if (!found.has(at)) { found.add(at); walk(at); } };
  walk(""); return { found: [...found], unread };
}
// What installing the dependencies runs of the project's own; null = nothing.
export function examineInstall(root, pm) {
  const { found, unread } = localPackages(root);
  const lines = [], unknowns = [...unread], blind = unread.map((s) => `the local package ${visible(s)}: it cannot be read, so its install scripts are not known`);
  if (pm === "pnpm" && isFile(join(root, ".pnpmfile.cjs"))) { unknowns.push(".pnpmfile.cjs"); lines.push({ at: "", name: "pnpm loads", text: ".pnpmfile.cjs" }); }
  for (const at of found) {
    const scripts = scriptsOf(join(root, at, "package.json"));
    if (isFile(join(root, at, "binding.gyp")) && !scripts.install && !scripts.preinstall) scripts.install = "node-gyp rebuild";
    const hooks = [...(at ? [] : ROOT_HOOKS[pm] || []), ...INSTALL_HOOKS].filter((h) => typeof scripts[h] === "string"), seen = new Set(hooks);
    for (const h of hooks) { unknowns.push(...unknown(scripts, scripts[h], [h])); mentioned(scripts, scripts[h], seen); }
    lines.push(...[...seen].map((n) => ({ at, name: n, text: scripts[n] })));
  }
  return lines.length || unread.length ? judge(root, unknowns, lines, "install", blind) : null;
}
