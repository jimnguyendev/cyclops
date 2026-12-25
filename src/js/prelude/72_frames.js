// Frames and the windows of other pages.
//
// A frame shows a page of its own, in a machine of its own (see `cdp/frames.blood`), and only
// messages pass between the two. So it is with windows that a page opens. That is all a page may
// have of another origin, but into a frame of its own origin it can reach. As soon as it tries, that
// frame turns into a second document in this machine ("near"), whose scripts do not run.
(function (host, window) {
"use strict";
const { JSON } = host; // not the page's
const { fault, field, isObject, ask, view, freeze, thaw } = host;
const { EventTarget, MessagePort, document } = window;
const { defineProperty } = Object;
const attr = host.attr, has = host.hasAttr, info = host.infoOf(document), location = window.location;
const later = (f) => host.setTimer(f, 0, false);

// Messages. Another page is known by the number of the window it is in, if this page has made that
// window, and otherwise by the number of its tab. Ports that leave go on working over a line: both
// ends call it by the number it got from the page that sent the port.

const lines = new Map(), addressOf = (to) => to.window !== undefined ? `w${to.window}` : `t${to.tab}`; let lineCount = 0;
/** `gifts` are what the script gives away. `before` hears about the message first. */
const send = host.sendTo = (to, data, ports, more, gifts = [], before = undefined) => {
  const { root, items, parts } = freeze(data, ports), names = ports.map((p) => { const line = ++lineCount; lines.set(`${addressOf(to)} mine ${line}`, (v, more) => host.portSend(p, v, more)); host.portBridge(p, (v, more) => send(to, v, more, { line, isMine: true })); return line; });
  if (before !== undefined && host.blobs.size > 0) before(JSON.stringify(items) + (typeof root === "string" ? root : ""));
  host.request("post", JSON.stringify({ ...to, ...more, root, items, ports: names }), parts, gifts[0]);
  for (const g of gifts) host.giveAway(g);
};
host.setHook("message", (sender, json, buffer) => {
  const from = JSON.parse(sender), m = JSON.parse(json);
  const ports = m.ports.map((line) => { const p = host.portFar((v, more) => send(from.at, v, more, { line, isMine: false })); lines.set(`${addressOf(from.at)} theirs ${line}`, (v, more) => host.portTake(p, v, more)); return p; });
  const data = thaw(m, buffer === undefined ? new Uint8Array() : new Uint8Array(buffer), ports);
  if (m.line !== undefined) { lines.get(`${addressOf(from.at)} ${m.isMine ? "theirs" : "mine"} ${m.line}`)?.(data, ports); return; }
  if (m.isWorker && from.at.window !== undefined) { windows.get(from.at.window)?.take?.(m, data, ports); return; }
  if (host.onLetter !== undefined) { host.onLetter(m, data, ports); return; }
  host.fire(window, "message", { data, origin: from.origin, source: windowAt(from.at), ports }, window.MessageEvent);
});
const post = (to, data, target = "/", transfer = undefined) => {
  if (isObject(target)) { transfer = target.transfer; target = target.targetOrigin ?? "/"; }
  target = String(target);
  if (target !== "*" && target !== "/") { const u = host.parseUrl(target); if (u === null) throw fault("SyntaxError", `Failed to execute 'postMessage' on 'Window': Invalid target origin '${target}' in a call to 'postMessage'.`); target = host.originOf(u); }
  send(to, data, transfer === undefined ? [] : [...transfer].filter((p) => p instanceof MessagePort), { target }, host.giftsIn(transfer));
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
const windows = host.windows = new Map(); let windowCount = 0; // the ones this page has made, by their numbers. Workers are among them.
host.newWindow = () => ++windowCount;

// Frames

const MAX_WINDOWS = 200; // the browser itself stops earlier, but asking costs time

const FRAME = field();
/** The number of the window in a frame, if its page lives elsewhere. */
host.windowIn = (e) => { const f = FRAME.get(e); return f !== undefined && f.isFar ? f.number : undefined; };
host.frameOf = (e) => {
  let f = FRAME.get(e); if (f !== undefined) return f;
  const doc = host.newDocument(""), local = Object.create(null); f = { document: doc, url: "about:blank", element: e, number: ++windowCount, isFar: false, isAwaited: false };
  const base = { get document() { return f.document; }, get location() { return f.location; }, set location(v) { e.src = v; }, get parent() { return window; }, get top() { return window.top; }, get frameElement() { return e; }, get name() { return attr(e, "name") ?? ""; }, get innerWidth() { return host.contentSize(e).width; }, get innerHeight() { return host.contentSize(e).height; }, get length() { return 0; }, get closed() { return !host.isConnected(e); }, opener: null, postMessage(data) { const v = host.clone(data); later(() => host.fire(target, "message", { data: v, origin: location.origin, source: window }, window.MessageEvent)); }, eval: (t) => (0, eval)(String(t)) };
  const target = new EventTarget(), part = (name) => new window.URL(f.url)[name];
  f.location = { get href() { return f.url; }, set href(v) { e.src = v; }, assign(v) { e.src = v; }, replace(v) { e.src = v; }, reload() { loadFrame(e); }, toString: () => f.url, get origin() { return f.url.startsWith("about:") ? location.origin : host.originOf(host.parseUrl(f.url)); }, get protocol() { return part("protocol"); }, get hash() { return part("hash"); }, get search() { return part("search"); }, get pathname() { return part("pathname"); }, get host() { return part("host"); }, get hostname() { return part("hostname"); }, get port() { return part("port"); } };
  const near = { get(t, k) { if (k === "window" || k === "self" || k === "frames" || k === "globalThis") return f.window; if (k in local) return local[k]; if (k in base) return base[k]; return k in EventTarget.prototype ? t[k] : window[k]; }, set(t, k, v) { if (k === "location") base.location = v; else local[k] = v; return true; }, has: (t, k) => k in local || k in base || k in window, getOwnPropertyDescriptor: (t, k) => Reflect.getOwnPropertyDescriptor(t, k), ownKeys: (t) => Reflect.ownKeys(t), defineProperty: (t, k, d) => Reflect.defineProperty(t, k, d), deleteProperty: (t, k) => delete local[k], getPrototypeOf: () => window.Window.prototype, setPrototypeOf: (t, p) => Reflect.setPrototypeOf(t, p) };
  // One window for as long as the frame is there, whatever page is in it.
  const far = farTraps({ window: f.number }, (url) => { visitFar(f, host.resolve(String(url), e)); }, { window: () => f.window, self: () => f.window, frames: () => f.window, parent: () => window, top: () => window.top, closed: () => !host.isConnected(e) }), traps = {};
  for (const k of Object.keys(near)) traps[k] = (...a) => { if (f.isFar && f.page && !(k === "get" && isOpen(a[1])) && !(k === "set" && a[1] === "location")) comeNear(f); return (f.isFar ? far : near)[k](...a); };
  const isOpen = (k) => typeof k === "symbol" || /^(postMessage|closed?|focus|blur|window|self|frames|parent|top|opener|length|then)$/.test(k);
  f.window = new Proxy(target, traps);
  host.infoOf(doc).window = f.window; host.infoOf(doc).isFrame = true; FRAME.set(e, f); return f;
};
/** What a file of some type looks like as a page. */
const documentOf = (text, type = "text/html") => {
  type = type.split(";")[0].trim().toLowerCase(); let isBad = false;
  if (type === "text/html" || type === "") return host.newDocument(text);
  if (/^(text|application)\/xml$|\+xml$/.test(type)) { const d = host.parseXml(text, type, () => { isBad = true; }); return isBad && type === "application/xhtml+xml" ? host.newDocument(text) : d; }
  const d = host.newDocument("<!DOCTYPE html><pre></pre>"); d.body.firstChild.textContent = text; host.infoOf(d).type = type; return d;
};
const isText = (type) => /^\s*(text\/|application\/(json|javascript|xml)|[^;]*\+(xml|json))/i.test(type), isPage = (type) => /^\s*(text\/html|application\/xhtml\+xml)/i.test(type);
/** The page wants to see what is in the frame. */
const comeNear = (f) => { const { html, url, type, charset } = f.page, wasAwaited = f.isAwaited, d = documentOf(html, type); f.isNear = true; f.document = d; host.infoOf(d).charset = charset; host.infoOf(d).window = f.window; host.startImages(d); host.infoOf(d).url = url; host.infoOf(d).window = f.window; leaveFar(f); f.url = url; if (wasAwaited) later(() => loaded(f.element)); };
const await_ = (f, yes) => { if (f.isAwaited !== yes) { f.isAwaited = yes; host.holdLoad(yes ? 1 : -1); } };
/** Has the browser open a page of another origin in the frame. With a `method`, `body` is what to send; without one it is the page itself, if that is here already. */
const visitFar = (f, url, { type, method, body } = {}) => {
  f.page = undefined; f.loads = 0;
  if (!f.isFar && windows.size >= MAX_WINDOWS) { later(() => loaded(f.element)); return; }
  const box = host.contentSize(f.element); f.isFar = true; f.url = url; windows.set(f.number, f); host.whenRemoved(dropFrames); await_(f, true);
  ask("frame", { window: f.number, url, type, method, name: attr(f.element, "name") ?? "", width: Math.round(box.width), height: Math.round(box.height), referrer: /^https?:/.test(info.url) ? info.url.split("#")[0] : "" }, body);
};
const leaveFar = (f) => { if (!f.isFar) return; f.isFar = false; f.id = f.page = undefined; windows.delete(f.number); await_(f, false); ask("frameGone", { window: f.number }); };
/** Frames that have left the document take their pages with them. */
const dropFrames = () => { for (const f of [...windows.values()]) if (f.element && !host.isConnected(f.element)) { leaveFar(f); FRAME.drop(f.element); } };
const loaded = (e) => { if (host.isConnected(e)) host.fire(e, "load", {}); };
const showNear = (e, html, url, type, charset) => { const f = host.frameOf(e), d = documentOf(html, type); f.document = d; f.url = url; host.infoOf(d).url = url; host.infoOf(d).charset = charset; host.infoOf(d).window = f.window; host.startImages(d); host.infoOf(d).window = f.window; loaded(e); };
const loadFrame = host.loadFrame = (e) => {
  const f = host.frameOf(e);
  if (has(e, "srcdoc")) { leaveFar(f); const t = attr(e, "srcdoc"); later(() => showNear(e, t, "about:srcdoc")); return; }
  const src = attr(e, "src"); if (src === null || src === "" || /^(about|javascript):/i.test(src)) { leaveFar(f); if (/^javascript:/i.test(src ?? "")) later(() => loaded(e)); else loaded(e); return; } // a blank page is there at once
  visitFrame(e, e.src);
};
/** What a page is in if nothing else says it: the same as the page around it. XML is UTF-8. */
const charsetAround = (type) => /xml/i.test(type) ? "" : info.charset ?? "";
const isOther = (url) => /^https?:/.test(url) && !host.sameOrigin(url, info.url);
/** Shows another page in a frame. `options` are for forms: a method, a type and a body. */
const visitFrame = host.visitFrame = (e, url, options = {}) => {
  const f = host.frameOf(e), known = host.localAnswer(url);
  if (known === null && isOther(url)) { visitFar(f, url, options); return; }
  leaveFar(f); host.holdLoad(1);
  if (known !== null) { later(() => { const [html, charset] = host.readPage(known.bytes ?? new Uint8Array(), known.type ?? "", charsetAround(known.type ?? "")); showNear(e, html, url, isText(known.type ?? "") ? known.type : undefined, charset); host.holdLoad(-1); }); return; }
  host.loadFile(url, "Document", (error, head, bytes) => {
    const type = head?.headers.find((h) => /^content-type$/i.test(h[0]))?.[1] ?? "", isShown = error === null && isText(type);
    // The page of another origin is sealed, and only the browser knows where it has come from.
    if (head?.opaque && error === null) { if (host.isConnected(e)) visitFar(f, url, { body: bytes }); }
    else if (!isShown) loaded(e);
    else {
      // A page without scripts needs no machine, unless a debugger wants to see the frame.
      const [html, charset] = host.readPage(bytes, type, charsetAround(type));
      if (f.isNear || bytes.length === 0 || !isPage(type) || !(host.onUncaught || /<script/i.test(html))) showNear(e, html, head.url, type, charset); else if (host.isConnected(e)) { visitFar(f, head.url, { type: charset === "UTF-8" ? type : `${type.split(";")[0]};charset=${charset}`, body: bytes }); if (f.isFar) f.page = { html, url: head.url, type, charset }; }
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
defineProperty(window, "top", { get: () => around.top, set: undefined, enumerable: true, configurable: true });
host.windowGetters({ parent: () => around.parent });
defineProperty(window.Location.prototype, "ancestorOrigins", { get() { const list = around.ancestors; return Object.assign(Object.create({ item: (i) => list[i] ?? null, contains: (o) => list.includes(o) }), { ...list, length: list.length }); }, enumerable: true, configurable: true });
host.join = (c) => {
  if (c.opener) window.opener = tabWindow(c.opener);
  if (!c.parent) return;
  around.isFrame = true; around.ancestors = c.ancestors; around.top = tabWindow(c.top); around.parent = c.parent === c.top ? around.top : tabWindow(c.parent, { top: () => around.top });
  if (c.width) view.width = c.width; if (c.height) view.height = c.height;
  host.onFocus = () => ask("focused", {});
};
/** A blank window that somebody has opened. Pages with an address learn it at their start. */
host.setHook("opened", (json) => host.join(JSON.parse(json)));
/** A link or a form that wants to be shown in the page around this one. Answers whether there is one. */
host.leaveTo = (target, url, options = {}) => { if (!around.isFrame || !/^_(top|parent)$/i.test(target)) return false; const { body, ...rest } = options; ask("visitAround", { isTop: /top/i.test(target), url, referrer: info.url.split("#")[0], ...rest }, body); return true; };
})
