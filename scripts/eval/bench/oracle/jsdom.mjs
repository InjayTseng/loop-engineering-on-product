// jsdom.mjs — the same environment as dom.mjs, on jsdom: a cross-check that the mini DOM is not what decides
// a case. jsdom is not a dependency of this repo; point JSDOM_DIR at a directory where `npm i jsdom` was run.
//   JSDOM_DIR=/tmp/jsdom ORACLE_DOM=jsdom node scripts/eval/bench/oracle/run.mjs
import { createRequire } from "node:module";
import { join } from "node:path";

const { JSDOM, VirtualConsole } = createRequire(join(process.env.JSDOM_DIR || process.cwd(), "package.json"))("jsdom");

export function open(html, { storage = new Map(), clock = { t: Date.parse("2026-10-01T09:00:00") } } = {}) {
  const events = [], nav = [], errors = [];
  const vc = new VirtualConsole();
  // jsdom does not navigate: `location.href = …` raises "Not implemented: navigation". That is the record of it.
  vc.on("jsdomError", (e) => { const m = String(e.message || e); if (/navigation/i.test(m)) nav.push("(navigation)"); else errors.push(m.split("\n")[0]); });
  const dom = new JSDOM(html, { url: "https://tally.example/", runScripts: "dangerously", virtualConsole: vc,
    beforeParse(window) {
      for (const [k, v] of storage) window.localStorage.setItem(k, v);
      window.navigator.sendBeacon = (url, data) => { events.push(String(data)); return true; };
      const R = window.Date;
      window.Date = class extends R { constructor(...a) { if (a.length) super(...a); else super(clock.t); } static now() { return clock.t; } };
    } });
  const w = dom.window;
  const sync = () => { storage.clear(); for (let i = 0; i < w.localStorage.length; i++) { const k = w.localStorage.key(i); storage.set(k, w.localStorage.getItem(k)); } };
  return { kind: "jsdom", document: w.document, events, nav, errors, scriptError: errors.find((e) => /SyntaxError|Uncaught/.test(e)) || null, storage, clock,
    fire: (el, type, init = {}) => el.dispatchEvent(new w.Event(type, init)),
    flush: () => {},
    reload: () => { sync(); w.close(); return open(html, { storage, clock }); } };
}
