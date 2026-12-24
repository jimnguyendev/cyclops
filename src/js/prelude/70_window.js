// The window: where the page is, what the browser says about itself, workers, and the
// order in which a page's scripts run.
(function (host, window) {
"use strict";
const { platform, fault, field, isObject, call, def, expose, view, isHtml, ask } = host;
const { EventTarget, Event, document } = window;
const { defineProperty, setPrototypeOf } = Object;
const attr = host.attr, has = host.hasAttr;
const own = (values) => { for (const k of Object.keys(values)) defineProperty(window, k, { value: values[k], writable: true, enumerable: true, configurable: true }); };
/** Properties of the window that a script may replace. Their functions are named and check `this`. */
const getter = host.windowGetters = (names) => { for (const k of Object.keys(names)) { const own = (self) => { if (self !== window && self !== undefined && self !== null) throw new TypeError("Illegal invocation"); }, d = Object.getOwnPropertyDescriptor({ get v() { own(this); return names[k](); }, set v(v) { own(this); defineProperty(window, k, { value: v, writable: true, enumerable: true, configurable: true }); } }, "v"); for (const how of ["get", "set"]) defineProperty(d[how], "name", { value: `${how} ${k}`, configurable: true }); defineProperty(window, k, { ...d, enumerable: true, configurable: true }); } };

class Window extends EventTarget { constructor() { throw new TypeError("Illegal constructor"); } } platform(Window, { TEMPORARY: 0, PERSISTENT: 1 });
/** `<div id="box">` is also the global `box`, as long as nothing else has that name. The name of a frame stands for its window. */
const named = (k) => { if (typeof k !== "string" || k === "") return undefined; if (/^\d+$/.test(k)) return host.query(document, "iframe", true)[k]?.contentWindow ?? undefined; const plain = !/["\\\n]/.test(k), frame = plain ? document.querySelector(`iframe[name="${k}"]`) : null; if (frame !== null) return frame.contentWindow ?? undefined; return document.getElementById(k) ?? (plain ? document.querySelector(`:is(a,embed,form,img,object)[name="${k}"]`) : null) ?? undefined; };
const NamedProperties = new Proxy(Object.create(EventTarget.prototype), { get: (t, k, r) => k in t ? Reflect.get(t, k, r) : named(k), has: (t, k) => k in t || named(k) !== undefined, getOwnPropertyDescriptor: (t, k) => { const value = named(k); return value === undefined ? undefined : { value, writable: true, enumerable: false, configurable: true }; } });
setPrototypeOf(Window.prototype, NamedProperties); try { setPrototypeOf(window, Window.prototype); } catch {}
for (const k of ["window", "self", "frames"]) defineProperty(window, k, { value: window, writable: k !== "window", enumerable: true, configurable: k !== "window" });
host.handlers(window, [...host.EVENT_NAMES.map((n) => n.startsWith("on") ? n : "on" + n), "onafterprint", "onbeforeprint", "onbeforeunload", "onhashchange", "onlanguagechange", "onmessage", "onmessageerror", "onoffline", "ononline", "onpagehide", "onpageshow", "onpopstate", "onrejectionhandled", "onstorage", "onunhandledrejection", "onunload"]);

// Where the page is

const info = host.infoOf(document);
const here = () => host.parseUrl(info.url);
/** Another address for the same page: the document stays. */
const moveTo = (url, how, by = 0) => { info.url = url; host.setUrl(url); ask("sameDocument", { url, how, by }); };
const navigate = host.navigate = (url, options = {}) => {
  const u = host.parseUrl(String(url), host.parseUrl(document.baseURI) ?? undefined);
  if (u === null) throw fault("SyntaxError", `Failed to set the 'href' property on 'Location': '${url}' is not a valid URL.`);
  if (u.scheme === "javascript" || /^javascript:/i.test(String(url).trim())) { const code = decodeURIComponent(String(url).trim().slice(11)); host.setTimer(() => { (0, eval)(code); }, 0, false); return; }
  const to = host.writeUrl(u), from = info.url;
  if (!options.method && to !== from && to.includes("#") && to.split("#")[0] === from.split("#")[0]) { if (options.replace) entries[at].url = to; else push(null, to); moveTo(to, options.replace ? "replace" : "push"); host.setTimer(() => host.fire(window, "hashchange", { oldURL: from, newURL: to }, window.HashChangeEvent), 0, false); const t = u.fragment ? host.byId(document, decodeURIComponent(u.fragment)) : null; if (t !== null) host.scrollTo(t); return; }
  const { body, ...rest } = options;
  ask("navigate", { url: to, referrer: /^https?:/.test(from) ? from.split("#")[0] : "", ...rest }, body);
};
class Location {
  constructor() { throw new TypeError("Illegal constructor"); }
  get href() { return info.url; } set href(v) { navigate(v); } assign(v) { navigate(v); } replace(v) { navigate(v, { replace: true }); } reload() { ask("navigate", { url: info.url, reload: true, replace: true }); } toString() { return info.url; }
  get origin() { return host.originOf(here()); }
}
for (const k of ["protocol", "host", "hostname", "port", "pathname", "search"]) { const d = Object.getOwnPropertyDescriptor({ get [k]() { return new window.URL(info.url)[k]; }, set [k](v) { const u = new window.URL(info.url); u[k] = v; navigate(u.href); } }, k); defineProperty(Location.prototype, k, { ...d, enumerable: true, configurable: true }); }
// Setting the same hash does nothing, and an empty one leaves the `#`, so that the page stays.
defineProperty(Location.prototype, "hash", { get() { return new window.URL(info.url).hash; }, set(v) { const u = new window.URL(info.url), had = u.hash; u.hash = v; if (u.hash !== had) navigate(u.hash === "" ? `${u.href.split("#")[0]}#` : u.href); }, enumerable: true, configurable: true });
platform(Location);
const location = host.create(Location.prototype);
defineProperty(window, "location", { get() { return location; }, set(v) { navigate(v); }, enumerable: true, configurable: false });
getter({ origin: () => location.origin, isSecureContext: () => /^(https|file|about):/.test(info.url) || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname), crossOriginIsolated: () => false, originAgentCluster: () => false });

const entries = [{ state: null, url: info.url }]; let at = 0;
const push = (state, url) => { entries.splice(++at); entries.push({ state, url }); };
const scrolling = { mode: "auto" };
class History {
  constructor() { throw new TypeError("Illegal constructor"); }
  get length() { return entries.length; } get state() { return entries[at].state; } get scrollRestoration() { return scrolling.mode; } set scrollRestoration(v) { if (v === "auto" || v === "manual") scrolling.mode = v; }
  #change(state, url, how) { state = host.clone(state); let to = info.url; if (url !== undefined && url !== null && url !== "") { const u = host.parseUrl(String(url), host.parseUrl(document.baseURI) ?? undefined); if (u === null || !host.sameOrigin(host.writeUrl(u), info.url) && !/^file:/.test(info.url)) throw fault("SecurityError", `Failed to execute '${how}State' on 'History': A history state object with URL '${url}' cannot be created in a document with origin '${location.origin}' and URL '${info.url}'.`); to = host.writeUrl(u); } if (how === "push") push(state, to); else entries[at] = { state, url: to }; if (how === "push" || to !== info.url) moveTo(to, how); }
  pushState(state, _, url = undefined) { this.#change(state, url, "push"); } replaceState(state, _, url = undefined) { this.#change(state, url, "replace"); }
  go(n = 0) { n = n | 0; if (n === 0) { location.reload(); return; } const to = at + n; if (to < 0 || to >= entries.length) { ask("history", { by: n }); return; } host.setTimer(() => { const from = info.url; at = to; const e = entries[at]; moveTo(e.url, "go", n); host.fire(window, "popstate", { state: e.state }, window.PopStateEvent); if (e.url !== from && e.url.split("#")[0] === from.split("#")[0]) host.fire(window, "hashchange", { oldURL: from, newURL: e.url }, window.HashChangeEvent); }, 0, false); } back() { this.go(-1); } forward() { this.go(1); }
}
platform(History); own({ history: host.create(History.prototype) });
host.setHook("go", (n) => { window.history.go(n); });
host.followLink = (e, event) => { const target = attr(e, "target") ?? "", href = attr(e, "href"); if (href === null) return; if (has(e, "download")) { ask("download", { url: e.href, name: attr(e, "download") }); return; } if (/^(mailto|tel|sms|intent):/i.test(href)) return; if (target === "_blank" || event.ctrlKey || event.metaKey) { ask("open", { url: e.href, opener: false }); return; } const frame = target && !target.startsWith("_") ? host.query(document, "iframe", true).find((f) => attr(f, "name") === target) : undefined; if (frame) frame.src = e.href; else if (!event.isTrusted || !host.leaveTo(target, e.href)) navigate(e.href); };
host.submitForm = (form, { method, action, target, encoding, data }) => {
  const list = host.PAIRS.get(data), u = new window.URL(action), plain = list.map(([k, v]) => [k, typeof v === "string" ? v.replace(/\r\n?|\n/g, "\r\n") : v.name]), query = new window.URLSearchParams(plain).toString();
  const frame = target && !target.startsWith("_") ? host.query(document, "iframe", true).find((f) => attr(f, "name") === target) : undefined;
  if (method === "get") { u.search = query; if (frame) host.visitFrame(frame, u.href); else if (!host.leaveTo(target ?? "", u.href)) navigate(u.href); return; }
  const [body, type] = encoding === "multipart/form-data" ? host.multipart(list) : encoding === "text/plain" ? [host.encode(plain.map(([k, v]) => `${k}=${v}\r\n`).join("")), encoding] : [host.encode(query), encoding];
  if (frame) host.visitFrame(frame, u.href, { method: "POST", type, body }); else if (!host.leaveTo(target ?? "", u.href, { method: "POST", type, body })) navigate(u.href, { method: "POST", type, body });
};
def(window, {
  open(url = "", target = "_blank", features = "") { const to = url === "" ? "about:blank" : host.resolve(String(url)); if (/^_(self|top|parent)$/i.test(target)) { if (!host.leaveTo(target, to)) navigate(to); return window; } if (/\bno(opener|referrer)\b/i.test(features)) { ask("open", { url: to, opener: false }); return null; } return host.openWindow(to, !/^https?:/.test(to) || host.sameOrigin(to, info.url)); }, close() { ask("close", {}); }, stop() {}, focus() {}, blur() {}, print() {}, moveTo() {}, moveBy() {}, resizeTo() {}, resizeBy() {},
  alert(m = "") { host.dialog("alert", String(m)); }, confirm(m = "") { return host.dialog("confirm", String(m)); }, prompt(m = "", d = "") { return host.dialog("prompt", String(m), String(d)); },
  scroll(...a) { window.scrollTo(...a); }, scrollTo(x, y) { if (isObject(x)) { y = x.top; x = x.left; } host.scrollPage(x === undefined ? undefined : +x || 0, y === undefined ? undefined : +y || 0); }, scrollBy(x, y) { if (isObject(x)) { y = x.top; x = x.left; } host.scrollPage(host.scroll.x + (+x || 0), host.scroll.y + (+y || 0)); },
  postMessage(data, to = "/", transfer = undefined) { if (isObject(to)) { transfer = to.transfer; to = to.targetOrigin ?? "/"; } const ports = transfer === undefined ? [] : [...transfer].filter((p) => p instanceof window.MessagePort), v = host.clone(data, ports), origin = location.origin; if (to !== "*" && to !== "/" && !host.sameOrigin(String(to), info.url)) return; host.setTimer(() => host.fire(window, "message", { data: v, origin, source: window, ports }, window.MessageEvent), 0, false); },
  requestIdleCallback(f, o = {}) { return host.setTimer(() => { const from = host.now(); f({ didTimeout: false, timeRemaining: () => Math.max(0, 50 - (host.now() - from)) }); }, 1, false); }, cancelIdleCallback(id) { host.clearTimer(id); }, captureEvents() {}, releaseEvents() {}, find() { return false; },
  reportError(e) { host.report(e); },
});
/** Nobody is there to answer. The debugger is told, and may say in advance what the answer is. */
const answers = []; host.setHook("dialogAnswer", (accept, text) => { answers.push({ accept, text }); });
host.dialog = (type, message, preset = "") => { const a = answers.shift(); ask("dialog", { type, message, defaultPrompt: preset, handled: a !== undefined }); if (type === "alert") return undefined; return type === "confirm" ? a?.accept ?? false : a?.accept ? a.text ?? preset : null; };

// What the window looks like

getter({ innerWidth: () => view.width, innerHeight: () => view.height, outerWidth: () => view.width, outerHeight: () => view.height, devicePixelRatio: () => view.scale, scrollX: () => host.scroll.x, scrollY: () => host.scroll.y, pageXOffset: () => host.scroll.x, pageYOffset: () => host.scroll.y, screenX: () => 0, screenY: () => 0, screenLeft: () => 0, screenTop: () => 0, length: () => host.query(document, "iframe", true).length });
own({ name: "", status: "", closed: false, opener: null, external: { AddSearchProvider() {}, IsSearchProviderInstalled() {} }, frameElement: null });
class ScreenOrientation extends EventTarget { constructor() { throw new TypeError("Illegal constructor"); } get type() { return view.width >= view.height ? "landscape-primary" : "portrait-primary"; } get angle() { return 0; } lock() { return Promise.reject(fault("NotSupportedError", "screen.orientation.lock() is not available on this device.")); } unlock() {} } host.handlers(ScreenOrientation.prototype, ["onchange"]); platform(ScreenOrientation);
class Screen extends EventTarget { constructor() { throw new TypeError("Illegal constructor"); } get width() { return view.width; } get height() { return view.height; } get availWidth() { return view.width; } get availHeight() { return view.height; } get availLeft() { return 0; } get availTop() { return 0; } get colorDepth() { return 24; } get pixelDepth() { return 24; } get orientation() { return orientation; } get isExtended() { return false; } } platform(Screen);
const orientation = host.create(ScreenOrientation.prototype); own({ screen: host.create(Screen.prototype) });
class VisualViewport extends EventTarget { constructor() { throw new TypeError("Illegal constructor"); } get width() { return view.width; } get height() { return view.height; } get scale() { return 1; } get offsetLeft() { return 0; } get offsetTop() { return 0; } get pageLeft() { return host.scroll.x; } get pageTop() { return host.scroll.y; } } host.handlers(VisualViewport.prototype, ["onresize", "onscroll"]); platform(VisualViewport); own({ visualViewport: host.create(VisualViewport.prototype) });
for (const n of ["locationbar", "menubar", "personalbar", "scrollbars", "statusbar", "toolbar"]) own({ [n]: { visible: true } });

// What the browser says about itself. It does not pretend to be another one unless told to.

const agent = host.agent = { userAgent: "", platform: "Linux x86_64", languages: ["en-US", "en"], cores: 4 };
class Navigator {
  constructor() { throw new TypeError("Illegal constructor"); }
  get userAgent() { return agent.userAgent; } get appVersion() { return agent.userAgent.replace(/^Mozilla\//, ""); } get appName() { return "Netscape"; } get appCodeName() { return "Mozilla"; } get product() { return "Gecko"; } get productSub() { return "20030107"; } get vendor() { return ""; } get vendorSub() { return ""; } get platform() { return agent.platform; } get language() { return agent.languages[0]; } get languages() { return LANGUAGES.of === agent.languages ? LANGUAGES.list : (LANGUAGES.of = agent.languages, LANGUAGES.list = Object.freeze([...agent.languages])); } get onLine() { return true; } get cookieEnabled() { return true; } get hardwareConcurrency() { return agent.cores; } get maxTouchPoints() { return view.touch ? 5 : 0; } get doNotTrack() { return null; } get webdriver() { return true; } get pdfViewerEnabled() { return false; } get plugins() { return PLUGINS; } get mimeTypes() { return PLUGINS; }
  get clipboard() { return clipboard; } get permissions() { return permissions; } get storage() { return storage; } get mediaDevices() { return mediaDevices; } get userActivation() { return { hasBeenActive: true, isActive: true }; } get connection() { return undefined; } get locks() { return locks; }
  javaEnabled() { return false; } sendBeacon(url, data = undefined) { return host.beacon(url, data); } vibrate() { return false; } registerProtocolHandler() {} share() { return Promise.reject(fault("NotAllowedError", "Must be handling a user gesture to perform a share request.")); } canShare() { return false; } getGamepads() { return []; }
}
const LANGUAGES = {}, PLUGINS = Object.assign(Object.create({ item: () => null, namedItem: () => null, refresh() {}, [Symbol.iterator]: Array.prototype.values }), {}); defineProperty(PLUGINS, "length", { value: 0 });
platform(Navigator); let clip = "";
const clipboard = Object.assign(new EventTarget(), { readText: () => Promise.resolve(clip), writeText: (t) => { clip = String(t); return Promise.resolve(); }, read: () => Promise.resolve([]), write: () => Promise.resolve() });
const permissions = { query: ({ name }) => Promise.resolve(Object.assign(new EventTarget(), { name, state: name === "notifications" ? "denied" : "prompt", onchange: null })) };
const storage = { estimate: () => Promise.resolve({ quota: 5242880, usage: 0 }), persist: () => Promise.resolve(false), persisted: () => Promise.resolve(false) };
const mediaDevices = Object.assign(new EventTarget(), { enumerateDevices: () => Promise.resolve([]), getUserMedia: () => Promise.reject(fault("NotFoundError", "Requested device not found")), getDisplayMedia: () => Promise.reject(fault("NotAllowedError", "Permission denied")), getSupportedConstraints: () => ({}) });
const held = new Map(), locks = { async request(name, options, f = options) { const before = held.get(name) ?? Promise.resolve(), p = before.then(() => f({ name, mode: "exclusive" })); held.set(name, p.catch(() => {})); return p; }, query: () => Promise.resolve({ held: [], pending: [] }) };
own({ navigator: host.create(Navigator.prototype) }); own({ clientInformation: window.navigator });
class Notification extends EventTarget { static get permission() { return "denied"; } static requestPermission(f) { f?.("denied"); return Promise.resolve("denied"); } constructor(title, o = {}) { super(); this.title = String(title); this.body = o.body ?? ""; host.setTimer(() => host.fire(this, "error", {}), 0, false); } close() {} } host.handlers(Notification.prototype, ["onclick", "onclose", "onerror", "onshow"]); platform(Notification);

const later = (f) => host.setTimer(f, 0, false);

// Workers: the script runs in the same machine, in a scope of its own

class Worker extends EventTarget {
  #inner; #off = false; #queue = [];
  constructor(url, options = {}) {
    super(); const to = host.resolve(String(url)), inner = this.#inner = new EventTarget(), post = (data) => { const v = host.clone(data); later(() => { if (!this.#off) host.fire(this, "message", { data: v }, window.MessageEvent); }); };
    const scope = { postMessage: post, close: () => this.terminate(), importScripts: (...all) => { for (const u of all) { const k = host.localAnswer(host.resolve(String(u))); if (k?.bytes) run(host.decode(k.bytes)); else throw fault("NetworkError", `Failed to execute 'importScripts' on 'WorkerGlobalScope': The script at '${u}' failed to load.`); } }, name: options.name ?? "", location: new window.URL(to), addEventListener: (...a) => inner.addEventListener(...a), removeEventListener: (...a) => inner.removeEventListener(...a), dispatchEvent: (e) => inner.dispatchEvent(e), onmessage: null, onerror: null, document: undefined, window: undefined, parent: undefined, frames: undefined, WorkerGlobalScope: Worker, DedicatedWorkerGlobalScope: Worker };
    scope.self = scope.globalThis = new Proxy(scope, { get: (t, k) => k in t ? t[k] : typeof window[k] === "function" && !/^[A-Z]/.test(String(k)) ? window[k].bind(window) : window[k], has: () => true, set: (t, k, v) => { t[k] = v; return true; } });
    inner.addEventListener("message", (e) => { scope.onmessage?.call(scope.self, e); });
    const names = ["self", "globalThis", "postMessage", "importScripts", "close", "location", "addEventListener", "removeEventListener", "name", "document", "window"], run = (text) => { new Function(...names, `${text}\n;if (typeof onmessage === "function" && !self.onmessage) self.onmessage = onmessage;`)(...names.map((n) => scope[n])); };
    const start = (text) => { if (this.#off) return; try { run(text); } catch (e) { host.fire(this, "error", { message: String(e), error: e }, window.ErrorEvent); } const q = this.#queue; this.#queue = null; for (const v of q) this.#give(v); };
    const known = host.localAnswer(to); if (known !== null) later(() => start(host.decode(known.bytes ?? new Uint8Array()))); else host.loadFile(to, "Script", (error, head, bytes) => { if (error !== null || head.status >= 400) host.fire(this, "error", {}, window.ErrorEvent); else start(host.decode(bytes)); });
  }
  #give(v) { later(() => { if (!this.#off) host.fire(this.#inner, "message", { data: v }, window.MessageEvent); }); } postMessage(data) { const v = host.clone(data); if (this.#queue === null) this.#give(v); else this.#queue.push(v); } terminate() { this.#off = true; }
}
host.handlers(Worker.prototype, ["onmessage", "onmessageerror", "onerror"]); platform(Worker);

// Running scripts

const JAVASCRIPT = /^((text|application)\/(x-)?(java|ecma)script(1\.\d)?|text\/(jscript|livescript))$/;
const kindOf = (s) => { const t = attr(s, "type"); if (t === null) { const l = attr(s, "language"); return l === null || l === "" || /^(javascript|jscript|ecmascript)/i.test(l) ? "classic" : "data"; } const w = t.trim().toLowerCase(); return w === "" || JAVASCRIPT.test(w) ? "classic" : w === "module" ? "module" : w === "importmap" ? "importmap" : "data"; };
/** Runs the text of a script; its errors belong to the page. With no other script around it (`isAlone`), its promises come before anything else. */
const runScript = (s, text, url, isAlone = false) => { const before = host.currentScript; host.currentScript = host.kind(host.rootOf(s)) === 9 ? s : null; try { host.load(text, url); } catch (e) { host.report(e); } if (isAlone) host.runJobs(); host.currentScript = before; };
const source = (s) => childText(s), childText = (s) => host.childrenOf(s).filter((n) => host.kind(n) === 3).map(host.data).join("");
/** Fetches a script. `then(text, url)`, with `null` for the text if it failed. */
const fetchScript = (s, then) => { const url = s.src, known = attr(s, "src") === "" ? { error: "empty" } : host.localAnswer(url); if (known !== null) { later(() => then(known.error ? null : host.decode(known.bytes), url)); return; } host.loadFile(url, "Script", (error, head, bytes) => { if (error !== null) host.log("error", `Failed to load resource: ${error} ${url}`); else if (head.status >= 400) host.log("error", `Failed to load resource: the server responded with a status of ${head.status} (${head.statusText}) ${url}`); const bad = error !== null || head.status >= 400 || head.headers.some((h) => /^content-type$/i.test(h[0]) && /^(image|audio|video)\/|^text\/csv/i.test(h[1])); then(bad ? null : host.decode(bytes), head?.url ?? url); }); };
const finish = (s, text, url) => { if (text === null) { host.fire(s, "error", {}); return; } runScript(s, text, url, true); host.fire(s, "load", {}); };
let loadBlockers = 0, isParsed = false, isLoaded = false;
const pendingLoad = host.holdLoad = (n) => { loadBlockers += n; if (loadBlockers === 0 && isParsed && !isLoaded) later(finishLoad); };
const inOrder = []; // scripts a page added with `async = false` wait for each other
const drainOrder = () => { while (inOrder.length && inOrder[0].ready) { const { s, text, url } = inOrder.shift(); finish(s, text, url); pendingLoad(-1); } };
const startScript = (s) => {
  if (host.started.has(s) || !host.isConnected(s) || host.kind(host.rootOf(s)) === 11 && !host.HOST.has(host.rootOf(s)) || host.infoOf(host.ownerOf(s)).isFrame || host.ownerOf(s) !== document) return;
  const kind = kindOf(s); if (!has(s, "src") && childText(s) === "") return; host.started.set(s, true);
  if (kind === "data" || (kind === "classic" && has(s, "nomodule"))) return;
  if (kind === "module" || kind === "importmap") { if (kind === "importmap") host.importMap(childText(s)); else runModule(s); return; }
  if (!has(s, "src")) { runScript(s, childText(s), info.url); return; }
  pendingLoad(1);
  if (host.forcedAsync.get(s) === false && !has(s, "async")) { const item = { s, ready: false }; inOrder.push(item); fetchScript(s, (text, url) => { Object.assign(item, { ready: true, text, url }); drainOrder(); }); }
  else fetchScript(s, (text, url) => { finish(s, text, url); pendingLoad(-1); });
};
/** A module script, with `done` for the one after it. The page is loaded when it has run. */
const runModule = (s, done) => { pendingLoad(1); host.runModuleScript(s, has(s, "src") ? null : childText(s), (error) => { if (error !== undefined) { if (error.isLoad) { host.log("error", String(error.reason)); host.fire(s, "error", {}); } else host.report(error.reason); } else if (has(s, "src")) host.fire(s, "load", {}); done?.(); pendingLoad(-1); }, (error) => host.report(error.reason)); };
const loadStyle = (e) => { if (!/(^|\s)stylesheet(\s|$)/i.test(attr(e, "rel") ?? "") || !has(e, "href") || attr(e, "href") === "") { if (/(^|\s)(preload|modulepreload|prefetch)(\s|$)/i.test(attr(e, "rel") ?? "") && has(e, "href")) later(() => host.fire(e, "load", {})); return; } const url = e.href, known = host.localAnswer(url), done = (text) => { if (text === null) host.fire(e, "error", {}); else { host.setSheet(e, text, url); host.fire(e, "load", {}); } pendingLoad(-1); }; pendingLoad(1); if (known !== null) { later(() => done(known.error ? null : host.decode(known.bytes))); return; } host.loadFile(url, "Stylesheet", (error, head, bytes) => done(error !== null || head.status >= 400 ? null : host.decode(bytes))); };
/**
 * Pictures are not fetched, and pages that wait for one are told it is there. It is different where
 * scripts paint: they need the pixels of what they load, for the most part without showing it.
 */
const loadImage = (e, src) => {
  const token = {}, url = host.resolve(src, e), known = host.localAnswer(url), isOver = () => host.images.get(e)?.token !== token;
  const done = (own) => { host.images.set(e, { done: true, ...own }); host.setImage(e, own.width, own.height); host.fire(e, "load", {}); };
  const broken = () => { host.images.set(e, { done: true, width: 0, height: 0 }); host.fire(e, "error", {}); };
  const guess = (size) => ({ width: size?.[0] ?? (parseInt(attr(e, "width")) || 1), height: size?.[1] ?? (parseInt(attr(e, "height")) || 1) });
  host.images.set(e, { done: false, token });
  if (src.trim() === "") { later(() => { if (!isOver()) broken(); }); return; }
  if (known !== null || !/^(https?|file):/.test(url) || !host.mayDraw() || !host.draws && host.isConnected(e)) { later(() => { if (isOver()) return; const size = known?.bytes ? sizeOfImage(known.bytes) : null; if (known !== null && size === null) broken(); else done({ ...guess(size), bytes: known?.bytes }); }); return; }
  const cors = attr(e, "crossorigin"); let head;
  pendingLoad(1);
  host.send({ url, method: "GET", headers: [["Accept", "image/webp,image/png,image/jpeg,image/gif,image/svg+xml;q=0.9,*/*;q=0.5"]], mode: cors === null ? "no-cors" : "cors", credentials: cors === null || cors === "use-credentials" ? "include" : "same-origin", redirect: "follow", kind: "Image" }, (what, about, bytes) => {
    if (what === "head") { head = about; return; }
    if (what !== "end" && what !== "fail") return;
    if (!isOver()) {
      const size = what === "end" ? sizeOfImage(bytes) : null, isImage = head?.headers.some(([k, v]) => /^content-type$/i.test(k) && /^image\//i.test(v)), from = host.originOf(host.parseUrl(head?.url ?? url));
      if (size === null && !(what === "end" && isImage)) broken(); else done({ ...guess(size), bytes: size === null ? undefined : bytes, tainted: cors === null && (from === "null" || from !== host.originOf(host.parseUrl(document.URL))) });
    }
    pendingLoad(-1);
  });
};
/** From the first chunk: a header of its own, or that of the lossless or the lossy picture. */
const sizeOfWebp = (b, v) => {
  if (b[15] === 0x58) return [1 + (v.getUint32(24, true) & 0xffffff), 1 + (v.getUint32(26, true) >>> 8)];
  if (b[15] === 0x4c) { const n = v.getUint32(21, true); return [1 + (n & 0x3fff), 1 + (n >>> 14 & 0x3fff)]; }
  return [v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff];
};
const sizeOfImage = (b) => { const v = new DataView(b.buffer, b.byteOffset, b.byteLength); if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50) return [v.getUint32(16), v.getUint32(20)]; if (b.length > 10 && b[0] === 0x47 && b[1] === 0x49) return [v.getUint16(6, true), v.getUint16(8, true)]; if (b.length > 30 && v.getUint32(0) === 0x52494646 && v.getUint32(8) === 0x57454250) return sizeOfWebp(b, v); if (b[0] === 0xff && b[1] === 0xd8) { let i = 2; while (i + 9 < b.length) { if (b[i] !== 0xff) { i++; continue; } if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xc3) return [v.getUint16(i + 7), v.getUint16(i + 5)]; i += 2 + v.getUint16(i + 2); } return null; } const t = host.decode(b.subarray(0, 600)); if (/<svg/i.test(t)) return [+/width="([\d.]+)/.exec(t)?.[1] || 300, +/height="([\d.]+)/.exec(t)?.[1] || 150]; return b.length > 12 && /^RIFF....WEBP/s.test(host.binary(b.subarray(0, 12))) ? [1, 1] : null; };
host.onSource = (e, name, value) => { if (name === "img") loadImage(e, value); else if (name === "iframe") { if (host.isConnected(e)) host.loadFrame(e); } else if (name === "script" && host.isConnected(e)) startScript(e); };
host.attrHooks.set("href", (e, value) => { if (value !== null && isHtml(e, "link") && host.isConnected(e)) loadStyle(e); }); host.attrHooks.set("srcdoc", (e, value) => { if (value !== null && isHtml(e, "iframe") && host.isConnected(e)) host.loadFrame(e); });
host.onInsert = (e) => { if (host.ownerOf(e) !== document) return; switch (host.name(e)) { case "script": startScript(e); break; case "link": loadStyle(e); break; case "iframe": host.loadFrame(e); break; case "img": if (has(e, "src") && !host.images.has(e)) loadImage(e, attr(e, "src")); break; case "style": later(() => host.fire(e, "load", {})); break; } };
host.write = (doc, text) => {
  if (doc !== document || info.ready === "complete" || WRITING.has(doc)) { if (!WRITING.has(doc)) host.openDocument(doc); const all = WRITING.get(doc) + text; WRITING.set(doc, all); for (const c of host.childrenOf(doc)) host.remove(c); const d = host.newDocument(all); for (const c of host.childrenOf(d)) { host.detach(c); host.insert(doc, c, null); host.OWN?.(c, doc); } for (const s of host.byTag(doc, "script")) { host.started.drop(s); if (doc === document) startScript(s); else if (host.infoOf(doc).isFrame) { host.started.set(s, true); if (kindOf(s) === "classic" && !has(s, "src")) runInFrame(doc, childText(s)); } } return; }
  const s = host.currentScript, parent = s !== undefined && s !== null && host.isConnected(s) ? host.parent(s) : document.body ?? document.documentElement, before = s && host.isConnected(s) ? (WRITTEN.get(s) !== undefined && host.parent(WRITTEN.get(s)) === parent ? host.next(WRITTEN.get(s)) : host.next(s)) : null;
  const f = host.fragmentOf(text, isHtml(parent, "head") ? document.body : parent), nodes = host.childrenOf(f); if (nodes.length === 0) return; if (s) WRITTEN.set(s, nodes[nodes.length - 1]);
  for (const x of host.query(f, "script", true)) host.started.drop(x); for (const n of nodes) host.put(parent, n, before);
};
const runInFrame = (doc, text) => { const w = host.infoOf(doc).window; try { new Function("window", "self", "document", "location", "parent", "top", text)(w, w, doc, w.location, window, window); } catch (e) { host.report(e); } };
const WRITTEN = field(), WRITING = field();
/** `document.open()` empties the page, unless the page is still being read. */
host.openDocument = (doc) => { if (doc === document && info.ready !== "complete" && !WRITING.has(doc) && host.currentScript) return; for (const c of host.childrenOf(doc)) host.remove(c); WRITING.set(doc, ""); if (doc === document) { info.ready = "loading"; isLoaded = false; } };
/** `document.close()`: what was written is the whole page now, and it says so once more. */
host.closeDocument = (doc) => { if (!WRITING.has(doc)) return; WRITING.drop(doc); if (doc !== document) return; later(() => { ready("interactive"); host.fire(document, "DOMContentLoaded", { bubbles: true }); ask("ready", {}); finishLoad(); }); };
const ready = (state) => { info.ready = state; host.fire(document, "readystatechange", {}); };
const finishLoad = () => { if (isLoaded || loadBlockers > 0) return; isLoaded = true; ready("complete"); ask("loaded", {}); host.fire(window, "load", {}); host.fire(window, "pageshow", { persisted: false }, window.PageTransitionEvent); ask("afterLoad", {}); };
/** Runs the page: its scripts in their order, then the events that say it is there. */
const start = () => {
  for (const e of host.query(document, "link, iframe, img", true)) host.onInsert(e);
  for (const e of host.special(document.documentElement ?? document)) if (host.name(e).includes("-")) host.upgrade(e);
  const all = host.query(document, "script", true).filter((s) => !host.started.has(s)), blocking = [], deferred = [], texts = new Map();
  for (const s of all) {
    const kind = kindOf(s); if (kind === "importmap") { host.started.set(s, true); host.importMap(childText(s)); continue; }
    if (kind === "data" || (kind === "classic" && has(s, "nomodule") && !host.noModules)) { host.started.set(s, true); continue; }
    if (kind === "module") { host.started.set(s, true); if (has(s, "async")) { runModule(s); continue; } host.prepareModule(s); deferred.push(s); continue; }
    if (has(s, "src") && has(s, "async")) { host.started.set(s, true); pendingLoad(1); fetchScript(s, (text, url) => { finish(s, text, url); pendingLoad(-1); }); continue; }
    (has(s, "src") && has(s, "defer") ? deferred : blocking).push(s); if (has(s, "src")) { const w = Promise.withResolvers(); texts.set(s, w.promise); fetchScript(s, (text, url) => w.resolve([text, url])); }
  }
  // One after the other. A promise would let page code that patches Promise see this, so it steps by hand.
  const queue = [...blocking, ...deferred], step = () => { while (queue.length) { const s = queue.shift(), waits = texts.get(s); if (deferred.length && s === deferred[0] && info.ready === "loading") { info.ready = "interactive"; host.fire(document, "readystatechange", {}); } if (kindOf(s) === "module") { runModule(s, step); return; } if (waits === undefined) { if (host.started.has(s) || !host.isConnected(s)) continue; host.started.set(s, true); runScript(s, source(s), info.url, true); continue; } waits.then(([text, url]) => { if (!host.started.has(s)) { host.started.set(s, true); finish(s, text, url); } later(step); }); return; } if (info.ready === "loading") { info.ready = "interactive"; host.fire(document, "readystatechange", {}); } host.fire(document, "DOMContentLoaded", { bubbles: true }); ask("ready", {}); isParsed = true; pendingLoad(0); };
  step();
};
host.setHook("start", (json) => { const c = JSON.parse(json); host.keeps = !!c.keeps; agent.userAgent = c.userAgent ?? ""; Object.assign(agent, c.agent ?? {}); if (c.view) Object.assign(view, c.view); info.referrer = c.referrer ?? ""; if (c.contentType) info.type = c.contentType; if (c.local) host.fillStorage("local", c.local); if (c.session) host.fillStorage("session", c.session); if (c.name) window.name = c.name; host.join(c); });
host.setHook("run", start);
/** The page is about to be left for another one. */
host.setHook("leave", () => { const e = new window.BeforeUnloadEvent("beforeunload", { cancelable: true }); host.dispatch(window, host.trust(e)); host.fire(window, "pagehide", { persisted: false }, window.PageTransitionEvent); host.fire(document, "visibilitychange", { bubbles: true }); host.fire(window, "unload", {}); });
expose({ PerformanceNavigation: class PerformanceNavigation {}, webkitURL: window.URL });
})
