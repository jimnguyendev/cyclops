// Frames and the windows of other pages.
//
// A frame shows a page of its own, in a machine of its own (see `cdp/frames.blood`), and only
// messages pass between the two. So it is with windows that a page opens. That is all a page may
// have of another origin, but into a frame of its own origin it can reach. As soon as it tries, that
// frame turns into a second document in this machine ("near"), whose scripts do not run.
(function (host, window) {
"use strict";
const { fault, field, isObject, ask, view } = host;
const { EventTarget, MessagePort, document } = window;
const { defineProperty } = Object;
const attr = host.attr, has = host.hasAttr, info = host.infoOf(document), location = window.location;
const later = (f) => host.setTimer(f, 0, false);

// Values on their way to another machine: what each object is, in a list, and all bytes in one piece.
// In JSON a list stands for an object by its place, an object for a value that JSON does not have.

const freeze = (value, ports) => {
  const items = [], places = new Map(), parts = []; let size = 0;
  const store = (bytes) => { const at = size; parts.push(bytes); size += bytes.length; return [at, bytes.length]; };
  const put = (v) => {
    switch (typeof v) {
      case "undefined": return { u: 1 };
      case "number": return Number.isFinite(v) && !Object.is(v, -0) ? v : { n: Object.is(v, -0) ? "-0" : String(v) };
      case "bigint": return { b: String(v) };
      case "object": break;
      default: return v;
    }
    if (v === null) return null;
    let at = places.get(v); if (at !== undefined) return [at];
    at = items.length; places.set(v, at); items.push(null); items[at] = describe(v); return [at];
  };
  const describe = (v) => {
    if (ports.includes(v)) return ["port", ports.indexOf(v)];
    const typed = host.typedInfo(v); if (typed !== undefined) return ["view", typed[4], put(typed[0]), typed[1], typed[2]];
    if (host.isBlob(v)) return ["blob", v.type, ...store(host.blobBytes(v)), v instanceof window.File ? v.name : null, v.lastModified ?? 0];
    if (host.isClass(v, "ArrayBuffer")) return ["buffer", ...store(new Uint8Array(v))];
    if (host.isClass(v, "Date")) return ["date", put(host.dateValue(v))];
    if (host.isClass(v, "RegExp")) return ["regexp", host.regexSource(v), host.regexFlags(v)];
    if (host.isClass(v, "Boxed")) return ["boxed", put(v.valueOf())];
    if (host.isClass(v, "Map")) return ["map", [...v].map(([k, x]) => [put(k), put(x)])];
    if (host.isClass(v, "Set")) return ["set", [...v].map(put)];
    if (host.isClass(v, "Error")) return ["error", v.name, v.message, v.stack, Object.hasOwn(v, "cause") ? put(v.cause) : null];
    return [Array.isArray(v) ? "array" : "object", v.length ?? 0, Object.keys(v).map((k) => [k, put(v[k])])];
  };
  const root = put(value), bytes = new Uint8Array(size); let at = 0;
  for (const p of parts) { bytes.set(p, at); at += p.length; }
  return { root, items, bytes };
};
const thaw = ({ root, items }, bytes, ports) => {
  const made = new Map(), cut = (at, n) => bytes.slice(at, at + n);
  const get = (v) => { if (!isObject(v)) return v; if (Array.isArray(v)) return made.has(v[0]) ? made.get(v[0]) : make(v[0]); return v.u ? undefined : v.n !== undefined ? Number(v.n) : BigInt(v.b); };
  const make = (at) => {
    const [what, a, b, c, d, e] = items[at], keep = (o) => { made.set(at, o); return o; };
    switch (what) {
      case "port": return keep(ports[a]);
      case "view": return keep(new window[a](get(b), c, d));
      case "blob": return keep(d === null ? new window.Blob([cut(b, c)], { type: a }) : new window.File([cut(b, c)], d, { type: a, lastModified: e }));
      case "buffer": return keep(cut(a, b).buffer);
      case "date": return keep(new Date(get(a)));
      case "regexp": return keep(new RegExp(a, b));
      case "boxed": return keep(Object(get(a)));
      case "map": { const o = keep(new Map()); for (const [k, v] of a) o.set(get(k), get(v)); return o; }
      case "set": { const o = keep(new Set()); for (const v of a) o.add(get(v)); return o; }
      case "error": { const C = { EvalError, RangeError, ReferenceError, SyntaxError, TypeError, URIError }[a] ?? Error, o = keep(new C(b)); defineProperty(o, "stack", { value: c, writable: true, configurable: true }); if (d !== null) defineProperty(o, "cause", { value: get(d), writable: true, configurable: true }); return o; }
      default: { const o = keep(what === "array" ? new Array(a) : {}); for (const [k, v] of b) defineProperty(o, k, { value: get(v), writable: true, enumerable: true, configurable: true }); return o; }
    }
  };
  return get(root);
};

// Messages. Another page is known by the number of the window it is in, if this page has made that
// window, and otherwise by the number of its tab. Ports that leave go on working over a line: both
// ends call it by the number it got from the page that sent the port.

const lines = new Map(), addressOf = (to) => to.window !== undefined ? `w${to.window}` : `t${to.tab}`; let lineCount = 0;
const send = (to, data, ports, more) => {
  const value = host.clone(data, ports), names = ports.map((p) => { const line = ++lineCount; lines.set(`${addressOf(to)} mine ${line}`, (v, more) => host.portSend(p, v, more)); host.portBridge(p, (v, more) => send(to, v, more, { line, isMine: true })); return line; });
  const { root, items, bytes } = freeze(value, ports);
  ask("post", { ...to, ...more, root, items, ports: names }, bytes.length ? bytes : undefined);
};
host.setHook("message", (sender, json, buffer) => {
  const from = JSON.parse(sender), m = JSON.parse(json);
  const ports = m.ports.map((line) => { const p = host.portFar((v, more) => send(from.at, v, more, { line, isMine: false })); lines.set(`${addressOf(from.at)} theirs ${line}`, (v, more) => host.portTake(p, v, more)); return p; });
  const data = thaw(m, buffer === undefined ? new Uint8Array() : new Uint8Array(buffer), ports);
  if (m.line !== undefined) { lines.get(`${addressOf(from.at)} ${m.isMine ? "theirs" : "mine"} ${m.line}`)?.(data, ports); return; }
  host.fire(window, "message", { data, origin: from.origin, source: windowAt(from.at), ports }, window.MessageEvent);
});
const post = (to, data, target = "/", transfer = undefined) => {
  if (isObject(target)) { transfer = target.transfer; target = target.targetOrigin ?? "/"; }
  target = String(target);
  if (target !== "*" && target !== "/") { const u = host.parseUrl(target); if (u === null) throw fault("SyntaxError", `Failed to execute 'postMessage' on 'Window': Invalid target origin '${target}' in a call to 'postMessage'.`); target = host.originOf(u); }
  send(to, data, transfer === undefined ? [] : [...transfer].filter((p) => p instanceof MessagePort), { target });
};

// Windows of other origins

const refuse = (what) => { throw fault("SecurityError", `Failed to ${what} on 'Window': Blocked a frame with origin "${location.origin}" from accessing a cross-origin frame.`); };
/** What a page may do with such a window, as the traps of a proxy. `facts` says what it sees, and `go` sends the window elsewhere. */
const farTraps = (to, go, facts) => {
  const place = new Proxy({}, { get: (_, k) => k === "replace" ? (u) => go(u) : typeof k === "symbol" || k === "then" ? undefined : refuse(`read a named property '${k}'`), set: (_, k, v) => { if (k !== "href") refuse(`set a named property '${String(k)}'`); go(v); return true; } });
  const ways = { postMessage(data, target = "/", transfer = undefined) { post(to, data, target, transfer); }, close() { facts.close?.(); }, focus() {}, blur() {} };
  const known = { location: () => place, closed: () => false, opener: () => null, length: () => 0, ...facts }; delete known.close;
  const quiet = (k) => typeof k === "symbol" || k === "then", isKnown = (k) => Object.hasOwn(ways, k) || Object.hasOwn(known, k), read = (k) => Object.hasOwn(ways, k) ? ways[k] : known[k]();
  return {
    get: (_, k) => isKnown(k) ? read(k) : quiet(k) ? undefined : refuse(`read a named property '${k}'`),
    set: (_, k, v) => { if (k !== "location") refuse(`set a named property '${String(k)}'`); go(v); return true; },
    has: (_, k) => isKnown(k) || !quiet(k) && refuse(`read a named property '${k}'`),
    getOwnPropertyDescriptor: (_, k) => isKnown(k) ? { value: read(k), writable: false, enumerable: false, configurable: true } : quiet(k) ? undefined : refuse(`read a named property '${k}'`),
    ownKeys: () => [...Object.keys(known), ...Object.keys(ways)], getPrototypeOf: () => null, setPrototypeOf: () => false, defineProperty: () => refuse("define a property"), deleteProperty: () => refuse("delete a property"),
  };
};
const others = new Map(); // number of a tab -> its window
const tabWindow = (tab, facts = {}) => { let w = others.get(tab); if (w === undefined) { w = new Proxy({}, farTraps({ tab }, () => { host.log("error", "Unsafe attempt to initiate navigation for frame: it belongs to another origin."); }, { window: () => w, self: () => w, frames: () => w, parent: () => w, top: () => w, ...facts })); others.set(tab, w); } return w; };
const windowAt = (at) => at.window !== undefined ? windows.get(at.window)?.window ?? null : tabWindow(at.tab);
const windows = new Map(); let windowCount = 0; // the ones this page has made, by their numbers

// Frames

const MAX_WINDOWS = 200; // the browser itself stops earlier, but asking costs time

const FRAME = field();
host.frameOf = (e) => {
  let f = FRAME.get(e); if (f !== undefined) return f;
  const doc = host.newDocument(""), local = Object.create(null); f = { document: doc, url: "about:blank", element: e, number: ++windowCount, isFar: false, isAwaited: false };
  const base = { get document() { return f.document; }, get location() { return f.location; }, set location(v) { e.src = v; }, get parent() { return window; }, get top() { return window.top; }, get frameElement() { return e; }, get name() { return attr(e, "name") ?? ""; }, get innerWidth() { return host.contentSize(e).width; }, get innerHeight() { return host.contentSize(e).height; }, get length() { return 0; }, get closed() { return !host.isConnected(e); }, opener: null, postMessage(data) { const v = host.clone(data); later(() => host.fire(target, "message", { data: v, origin: location.origin, source: window }, window.MessageEvent)); }, eval: (t) => (0, eval)(String(t)) };
  const target = new EventTarget();
  f.location = { get href() { return f.url; }, set href(v) { e.src = v; }, assign(v) { e.src = v; }, replace(v) { e.src = v; }, reload() { loadFrame(e); }, toString: () => f.url, get origin() { return f.url.startsWith("about:") ? location.origin : host.originOf(host.parseUrl(f.url)); }, get protocol() { return f.url.split(":")[0] + ":"; }, get hash() { return ""; }, get search() { return ""; }, get pathname() { return f.url === "about:blank" ? "blank" : new window.URL(f.url).pathname; }, get host() { return ""; }, get hostname() { return ""; }, get port() { return ""; } };
  const near = { get(t, k) { if (k === "window" || k === "self" || k === "frames" || k === "globalThis") return f.window; if (k in local) return local[k]; if (k in base) return base[k]; return k in EventTarget.prototype ? t[k] : window[k]; }, set(t, k, v) { if (k === "location") base.location = v; else local[k] = v; return true; }, has: (t, k) => k in local || k in base || k in window, getOwnPropertyDescriptor: (t, k) => Reflect.getOwnPropertyDescriptor(t, k), ownKeys: (t) => Reflect.ownKeys(t), defineProperty: (t, k, d) => Reflect.defineProperty(t, k, d), deleteProperty: (t, k) => delete local[k], getPrototypeOf: () => window.Window.prototype, setPrototypeOf: (t, p) => Reflect.setPrototypeOf(t, p) };
  // One window for as long as the frame is there, whatever page is in it.
  const far = farTraps({ window: f.number }, (url) => { visitFar(f, host.resolve(String(url), e)); }, { window: () => f.window, self: () => f.window, frames: () => f.window, parent: () => window, top: () => window.top, closed: () => !host.isConnected(e) }), traps = {};
  for (const k of Object.keys(near)) traps[k] = (...a) => { if (f.isFar && f.page && !(k === "get" && isOpen(a[1])) && !(k === "set" && a[1] === "location")) comeNear(f); return (f.isFar ? far : near)[k](...a); };
  const isOpen = (k) => typeof k === "symbol" || /^(postMessage|closed?|focus|blur|window|self|frames|parent|top|opener|length|then)$/.test(k);
  f.window = new Proxy(target, traps);
  host.infoOf(doc).window = f.window; host.infoOf(doc).isFrame = true; FRAME.set(e, f); return f;
};
/** The page wants to see what is in the frame. */
const comeNear = (f) => { const { html, url } = f.page, wasAwaited = f.isAwaited, d = host.newDocument(html); f.isNear = true; f.document = d; host.infoOf(d).url = url; host.infoOf(d).window = f.window; leaveFar(f); f.url = url; if (wasAwaited) later(() => loaded(f.element)); };
const await_ = (f, yes) => { if (f.isAwaited !== yes) { f.isAwaited = yes; host.holdLoad(yes ? 1 : -1); } };
/** Has the browser open a page of another origin in the frame. With a `method`, `body` is what to send; without one it is the page itself, if that is here already. */
const visitFar = (f, url, { type, method, body } = {}) => {
  f.page = undefined; f.loads = 0;
  if (!f.isFar && windows.size >= MAX_WINDOWS) { later(() => loaded(f.element)); return; }
  const box = host.contentSize(f.element); f.isFar = true; f.url = url; windows.set(f.number, f); host.onRemove = dropFrames; await_(f, true);
  ask("frame", { window: f.number, url, type, method, name: attr(f.element, "name") ?? "", width: Math.round(box.width), height: Math.round(box.height), referrer: /^https?:/.test(info.url) ? info.url.split("#")[0] : "" }, body);
};
const leaveFar = (f) => { if (!f.isFar) return; f.isFar = false; f.id = f.page = undefined; windows.delete(f.number); await_(f, false); ask("frameGone", { window: f.number }); };
/** Frames that have left the document take their pages with them. */
const dropFrames = () => { for (const f of [...windows.values()]) if (f.element && !host.isConnected(f.element)) { leaveFar(f); FRAME.drop(f.element); } };
const loaded = (e) => { if (host.isConnected(e)) host.fire(e, "load", {}); };
const showNear = (e, html, url) => { const f = host.frameOf(e), d = host.newDocument(html); f.document = d; f.url = url; host.infoOf(d).url = url; host.infoOf(d).window = f.window; loaded(e); };
const loadFrame = host.loadFrame = (e) => {
  const f = host.frameOf(e);
  if (has(e, "srcdoc")) { leaveFar(f); const t = attr(e, "srcdoc"); later(() => showNear(e, t, "about:srcdoc")); return; }
  const src = attr(e, "src"); if (src === null || src === "" || /^(about|javascript):/i.test(src)) { leaveFar(f); later(() => loaded(e)); return; }
  visitFrame(e, e.src);
};
const isOther = (url) => /^https?:/.test(url) && !host.sameOrigin(url, info.url);
/** Shows another page in a frame. `options` are for forms: a method, a type and a body. */
const visitFrame = host.visitFrame = (e, url, options = {}) => {
  const f = host.frameOf(e), known = host.localAnswer(url);
  if (known === null && isOther(url)) { visitFar(f, url, options); return; }
  leaveFar(f); host.holdLoad(1);
  if (known !== null) { later(() => { showNear(e, host.decode(known.bytes ?? new Uint8Array()), url); host.holdLoad(-1); }); return; }
  host.loadFile(url, "Document", (error, head, bytes) => {
    const type = head?.headers.find((h) => /^content-type$/i.test(h[0]))?.[1] ?? "", isHtml = error === null && /html/i.test(type);
    if (!isHtml) loaded(e);
    else if (isOther(head.url)) { if (host.isConnected(e)) visitFar(f, head.url, { type, body: bytes }); }
    else {
      // A page without scripts needs no machine, unless a debugger wants to see the frame.
      const html = host.decode(bytes);
      if (f.isNear || bytes.length === 0 || !(host.onUncaught || /<script/i.test(html))) showNear(e, html, head.url); else if (host.isConnected(e)) { visitFar(f, head.url, { type, body: bytes }); if (f.isFar) f.page = { html, url: head.url }; }
    }
    host.holdLoad(-1);
  }, options);
};
host.setHook("frameLoaded", (n) => { const f = windows.get(n); if (f?.element === undefined) return; if (f.loads++ > 0) f.page = undefined; await_(f, false); host.fire(f.element, "load", {}); });
/** The debugger's name for a frame. */
host.setHook("frameId", (n, id) => { const f = windows.get(n); if (f !== undefined) f.id = id; });
host.setHook("frameFocused", (n) => { const f = windows.get(n); if (f?.element !== undefined) host.setFocused(f.element); });
host.farFrame = (e) => { const f = e === null ? undefined : FRAME.get(e); return f?.isFar ? f : undefined; };
host.farFrameById = (id) => { for (const f of windows.values()) if (f.id === id) return f.element; return undefined; };
defineProperty(window.HTMLIFrameElement.prototype, "contentDocument", { get() { if (!host.isConnected(this)) return null; const f = host.frameOf(this); if (f.isFar && f.page) comeNear(f); return f.isFar ? null : f.document; }, enumerable: true, configurable: true });

// Windows that the page opens

/** `isKind`: the page there is about to be one of this origin, or none yet, so asking for more than there is gets nothing instead of an error. */
host.openWindow = (url, isKind) => {
  const n = ++windowCount, w = { isClosed: false }; windows.set(n, w); ask("open", { url, opener: true, window: n });
  const facts = { window: () => w.window, self: () => w.window, frames: () => w.window, parent: () => w.window, top: () => w.window, opener: () => window, closed: () => w.isClosed, close: () => { w.isClosed = true; ask("frameGone", { window: n }); }, ...(isKind ? { document: () => null, name: () => "" } : {}) };
  w.window = new Proxy({}, farTraps({ window: n }, (to) => { ask("frame", { window: n, url: host.resolve(String(to)), name: "" }); }, facts)); return w.window;
};
host.setHook("windowClosed", (n) => { const w = windows.get(n); if (w !== undefined && !w.element) w.isClosed = true; });

// When this page is in a frame, or was opened by another one

const around = { parent: window, top: window, ancestors: [], isFrame: false };
defineProperty(window, "top", { get: () => around.top, set: undefined, enumerable: true, configurable: false });
host.windowGetters({ parent: () => around.parent });
defineProperty(window.Location.prototype, "ancestorOrigins", { get() { const list = around.ancestors; return Object.assign(Object.create({ item: (i) => list[i] ?? null, contains: (o) => list.includes(o) }), { ...list, length: list.length }); }, enumerable: true, configurable: true });
host.join = (c) => {
  if (c.opener) window.opener = tabWindow(c.opener);
  if (!c.parent) return;
  around.isFrame = true; around.ancestors = c.ancestors; around.top = tabWindow(c.top); around.parent = c.parent === c.top ? around.top : tabWindow(c.parent, { top: () => around.top });
  if (c.width) view.width = c.width; if (c.height) view.height = c.height;
  host.onFocus = () => ask("focused", {});
};
/** A link or a form that wants to be shown in the page around this one. Answers whether there is one. */
host.leaveTo = (target, url, options = {}) => { if (!around.isFrame || !/^_(top|parent)$/i.test(target)) return false; const { body, ...rest } = options; ask("visitAround", { isTop: /top/i.test(target), url, referrer: info.url.split("#")[0], ...rest }, body); return true; };
})
