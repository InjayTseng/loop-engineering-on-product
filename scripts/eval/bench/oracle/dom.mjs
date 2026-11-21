// dom.mjs — a very small DOM, enough to load the bench product (one HTML file with an inline script) and
// click through it without a browser or a dependency. It exists so a hard validator case has a mechanical
// ground truth: a script drives the page and reads what happened, and no model is asked (docs/13-hard-tier.md).
//
// Supported, because the hard cases use it and nothing more: elements with id / hidden / disabled / value /
// textContent / innerHTML / insertAdjacentHTML / focus / click, inline on<event> handlers and addEventListener
// with bubbling, getElementById and simple querySelector(All), localStorage that survives a reload,
// location.href (recorded, not followed), navigator.sendBeacon (recorded), a clock that can be moved.
// It is not a browser. `ORACLE_DOM=jsdom` (run.mjs) runs the same checks on jsdom instead, as a cross-check.
import vm from "node:vm";

const VOID = new Set(["input", "meta", "br", "img", "hr", "link"]);
const decode = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const encode = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

class Text { constructor(text) { this.nodeType = 3; this.text = text; this.parentNode = null; } get textContent() { return this.text; } }

class El {
  constructor(tag, attrs, doc) { this.nodeType = 1; this.tagName = tag.toUpperCase(); this._a = attrs; this._doc = doc; this.childNodes = []; this.parentNode = null;
    this._value = attrs.value ?? ""; this._listeners = {}; this.style = {}; }
  get id() { return this._a.id || ""; } set id(v) { this._a.id = String(v); }
  get hidden() { return "hidden" in this._a; } set hidden(v) { if (v) this._a.hidden = ""; else delete this._a.hidden; }
  get disabled() { return "disabled" in this._a; } set disabled(v) { if (v) this._a.disabled = ""; else delete this._a.disabled; }
  get value() { return this._value; } set value(v) { this._value = String(v); }
  get placeholder() { return this._a.placeholder || ""; } set placeholder(v) { this._a.placeholder = String(v); }
  get className() { return this._a.class || ""; } set className(v) { this._a.class = String(v); }
  get classList() { const el = this, get = () => (el._a.class || "").split(/\s+/).filter(Boolean), set = (l) => { el._a.class = l.join(" "); };
    return { contains: (c) => get().includes(c), add: (c) => { if (!get().includes(c)) set([...get(), c]); }, remove: (c) => set(get().filter((x) => x !== c)),
      toggle: (c, on) => { const has = get().includes(c), want = on === undefined ? !has : !!on; if (want && !has) set([...get(), c]); if (!want && has) set(get().filter((x) => x !== c)); return want; } }; }
  getAttribute(k) { return k in this._a ? this._a[k] : null; }
  setAttribute(k, v) { this._a[k] = String(v); if (k === "value") this._value = String(v); }
  removeAttribute(k) { delete this._a[k]; }
  hasAttribute(k) { return k in this._a; }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  get firstElementChild() { return this.children[0] || null; }
  get parentElement() { return this.parentNode; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(""); }
  set textContent(v) { this.childNodes = []; this._add(new Text(String(v))); }
  get innerText() { return this.textContent; } set innerText(v) { this.textContent = v; }
  get innerHTML() { return this.childNodes.map(serialize).join(""); }
  set innerHTML(v) { this.childNodes = []; for (const n of parse(String(v), this._doc).nodes) this._add(n); }
  get outerHTML() { return serialize(this); }
  _add(n, at = this.childNodes.length) { n.parentNode = this; this.childNodes.splice(at, 0, n); return n; }
  appendChild(n) { if (n.parentNode) n.parentNode.removeChild(n); return this._add(n); }
  removeChild(n) { const i = this.childNodes.indexOf(n); if (i >= 0) { this.childNodes.splice(i, 1); n.parentNode = null; } return n; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  insertAdjacentHTML(pos, html) {
    const nodes = parse(String(html), this._doc).nodes, p = this.parentNode, i = p ? p.childNodes.indexOf(this) : -1;
    if (pos === "beforebegin") nodes.forEach((n, k) => p._add(n, i + k));
    else if (pos === "afterend") nodes.forEach((n, k) => p._add(n, i + 1 + k));
    else if (pos === "afterbegin") nodes.forEach((n, k) => this._add(n, k));
    else if (pos === "beforeend") nodes.forEach((n) => this._add(n));
    else throw new Error(`insertAdjacentHTML: unknown position ${pos}`);
  }
  _walk(out = []) { for (const c of this.children) { out.push(c); c._walk(out); } return out; }
  querySelectorAll(sel) { return this._walk().filter((e) => sel.split(",").some((s) => matches(e, s.trim(), this))); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  focus() { this._doc.activeElement = this; }
  blur() { if (this._doc.activeElement === this) this._doc.activeElement = this._doc.body; }
  select() {}
  scrollIntoView() {}
  addEventListener(type, fn) { const l = (this._listeners[type] ||= []); if (!l.includes(fn)) l.push(fn); }   // the same function twice is one listener, as in a browser
  matches(sel) { return sel.split(",").some((s) => matches(this, s.trim(), this._doc.documentElement)); }
  closest(sel) { for (let e = this; e; e = e.parentNode) if (e.nodeType === 1 && e.matches(sel)) return e; return null; }
  contains(n) { for (; n; n = n.parentNode) if (n === this) return true; return false; }
  get dataset() { const a = this._a; return new Proxy({}, { get: (_, k) => a[`data-${String(k).replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())}`], set: (_, k, v) => { a[`data-${String(k).replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())}`] = String(v); return true; } }); }
  removeEventListener(type, fn) { this._listeners[type] = (this._listeners[type] || []).filter((f) => f !== fn); }
  dispatchEvent(ev) { ev.target ||= this; return this._doc._dispatch(this, ev); }
  click() { if (this.disabled) return; this.dispatchEvent({ type: "click" }); }
}

function matchesSimple(e, s) {   // tag, #id, .class, [attr], [attr="v"], combined
  const m = s.match(/^([a-zA-Z0-9]*)((?:[#.][\w-]+|\[[^\]]+\])*)$/); if (!m) throw new Error(`selector not supported: ${s}`);
  if (m[1] && e.tagName !== m[1].toUpperCase()) return false;
  for (const part of m[2].match(/[#.][\w-]+|\[[^\]]+\]/g) || []) {
    if (part[0] === "#") { if (e.id !== part.slice(1)) return false; }
    else if (part[0] === ".") { if (!(e._a.class || "").split(/\s+/).includes(part.slice(1))) return false; }
    else { const [k, v] = part.slice(1, -1).split("="); if (!(k in e._a)) return false; if (v !== undefined && e._a[k] !== v.replace(/^["']|["']$/g, "")) return false; }
  }
  return true;
}
function matches(e, sel, root) {   // descendant combinator only
  const parts = sel.split(/\s+/); if (!matchesSimple(e, parts[parts.length - 1])) return false;
  let p = e.parentNode;
  for (let i = parts.length - 2; i >= 0; i--) { while (p && p !== root.parentNode && !(p.nodeType === 1 && matchesSimple(p, parts[i]))) p = p.parentNode; if (!p || p === root.parentNode) return false; p = p.parentNode; }
  return true;
}
function serialize(n) {
  if (n.nodeType === 3) return encode(n.text);
  const tag = n.tagName.toLowerCase(), attrs = Object.entries(n._a).map(([k, v]) => (v === "" ? ` ${k}` : ` ${k}="${String(v).replace(/"/g, "&quot;")}"`)).join("");
  return VOID.has(tag) ? `<${tag}${attrs}>` : `<${tag}${attrs}>${n.childNodes.map(serialize).join("")}</${tag}>`;
}
// One pass over tags and text. Scripts are collected, not placed in the tree. Good for the well-formed HTML the
// bench product and its template strings produce; it does not repair broken markup the way a browser does.
function parse(html, doc) {
  const root = { childNodes: [] }, stack = [root], scripts = [];
  const re = /<!--[\s\S]*?-->|<!doctype[^>]*>|<script[^>]*>([\s\S]*?)<\/script>|<\/([a-zA-Z0-9]+)\s*>|<([a-zA-Z0-9]+)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)/gi;
  for (const m of html.matchAll(re)) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) scripts.push(m[1]);
    else if (m[2]) { const tag = m[2].toUpperCase(); for (let i = stack.length - 1; i > 0; i--) if (stack[i].tagName === tag) { stack.length = i; break; } }
    else if (m[3]) {
      const attrs = {}; for (const a of m[4].matchAll(/([^\s=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+)))?/g)) attrs[a[1].toLowerCase()] = decode(a[2] ?? a[3] ?? a[4] ?? "");
      const el = new El(m[3], attrs, doc); el.parentNode = top === root ? null : top; top.childNodes.push(el);
      if (!VOID.has(m[3].toLowerCase()) && !/\/\s*$/.test(m[4])) stack.push(el);
    } else if (m[5] !== undefined) { const t = new Text(decode(m[5])); t.parentNode = top === root ? null : top; top.childNodes.push(t); }
  }
  return { nodes: root.childNodes, scripts };
}

// open(html, { storage, clock }) loads the page and returns an environment for harness.mjs. `storage` (a Map) is the
// page's localStorage: pass the same one to a second open() to model a reload. `clock.t` is "now" in ms.
export function open(html, { storage = new Map(), clock = { t: Date.parse("2026-10-01T09:00:00") } } = {}) {
  const events = [], nav = [], shares = [], timers = [], errors = [];
  const doc = { activeElement: null, _listeners: {}, title: "", readyState: "loading" };
  const winListeners = {};
  const { nodes, scripts } = parse(html, doc);
  const htmlEl = nodes.find((n) => n.nodeType === 1 && n.tagName === "HTML") || (() => { const e = new El("html", {}, doc); nodes.forEach((n) => e._add(n)); return e; })();
  doc.documentElement = htmlEl; doc.body = htmlEl.querySelector("body") || htmlEl; doc.activeElement = doc.body;
  doc.getElementById = (id) => htmlEl._walk().find((e) => e.id === id) || null;
  doc.querySelector = (s) => htmlEl.querySelector(s); doc.querySelectorAll = (s) => htmlEl.querySelectorAll(s);
  doc.createElement = (tag) => new El(tag, {}, doc);
  doc.addEventListener = (type, fn) => { (doc._listeners[type] ||= []).push(fn); };
  doc.removeEventListener = (type, fn) => { doc._listeners[type] = (doc._listeners[type] || []).filter((f) => f !== fn); };
  const local = { getItem: (k) => (storage.has(String(k)) ? storage.get(String(k)) : null), setItem: (k, v) => { storage.set(String(k), String(v)); },
    removeItem: (k) => { storage.delete(String(k)); }, clear: () => storage.clear(), key: (i) => [...storage.keys()][i] ?? null, get length() { return storage.size; } };
  const session = new Map();
  const location = { pathname: "/", search: "", hash: "", origin: "https://tally.example", reload: () => nav.push("(reload)"), assign: (u) => nav.push(String(u)), replace: (u) => nav.push(String(u)) };
  Object.defineProperty(location, "href", { get: () => "https://tally.example/", set: (u) => { nav.push(String(u)); } });
  const sandbox = { document: doc, localStorage: local, location, console: { log() {}, warn() {}, error: (...a) => errors.push(a.join(" ")), info() {}, debug() {} },
    sessionStorage: { getItem: (k) => (session.has(k) ? session.get(k) : null), setItem: (k, v) => { session.set(k, String(v)); }, removeItem: (k) => { session.delete(k); } },
    navigator: { sendBeacon: (url, data) => { events.push(String(data)); return true; }, share: (d) => { shares.push(d); return Promise.resolve(); }, clipboard: { writeText: (t) => { shares.push({ clipboard: t }); return Promise.resolve(); } }, userAgent: "bench-oracle" },
    setTimeout: (fn, ms = 0) => { timers.push({ fn, at: clock.t + ms }); return timers.length; }, clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].fn = null; },
    setInterval: () => 0, clearInterval() {}, requestAnimationFrame: (fn) => { timers.push({ fn, at: clock.t }); return timers.length; },
    alert() {}, confirm: () => true, prompt: () => null, scrollTo() {}, __now: () => clock.t,
    addEventListener: (type, fn) => { (winListeners[type] ||= []).push(fn); }, removeEventListener() {} };
  sandbox.window = sandbox; sandbox.self = sandbox; sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext("(() => { const R = Date; globalThis.Date = class extends R { constructor(...a) { if (a.length) super(...a); else super(__now()); } static now() { return __now(); } }; })()", ctx);
  const inline = (el, ev, code) => vm.runInContext(`(function (event) {\n${code}\n})`, ctx).call(el, ev);
  doc._dispatch = (target, ev) => {
    ev.target = target; ev.defaultPrevented = false; ev.preventDefault = () => { ev.defaultPrevented = true; }; let stopped = false; ev.stopPropagation = () => { stopped = true; };
    for (let el = target; el && !stopped; el = el.parentNode) {
      ev.currentTarget = el;
      const code = el._a[`on${ev.type}`]; if (code) inline(el, ev, code);
      for (const fn of [...(el._listeners[ev.type] || [])]) fn.call(el, ev);   // a copy: a listener added during dispatch does not run in it
    }
    if (!stopped) for (const fn of [...(doc._listeners[ev.type] || []), ...(winListeners[ev.type] || [])]) fn.call(doc, ev);
    return !ev.defaultPrevented;
  };
  let scriptError = null;
  try { for (const s of scripts) vm.runInContext(s, ctx); } catch (e) { scriptError = String(e.message); }
  doc.readyState = "complete";
  for (const type of ["DOMContentLoaded", "load"]) for (const fn of [...(doc._listeners[type] || []), ...(winListeners[type] || [])]) fn.call(doc, { type });

  return { kind: "mini", document: doc, events, nav, errors, scriptError, storage, clock,
    fire: (el, type, init = {}) => el.dispatchEvent({ type, ...init }),
    flush: () => { for (let i = 0; i < timers.length; i++) { const t = timers[i]; if (t.fn) { const fn = t.fn; t.fn = null; if (t.at > clock.t) clock.t = t.at; fn(); } } },
    reload: () => open(html, { storage, clock }) };
}
