// The window: where the page is, what the browser says about itself, and the
// order in which a page's scripts run.
(function (host, window) {
"use strict";
const { JSON } = host; // not the page's
const { platform, fault, field, isObject, call, def, expose, view, isHtml, ask } = host;
const { EventTarget, document } = window;
const { defineProperty, setPrototypeOf } = Object;
const attr = host.attr, has = host.hasAttr;
const own = (values) => { for (const k of Object.keys(values)) defineProperty(window, k, { value: values[k], writable: true, enumerable: true, configurable: true }); };
/** Properties of the window that a script may replace. Their functions are named and check `this`. */
const getter = host.windowGetters = (names) => { for (const k of Object.keys(names)) { const own = (self) => { if (self !== window && self !== undefined && self !== null && !host.isWorld(self)) throw new TypeError("Illegal invocation"); }, d = Object.getOwnPropertyDescriptor({ get v() { own(this); return names[k](); }, set v(v) { own(this); defineProperty(this ?? window, k, { value: v, writable: true, enumerable: true, configurable: true }); } }, "v"); for (const how of ["get", "set"]) defineProperty(d[how], "name", { value: `${how} ${k}`, configurable: true }); defineProperty(window, k, { ...d, enumerable: true, configurable: true }); } };

class Window extends EventTarget { constructor() { throw new TypeError("Illegal constructor"); } } platform(Window, { TEMPORARY: 0, PERSISTENT: 1 });
/** Names that no element has which could be asked for by its `name`, as of the change `unnamedAt`: to find that out takes a walk through the page, and a script may ask in a loop. */
let unnamed = { __proto__: null }, unnamedAt = -1;
const isNamed = (d, k) => {
  if (!host.mayName(k, true) || /["\\\n]/.test(k)) return false;
  const find = () => host.query(d, `:is(iframe,embed,form,img,object)[name="${k}"]`, false) !== null; if (d !== document) return find();
  const now = host.changes(); if (now !== unnamedAt) { unnamed = { __proto__: null }; unnamedAt = now; }
  return !unnamed[k] && (find() || !(unnamed[k] = true));
};
/** `<div id="box">` is also the global `box`, as long as nothing else has that name. The name of a frame stands for its window, and several elements for a list. */
const named = host.namedIn = (k, d = document) => {
  if (typeof k !== "string" || k === "") return undefined; if (/^\d+$/.test(k)) return host.query(d, "iframe", true)[k]?.contentWindow ?? undefined;
  if (!host.mayName(k)) return undefined;
  const may = isNamed(d, k); if (!may && !host.mayRepeat(k)) return host.byId(d, k) ?? undefined;
  const frame = may ? host.query(d, `iframe[name="${k}"]`, false) : null; if (frame !== null) return frame.contentWindow ?? undefined;
  const find = () => host.query(d, may ? ":is(embed,form,img,object)[name],[id]" : "[id]", true).filter((e) => attr(e, "id") === k || may && attr(e, "name") === k && isHtml(e, "embed", "form", "img", "object")), all = find();
  return all.length > 1 ? host.freshList(find) : all[0];
};
const NamedProperties = new Proxy(Object.create(EventTarget.prototype), { get: (t, k, r) => k in t ? Reflect.get(t, k, r) : named(k), has: (t, k) => k in t || named(k) !== undefined, getOwnPropertyDescriptor: (t, k) => { const value = named(k); return value === undefined ? undefined : { value, writable: true, enumerable: false, configurable: true }; } });
setPrototypeOf(Window.prototype, NamedProperties); try { setPrototypeOf(window, Window.prototype); } catch {}
for (const k of ["window", "self", "frames"]) defineProperty(window, k, { value: window, writable: k !== "window", enumerable: true, configurable: true });
host.handlers(window, [...host.EVENT_NAMES, "onafterprint", "onbeforeprint", "onbeforeunload", "onhashchange", "onlanguagechange", "onmessage", "onmessageerror", "onoffline", "ononline", "onpagehide", "onpageshow", "onpopstate", "onrejectionhandled", "onstorage", "onunhandledrejection", "onunload"]);

// Where the page is

const info = host.infoOf(document);
const here = () => host.parseUrl(info.url);
/** Another address for the same page: the document stays. */
const moveTo = (url, how, by = 0) => { info.url = url; host.setUrl(url); host.setTarget(url); ask("sameDocument", { url, how, by }); };
const navigate = host.navigate = (url, options = {}) => {
  const u = host.parseUrl(String(url), host.parseUrl(document.baseURI) ?? undefined);
  if (u === null) throw fault("SyntaxError", `Failed to set the 'href' property on 'Location': '${url}' is not a valid URL.`);
  if (u.scheme === "javascript" || /^javascript:/i.test(String(url).trim())) { if (!host.mayRun(document)) return; const code = decodeURIComponent(String(url).trim().slice(11)); host.setTimer(() => { (0, eval)(code); }, 0, false); return; }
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
/** What the sandbox of a frame takes from the page in it, as bits: the browser has the same in `Cage`. With `bound` its windows are in the sandbox too. `FREE` gives: it may send the whole page elsewhere unasked. */
const NOT = host.NOT = { origin: 1, scripts: 2, leaving: 4, windows: 8, forms: 16, downloads: 32, dialogs: 64, bound: 128 }; host.FREE = 256; host.cage = 0;
/** What the page of a document may not do. */
host.cageAt = (d) => d === document ? host.cage : host.infoOf(d).frame?.cage ?? host.cage;
const isKept = (d, bit, what) => { if (!(host.cageAt(d) & bit)) return false; host.log("error", `Blocked ${what} because the frame is sandboxed and the permission for it is not set.`); return true; };
/** A page in a sandbox has an address, but no origin. */
host.ownOrigin = () => host.isSealed ? "null" : location.origin;
/** Whether the page may keep nothing: it is in a sandbox, or its address is all there is of it. */
host.isShut = () => host.isSealed || info.url.startsWith("data:");
/** Whether an address is of the same origin as this page. */
host.isOwn = (url) => !host.isSealed && host.sameOrigin(url, info.url);
getter({ origin: () => host.ownOrigin(), isSecureContext: () => /^(blob:)?((https|file|about):|http:\/\/(localhost|127\.0\.0\.1|\[::1\])([:\/]|$))/.test(info.url), crossOriginIsolated: () => false, originAgentCluster: () => false });

const entries = [{ state: null, url: info.url }]; let at = 0;
const push = (state, url) => { entries.splice(++at); entries.push({ state, url }); };
const scrolling = { mode: "auto" };
/** Whether the document can go by another address without being loaded again. */
const canBecome = host.canBecome = (to, from = info.url) => { const cut = (u) => u.split(from.startsWith("file:") ? /[?#]/ : "#")[0]; return /^https?:/.test(from) ? host.sameOrigin(to, from) : cut(to) === cut(from); };
const noState = host.noState = (how, url, at) => fault("SecurityError", `Failed to execute '${how}State' on 'History': A history state object with URL '${url}' cannot be created in a document with origin '${window.origin}' and URL '${at}'.`);
const changeState = function (state, url, how) { state = host.clone(state); let to = info.url; if (url !== undefined && url !== null && url !== "") { const u = host.parseUrl(String(url), host.parseUrl(document.baseURI) ?? undefined); if (u === null || !canBecome(host.writeUrl(u))) throw noState(how, url, info.url); to = host.writeUrl(u); } if (how === "push") push(state, to); else entries[at] = { state, url: to }; if (how === "push" || to !== info.url) moveTo(to, how); };
class History {
  constructor() { throw new TypeError("Illegal constructor"); }
  get length() { return entries.length; } get state() { return entries[at].state; } get scrollRestoration() { return scrolling.mode; } set scrollRestoration(v) { if (v === "auto" || v === "manual") scrolling.mode = v; }
  pushState(state, _, url = undefined) { call(changeState, this, state, url, "push"); } replaceState(state, _, url = undefined) { call(changeState, this, state, url, "replace"); }
  go(n = 0) { n = n | 0; if (n === 0) { location.reload(); return; } const to = at + n; if (to < 0 || to >= entries.length) { ask("history", { by: n }); return; } host.setTimer(() => { const from = info.url; at = to; const e = entries[at]; moveTo(e.url, "go", n); host.fire(window, "popstate", { state: e.state }, window.PopStateEvent); if (e.url !== from && e.url.split("#")[0] === from.split("#")[0]) host.fire(window, "hashchange", { oldURL: from, newURL: e.url }, window.HashChangeEvent); }, 0, false); } back() { this.go(-1); } forward() { this.go(1); }
}
platform(History); own({ history: host.create(History.prototype) });
host.setHook("go", (n) => { window.history.go(n); });
/** Where a link or a form of the document `d` leads, or a script there. In a frame that is the frame, and not the page around it. */
const lead = host.lead = (d, target, url, options = {}) => {
  const frame = d === document ? undefined : host.infoOf(d).frame, cage = host.cageAt(d), name = target.toLowerCase(), refuse = () => { host.log("error", `Unsafe attempt to initiate navigation from the frame with URL '${d.URL}' to '${url}'.`); };
  if (!host.isLive(d) || /^javascript:/i.test(url) && !host.mayRun(d)) return;
  if (name === "_blank") { if (!isKept(d, NOT.windows, `opening '${url}' in a new window`)) ask("open", { url, opener: false }); return; }
  if (name === "_top" || name === "_parent") {
    if (frame === undefined) { if (!host.leaveTo(target, url, options)) navigate(url, options); return; }
    const outer = host.frameAround(frame); if (outer !== undefined && name === "_parent") { if (cage) refuse(); else host.goTo(outer, url, d, options); return; }
    if (cage & NOT.leaving || cage && !(cage & host.FREE) && !host.isPressed()) refuse(); else lead(document, name === "_top" ? "_top" : "", url, options); return;
  }
  const known = target && !target.startsWith("_") ? (cage ? [d] : [d, document]).flatMap((x) => [...host.query(x, "iframe", true)]).find((f) => attr(f, "name") === target) : undefined;
  if (known !== undefined) host.goTo(host.frameOf(known), url, d, options); else if (frame !== undefined) host.goTo(frame, url, d, options); else navigate(url, options);
};
host.followLink = (e, event) => {
  const d = host.ownerOf(e); if (!has(e, "href") || /^(mailto|tel|sms|intent):/i.test(attr(e, "href"))) return;
  if (has(e, "download")) { if (!isKept(d, NOT.downloads, `the download of '${e.href}'`)) ask("download", { url: e.href, name: attr(e, "download") }); return; }
  lead(d, event.ctrlKey || event.metaKey ? "_blank" : attr(e, "target") ?? "", e.href);
};
host.maySubmit = (form) => !isKept(host.ownerOf(form), NOT.forms, `a form to '${form.action}'`);
/** What a form sends its text in: the first encoding it names that there is, or that of the page. */
const charsetOf = (form) => { for (const label of (attr(form, "accept-charset") ?? "").split(/\s+/)) { const name = label === "" ? undefined : host.encodingName(label); if (name !== undefined) return host.outputOf(name); } return host.outputOf(host.infoOf(host.ownerOf(form)).charset); };
host.submitForm = (form, { method, action, target, encoding, data }) => {
  const charset = charsetOf(form), list = host.PAIRS.get(data).map(([k, v]) => [k, k.toLowerCase() === "_charset_" && host.isHidden(form, k) ? charset : v]), u = new window.URL(action), clean = (t) => t.replace(/\r\n?|\n/g, "\r\n"), plain = list.map(([k, v]) => [clean(k), clean(typeof v === "string" ? v : v.name)]), query = plain.map((p) => p.map((t) => host.formEncode(host.bytesAs(t, charset))).join("=")).join("&");
  if (method === "get") { u.search = query; lead(host.ownerOf(form), target ?? "", u.href); return; }
  const [body, type] = encoding === "multipart/form-data" ? host.multipart(list, charset) : encoding === "text/plain" ? [host.bytesAs(plain.map(([k, v]) => `${k}=${v}\r\n`).join(""), charset), encoding] : [host.encode(query), encoding];
  lead(host.ownerOf(form), /^_blank$/i.test(target ?? "") ? "" : target ?? "", u.href, { method: "POST", type, body }); // a new window gets no body
};
def(window, {
  open(url = "", target = "_blank", features = "") { const to = url === "" ? "about:blank" : host.resolve(String(url)); if (/^_(self|top|parent)$/i.test(target)) { lead(document, target, to); return window; } if (isKept(document, NOT.windows, `opening '${to}' in a new window`)) return null; if (/\bno(opener|referrer)\b/i.test(features)) { ask("open", { url: to, opener: false }); return null; } return host.openWindow(to, !/^https?:/.test(to) || host.sameOrigin(to, info.url)); }, close() { ask("close", {}); }, stop() {}, focus() {}, blur() {}, print() {}, moveTo() {}, moveBy() {}, resizeTo() {}, resizeBy() {},
  alert(m = "") { host.dialog("alert", String(m)); }, confirm(m = "") { return host.dialog("confirm", String(m)); }, prompt(m = "", d = "") { return host.dialog("prompt", String(m), String(d)); },
  scroll(...a) { window.scrollTo(...a); }, scrollTo(x, y) { host.scrollWindow(document, x, y); }, scrollBy(x, y) { host.scrollWindow(document, x, y, true); },
  requestIdleCallback(f, o = {}) { return host.setTimer(() => { const from = host.now(); f({ didTimeout: false, timeRemaining: () => Math.max(0, 50 - (host.now() - from)) }); }, 1, false); }, cancelIdleCallback(id) { host.clearTimer(id); }, captureEvents() {}, releaseEvents() {}, find() { return false; },
  reportError(e) { host.report(e); },
});
/** Gives the window `to` a message from the window `from`: a frame may be either of the two. */
const deliver = host.deliverTo = (to) => host.fromCaller((from, data, target = "/", transfer = undefined) => {
  if (isObject(target)) { transfer = target.transfer; target = target.targetOrigin ?? "/"; }
  const ports = transfer === undefined ? [] : [...transfer].filter((p) => p instanceof window.MessagePort), v = host.clone(data, ports, host.giftsIn(transfer)), origin = host.ownOrigin();
  if (target !== "*" && target !== "/" && !host.isOwn(String(target))) return;
  const source = host.windowSeen?.(from) ?? window; host.setTimer(() => host.fire(to, "message", { data: v, origin, source, ports }, window.MessageEvent), 0, false);
}, "postMessage");
/** Nobody sits in front of the page. The script waits until a client has answered, or hears `false` at once if there is none. Whoever works with the page from inside may say in advance what the answer is. */
let next; host.answerDialog = (accept, text) => { next = { accept, text }; }; host.waited = 0;
const answered = (about) => { const a = next; next = undefined; if (a !== undefined) { ask("dialog", { ...about, handled: true, accept: a.accept }); return a; } const id = ask("dialog", about, undefined, (what, said) => host.unpark(said)), said = host.park(id); if (said === false) { ask("dialogMissed", { id }); return undefined; } host.waited++; return said; };
host.dialog = (type, message, preset = "") => { if (isKept(document, NOT.dialogs, `${type}()`)) return type === "confirm" ? false : type === "prompt" ? null : undefined; const a = answered({ type, message, defaultPrompt: preset }); if (type === "alert") return undefined; return type === "confirm" ? a?.accept ?? false : a?.accept ? a.text ?? preset : null; };

// What the window looks like

getter({ innerWidth: () => view.width, innerHeight: () => view.height, outerWidth: () => view.width, outerHeight: () => view.height, devicePixelRatio: () => view.scale, scrollX: () => host.scroll.x, scrollY: () => host.scroll.y, pageXOffset: () => host.scroll.x, pageYOffset: () => host.scroll.y, screenX: () => 0, screenY: () => 0, screenLeft: () => 0, screenTop: () => 0, length: () => host.query(document, "iframe", true).length });
own({ name: "", status: "", closed: false, opener: null, external: { AddSearchProvider() {}, IsSearchProviderInstalled() {} } });
class ScreenOrientation extends EventTarget { constructor() { throw new TypeError("Illegal constructor"); } get type() { return view.width >= view.height ? "landscape-primary" : "portrait-primary"; } get angle() { return 0; } lock() { return Promise.reject(fault("NotSupportedError", "screen.orientation.lock() is not available on this device.")); } unlock() {} } host.handlers(ScreenOrientation.prototype, ["onchange"]); platform(ScreenOrientation);
class Screen extends EventTarget { constructor() { throw new TypeError("Illegal constructor"); } get width() { return view.width; } get height() { return view.height; } get availWidth() { return view.width; } get availHeight() { return view.height; } get availLeft() { return 0; } get availTop() { return 0; } get colorDepth() { return 24; } get pixelDepth() { return 24; } get orientation() { return orientation; } get isExtended() { return false; } } platform(Screen);
const orientation = host.create(ScreenOrientation.prototype); own({ screen: host.create(Screen.prototype) });
class VisualViewport extends EventTarget { constructor() { throw new TypeError("Illegal constructor"); } get width() { return view.width; } get height() { return view.height; } get scale() { return 1; } get offsetLeft() { return 0; } get offsetTop() { return 0; } get pageLeft() { return host.scroll.x; } get pageTop() { return host.scroll.y; } } host.handlers(VisualViewport.prototype, ["onresize", "onscroll"]); platform(VisualViewport); own({ visualViewport: host.create(VisualViewport.prototype) });
for (const n of ["locationbar", "menubar", "personalbar", "scrollbars", "statusbar", "toolbar"]) own({ [n]: { visible: true } });

// What the browser says about itself: its own name, in the form that sites know from Chrome.

const USUAL = { userAgent: "", platform: "Linux x86_64", languages: ["en-US", "en"], cores: 4 };
const agent = host.agent = { ...USUAL };
class Navigator {
  constructor() { throw new TypeError("Illegal constructor"); }
  get userAgent() { return agent.userAgent; } get appVersion() { return agent.userAgent.replace(/^Mozilla\//, ""); } get appName() { return "Netscape"; } get appCodeName() { return "Mozilla"; } get product() { return "Gecko"; } get productSub() { return "20030107"; } get vendor() { return ""; } get vendorSub() { return ""; } get platform() { return agent.platform; } get language() { return agent.languages[0]; } get languages() { return LANGUAGES.of === agent.languages ? LANGUAGES.list : (LANGUAGES.of = agent.languages, LANGUAGES.list = Object.freeze([...agent.languages])); } get onLine() { return true; } get cookieEnabled() { return true; } get hardwareConcurrency() { return agent.cores; } get maxTouchPoints() { return view.touch ? 1 : 0; } get doNotTrack() { return null; } get webdriver() { return true; } get pdfViewerEnabled() { return false; } get plugins() { return PLUGINS; } get mimeTypes() { return PLUGINS; }
  get clipboard() { return clipboard; } get permissions() { return permissions; } get storage() { return storage; } get mediaDevices() { return mediaDevices; } get userActivation() { return { hasBeenActive: true, isActive: true }; } get connection() { return undefined; } get locks() { return locks; }
  javaEnabled() { return false; } sendBeacon(url, data = undefined) { return host.beacon(url, data); } vibrate() { return false; } registerProtocolHandler() {} share() { return Promise.reject(fault("NotAllowedError", "Must be handling a user gesture to perform a share request.")); } canShare() { return false; } getGamepads() { return []; }
}
const LANGUAGES = {}, PLUGINS = Object.assign(Object.create({ item: () => null, namedItem: () => null, refresh() {}, [Symbol.iterator]: Array.prototype.values }), {}); defineProperty(PLUGINS, "length", { value: 0 });
platform(Navigator);
// The clipboard belongs to the page: nothing goes to that of the machine, and nothing comes from there. `57_editing.js` copies and pastes with it.
class ClipboardItem {
  #items = new Map(); #style;
  constructor(items, o = undefined) { if (!isObject(items) || Object.keys(items).length === 0) throw new TypeError("Failed to construct 'ClipboardItem': Empty dictionary argument"); for (const k of Object.keys(items)) this.#items.set(k.toLowerCase(), items[k]); this.#style = o?.presentationStyle ?? "unspecified"; }
  get types() { return Object.freeze([...this.#items.keys()]); } get presentationStyle() { return this.#style; }
  async getType(type) { type = String(type).toLowerCase(); if (!this.#items.has(type)) throw fault("NotFoundError", "Failed to execute 'getType' on 'ClipboardItem': The type was not found"); const v = await this.#items.get(type); return typeof v === "string" ? new window.Blob([v], { type }) : v; }
  static supports(type) { return /^(text\/(plain|html)|image\/(png|svg\+xml)|web .+)$/.test(String(type)); }
}
platform(ClipboardItem);
const clipboard = Object.assign(new EventTarget(), {
  async readText() { const v = host.clipboard.items.get("text/plain"); return v === undefined ? "" : v; }, async writeText(t) { host.clipboard.items = new Map([["text/plain", String(t)]]); },
  async read() { const { items } = host.clipboard; return items.size === 0 ? [] : [new ClipboardItem(Object.fromEntries([...items].map(([type, v]) => [type, typeof v === "string" ? new window.Blob([v], { type }) : v])))]; },
  async write(list) { const items = new Map(); for (const item of list) for (const type of item.types) { const v = await item.getType(type); items.set(type, type.startsWith("text/") ? await v.text() : v); } host.clipboard.items = items; },
});
const permissions = { query: ({ name }) => Promise.resolve(Object.assign(new EventTarget(), { name, state: name === "notifications" ? "denied" : "prompt", onchange: null })) };
const storage = { estimate: () => Promise.resolve({ quota: 5242880, usage: 0 }), persist: () => Promise.resolve(false), persisted: () => Promise.resolve(false) };
const mediaDevices = Object.assign(new EventTarget(), { enumerateDevices: () => Promise.resolve([]), getUserMedia: () => Promise.reject(fault("NotFoundError", "Requested device not found")), getDisplayMedia: () => Promise.reject(fault("NotAllowedError", "Permission denied")), getSupportedConstraints: () => ({}) });
const held = new Map(), locks = { async request(name, options, f = options) { const before = held.get(name) ?? Promise.resolve(), p = before.then(() => f({ name, mode: "exclusive" })); held.set(name, p.catch(() => {})); return p; }, query: () => Promise.resolve({ held: [], pending: [] }) };
own({ navigator: host.create(Navigator.prototype) }); own({ clientInformation: window.navigator });
class Notification extends EventTarget { static get permission() { return "denied"; } static requestPermission(f) { f?.("denied"); return Promise.resolve("denied"); } constructor(title, o = {}) { super(); this.title = String(title); this.body = o.body ?? ""; host.setTimer(() => host.fire(this, "error", {}), 0, false); } close() {} } host.handlers(Notification.prototype, ["onclick", "onclose", "onerror", "onshow"]); platform(Notification);

const later = (f) => host.setTimer(f, 0, false);

// Running scripts

const JAVASCRIPT = /^((text|application)\/(x-)?(java|ecma)script(1\.\d)?|text\/(jscript|livescript))$/;
/** The address of a script, or `null`. In an SVG it is in another place. */
const sourceOf = (s) => isHtml(s, "script") ? attr(s, "src") : attr(s, "href") ?? attr(s, "xlink:href"), hasSource = (s) => sourceOf(s) !== null;
const kindOf = (s) => { const t = attr(s, "type"); if (t === null) { const l = attr(s, "language"); return l === null || l === "" || /^(javascript|jscript|ecmascript)/i.test(l) ? "classic" : "data"; } const w = t.trim().toLowerCase(); return w === "" || JAVASCRIPT.test(w) ? "classic" : w === "module" ? "module" : w === "importmap" ? "importmap" : "data"; };
/** `document.login` is the form with that name, and so with pictures and frames. A name is looked for once a script could ask. */
const NAMED = field(), WITH_NAMES = ["form", "img", "iframe", "embed", "object"].map((n) => `${n}[name]`).join() + ",object[id]", nameOf = (e, k) => attr(e, "name") === k || attr(e, "id") === k && (host.name(e) === "object" || host.name(e) === "img" && !!attr(e, "name"));
const giveNames = (d) => {
  const n = host.changes(); if (host.nameCount() === 0 || NAMED.get(d) === n) return; NAMED.set(d, n);
  for (const e of host.query(d, WITH_NAMES, true)) for (const k of [attr(e, "name"), attr(e, "id")]) {
    if (!k || k in d || !nameOf(e, k)) continue;
    const find = () => host.query(d, WITH_NAMES, true).filter((x) => nameOf(x, k));
    defineProperty(d, k, { get() { const all = find(); return all.length > 1 ? host.freshList(find) : host.name(all[0] ?? d) === "iframe" ? all[0].contentWindow : all[0]; }, set() {}, enumerable: true, configurable: true });
  }
};
/** Runs the text of a script; its errors belong to the page. With no other script around it (`isAlone`), its promises come before anything else. */
const runScript = (s, text, url, isAlone = false) => { const before = host.currentScript, d = host.ownerOf(s), at = d === document ? undefined : host.worldIn(d); giveNames(d); host.currentScript = host.kind(host.rootOf(s)) === 9 ? s : null; try { const bad = host.load(text, url, at); if (typeof text !== "string" && bad !== undefined) host.reportIn(at, bad); } catch (e) { host.reportIn(at, e); } if (isAlone) host.runJobs(); host.currentScript = before; };
const source = (s) => childText(s), childText = (s) => host.childrenOf(s).filter((n) => { const k = host.kindOf(n); return k === 3 || k === 4; }).map(host.data).join("");
/** Fetches a script. `then(file, url)`, with `null` for the file if it failed. Only the engine gets to read it. */
const fetchScript = (s, then) => { const url = isHtml(s, "script") ? s.src : host.resolve(sourceOf(s)), known = sourceOf(s) === "" ? { error: "empty" } : host.localAnswer(url); if (known !== null) { later(() => then(known.error ? null : known.bytes, url)); return; } const cors = attr(s, "crossorigin"); host.loadFile(url, "Script", (error, head, file) => { if (error !== null) host.log("error", `Failed to load resource: ${error} ${url}`); if (head?.opaque) host.closedScripts.add(url); then(error !== null || !head.isGood ? null : file, head?.url || url); }, { mode: cors === null ? "no-cors" : "cors", credentials: cors === null || cors === "use-credentials" ? "include" : "same-origin", seal: true, charset: host.encodingName(attr(s, "charset") ?? "") ?? info.charset }); };
const finish = (s, text, url) => { if (text === null) { host.fire(s, "error", {}); return; } const d = host.ownerOf(s); if (!host.isLive(d)) return; const run = () => runScript(s, text, url, true); if (d === document && ahead === undefined) host.withoutWriting(d, run); else run(); host.fire(s, "load", {}); };
/** A script from elsewhere that nothing waits for may not write into its page, and neither may a module. */
let closed; host.withoutWriting = (d, run) => { const before = closed; closed = d; try { return run(); } finally { closed = before; } };
let loadBlockers = 0, isParsed = false, isLoaded = false;
const pendingLoad = host.holdLoad = (n) => { loadBlockers += n; if (loadBlockers === 0 && isParsed && !isLoaded) later(finishLoad); };
const inOrder = []; // scripts a page added with `async = false` wait for each other
const drainOrder = () => { while (inOrder.length && inOrder[0].ready) { const { s, text, url } = inOrder.shift(); finish(s, text, url); pendingLoad(-1); } };
const startScript = (s) => {
  if (host.started.has(s) || !host.isConnected(s) || host.kind(host.rootOf(s)) === 11 && !host.HOST.has(host.rootOf(s))) return;
  const d = host.ownerOf(s); if (!host.mayRun(d)) return;
  const kind = kindOf(s); if (!hasSource(s) && childText(s) === "") return; host.started.set(s, true);
  if (kind === "data" || (kind === "classic" && has(s, "nomodule"))) return;
  if (kind === "module" || kind === "importmap") { if (kind === "importmap") host.importMap(childText(s), d); else runModule(s); return; }
  if (!hasSource(s)) { runScript(s, childText(s), info.url); return; }
  pendingLoad(1);
  if (host.forcedAsync.get(s) === false && !has(s, "async")) { const item = { s, ready: false }; inOrder.push(item); fetchScript(s, (text, url) => { Object.assign(item, { ready: true, text, url }); drainOrder(); }); }
  else fetchScript(s, (text, url) => { finish(s, text, url); pendingLoad(-1); });
};
host.scripts = { kindOf, hasSource, childText, fetchScript, finish, runScript, runModule: (...a) => runModule(...a) };
/** A module script, with `done` for the one after it. The page is loaded when it has run. */
const runModule = (s, done) => { const tell = (error) => host.reportIn(host.ownerOf(s) === document ? undefined : host.worldIn(host.ownerOf(s)), error.reason); pendingLoad(1); host.runModuleScript(s, hasSource(s) ? null : childText(s), (error) => { if (!host.isLive(host.ownerOf(s))) { done?.(); pendingLoad(-1); return; } if (error !== undefined) { if (error.isLoad) { host.log("error", String(error.reason)); host.fire(s, "error", {}); } else tell(error); } else if (hasSource(s)) host.fire(s, "load", {}); done?.(); pendingLoad(-1); }, tell); };
/** Style sheets of the page that are on their way. A script waits for those before it. */
const coming = new Set(); let onStyled, isStarted = false;
const isUnstyled = () => { for (const e of coming) if (host.isConnected(e)) return true; return false; };
const styled = (e) => { coming.delete(e); if (onStyled !== undefined && !isUnstyled()) { const f = onStyled; onStyled = undefined; later(f); } host.settleFonts(); };
/** Whether the page is read to its end and no style sheet is on its way. */
host.isStyled = () => isParsed && !isUnstyled();
const loadStyle = (e) => { if (!/(^|\s)stylesheet(\s|$)/i.test(attr(e, "rel") ?? "") || !has(e, "href") || attr(e, "href") === "") { if (/(^|\s)(preload|modulepreload|prefetch)(\s|$)/i.test(attr(e, "rel") ?? "") && has(e, "href")) later(() => host.fire(e, "load", {})); return; } const url = e.href, cors = attr(e, "crossorigin"), done = (text, isClosed) => host.loadImports(host.setSheet(e, text ?? "", url, isClosed), () => { host.fire(e, text === null ? "error" : "load", {}); styled(e); pendingLoad(-1); }, [url]); pendingLoad(1); if (!has(e, "disabled") && !/(^|\s)alternate(\s|$)/i.test(attr(e, "rel")) && host.mediaMatches(attr(e, "media") ?? "") && !isStarted) coming.add(e); host.fetchSheet(url, { mode: cors === null ? "no-cors" : "cors", credentials: cors === null || cors === "use-credentials" ? "include" : "same-origin", charset: host.encodingName(attr(e, "charset") ?? "") ?? info.charset }, done); };
/** Goes on with the text of a style sheet or `null`, and whether only the browser may read it. */
host.fetchSheet = (url, { mode = "no-cors", credentials = "include", charset = info.charset }, then) => {
  const known = host.localAnswer(url); if (known !== null) { later(() => then(known.error ? null : host.decode(known.bytes), false)); return; }
  host.loadFile(url, "Stylesheet", (error, head, bytes) => then(error !== null || !head.isGood ? null : head.opaque ? bytes : host.decode(bytes), !!head?.opaque), { mode, credentials, charset });
};
/**
 * A picture is only fetched if somebody would notice: who listens for `load` or `error`, asks for its
 * size, or paints with it. The others say they are there, and as wide as the page says they will be.
 * For who asks for its size after the page has loaded, the script stands still until it is there, see
 * `host.waitForImage`.
 */
const isNoticed = (e) => host.hears(e, "load") || host.hears(e, "error") || has(e, "onload") || has(e, "onerror") || host.mayDraw() && (host.draws || !host.isConnected(e));
const FETCHED = field(), POLICIES = /^(no-referrer(-when-downgrade)?|same-origin|(strict-)?origin(-when-cross-origin)?|unsafe-url)$/;
/** How a picture is asked for. It is loaded once more if that changes. */
const wayOf = (e) => { const cors = attr(e, "crossorigin"), policy = (attr(e, "referrerpolicy") ?? "").toLowerCase(); return `${cors === null ? "" : cors.toLowerCase() === "use-credentials" ? "all" : "some"} ${POLICIES.test(policy) ? policy : ""}`; };
for (const name of ["crossorigin", "referrerpolicy"]) host.attrHooks.set(name, (e) => { if (isHtml(e, "img") && FETCHED.has(e) && host.images.has(e) && FETCHED.get(e) !== wayOf(e)) host.changeImage(e, true); });
/** Whether a picture that nobody has fetched could still be on its way: scripts that look once, much later, take that for a broken one. */
const isFresh = (now) => now.since !== undefined && host.now() - now.since < 300;
const loadImage = (e, isAsked = false) => {
  const from = host.pickSource(e), url = from?.url ?? "", density = from === null || from.density === Infinity ? 1 : from.density || 1, known = from === null ? null : host.localAnswer(url), old = host.images.get(e), token = {}, d = host.ownerOf(e), times = OPENED.get(d), isOver = () => host.images.get(e)?.token !== token || OPENED.get(d) !== times;
  // After the page has loaded, the event only comes for who has been told (`isTold`) that the picture is not there yet.
  const isLate = isAsked && isLoaded && !!old?.isGuess && old.url === url;
  const end = (now, name) => { const { waits, isTold } = host.images.get(e) ?? {}; host.images.set(e, { done: true, url, density, ...now }); waits?.forEach((f) => f(name === "load")); if (!isLate || isTold) { if (isStill) later(() => host.fire(e, name, {})); else host.fire(e, name, {}); } };
  const done = ({ width, height, ...own }) => { width /= density; height /= density; host.setImage(e, width, height); end({ width, height, ...own }, "load"); }, broken = () => { host.setImage(e, -1, -1); end({ width: 0, height: 0 }, "error"); };
  const guess = (size) => ({ width: size?.[0] ?? (parseInt(attr(e, "width")) || (from?.width || 1)) * density, height: size?.[1] ?? (parseInt(attr(e, "height")) || 1) * density });
  if (from === null && !has(e, "src")) { old?.waits?.forEach((f) => f(false)); host.images.drop(e); if (attr(e, "alt")) host.setImage(e, -1, -1); return; }
  FETCHED.set(e, wayOf(e));
  host.images.set(e, { done: false, token, url, waits: old?.done ? undefined : old?.waits });
  if (from === null) { later(() => { if (!isOver()) broken(); }); return; }
  if (known !== null || !/^(https?|file):/.test(url)) { later(() => { if (isOver()) return; const size = known?.bytes ? host.pictureSize(known.bytes) ?? null : null; if (known !== null && size === null) broken(); else done({ ...guess(size), bytes: known?.bytes }); }); return; }
  const get = () => {
    // After the page has loaded, the old size counts until the true one is known.
    if (isLate) host.images.set(e, { ...old, isGuess: false, isOnWay: true, isNear: !isFresh(old) && attr(e, "loading") !== "lazy", token });
    const cors = attr(e, "crossorigin"); let head;
    pendingLoad(1);
    const sent = host.send({ url, method: "GET", headers: [["Accept", "image/avif,image/webp,image/png,image/jpeg,image/gif,image/svg+xml;q=0.9,*/*;q=0.5"]], mode: cors === null ? "no-cors" : "cors", credentials: cors === null || cors === "use-credentials" ? "include" : "same-origin", redirect: "follow", kind: "Image" }, (what, about, bytes) => {
      if (what === "head") { head = about; return; }
      if (what !== "end" && what !== "fail") return;
      if (!isOver()) {
        const size = what === "end" && bytes !== undefined ? host.pictureSize(bytes) ?? null : null;
        // Only who paints needs more of it than the size.
        if (size === null) broken(); else done({ width: size[0], height: size[1], bytes: host.mayDraw() ? bytes : undefined, tainted: !!head.opaque });
      }
      pendingLoad(-1);
    });
    if (isLate) host.images.get(e).request = sent.id;
  };
  if (isAsked || isNoticed(e)) { get(); return; }
  later(() => { if (isOver()) return; const now = host.images.get(e); if (isNoticed(e) || now.waits || now.isWanted) get(); else { done({ ...guess(null), isGuess: true, since: isLoaded ? host.now() : undefined }); if (!(has(e, "width") && has(e, "height"))) unsized.push(host.refOf(e)); } });
};
/** Somebody wants to know about a picture that has not been fetched. */
host.askImage = (e, isWaiting = false) => { const now = host.isNode(e) ? host.images.get(e) : undefined; if (now === undefined) return; if (changing.has(e) || !now.done) now.isWanted = true; else if (now.isGuess && (isWaiting || isHtml(e, "img"))) loadImage(e, true); };
/** Whether a script stands still for a picture, and how long that may still happen in this page, in milliseconds. */
let isStill = false, patience = 3000;
/**
 * In a browser a picture of a page that has loaded is there. So the script that asks for its size waits for it, once
 * for each picture and no longer than it takes all others that are missing, which come at the same time.
 */
host.waitForImage = (e, isBox = false) => {
  if (!isLoaded || isStill || !isHtml(e, "img") || changing.has(e)) return;
  let now = host.images.get(e); if (now === undefined || !now.done || (now.isGuess ? isFresh(now) || attr(e, "loading") === "lazy" : !now.isOnWay || !now.isNear)) return;
  // A box whose size the page says does not need the picture.
  if (isBox && !host.dependsOnPicture(e)) return;
  isStill = true;
  try {
    if (now.isGuess) { host.sizeImages(); if (host.images.get(e).isGuess) loadImage(e, true); now = host.images.get(e); }
    if (!now.isOnWay || now.request === undefined) return;
    const from = host.now(), timer = host.endWait(now.request, Math.max(patience, 0)); let isHere = false; (now.waits ??= []).push(() => { if (!isHere) host.unpark(true); });
    const said = host.park(now.request); if (said !== false) host.waited++; isHere = true; host.clearTimer(timer); patience -= host.now() - from;
    // Too slow: it is on its way for everybody.
    if (said === null) { const late = host.images.get(e); if (late?.isOnWay) late.isNear = false; }
  } finally { isStill = false; }
};
/** Pictures whose size was made up. Boxes depend on it, so they are fetched once somebody asks for a box in a page that has loaded. */
let unsized = [];
host.sizeImages = () => {
  if (unsized.length === 0 || !isLoaded) return; const all = unsized; unsized = [];
  for (const ref of all) { const e = ref.deref(); if (e !== undefined && host.isConnected(e) && attr(e, "loading") !== "lazy" && host.dependsOnPicture(e)) host.askImage(e); }
};
/**
 * Fetches what is still made up and calls `then`, for a script from outside that is about to ask. What takes longer than
 * 3 s is on its way for everybody from then on, and not waited for again. Answers whether there is anything to wait for.
 */
host.awaitImages = (then) => {
  if (!isLoaded) return false;
  let left = 0, timer; const finish = () => { if (timer === undefined) return; host.clearTimer(timer); timer = undefined; then(); }, giveUp = () => { for (const e of host.byTag(document, "img")) { const now = host.images.get(e); if (now?.isOnWay) now.isNear = false; } finish(); };
  for (const e of [...host.byTag(document, "img")]) { if (attr(e, "loading") !== "lazy") host.askImage(e); const now = host.images.get(e); if (now?.isOnWay && now.isNear) { left++; (now.waits ??= []).push(() => { if (--left === 0) finish(); }); } }
  if (left > 0) timer = host.setTimer(giveUp, 3000, false);
  return left > 0;
};
host.hearImage = (e) => { if (!isLoaded) { host.askImage(e); return; } const now = host.isNode(e) ? host.images.get(e) : undefined; if (now?.isGuess && isFresh(now) && isHtml(e, "img")) { loadImage(e, true); host.images.get(e).isTold = true; } };
const changing = new Set();
/** The page is not done with an `<img>` while its script still runs. `isAnew` loads the same picture once more. */
host.changeImage = (e, isAnew) => {
  if (changing.has(e)) return;
  if (!isAnew && (host.pickSource(e)?.url ?? "") === (host.images.get(e)?.url ?? "")) return;
  const old = host.images.get(e); if (isAnew || old === undefined) { old?.waits?.forEach((f) => f(false)); host.images.set(e, { ...old, done: false, isGuess: false, isWanted: false, token: undefined, waits: undefined }); }
  const d = host.ownerOf(e), times = OPENED.get(d);
  changing.add(e); host.defer(() => { changing.delete(e); if (OPENED.get(d) === times) loadImage(e, !!host.images.get(e)?.isWanted); });
};
host.changeSource = (e) => {
  if (isHtml(e, "img")) { host.changeImage(e, true); return; }
  const box = host.parent(e); if (box !== null && isHtml(box, "picture")) for (const i of host.childrenOf(box)) if (isHtml(i, "img")) host.changeImage(i, true);
};
host.onSource = (e, name, value) => { if (name === "iframe") { if (host.isConnected(e)) host.loadFrame(e); } else if (name === "script" && host.isConnected(e)) startScript(e); };
host.attrHooks.set("href", (e, value) => { if (value !== null && isHtml(e, "link") && host.isConnected(e)) loadStyle(e); }); host.attrHooks.set("srcdoc", (e) => { if (isHtml(e, "iframe") && host.isConnected(e)) host.loadFrame(e); });
host.startImages = (d) => { for (const e of host.byTag(d, "img")) if (!host.images.has(e)) loadImage(e); };
/** A `style` element is there at once, but what it imports has to come first. */
const startStyle = (e) => {
  if (!/@import\b/i.test(childText(e))) { later(() => host.fire(e, "load", {})); return; }
  const sheet = host.sheetOf(e); if (sheet === null) return;
  pendingLoad(1); if (!isStarted && host.mediaMatches(attr(e, "media") ?? "")) coming.add(e);
  host.loadImports(sheet, () => { host.fire(e, "load", {}); styled(e); pendingLoad(-1); });
};
host.onInsert = (e) => { const d = host.ownerOf(e); if (host.name(e) === "meta") { refreshLate(e); return; } if (d !== document) { if (host.infoOf(d).frame === undefined) return; switch (host.name(e)) { case "img": if (!host.images.has(e)) loadImage(e); break; case "script": startScript(e); break; case "iframe": host.loadFrame(e); break; } return; } switch (host.name(e)) { case "script": startScript(e); break; case "link": if (!early.delete(e)) loadStyle(e); break; case "iframe": host.loadFrame(e); break; case "img": if ((has(e, "src") || has(e, "srcset") || attr(e, "alt")) && !host.images.has(e)) loadImage(e); break; case "style": startStyle(e); break; } };
host.write = (doc, text) => {
  if (closed === doc && !WRITING.has(doc)) { host.log("warning", "Failed to execute 'write' on 'Document': It isn't possible to write into a document from an asynchronously-loaded external script unless it is explicitly opened."); return; }
  if (doc !== document) { writeFrame(doc, text); return; }
  if (ahead === undefined) {
    if (info.ready === "complete") host.openDocument(doc);
    if (WRITING.has(doc)) { host.writeLater(text, false); takeMore(); return; }
  }
  // While the page is read, there is one place to write to, also for a script that has been written itself. That one runs before the rest is read.
  const s = ahead !== undefined && host.isConnected(runner) ? runner : host.currentScript;
  for (const part of text.split(/(?<=<\/script\s*>)/i)) writeAt(s, part);
};
const writeAt = (s, text) => {
  const isHere = s !== undefined && s !== null && host.isConnected(s), parent = isHere ? host.parent(s) : document.body ?? document.documentElement;
  if (isHere && s === runner) {
    if (ahead.scripts > 0 && lost !== undefined) { host.writeLater(text, true); return; }
    if (lost !== undefined || !host.isWhole(s, parent, text)) { const parts = host.writeOn(s, text); host.meetRoots(); if (parts !== null) { if (lost === undefined) lost = takeTape(); each(parts, putWritten); return; } }
  }
  const f = host.fragmentOf(text, isHtml(parent, "head") ? document.createElement("body") : parent, !!host.infoOf(host.ownerOf(parent)).roots || host.ownerOf(parent) === document), isScript = /<script/i.test(text);
  if (isScript) for (const x of host.query(f, "script", true)) host.started.drop(x); if (ahead !== undefined && (isScript || ahead.scripts > 0)) keepBack(f, parent);
  const last = isHere ? WRITTEN.get(s) : undefined; let before = !isHere ? null : last !== undefined && host.parent(last) === parent ? host.next(last) : host.next(s);
  for (const n of host.childrenOf(f)) { if (joins(parent, n, before)) continue; if (isHere) WRITTEN.set(s, n); host.put(parent, n, before); }
};
/** A text goes on in the one before it. */
const joins = (parent, node, before) => {
  if (host.kind(node) !== 3) return false;
  const old = before === null ? host.last(parent) : host.prev(before); if (old === null || host.kind(old) !== 3) return false;
  host.setText(old, host.data(old) + host.data(node)); host.standsFor(old, node); return true;
};
/** All that was written into a frame is read each time, but no script runs twice. */
const writeFrame = (doc, text) => {
  if (!WRITING.has(doc)) {
    const s = host.currentScript; if (host.infoOf(doc).ready === "loading" && s && host.ownerOf(s) === doc) { writeAt(s, text); return; }
    host.openDocument(doc);
  }
  const all = WRITING.get(doc) + text; WRITING.set(doc, all); for (const c of host.childrenOf(doc)) host.remove(c);
  const d = host.newDocument(all, "text/html", false, !!host.infoOf(doc).roots); host.setQuirky(doc, host.isQuirky(d)); for (const c of host.childrenOf(d)) { host.detach(c); host.insert(doc, c, null); host.OWN?.(c, doc); }
  const scripts = host.byTag(doc, "script"), first = HAVE_RUN.get(doc) ?? 0; HAVE_RUN.set(doc, scripts.length);
  for (const s of scripts) host.started.set(s, true);
  if (host.infoOf(doc).frame !== undefined) host.runInFrame(doc, scripts.slice(first));
};
const WRITTEN = field(), WRITING = field(), OPENED = field(), HAVE_RUN = field();
/** `document.open()` empties the page, unless the page is still being read. What is written then is read like a page that comes in slowly. */
host.openDocument = (doc) => {
  const isPage = doc === document; if (isPage && (ahead !== undefined || info.ready !== "complete" && !WRITING.has(doc) && host.currentScript)) return;
  for (const n of [doc, ...host.query(doc, "*", true)]) host.hush(n); const { window: w, frame } = host.infoOf(doc); if (w) host.hush(w); if (frame !== undefined) frame.visit = undefined; // nor does it go elsewhere now
  for (const c of host.childrenOf(doc)) host.remove(c); WRITING.set(doc, ""); HAVE_RUN.drop(doc); OPENED.set(doc, (OPENED.get(doc) ?? 0) + 1); if (!isPage) return;
  read = tape.length; unread.clear(); queue.length = deferred.length = untilRead.length = 0; lost = undefined;
  info.ready = "loading"; isLoaded = isParsed = false; isOpen = isIdle = isStarted = true; host.openReader();
};
/** `document.close()`: what was written is the whole page now, and it says so once more. */
host.closeDocument = (doc) => {
  if (!WRITING.has(doc)) return; WRITING.drop(doc); if (doc !== document) { host.frameClosed(doc); return; }
  const end = () => { isOpen = false; if (isIdle) { isIdle = false; step(); } if (isParsed) finishLoad(); }, times = OPENED.get(doc);
  if (ahead === undefined) end(); else later(() => { if (OPENED.get(doc) === times) end(); });
};
const ready = (state) => { info.ready = state; host.fire(document, "readystatechange", {}); };
/** The seconds and the address in `5; url=next.html`, the way the standard reads it. The address may be left out, and may have quotes. */
const readRefresh = (text) => {
  const m = /^[\t\n\f\r ]*(?:(\d+)[\d.]*|\.[\d.]*)(?:$|(?=[\t\n\f\r ;,])[\t\n\f\r ]*[;,]?[\t\n\f\r ]*([^]*))$/.exec(text ?? ""); if (m === null) return null;
  const to = (m[2] ?? "").replace(/^url[\t\n\f\r ]*=[\t\n\f\r ]*/i, ""), quote = /^["']/.exec(to)?.[0];
  return { seconds: Number(m[1] ?? 0), to: (quote ? to.slice(1).split(quote)[0] : to).trim() };
};
const SENT = field();
/** Leaves the page of `d` when the time in its header or in its first `<meta http-equiv="refresh">` is up. Only the first one counts, and a sandbox without scripts has none. */
const refresh = host.refresh = (d, header = "") => {
  if (SENT.has(d) || host.cageAt(d) & NOT.scripts) return;
  let found = readRefresh(header); if (found === null) for (const e of host.query(d, "meta[http-equiv]", true)) if (/^refresh$/i.test(attr(e, "http-equiv")) && (found = readRefresh(attr(e, "content"))) !== null) break;
  if (found === null) return; const { frame, url } = host.infoOf(d), to = found.to === "" ? url : host.resolve(found.to, d); if (to === null || /^javascript:/i.test(to)) return; SENT.set(d, true);
  host.setTimer(() => { if (!host.isLive(d)) return; if (frame === undefined) navigate(to, { replace: true }); else host.goTo(frame, to, d); }, Math.min(found.seconds * 1000, 2 ** 31 - 1), false);
};
for (const name of ["http-equiv", "content"]) host.attrHooks.set(name, (e) => { if (isHtml(e, "meta") && host.isConnected(e)) refreshLate(e); });
/** A `<meta>` that came or changed after the page was loaded. */
const refreshLate = (e) => { const d = host.ownerOf(e); if (host.infoOf(d).ready === "complete" && (d === document ? isLoaded : host.infoOf(d).frame !== undefined)) refresh(d); };
const finishLoad = () => { if (isLoaded || loadBlockers > 0) return; isLoaded = true; ready("complete"); ask("loaded", {}); host.fire(window, "load", {}); host.fire(window, "pageshow", { persisted: false }, window.PageTransitionEvent); ask("afterLoad", {}); refresh(document, info.refresh); };
/*
 * The page came in one piece, but a script must see it as read up to its own end. So what comes after
 * the first script that holds up the reading is taken out and kept on a tape, and comes back in the
 * order of the page, up to the next script each time.
 */
const tape = [], unread = new Set(), untilRead = [], queue = [], texts = new Map(); let read = 0;
/** What stands for a script in the page itself: the script, or the element in whose shadow it is. */
const placeOf = (s) => { for (let r = host.rootOf(s), h; (h = host.HOST.get(r)) !== undefined; r = host.rootOf(h)) if (!host.isDeclared(h)) s = h; return s; };
/** What a node is in. A shadow tree that came with the page is read like a child of its element. */
const around = (n) => { const p = host.parent(n); if (p !== null) return p; const h = host.HOST.get(n); return h !== undefined && host.isDeclared(h) ? h : null; };
/** Nodes are numbered as they are read. One that stands for another has its turn. */
const TURN = field(), turn = (c) => TURN.get(c) ?? host.number(c), inTurn = (scripts) => scripts.sort((a, b) => turn(a) - turn(b));
/** The children, and between them the shadow tree that came with the page, where it was read. */
const kidsOf = (n) => { const kids = host.childrenOf(n); if (host.kind(n) !== 1 || !host.isDeclared(n)) return kids; const root = host.SHADOW.get(n), i = kids.findIndex((c) => turn(c) > turn(root)); kids.splice(i < 0 ? kids.length : i, 0, root); return kids; };
const takeOut = (c) => { if (host.isRoot(c)) host.takeRoot(c); else host.detach(c); unread.add(c); };
/**
 * What a table cannot hold stands before it, but was read after it, and before some of what is in it.
 * Adds all below `parent` to `all`, each by itself, so that they can go by their numbers.
 */
const gather = (all, parent, kids, least, next) => {
  const items = [], older = []; // `older`: what follows and was read before
  for (const c of kids.toReversed()) {
    const number = Math.max(turn(c), least), below = [];
    while (older.length > 0 && older[older.length - 1][1] > number) older.pop();
    if (host.name(c) !== "script") gather(below, c, kidsOf(c), number, null);
    items.push([{ parent, c, number, before: older.length > 0 ? older[older.length - 1][0] : next }, ...below]); if (!host.isRoot(c)) older.push([c, number]);
  }
  for (const list of items.reverse()) for (const item of list) all.push(item);
};
const takeAll = (all) => all.sort((a, b) => a.number - b.number).map(({ parent, c, before }) => { takeOut(c); return [parent, c, before]; });
/** Takes out what comes after the first of `scripts` below `top`, in order: [the node it belongs in, itself]. `isPast` takes all. */
const cut = (top, scripts, isPast, into = top, before = null) => {
  const ends = new Set(scripts.map(placeOf)), ways = new Set(), out = [];
  for (const e of ends) for (let n = around(e); n !== null && !ways.has(n); n = around(n)) ways.add(n);
  const visit = (parent, c, before) => {
    if (isPast) { takeOut(c); out.push([parent === top ? into : parent, c, before]); } else if (ends.has(c)) { isPast = true; return; }
    if (ways.has(c) && !ends.has(c)) walk(c);
  };
  const walk = (parent) => {
    const kids = kidsOf(parent), next = parent === top ? before : null; let done = 0;
    const visitTo = (end) => { while (done < end) visit(parent, kids[done++], next); };
    for (let i = 1; i < kids.length; i++) {
      if (host.name(kids[i]) !== "table") continue;
      const number = turn(kids[i]); let first = i; while (first > done && turn(kids[first - 1]) > number) first--;
      if (first === i) continue;
      visitTo(first); done = i + 1;
      const all = []; gather(all, parent === top ? into : parent, kids.slice(first, done), 0, next);
      all.sort((a, b) => a.number - b.number); const end = isPast ? -1 : all.findIndex((item) => ends.has(item.c));
      if (isPast || end >= 0) { isPast = true; out.push(...takeAll(all.slice(end + 1))); }
    }
    visitTo(kids.length);
  };
  if (isPast || ends.size > 0) walk(top);
  return out;
};
/** Observers hear of each node by itself, as when a page comes in slowly. */
const bring = (parent, node, before = null, put = host.place) => { if (host.isRoot(node)) { bringRoot(parent, node, put); return; } host.dropRoots(node); if (before !== null && host.parent(before) !== parent) before = null; if (joins(parent, node, before)) return; const kids = host.isWatched() && host.kind(node) === 1 && (host.name(node) !== "script" || put === host.place && host.started.has(node)) ? host.childrenOf(node) : []; for (const c of kids) host.detach(c); put(parent, node, before); for (const c of kids) bring(node, c, null, put); };
const bringRoot = (e, root, put) => {
  const kids = host.childrenOf(root); for (const c of kids) host.detach(c);
  const template = host.putRoot(e, root); if (template !== null) { for (const c of kids) host.insert(root, c, null); bring(e, template, null, put); } else for (const c of kids) bring(root, c, null, put);
};
/** Reads on until `node` is there, or to the end. */
const readTo = (node) => {
  if (node !== undefined && !unread.has(node)) return;
  while (read < tape.length) { const [parent, c, before] = tape[read]; tape[read++] = undefined; unread.delete(c); bring(parent, c, before); if (c === node) break; }
  for (const item of untilRead.splice(0)) if (unread.has(item[0])) untilRead.push(item); else later(item[1]);
  host.runJobs();
};
const whenRead = (s, f) => { const e = placeOf(s); if (unread.has(e)) untilRead.push([e, f]); else f(); };
/** A script that holds up the reading, until it is here and has run. */
const holds = (s) => kindOf(s) === "classic" && (!has(s, "nomodule") || host.noModules) && (hasSource(s) ? !has(s, "async") && !has(s, "defer") : childText(s) !== "");
const askFor = (s) => { host.started.set(s, true); if (hasSource(s)) { const w = Promise.withResolvers(); texts.set(s, w.promise); fetchScript(s, (text, url) => w.resolve([text, url])); } };
/** How much of the tape and of the queue the script that runs has written itself. `undefined`: none may. */
let ahead;
const whileReading = (s, f) => { ahead = info.ready === "loading" ? { nodes: 0, scripts: 0 } : undefined; runner = s; try { f(); } finally { const { scripts = 0 } = ahead ?? {}; ahead = runner = undefined; if (lost !== undefined && scripts === 0) readAgain(); } };
/*
 * A script may write `<div>` and leave it open, or close what it did not open. Then what follows is
 * not where it was thought to be, and it is read once more (`src/html/reader.blood`). `runner` is the
 * script that runs, and `lost` the scripts and links of what followed, in order. They have been asked
 * for already and so take the places of those that are read now. `inLine`: those that were in turn. If it
 * has written a script from elsewhere, all this waits until that has run.
 */
let runner, lost, inLine;
const each = (parts, f) => { for (let i = 0; i < parts.length; i += 3) f(parts[i], parts[i + 1], parts[i + 2]); };
const takeTape = () => { const out = []; inLine = new Set(queue.splice(ahead.scripts)); for (const [, c] of tape.splice(read + ahead.nodes)) { unread.delete(c); if (host.kind(c) !== 1 && !host.isRoot(c)) continue; const n = host.name(c); if (n === "script" || n === "link") out.push(c); out.push(...host.query(c, "script, link", true, true)); } return out; };
const grow = (text, part) => { host.setText(text, host.data(text) + part.textContent); };
const putWritten = (parent, part, before) => {
  if (host.kind(parent) === 3) { grow(parent, part); return; }
  if (host.isRoot(part)) { keepBack(part, part); bringRoot(parent, part, host.put); return; }
  keepBack(part, parent); for (const n of host.childrenOf(part)) bring(parent, n, before, host.put);
};
/** What a script or link was read as. Its text may lie on the tape by itself, and so be gone the next time. */
const READ_AS = new WeakMap();
const likeness = (e) => READ_AS.get(e) ?? [host.space(e), host.name(e), attr(e, "src") ?? attr(e, "href"), attr(e, "type"), attr(e, "rel"), childText(e)].join("\n");
const readAgain = () => {
  const old = lost, waiting = inLine; lost = undefined;
  // An end tag may have moved some that are here already. These have lower numbers.
  const parts = [], all = [], first = host.number(document.createComment(""));
  const read = host.readOn(); host.meetRoots();
  each(read, (parent, part, before) => {
    if (host.kind(parent) === 3) { grow(parent, part); return; }
    parts.push([parent, part, before]);
    for (const e of host.query(part, "script, link", true, true)) {
      if (host.number(e) < first) continue;
      const like = likeness(e), i = old.findIndex((o) => likeness(o) === like); if (i < 0) { all.push(e); continue; }
      const o = old[i], p = host.parent(e), next = host.next(e); host.detach(e); for (const c of host.childrenOf(o)) host.detach(c); for (const c of host.childrenOf(e)) { host.detach(c); host.place(o, c, null); }
      host.place(p, o, next); host.standsFor(o, e); TURN.set(o, turn(e)); READ_AS.set(o, like); all.push(o); old.splice(i, 1);
    }
  });
  hold(parts, new Set(all.filter((e) => waiting.has(e)))); forget(old);
  // Some were read as something else before, and are new: all that wait for the end go in their turn.
  const last = inTurn(all.filter((e) => deferred.includes(e))); deferred.splice(0, deferred.length, ...deferred.filter((e) => !last.includes(e)), ...last);
};
/** What a script has written may have put them into a comment. */
const forget = (list) => { for (const e of list) { early.delete(e); styled(e); const i = deferred.indexOf(e); if (i >= 0) deferred.splice(i, 1); } };
/** An end tag may have put what is here already into something new. Then what belongs in it is part of that. */
const nested = (parts) => {
  const roots = new Set(parts.map(([, part]) => part));
  return parts.filter(([parent, part, before]) => {
    if (!roots.has(host.deepRootOf(parent))) return true;
    if (host.isRoot(part)) { host.putRoot(parent, part); return false; }
    for (const c of host.childrenOf(part)) { host.detach(c); host.place(parent, c, before); } return false;
  });
};
const newestIn = (n) => { for (let kids; host.name(n) !== "script" && (kids = host.childrenOf(n)).length > 0; n = kids[kids.length - 1]); return n; };
/** Puts `parts` on the tape: of each, the node it belongs in, itself, and what it goes before. `waiting`: scripts in them that are in turn already. */
const hold = (parts, waiting) => {
  if (parts.some(([parent]) => !host.isConnected(parent))) parts = nested(parts);
  let last = 0, isMixed = parts.length > 1 && parts.some(([, part]) => host.isRoot(part)); const all = parts.flatMap(([, part]) => host.query(part, "script", true, true)); for (const s of sort(all)) waiting.add(s);
  const scripts = all.filter((s) => waiting.has(s));
  for (const [, part] of parts) {
    isStarted = false; for (const e of host.query(part, "link", true, true)) if (!early.has(e)) { loadStyle(e); early.add(e); } isStarted = true;
    const kids = host.childrenOf(part); if (kids.length > 0 && turn(kids[0]) < last) isMixed = true; last = turn(newestIn(part));
  }
  if (isMixed) { const nodes = []; for (const [parent, part, before] of parts) if (host.isRoot(part) && host.HOST.get(part) === undefined && parent !== part && host.kind(parent) === 1) { nodes.push({ parent, c: part, number: turn(part), before: null }); gather(nodes, part, host.childrenOf(part), 0, null); } else gather(nodes, parent, host.childrenOf(part), 0, before); tape.push(...takeAll(nodes)); }
  else for (const [parent, part, before] of parts) {
    const isRoot = host.isRoot(part); if (isRoot) { tape.push([parent, part, null]); unread.add(part); }
    tape.push(...cut(part, scripts.filter((s) => host.deepRootOf(s) === part), true, isRoot ? part : parent, isRoot ? null : before));
  }
  queue.push(...scripts);
};
/** After a script from elsewhere, what is written waits like the rest of the page. */
const keepBack = (f, parent) => {
  const added = host.query(f, "script", true, true); putOff(added.filter(waitsForEnd));
  const all = added.filter((s) => holds(s) && !host.started.has(s)), isPast = ahead.scripts > 0, from = isPast ? 0 : all.findIndex((s) => hasSource(s)); if (from < 0) return;
  const scripts = all.slice(from); scripts.forEach(askFor); const rest = cut(f, scripts, isPast, parent);
  tape.splice(read + ahead.nodes, 0, ...rest); ahead.nodes += rest.length; queue.splice(ahead.scripts, 0, ...scripts); ahead.scripts += scripts.length;
};
const waitsForEnd = (s) => { const kind = kindOf(s); return !host.started.has(s) && (hasSource(s) ? !has(s, "async") && (kind === "module" || kind === "classic" && has(s, "defer")) : (kind === "importmap" || kind === "module" && !has(s, "async")) && childText(s) !== ""); };
/** Written scripts that wait for the end of the page go before those that follow what is written. */
const putOff = (scripts) => {
  if (scripts.length === 0) return; const n = deferred.length; sort(scripts); const added = deferred.splice(n), rest = new Set(tape.slice(read + ahead.nodes).map(([, c]) => c));
  const i = deferred.findIndex((s) => { for (let e = placeOf(s); e !== null; e = around(e)) if (rest.has(e)) return true; return false; });
  deferred.splice(i < 0 ? n : i, 0, ...added);
};
/** Style sheets are asked for before the page is read up to them. */
const early = new Set();

/** Runs the page: its scripts in their order, then the events that say it is there. */
const start = (isAll) => {
  host.setTarget(info.url); isOpen = !isAll;
  host.meetRoots(); for (const e of host.query(document, "link", true, true)) { loadStyle(e); early.add(e); } isStarted = true;
  for (const e of host.special(document.documentElement ?? document)) if (host.name(e).includes("-")) host.upgrade(e);
  const blocking = sort(host.query(document, "script", true, true));
  tape.push(...cut(document, blocking, false)); for (const e of early) if (host.isConnected(e)) early.delete(e);
  for (const e of host.query(document, "iframe, img", true, true)) host.onInsert(e);
  queue.push(...blocking); step();
};
/** Starts those of the scripts that do not hold up the reading, and answers with the others, all in the order of the page. */
const sort = (scripts) => {
  const blocking = [];
  for (const s of inTurn(scripts)) {
    if (host.started.has(s)) continue;
    if (host.isMute) { host.started.set(s, true); continue; }
    const kind = kindOf(s); if (kind === "importmap") { host.started.set(s, true); host.importMap(childText(s)); continue; }
    if (kind === "data" || (kind === "classic" && has(s, "nomodule") && !host.noModules)) { host.started.set(s, true); continue; }
    if (kind === "module") { host.started.set(s, true); if (has(s, "async")) { runModule(s); continue; } host.prepareModule(s); deferred.push(s); continue; }
    if (!hasSource(s) && childText(s) === "") continue;
    if (hasSource(s) && has(s, "async")) { host.started.set(s, true); pendingLoad(1); fetchScript(s, (text, url) => whenRead(s, () => { finish(s, text, url); pendingLoad(-1); })); continue; }
    (hasSource(s) && has(s, "defer") ? deferred : blocking).push(s); askFor(s);
  }
  return blocking;
};
/** Scripts that wait for the end of the page. `isOpen`: that has not come yet. `isIdle`: all that is here is read. */
const deferred = [], isLate = new Set(); let isOpen = false, isIdle = false;
const interactive = () => { if (info.ready !== "loading") return; readTo(); info.ready = "interactive"; host.fire(document, "readystatechange", {}); };
/** One script after the other. A promise would let page code that patches Promise see this, so it steps by hand. */
const step = () => {
  while (true) {
    if (queue.length === 0) {
      if (lost !== undefined) { readAgain(); continue; }
      if (isOpen) { readTo(); isIdle = true; return; }
      if (deferred.length === 0) break;
      interactive(); for (const s of deferred) isLate.add(s); queue.push(...deferred.splice(0));
    }
    const s = queue.shift(), waits = texts.get(s); readTo(placeOf(s));
    if (isUnstyled()) { queue.unshift(s); onStyled = step; return; }
    if (kindOf(s) === "module") { runModule(s, step); return; }
    if (!host.isConnected(s) && !isLate.has(s)) continue;
    if (waits === undefined) { whileReading(s, () => runScript(s, source(s), info.url, true)); continue; }
    const times = OPENED.get(document); texts.delete(s); waits.then(([text, url]) => { if (OPENED.get(document) !== times) return; whileReading(s, () => finish(s, text, url)); later(step); }); return;
  }
  host.readyAt = host.now(); interactive(); host.fire(document, "DOMContentLoaded", { bubbles: true }); ask("ready", {}); isParsed = true; host.settleFonts(); pendingLoad(0);
};
/** More of the page has come, or its end. */
host.setHook("read", (isAll) => { if (!isOpen || OPENED.has(document)) return; isOpen = !isAll; takeMore(); });
const takeMore = () => {
  if (lost !== undefined) return; // it is read after that
  const parts = [], read = host.readOn(); host.meetRoots(); each(read, (parent, part, before) => { if (host.kind(parent) === 3) grow(parent, part); else parts.push([parent, part, before]); }); hold(parts, new Set());
  if (isIdle) { isIdle = false; step(); }
};
/** Who the browser is, and who a client wants it to be. */
const introduce = (c) => { Object.assign(agent, USUAL, { userAgent: c.userAgent }, c.agent); };
host.setHook("agent", (json) => introduce(JSON.parse(json)));
host.setHook("start", (json) => { const c = JSON.parse(json); host.keeps = !!c.keeps; host.cage = c.cage ?? 0; host.isSealed = !!(host.cage & NOT.origin); host.isMute = !!(host.cage & NOT.scripts); if (c.base) info.base = c.base; introduce(c); if (c.view) Object.assign(view, c.view); info.referrer = c.referrer ?? ""; info.refresh = c.refresh; if (c.contentType) info.type = c.contentType; if (c.charset) info.charset = c.charset; if (c.local) host.fillStorage("local", c.local); if (c.session) host.fillStorage("session", c.session); if (c.name) window.name = c.name; if (c.worker) { host.beWorker(c.worker); return; } own({ postMessage: deliver(window) }); /* not in the image: a function of V8 that holds one would hold another window there */ for (const k of ["window", "document", "top"]) defineProperty(window, k, { configurable: false }); host.join(c); });
host.setHook("run", start);
/** The page is about to be left for another one. */
host.setHook("leave", () => { const e = new window.BeforeUnloadEvent("beforeunload", { cancelable: true }); host.dispatch(window, host.trust(e)); host.fire(window, "pagehide", { persisted: false }, window.PageTransitionEvent); host.fire(document, "visibilitychange", { bubbles: true }); host.fire(window, "unload", {}); });
expose({ PerformanceNavigation: class PerformanceNavigation {}, webkitURL: window.URL });
})
