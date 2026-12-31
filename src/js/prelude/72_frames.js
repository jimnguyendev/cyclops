// Frames and the windows of other pages.
//
// A frame shows a page of its own, in a machine of its own (see `cdp/frames.blood`), and only
// messages pass between the two. So it is with windows that a page opens. That is all a page may
// have of another origin, but into a frame of its own origin it can reach. As soon as it tries, that
// frame turns into a second document in this machine ("near"), and its page runs again from the start.
// So do pages without an address: what `srcdoc` says, and what a script writes into a frame.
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
  const around = m.isInner && from.at.window !== undefined ? aroundOf(windows.get(from.at.window)) : undefined;
  host.fire(around === undefined ? window : worldOf(around), "message", { data, origin: from.origin, source: m.isInner && around === undefined ? outside.parent : windowAt(from.at), ports }, window.MessageEvent);
});
const post = (to, data, target = "/", transfer = undefined) => {
  if (isObject(target)) { transfer = target.transfer; target = target.targetOrigin ?? "/"; }
  target = String(target);
  if (target !== "*" && target !== "/") { const u = host.parseUrl(target); if (u === null) throw fault("SyntaxError", `Failed to execute 'postMessage' on 'Window': Invalid target origin '${target}' in a call to 'postMessage'.`); target = host.originOf(u); }
  send(to, data, transfer === undefined ? [] : [...transfer].filter((p) => p instanceof MessagePort), { target }, host.giftsIn(transfer));
};

// Windows of other origins

const refuse = (what) => { throw fault("SecurityError", `Failed to ${what} on 'Window': Blocked a frame with origin "${location.origin}" from accessing a cross-origin frame.`); };
/** What a page may do with such a window, as the traps of a proxy. `facts` says what it sees, and `go` sends the window elsewhere, or answers `false`. `no` is told what else is asked for, and throws. */
const farTraps = (to, go, facts, no = refuse) => {
  const send = (url, what) => { if (go(url) === false) throw fault("SecurityError", `Failed to ${what} on 'Location': The current window does not have permission to navigate the target frame to '${host.resolve(String(url))}'.`); }, set = (url) => { send(url, "set a named property 'href'"); };
  const place = new Proxy({}, { get: (_, k) => k === "replace" ? (u) => { send(u, "execute 'replace'"); } : typeof k === "symbol" || k === "then" ? undefined : no(`read a named property '${k}'`), set: (_, k, v) => { if (k !== "href") no(`set a named property '${String(k)}'`); set(v); return true; } });
  const ways = { postMessage(data, target = "/", transfer = undefined) { post(to, data, target, transfer); }, close() { facts.close?.(); }, focus() {}, blur() {} };
  const known = { location: () => place, closed: () => false, opener: () => null, length: () => 0, ...facts }; delete known.close;
  const quiet = (k) => typeof k === "symbol" || k === "then", isKnown = (k) => Object.hasOwn(ways, k) || Object.hasOwn(known, k), read = (k) => Object.hasOwn(ways, k) ? ways[k] : known[k]();
  return {
    get: (_, k) => isKnown(k) ? read(k) : quiet(k) ? undefined : no(`read a named property '${k}'`),
    set: (_, k, v) => { if (k !== "location") no(`set a named property '${String(k)}'`); set(v); return true; },
    has: (_, k) => isKnown(k) || !quiet(k) && no(`read a named property '${k}'`),
    getOwnPropertyDescriptor: (_, k) => isKnown(k) ? { value: read(k), writable: false, enumerable: false, configurable: true } : quiet(k) ? undefined : no(`read a named property '${k}'`),
    ownKeys: () => [...Object.keys(known), ...Object.keys(ways)], getPrototypeOf: () => null, setPrototypeOf: () => false, defineProperty: () => no("define a property"), deleteProperty: () => no("delete a property"),
  };
};
const others = new Map(); // number of a tab -> its window
const tabWindow = (tab, facts = {}, no = undefined, go = () => false) => { let w = others.get(tab); if (w === undefined) { w = new Proxy({}, farTraps({ tab }, go, { window: () => w, self: () => w, frames: () => w, parent: () => w, top: () => w, ...facts }, no)); others.set(tab, w); } return w; };
const windowAt = (at) => at.window !== undefined ? windows.get(at.window)?.window ?? null : tabWindow(at.tab);
const windows = host.windows = new Map(); let windowCount = 0; // the ones this page has made, by their numbers. Workers are among them.
host.newWindow = () => ++windowCount;

// Frames

const MAX_WINDOWS = 200; // the browser itself stops earlier, but asking costs time

const define = (o, values) => { for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(values))) defineProperty(o, k, { ...d, enumerable: true, configurable: true }); return o; };
const FRAME = field();
/** The number of the window in a frame, if its page lives elsewhere. */
host.windowIn = (e) => { const f = FRAME.get(e); return f !== undefined && f.isFar ? f.number : undefined; };
host.frameOf = (e) => {
  let f = FRAME.get(e); if (f !== undefined) return f;
  host.hasFrames = true; const doc = host.newDocument("", "text/html", false, true); f = { document: doc, url: "about:blank", element: e, world: undefined, number: ++windowCount, isFar: false, isNear: host.ownerOf(e) !== document, isAwaited: false, cage: cageFor(e) };
  const part = (name) => new window.URL(f.url)[name];
  f.location = host.create(window.Location.prototype); define(f.location, { get href() { return f.url; }, set href(v) { goTo(f, v); }, assign(v) { goTo(f, v); }, replace(v) { goTo(f, v); }, reload() { if (/^https?:/.test(f.url)) visitFrame(e, f.url); else loadFrame(e); }, toString: () => f.url, get origin() { return host.originOf(host.parseUrl(f.url)); }, get protocol() { return part("protocol"); }, get hash() { return part("hash"); }, get search() { return part("search"); }, get pathname() { return part("pathname"); }, get host() { return part("host"); }, get hostname() { return part("hostname"); }, get port() { return part("port"); } });
  const near = {
    get: (_, k) => k === "window" || k === "self" || k === "frames" ? f.window : worldOf(f)[k], set(_, k, v) { worldOf(f)[k] = v; return true; }, has: (_, k) => k in worldOf(f), deleteProperty: (_, k) => delete worldOf(f)[k],
    getOwnPropertyDescriptor(_, k) { const d = Object.getOwnPropertyDescriptor(worldOf(f), k); return d && { ...d, configurable: true }; }, ownKeys: () => Reflect.ownKeys(worldOf(f)), defineProperty: (_, k, d) => Reflect.defineProperty(worldOf(f), k, d), getPrototypeOf: () => window.Window.prototype, setPrototypeOf: () => false,
  };
  // One window for as long as the frame is there, whatever page is in it.
  // `isInner`: the page around it is itself in a frame here, and the browser knows only the outermost one.
  const far = farTraps({ window: f.number, isInner: host.ownerOf(e) !== document }, (url) => { goTo(f, url, e); }, { window: () => f.window, self: () => f.window, frames: () => f.window, parent: () => around(f), top: () => window.top, closed: () => !host.isConnected(e) }), traps = {};
  for (const k of Object.keys(near)) traps[k] = (...a) => { const isPlace = k === "set" && a[1] === "location"; if (!isPlace && !(k === "get" && isOpen(a[1]))) reach(f); return (f.isFar || f.cage & NOT.origin || isPlace ? far : near)[k](...a); };
  const isOpen = (k) => typeof k === "symbol" || /^(postMessage|closed?|focus|blur|window|self|frames|parent|top|opener|length|then)$/.test(k);
  f.window = new Proxy({}, traps); BEHIND.set(f.window, f); host.windowBehind = (it) => { const f = BEHIND.get(it); return f === undefined || f.isFar ? undefined : worldOf(f); };
  Object.assign(host.infoOf(doc), { url: f.url, window: f.window, frame: f }); FRAME.set(e, f); return f;
};
/** The near frame that a frame is in. */
const aroundOf = host.frameAround = (f) => f?.element && isThere(f) ? host.infoOf(host.ownerOf(f.element)).frame : undefined;
/** The window around a frame, which may be in a frame itself. A frame that is gone has none. */
const around = (f) => isThere(f) ? host.infoOf(host.ownerOf(f.element)).window ?? window : null;
/** Whether a frame is still in the page, and the frames around it are too. */
const isThere = (f) => host.isInPage(f.element);
/** Whether a document is the one that its window shows. In others nothing runs any more. */
host.isLive = (d) => { if (d === document) return true; const { frame } = host.infoOf(d); return frame !== undefined && frame.document === d && isThere(frame); };
/** Whether a node is in the page, or in a frame that is. */
host.isInPage = (n) => { if (!host.isConnected(n)) return false; return host.isLive(host.ownerOf(n)); };
/** A script of this page wants to see what is in the frame. So its page has to be here, now or once it has come. */
const reach = (f) => { f.isNear = true; if (f.isFar && f.page) comeNear(f); };
/** Shows another page in the frame, for a script that stands in `from`. */
const goTo = host.goTo = (f, url, from = /^https?:/.test(f.url) ? f.document : f.element, options = {}) => {
  const e = f.element, to = host.resolve(String(url), from), at = f.url.split("#")[0]; if (!isThere(f)) return;
  if (!f.isFar && !options.method && to.includes("#") && to.split("#")[0] === at) { f.url = host.infoOf(f.document).url = to; return; }
  if (/^javascript:/i.test(to)) { reach(f); if (!f.isFar) runAddress(f, to); return; }
  if (host.infoOf(f.document).ready !== "complete") f.left = f.document; // it is not loaded any more
  if (/^about:/i.test(to)) { leaveFar(f); const cage = cageFor(e); later(() => showNear(e, "", to, undefined, undefined, cage)); } else visitFrame(e, to, options);
};
/** `javascript:...` as the address of a frame. If it comes to a text, that is the page. */
const runAddress = (f, url) => { if (!host.mayRun(f.document)) return false; let text = url.slice(11), value; try { text = decodeURIComponent(text); } catch {} const g = worldOf(f); try { value = g.eval(text); } catch (x) { host.reportIn(g, x); } if (typeof value !== "string") return false; showNear(f.element, value, f.url); return true; };

// Scripts in frames
//
// The window of a near frame is the global object of a context of its own in V8 (`host.frameWindow`), so
// it has its own `Array` and `Promise` and its own global names. What the web adds to that is not made
// once more: it comes from `host.web`, and here is only what differs from frame to frame.

/**
 * Whether the page of a document may have scripts. All here can reach the page around it, so a frame
 * with `sandbox` has none, unless that allows both scripts and being of the same origin.
 */
host.mayRun = (d) => {
  if (d === document) return !host.isMute;
  const { frame } = host.infoOf(d); if (frame === undefined || frame.document !== d) return false;
  return !(frame.cage & (NOT.scripts | NOT.origin)) && host.mayRun(host.ownerOf(frame.element));
};
const { NOT, FREE } = host, TOKENS = [[NOT.origin, "allow-same-origin"], [NOT.scripts, "allow-scripts"], [NOT.windows, "allow-popups"], [NOT.forms, "allow-forms"], [NOT.downloads, "allow-downloads"], [NOT.dialogs, "allow-modals"], [NOT.bound, "allow-popups-to-escape-sandbox"]];
/**
 * What a frame takes from the next page in it: all that its `sandbox` does not allow, and what the page
 * around it may not do itself. That is settled when the page is asked for, whatever becomes of the attribute.
 */
const cageFor = (e) => {
  const kept = attr(e, "sandbox")?.toLowerCase().split(/[\t\n\f\r ]+/), outer = host.cageAt(host.ownerOf(e)); if (kept === undefined) return outer;
  let cage = outer; for (const [bit, token] of TOKENS) if (!kept.includes(token)) cage |= bit;
  // Nobody can give away a right that is not theirs.
  if (kept.includes("allow-top-navigation")) { if (!outside.isFrame || outside.isHome) cage |= FREE; } else if (!kept.includes("allow-top-navigation-by-user-activation")) cage |= NOT.leaving;
  return cage;
};
const BEHIND = field(), { WORLD } = host; // the window that scripts outside see -> the frame; the global object -> the frame
/** The global object of the frame that a document is in, made if need be. */
host.worldIn = (d) => { const { frame } = host.infoOf(d); return frame === undefined || frame.document !== d ? undefined : worldOf(frame); };
host.functionIn = (d) => { const w = host.worldIn(d); return w === undefined ? Function : WORLD.get(w).Function; };
/** How others see the window that a script has. */
host.windowSeen = (w) => WORLD.get(w)?.window; host.frameBehind = (w) => WORLD.get(w);
const worldOf = (f) => {
  if (f.world !== undefined) return f.world;
  const { web } = host, g = f.world = host.frameWindow(f.past), e = f.element, d = f.document, life = f.life = {}, timers = f.timers = new Set(); f.past = undefined; f.Function = g.Function; worlds.add(f); host.whenRemoved(dropFrames);
  WORLD.set(g, f); host.infoOf(d).world = g; for (const k of host.gone) delete g[k]; delete g.console; // V8 has one of its own
  // Names that nobody has made may be those of elements.
  const named = (k) => host.namedIn(k, f.document);
  Object.setPrototypeOf(g, new Proxy(web, { get: (t, k, it) => k === Symbol.toStringTag ? "Window" : k in t ? Reflect.get(t, k, it) : named(k), has: (t, k) => k in t || named(k) !== undefined, getPrototypeOf: () => window.Window.prototype }));
  const guarded = (task) => (...a) => { if (f.life !== life) return; const run = typeof task === "function" ? () => host.call(task, g, ...a) : () => host.load(String(task), f.url, g); try { run(); } catch (x) { host.reportIn(g, x); } };
  // A frame that is gone lets go of all that waits for a time, and with it of its window.
  const timer = (run, ms, again) => { const id = host.setTimer(again ? run : (...a) => { timers.delete(id); run(...a); }, ms, again); timers.add(id); return id; }, stop = (id) => { timers.delete(id); host.clearTimer(id); };
  const at = (url) => host.resolve(String(url), f.document), size = () => host.contentSize(e), listen = window.EventTarget.prototype; let state = null;
  const move = (how, s, url) => { s = host.clone(s); if (url !== undefined && url !== null && url !== "") { const to = at(url); if (!host.canBecome(to, f.url)) throw host.noState(how, url, f.url); f.url = host.infoOf(f.document).url = to; } state = s; };
  define(g, {
    window: g, self: g, frames: g, get document() { return f.document; }, get location() { return f.location; }, set location(v) { goTo(f, v); }, get parent() { return around(f); }, get top() { return isThere(f) ? window.top : null; }, get frameElement() { return isThere(f) ? e : null; }, opener: null, get closed() { return !isThere(f); },
    name: attr(e, "name") ?? "", get length() { return host.query(f.document, "iframe", true).length; }, get event() { return window.event; },
    get innerWidth() { return size().width; }, get innerHeight() { return size().height; }, get scrollX() { return host.scrollOf(f.document).x; }, get scrollY() { return host.scrollOf(f.document).y; }, get pageXOffset() { return g.scrollX; }, get pageYOffset() { return g.scrollY; },
    getSelection() { return host.selectionOf(f.document); }, scroll(...a) { g.scrollTo(...a); }, scrollTo(x, y) { host.scrollWindow(f.document, x, y); }, scrollBy(x, y) { host.scrollWindow(f.document, x, y, true); }, focus() {}, blur() {}, close() {}, stop() {},
    open(url = "", target = "_blank", features = "") { const to = url === "" ? "about:blank" : at(url); if (/^_(self|top|parent)$/i.test(target)) { host.lead(f.document, target, to); return g; } return f.cage & NOT.windows ? null : web.open(to, target, features); },
    ...(f.cage & NOT.dialogs ? { alert() {}, confirm() { return false; }, prompt() { return null; } } : {}),
    addEventListener(...a) { host.call(listen.addEventListener, this ?? g, ...a); }, removeEventListener(...a) { host.call(listen.removeEventListener, this ?? g, ...a); }, dispatchEvent(event) { return host.call(listen.dispatchEvent, this ?? g, event); }, postMessage: host.deliverTo(g),
    setTimeout(task, ms = 0, ...a) { const run = guarded(task); return timer(() => run(...a), ms, false); }, setInterval(task, ms = 0, ...a) { const run = guarded(task); return timer(() => run(...a), ms, true); }, requestAnimationFrame(task) { const run = guarded(task); return timer(() => run(host.now()), 16, false); },
    clearTimeout(id = undefined) { stop(id); }, clearInterval(id = undefined) { stop(id); }, cancelAnimationFrame(id) { stop(id); }, matchMedia(q) { return host.queryList(q, size); },
    fetch(what, options = undefined) { return web.fetch(typeof what === "string" || what instanceof window.URL ? at(what) : what, options); }, XMLHttpRequest: class XMLHttpRequest extends web.XMLHttpRequest { open(method, url, ...rest) { super.open(method, at(url), ...rest); } },
    history: define(host.create(web.History.prototype), { get length() { return 1; }, get state() { return state; }, scrollRestoration: "auto", pushState(s, _, url) { move("push", s, url); }, replaceState(s, _, url) { move("replace", s, url); }, back() {}, forward() {}, go() {} }),
    customElements: f.registry = host.newRegistry(d, f.registry),
  });
  host.onWorld?.(g);
  return g;
};
/** Another page is in the frame now. Its first one was blank, and hands its window on. */
const enter = (f, d, url, charset, cage = f.cage) => {
  const isFirst = f.isFirst !== false, { url: before } = host.infoOf(host.ownerOf(f.element)), from = /^https?:/.test(before) ? before.split("#")[0] : ""; host.dropLayout(f.document); f.document = d; dropFrames(); f.url = url; f.isFirst = false; Object.assign(host.infoOf(d), { url, charset, window: f.window, frame: f, referrer: from }); f.cage = cage;
  if (f.world !== undefined) { if (isFirst) { host.infoOf(d).world = f.world; f.registry = host.newRegistry(d, f.registry); host.onWorld?.(f.world); } else leaveWorld(f); }
  show(f);
};
// What a debugger hears of these frames: "here" with every page, "loaded" and "gone".
const shown = new Map(); // number -> frame
const show = (f) => { if (host.onFrame === undefined) return; shown.set(f.number, f); host.whenRemoved(dropFrames); host.onFrame(f, "here"); };
const hide = (f) => { if (shown.delete(f.number)) host.onFrame(f, "gone"); }, isLoaded = (f) => { if (shown.has(f.number)) host.onFrame(f, "loaded"); };
/** A debugger has just come: these are the frames there are. */
host.showFrames = (d = document) => { for (const e of host.query(d, "iframe", true)) { const f = FRAME.get(e); if (f === undefined || f.isFar) continue; show(f); host.showFrames(f.document); if (host.infoOf(f.document).ready !== "loading") isLoaded(f); } };
host.shownFrame = (n) => shown.get(n);
/** The frame a document is in, if a debugger knows it. */
host.shownAround = (d) => { const { frame } = host.infoOf(d); return frame !== undefined && shown.get(frame.number) === frame ? frame : undefined; };
host.goFrame = (f, url) => goTo(f, url, f.element);
const worlds = new Set(); // the frames that have one
const stopWorld = (f) => { f.life = undefined; host.dropModules(f.world); worlds.delete(f); for (const id of f.timers) host.clearTimer(id); f.timers.clear(); };
const leaveWorld = (f) => { if (f.world === undefined) return; stopWorld(f); host.hush(f.world); f.past = f.world; f.world = f.registry = undefined; };

const LINE = field(), COMING = field();
/** The page around a frame is not loaded before the frame is. Answers with what ends the waiting. */
const hold = (e) => {
  const d = host.ownerOf(e), line = COMING.get(d) ?? COMING.set(d, { count: 0, then: undefined }); line.count++; host.holdLoad(1); let isOver = false;
  return () => { if (isOver) return; isOver = true; if (--line.count === 0) { const { then } = line; line.then = undefined; then?.(); } host.holdLoad(-1); };
};
const whenFramed = (d) => (next) => { const line = COMING.get(d); if (line === undefined || line.count === 0) next(); else line.then = next; };
/** Runs `jobs` of a document one after the other. Each says when it is done. A script that writes others has them run at once. */
const inLine = (d, jobs) => {
  const line = LINE.get(d) ?? LINE.set(d, { jobs: [], isWaiting: false }); if (line.isWaiting) { line.jobs.push(...jobs); return; }
  const rest = line.jobs; line.jobs = jobs; go(line); line.jobs.push(...rest);
};
const go = (line) => {
  while (!line.isWaiting && line.jobs.length > 0) {
    let isDone = false, isLater = false;
    line.jobs.shift()(() => { isDone = true; if (isLater) { line.isWaiting = false; go(line); } });
    if (!isDone) line.isWaiting = isLater = true;
  }
};
/** The file of a script, for which the script that asks for it stands still. `undefined` if that cannot be. */
const fileNow = (s, url) => {
  const known = host.localAnswer(url); if (known !== null) return known.error ? null : known.bytes;
  const id = host.loadFile(url, "Script", (error, head, bytes) => host.unpark(error !== null || !head.isGood ? null : bytes), { seal: true }), bytes = host.park(id);
  if (bytes === false) { ask("cancel", { id }); return undefined; } return bytes;
};
const runs = (s) => host.mayRun(host.ownerOf(s)) && /^(classic|module|importmap)$/.test(host.scripts.kindOf(s)) && !(has(s, "nomodule") && host.scripts.kindOf(s) === "classic") && (host.scripts.hasSource(s) || host.scripts.childText(s) !== "");
const jobFor = (d, s, isNow) => (next) => {
  const { hasSource, childText, fetchScript, finish, runScript } = host.scripts, isHere = () => host.infoOf(d).frame.document === d;
  if (!isHere() || !host.isConnected(s)) { next(); return; }
  const kind = host.scripts.kindOf(s); host.started.set(s, true);
  if (kind === "importmap") { host.importMap(childText(s), d); next(); return; }
  if (kind === "module") { if (has(s, "async")) { host.scripts.runModule(s); next(); } else host.scripts.runModule(s, next); return; }
  if (!hasSource(s)) { runScript(s, childText(s), host.infoOf(d).url); next(); return; }
  if (isNow) { const bytes = fileNow(s, s.src); if (bytes !== undefined) { finish(s, bytes, s.src); next(); return; } }
  host.holdLoad(1); fetchScript(s, (text, url) => { if (isHere()) finish(s, text, url); host.holdLoad(-1); next(); });
};
/** Runs scripts that have been written into a frame. */
host.runInFrame = (d, scripts) => { inLine(d, scripts.filter(runs).map((s) => jobFor(d, s, false))); };
/** Runs the page in a frame from its start to its `load`. One that leaves for another page before has none, and then `tell` is not called. */
const runPage = (f, isNow, tell, done) => {
  const d = f.document, about = host.infoOf(d), scripts = host.query(d, "script", true, true).filter(runs), isLast = (s) => host.scripts.kindOf(s) === "module" || host.scripts.hasSource(s) && (has(s, "defer") || has(s, "async")), inner = host.query(d, "iframe", true, true), onLoad = !!d.body && has(d.body, "onload") && host.mayRun(d);
  if (scripts.length === 0 && inner.length === 0 && f.world === undefined && !onLoad) { tell(); done(); isLoaded(f); host.refresh(d); return; }
  const say = (state) => { about.ready = state; host.fire(d, "readystatechange", {}); }, step = (what) => (next) => { if (f.document === d && f.left !== d) what(); next(); };
  about.ready = "loading"; for (const e of inner) loadFrame(e);
  inLine(d, [...scripts.filter((s) => !isLast(s)).map((s) => jobFor(d, s, isNow)), step(() => say("interactive")), ...scripts.filter(isLast).map((s) => jobFor(d, s, isNow)),
    step(() => { host.fire(d, "DOMContentLoaded", { bubbles: true }); }), whenFramed(d),
    step(() => { say("complete"); if (f.world !== undefined || onLoad) host.fire(worldOf(f), "load", {}); }), step(tell), (next) => { done(); if (f.document === d) isLoaded(f); if (f.left !== d) host.refresh(d); next(); }]);
};
/** `document.close()` of a frame that was written into. */
host.frameClosed = (d) => { inLine(d, [(next) => { const { world, frame } = host.infoOf(d); if (world !== undefined) { host.fire(d, "DOMContentLoaded", { bubbles: true }); host.fire(world, "load", {}); } if (frame !== undefined) later(() => loaded(frame.element)); next(); }]); };
/** What a file of some type looks like as a page. */
const documentOf = (text, type = "text/html") => {
  type = type.split(";")[0].trim().toLowerCase(); let isBad = false;
  if (type === "text/html" || type === "") return host.newDocument(text, "text/html", false, true);
  if (/^(text|application)\/xml$|\+xml$/.test(type)) { const d = host.parseXml(text, type, () => { isBad = true; }); return isBad && type === "application/xhtml+xml" ? host.newDocument(text, "text/html", false, true) : d; }
  const d = host.newDocument("<!DOCTYPE html><pre></pre>"); d.body.firstChild.textContent = text; host.infoOf(d).type = type; return d;
};
const isText = (type) => /^\s*(text\/|application\/(json|javascript|xml)|[^;]*\+(xml|json))/i.test(type), isPage = (type) => /^\s*(text\/html|application\/xhtml\+xml)/i.test(type);
/** The page wants to see what is in the frame. */
const comeNear = (f, isNow = true) => { const { html, url, type, charset } = f.page, wasAwaited = f.isAwaited, d = documentOf(html, type); f.isNear = true; leaveFar(f); enter(f, d, url, charset); host.startImages(d); runPage(f, isNow, () => { if (wasAwaited) later(() => loaded(f.element)); }, () => {}); };
const await_ = (f, yes) => { if (f.isAwaited === yes) return; f.isAwaited = yes; if (yes) f.release = hold(f.element); else f.release(); };
/** Has the browser open a page of another origin in the frame. With a `method`, `body` is what to send; without one it is the page itself, if that is here already. */
const visitFar = (f, url, { type, method, body, base } = {}, cage = cageFor(f.element)) => {
  f.page = undefined; f.loads = 0;
  if (!f.isFar && windows.size >= MAX_WINDOWS) { later(() => loaded(f.element)); return; }
  const box = host.contentSize(f.element); f.isFar = true; f.cage = cage; hide(f); leaveWorld(f); f.url = url; windows.set(f.number, f); host.whenRemoved(dropFrames); await_(f, true);
  let levels = 0; for (let g = aroundOf(f); g !== undefined; g = aroundOf(g)) levels++;
  ask("frame", { window: f.number, around: aroundOf(f)?.number ?? 0, levels, url, type, method, base, cage, name: attr(f.element, "name") ?? "", width: Math.round(box.width), height: Math.round(box.height), referrer: /^https?:/.test(info.url) ? info.url.split("#")[0] : "" }, body);
};
const leaveFar = (f) => { if (!f.isFar) return; f.isFar = false; f.id = f.page = undefined; windows.delete(f.number); await_(f, false); ask("frameGone", { window: f.number }); };
/** Frames that have left the document take their pages with them. */
const dropFrames = () => {
  if (host.isMoving) return;
  for (const f of [...windows.values()]) if (f.element && !isThere(f)) { leaveFar(f); FRAME.drop(f.element); }
  for (const f of [...shown.values()]) if (!isThere(f)) hide(f);
  for (const f of [...worlds]) if (!isThere(f)) { stopWorld(f); host.dropLayout(f.document); if (FRAME.get(f.element) === f) FRAME.drop(f.element); }
};
const loaded = (e) => { if (host.isConnected(e)) host.fire(e, "load", {}); };
const showNear = (e, html, url, type, charset, cage) => { const f = host.frameOf(e), d = documentOf(html, type); enter(f, d, url, charset, cage); host.startImages(d); runPage(f, false, () => loaded(e), hold(e)); };
const loadFrame = host.loadFrame = (e) => {
  if (host.isMoving) return;
  const f = host.frameOf(e), visit = f.visit = {}, cage = cageFor(e);
  if (has(e, "srcdoc")) { leaveFar(f); const t = attr(e, "srcdoc"), release = hold(e); later(() => { if (f.visit === visit) { if (isCaged(cage) && RUNS.test(t)) visitFar(f, "about:srcdoc", { type: "text/html;charset=utf-8", body: host.encode(t), base: host.ownerOf(e).baseURI }, cage); else showNear(e, t, "about:srcdoc", undefined, undefined, cage); } release(); }); return; }
  const src = attr(e, "src"); if (src === null || src === "" || /^(about|javascript):/i.test(src)) { if (/^javascript:/i.test(src ?? "")) { later(() => { if (f.visit !== visit) return; reach(f); if (!f.isFar && !runAddress(f, src)) loaded(e); }); return; } leaveFar(f); if (f.isFirst === false) showNear(e, "", "about:blank", undefined, undefined, cage); else { f.cage = cage; show(f); loaded(e); isLoaded(f); } return; } // a blank page is there at once
  visitFrame(e, e.src);
};
/** What a page is in if nothing else says it: the same as the page around it. XML is UTF-8. */
const charsetAround = (type) => /xml/i.test(type) ? "" : info.charset ?? "";
const isOther = (url) => /^https?:/.test(url) && !host.isOwn(url);
/** Whether what is in a frame has scripts but not the origin of this page. Then it must not run here. */
const isCaged = (cage) => (cage & (NOT.origin | NOT.scripts)) === NOT.origin, RUNS = /<script|[\s/"']on\w+\s*=|javascript:/i;
/** A page that reaches into the one around it comes near at once. External scripts may access the parent before their source is known. */
const REACHES = /(?<![\w$.'"-])(?:(?:window|self)\.)?(?:parent|top|frameElement)(?:\.(?!postMessage\b|location\b|length\b|closed\b|parent\.postMessage\b)[\w$]|\[)/;
/** Shows another page in a frame. `options` are for forms: a method, a type and a body. */
const visitFrame = host.visitFrame = (e, url, options = {}) => {
  const f = host.frameOf(e), known = host.localAnswer(url), visit = f.visit = {}, cage = cageFor(e), isOver = () => f.visit !== visit || !isThere(f);
  if (known === null && (isOther(url) || isCaged(cage))) { visitFar(f, url, options, cage); return; }
  leaveFar(f); const release = hold(e);
  if (known !== null) { later(() => { if (isOver()) { release(); return; } const isData = /^data:/i.test(url); if (isData && !(cage & NOT.scripts)) { visitFar(f, url, {}, cage); release(); return; } const [html, charset] = host.readPage(known.bytes ?? new Uint8Array(), known.type ?? "", charsetAround(known.type ?? "")); if (isCaged(cage) && RUNS.test(html)) visitFar(f, url, { type: known.type || "text/html", body: known.bytes }, cage); else showNear(e, html, url, isText(known.type ?? "") ? known.type : undefined, charset, cage); release(); }); return; }
  host.loadFile(url, "Document", (error, head, bytes) => {
    if (isOver()) { release(); return; }
    const type = head?.headers.find((h) => /^content-type$/i.test(h[0]))?.[1] ?? "", isShown = error === null && isText(type);
    // The page of another origin is sealed, and only the browser knows where it has come from.
    if (head?.opaque && error === null) { visitFar(f, url, { body: bytes }, cage); }
    else if (!isShown) loaded(e);
    else {
      // A page without scripts needs no machine, unless a debugger wants to see the frame.
      const [html, charset] = host.readPage(bytes, type, charsetAround(type));
      // Decide before running any script. An external or module script can
      // reach the parent after earlier scripts have already had side effects.
      if (/<script/i.test(html) && (REACHES.test(html) || /<script\b[^>]*\s(?:src\s*=|type\s*=\s*["']?module\b)/i.test(html))) f.isNear = true;
      if (f.isNear || cage & NOT.scripts || bytes.length === 0 || !isPage(type) || !(host.onUncaught || /<script/i.test(html))) showNear(e, html, head.url, type, charset, cage); else { visitFar(f, head.url, { type: charset === "UTF-8" ? type : `${type.split(";")[0]};charset=${charset}`, body: bytes }, cage); if (f.isFar) f.page = { html, url: head.url, type, charset }; }
    }
    release();
  }, options);
};
/** The page in a frame has reached out, and stands at `url` now. */
host.setHook("comeNear", (n, url) => {
  const f = windows.get(n); if (f?.element === undefined || !f.isFar || f.cage & NOT.origin) return; f.isNear = true;
  if (f.page !== undefined && f.page.url.split("#")[0] === url.split("#")[0]) comeNear(f, false); else visitFrame(f.element, url);
});
host.setHook("frameLoaded", (n) => { const f = windows.get(n); if (f?.element === undefined) return; if (f.loads++ > 0) f.page = undefined; await_(f, false); host.fire(f.element, "load", {}); });
/** The page in a frame, if it is in this machine. */
host.documentIn = (e) => { const f = host.frameOf(e); return f.isFar ? null : f.document; };
/** The debugger's name for a frame. */
host.setHook("frameId", (n, id) => { const f = windows.get(n); if (f !== undefined) f.id = id; });
host.setHook("frameFocused", (n) => { const f = windows.get(n); if (f?.element !== undefined) host.setFocused(f.element); });
host.farFrame = (e) => { const f = e === null ? undefined : FRAME.get(e); return f?.isFar ? f : undefined; };
host.farFrameById = (id) => { for (const f of windows.values()) if (f.id === id) return f.element; return undefined; };
defineProperty(window.HTMLIFrameElement.prototype, "contentDocument", { get() { if (!host.isConnected(this)) return null; const f = host.frameOf(this); reach(f); return f.isFar || f.cage & NOT.origin ? null : f.document; }, enumerable: true, configurable: true });

// Windows that the page opens

/** `isKind`: the page there is about to be one of this origin, or none yet, so asking for more than there is gets nothing instead of an error. */
host.openWindow = (url, isKind) => {
  const n = ++windowCount, w = { isClosed: false }; windows.set(n, w); ask("open", { url, opener: true, window: n });
  const facts = { window: () => w.window, self: () => w.window, frames: () => w.window, parent: () => w.window, top: () => w.window, opener: () => window, closed: () => w.isClosed, close: () => { w.isClosed = true; ask("frameGone", { window: n }); }, ...(isKind ? { document: () => null, name: () => "" } : {}) };
  w.window = new Proxy({}, farTraps({ window: n }, (to) => { ask("frame", { window: n, url: host.resolve(String(to)), name: "" }); }, facts)); return w.window;
};
host.setHook("windowClosed", (n) => { const w = windows.get(n); if (w !== undefined && !w.element) w.isClosed = true; });

// When this page is in a frame, or was opened by another one

const outside = { parent: window, top: window, ancestors: [], isFrame: false };
defineProperty(window, "top", { get: () => outside.top, set: undefined, enumerable: true, configurable: true });
host.windowGetters({ parent: () => outside.parent, frameElement: () => { if (outside.isNext) comeOut(); return null; } });
defineProperty(window.Location.prototype, "ancestorOrigins", { get() { const list = outside.ancestors; return Object.assign(Object.create({ item: (i) => list[i] ?? null, contains: (o) => list.includes(o) }), { ...list, length: list.length }); }, enumerable: true, configurable: true });
const innerWindow = (to, no) => { const w = new Proxy({}, farTraps(to, () => {}, { window: () => w, self: () => w, frames: () => w, parent: () => outside.top, top: () => outside.top }, no)); return w; };
/**
 * A page of the same origin wants more of the page around it than a message can bring. So it has to
 * run there, from its start: it stands still here, and this machine ends as soon as the other knows.
 */
const comeOut = () => { host.park(ask("comeNear", { url: document.URL }, undefined, () => host.unpark(null))); };
host.join = (c) => {
  // Whom a window has opened it may send elsewhere, and so may the other one. That is how a login comes back.
  if (c.opener) window.opener = tabWindow(c.opener, {}, undefined, (url) => sendOther(url));
  if (!c.parent) return;
  const own = host.ownOrigin(), isKin = (origins) => own !== "null" && origins.every((o) => o === own), isHome = isKin(c.ancestors.slice(-1)), nearer = (yes) => yes ? (what) => { comeOut(); refuse(what); } : undefined, isNext = isKin(c.ancestors.slice(0, 1)), toParent = nearer(isNext), toTop = nearer(isKin(c.ancestors));
  outside.isFrame = true; outside.isHome = isHome; outside.isNext = isNext; outside.maySend = (isTop) => !(host.cage & NOT.leaving) && (isHome || host.cage & FREE || (isTop || c.parent === c.top ? host.isPressed() : isNext)) && (isTop || !c.isInner); outside.ancestors = c.ancestors; outside.top = tabWindow(c.top, {}, toTop, sender(true)); outside.parent = c.isInner ? innerWindow({ tab: c.parent, isInner: true }, toParent) : windowUp(c.above, 0, toParent, sender(false));
  if (c.width) view.width = c.width; if (c.height) view.height = c.height;
  host.onFocus = () => ask("focused", {});
};
/** The window that many tabs further out than the one around this one. */
const windowUp = (above, k, no, go) => k >= above.length - 1 ? outside.top : tabWindow(above[k], { top: () => outside.top, parent: () => windowUp(above, k + 1) }, no, go);
/** A blank window that somebody has opened. Pages with an address learn it at their start. */
host.setHook("opened", (json) => host.join(JSON.parse(json)));
/** Shows something in the page around this one, or in the one that has opened it. */
const sendOther = (url, { isTop = false, body, ...rest } = {}) => { const to = host.resolve(String(url)); if (!/^(https?|about):/i.test(to)) return false; ask("visitAround", { isTop, url: to, referrer: info.url.split("#")[0], ...rest }, body); };
/** A frame may do that where it is at home, and with the whole page when the user has pressed something in it. */
const sender = (isTop) => (url, options = {}) => outside.maySend(isTop) ? sendOther(url, { ...options, isTop }) : false;
/** A link or a form that wants to be shown in the page around this one. Answers whether there is one. */
host.leaveTo = (target, url, options = {}) => { if (!outside.isFrame || !/^_(top|parent)$/i.test(target)) return false; if (sender(/top/i.test(target))(url, options) === false) host.log("error", `Unsafe attempt to initiate navigation for the frame around ${info.url} to ${url}.`); return true; };
})
