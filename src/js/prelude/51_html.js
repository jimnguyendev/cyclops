// The HTML elements: one class per kind, the properties that mirror attributes, forms, tables,
// focus, and what a click does by itself.
(function (host, window) {
"use strict";
const { platform, fault, isObject, call, field, cachedLive, liveList, elementsIn, childrenOf, changeAttr: setAttr, dropAttr: removeAttr, expose } = host;
const { defineProperty, setPrototypeOf, create } = Object;
const { Element, Event, EventTarget, HTMLCollection, NodeList, document } = window;
const attr = host.attr, has = host.hasAttr, nameOf = host.name;
const parentElement = (e) => { const p = host.parent(e); return p !== null && host.kind(p) === 1 ? p : null; };
const above = (e, test) => { for (e = parentElement(e); e !== null; e = parentElement(e)) if (test(e)) return e; return null; };
const isHtml = (e, ...names) => e !== null && host.kind(e) === 1 && host.space(e) === 0 && names.includes(nameOf(e)) && !host.NAMESPACE.has(e);
/** Members that only work on one kind of element say so when borrowed for something else. */
const brand = (e, name) => { if (!isHtml(e, name)) throw new TypeError("Illegal invocation"); return e; };

// Properties that mirror an attribute

const integer = (text) => { const m = /^[\t\n\f\r ]*([+-]?\d+)/.exec(text ?? ""); return m === null ? null : +m[1] || 0; };
const resolve = host.resolve = (text, node = document) => { const d = host.ownerOf(node), base = host.parseUrl(d.baseURI), u = host.parseUrl(text, base ?? undefined, host.infoOf(d).charset); return u === null ? text : host.writeUrl(u); };
const KINDS = {
  text: (a, by = "") => [(e) => attr(e, a) ?? by, (e, v) => setAttr(e, a, String(v))],
  bool: (a) => [(e) => has(e, a), (e, v) => { if (v) setAttr(e, a, ""); else removeAttr(e, a); }],
  int: (a, by = 0) => [(e) => integer(attr(e, a)) ?? by, (e, v) => setAttr(e, a, String(v | 0))],
  // A whole number from `low` to `high`; anything else reads as the default.
  size: (a, by = 0, low = 0, high = 2147483647) => [(e) => { const n = integer(attr(e, a)); return n === null || n < low ? by : Math.min(n, high); }, (e, v) => { v = v >>> 0; setAttr(e, a, String(v > 2147483647 ? by : v)); }],
  url: (a) => [(e) => { const v = attr(e, a); return v === null ? "" : resolve(v, e); }, (e, v) => setAttr(e, a, String(v))],
  // One of a few words. `missing` is for no attribute, `invalid` for an unknown word.
  one: (a, words, missing = "", invalid = missing) => [(e) => { const v = attr(e, a); if (v === null) return missing; const w = v.toLowerCase(); return words.includes(w) ? w : invalid; }, (e, v) => setAttr(e, a, String(v))],
  maybe: (a) => [(e) => attr(e, a), (e, v) => { if (v === null) removeAttr(e, a); else setAttr(e, a, String(v)); }],
  tokens: (a) => [(e) => host.tokenList(e, a), (e, v) => setAttr(e, a, String(v))],
};
/** `mirror(C, "text", "name title:data-title")`: the property, then the attribute if it differs. */
const mirror = host.mirror = (C, kind, names, ...rest) => {
  for (const word of names.split(" ")) {
    const [name, a = name.toLowerCase()] = word.split(":"), [read, write] = KINDS[kind](a, ...rest);
    // Methods of an object literal have the right names: `get href`, `set href`.
    const { get, set } = Object.getOwnPropertyDescriptor({ get [name]() { return read(this); }, set [name](v) { write(this, v); } }, name);
    host.pair(C.prototype, name, get, set);
  }
};

// Handlers written in the page: `<a onclick="...">`. In them the names of the element, its form and the
// document count as well.

const WRITTEN = field(), isPageBody = (e) => /^(body|frameset)$/.test(host.name(e)) && host.space(e) === 0; // element -> the text of each handler that counts
/** What is written on `<body>` for these events is the handler of the window. */
const OF_WINDOW = new Set("afterprint beforeprint beforeunload blur error focus hashchange languagechange load message messageerror offline online pagehide pageshow popstate rejectionhandled resize scroll storage unhandledrejection unload".split(" "));
const compile = (node, type, source) => {
  const d = host.ownerOf(node), F = d === document ? Function : host.functionIn(d), isBody = isPageBody(node), isForm = isHtml(node, "form"), form = isBody || isForm ? null : node.form ?? null;
  const text = `function on${type}(${type === "error" && isBody ? "event, source, lineno, colno, error" : "event"}) {\n${source}\n}`;
  try { new F(source); return new F(`with (arguments[0]) with (arguments[1]) with (arguments[2]) return ${text}`)(d, form === null ? {} : host.withFields(form), isBody ? {} : isForm ? host.withFields(node) : node); } catch (e) { host.reportIn(host.windowOf(node), e); return null; }
};
const heldBy = (node, type) => isPageBody(node) && OF_WINDOW.has(type) ? windowOf(node) : node;
/** Makes what is written on an element its handler. */
const take = (node, type) => {
  const source = attr(node, "on" + type); if (source === null) return;
  const done = WRITTEN.get(node) ?? WRITTEN.set(node, {}); if (done[type] === source || !host.mayRun(host.ownerOf(node))) return;
  done[type] = source; host.setHandler(heldBy(node, type), type, null, () => compile(node, type, source));
};
/** Nobody hears of the handlers while a page is read. So this comes before anything that they count for: events, and whatever a script does with listeners of that type. */
host.takeWritten = (target, type) => {
  if (host.isNode(target)) { if (host.kind(target) === 1) take(target, type); return; }
  if (!OF_WINDOW.has(type) || target !== window && !host.isWorld(target)) return;
  // The whole page of a frame is there at once, but for the scripts in its head it has no body yet.
  const d = target === window ? document : target.document, { body } = d, s = host.currentScript; if (body !== null && (d === document || !s || host.ownerOf(s) !== d || host.holds(body, s))) take(body, type);
};
const parentOf = host.eventParent;
host.eventParent = (node, event) => { host.takeWritten(node, event.type); return parentOf(node, event); };
for (const name of new Set([...host.EVENT_NAMES, ...[...OF_WINDOW].map((n) => "on" + n)])) host.attrHooks.set(name, (e, value) => {
  const type = name.slice(2), done = WRITTEN.get(e); if (done !== undefined) done[type] = undefined;
  if (value !== null) take(e, type); else if (host.mayRun(host.ownerOf(e))) host.setHandler(heldBy(e, type), type, null);
});

// HTMLElement

class HTMLElement extends Element {
  constructor() { return host.buildElement(new.target); }
  get style() { return host.styleOf(this); } set style(v) { setAttr(this, "style", String(v)); }
  get dataset() { return DATASET.get(this) ?? DATASET.set(this, new Proxy(host.create(DOMStringMap.prototype), datasetHandler(this))); }
  get hidden() { return has(this, "hidden"); } set hidden(v) { if (v) setAttr(this, "hidden", ""); else removeAttr(this, "hidden"); }
  get tabIndex() { return integer(attr(this, "tabindex")) ?? (canFocus(this) ? 0 : -1); } set tabIndex(v) { setAttr(this, "tabindex", String(v | 0)); }
  get isContentEditable() { for (let e = this; e !== null; e = parentElement(e)) { const v = attr(e, "contenteditable"); if (v !== null && v !== "inherit") return v !== "false"; } return false; }
  get contentEditable() { const v = attr(this, "contenteditable"); return v === null ? "inherit" : v === "" || v === "true" ? "true" : v === "false" || v === "plaintext-only" ? v : "inherit"; } set contentEditable(v) { v = String(v).toLowerCase(); if (v === "inherit") removeAttr(this, "contenteditable"); else if (v === "true" || v === "false" || v === "plaintext-only") setAttr(this, "contenteditable", v); else throw fault("SyntaxError", `The value provided ('${v}') is not one of 'true', 'false', 'plaintext-only', or 'inherit'.`); }
  get draggable() { return attr(this, "draggable") === "true"; } set draggable(v) { setAttr(this, "draggable", String(!!v)); } get spellcheck() { return attr(this, "spellcheck") !== "false"; } set spellcheck(v) { setAttr(this, "spellcheck", String(!!v)); } get translate() { return attr(this, "translate") !== "no"; } set translate(v) { setAttr(this, "translate", v ? "yes" : "no"); }
  get innerText() { return host.isConnected(this) ? host.visibleText(this) : host.text(this); } set innerText(v) { host.replaceAll(this, linesOf(this, String(v))); }
  get outerText() { return this.innerText; } set outerText(v) { this.replaceWith(linesOf(this, String(v))); }
  get offsetParent() { return host.offsetParent(this); } get offsetTop() { return Math.round(host.offsetOf(this).y); } get offsetLeft() { return Math.round(host.offsetOf(this).x); } get offsetWidth() { host.waitForImage(this, true); return Math.round(host.flatOf(this).width); } get offsetHeight() { host.waitForImage(this, true); return Math.round(host.flatOf(this).height); }
  click() { if (this.disabled) return; host.dispatch(this, new window.PointerEvent("click", { bubbles: true, cancelable: true, composed: true, view: viewOf(this) })); }
  focus() { focusOn(this); } blur() { if (focused.element === this) moveFocus(null); }
  attachInternals() { return new ElementInternals(this, KEY); }
  showPopover() { this.togglePopover(true); } hidePopover() { this.togglePopover(false); } togglePopover(force = undefined) { const open = POPOVER.get(this) === true, want = force ?? !open; if (open !== want) { POPOVER.set(this, want); host.fire(this, "toggle", { oldState: open ? "open" : "closed", newState: want ? "open" : "closed" }, window.ToggleEvent ?? Event); } return want; }
}
const DATASET = field(), POPOVER = field(), KEY = {};
mirror(HTMLElement, "text", "title lang accessKey nonce"); mirror(HTMLElement, "one", "dir", ["ltr", "rtl", "auto"]); mirror(HTMLElement, "one", "inputMode", ["none", "text", "tel", "url", "email", "numeric", "decimal", "search"]); mirror(HTMLElement, "one", "enterKeyHint", ["enter", "done", "go", "next", "previous", "search", "send"]); mirror(HTMLElement, "bool", "autofocus inert"); mirror(HTMLElement, "maybe", "popover"); mirror(HTMLElement, "text", "autocapitalize");
host.handlers(HTMLElement.prototype, host.EVENT_NAMES); host.handlers(window.Document.prototype, [...host.EVENT_NAMES, "onreadystatechange", "onvisibilitychange"]);
platform(HTMLElement);
class DOMStringMap { constructor() { throw new TypeError("Illegal constructor"); } } platform(DOMStringMap);
const dashed = (k) => "data-" + k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase()), camel = (a) => a.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const datasetHandler = (e) => ({
  get(t, k) { return typeof k === "string" ? attr(e, dashed(k)) ?? t[k] : t[k]; },
  set(t, k, v) { k = String(k); if (/-[a-z]/.test(k)) throw fault("SyntaxError", `Failed to set a named property '${k}' on 'DOMStringMap': '${k}' is not a valid property name.`); setAttr(e, dashed(k), String(v)); return true; },
  has(t, k) { return typeof k === "string" && has(e, dashed(k)) || k in t; }, deleteProperty(t, k) { if (typeof k === "string") removeAttr(e, dashed(k)); return true; },
  ownKeys() { return host.attrNames(e).filter((n) => n.startsWith("data-")).map(camel); },
  getOwnPropertyDescriptor(t, k) { const v = typeof k === "string" ? attr(e, dashed(k)) : null; return v === null ? undefined : { value: v, writable: true, enumerable: true, configurable: true }; },
  defineProperty(t, k, d) { setAttr(e, dashed(String(k)), String(d.value)); return true; },
});
const linesOf = (e, text) => { const doc = host.ownerOf(e), f = doc.createDocumentFragment(); text.split(/\r\n|\n|\r/).forEach((line, i) => { if (i) f.appendChild(doc.createElement("br")); if (line) f.appendChild(doc.createTextNode(line)); }); return f; };

// Focus

let focus; const focused = { get element() { return focus?.deref() ?? null; }, set element(e) { focus = e === null ? undefined : host.refOf(e); } }; // what is taken away with the focus on it may go
const canFocus = (e) => { const n = nameOf(e); if (host.space(e) !== 0) return false; if (/^(input|select|textarea|button)$/.test(n)) return !isDisabled(e) && !(n === "input" && attr(e, "type") === "hidden"); return (n === "a" || n === "area") && has(e, "href") || n === "iframe" || n === "summary" || (has(e, "contenteditable") && attr(e, "contenteditable") !== "false"); };
const focusOn = (e) => { if (focused.element === e || !host.isConnected(e) || !(canFocus(e) || has(e, "tabindex")) || isDisabled(e)) return; moveFocus(e); };
const moveFocus = (next) => {
  const old = focused.element, F = window.FocusEvent;
  focused.element = next; host.onFocusMoved(next); if (next !== null) host.onFocus?.();
  if (old !== null && host.isConnected(old)) { commit(old); host.fire(old, "blur", { relatedTarget: next, composed: true }, F); host.fire(old, "focusout", { relatedTarget: next, bubbles: true, composed: true }, F); }
  if (next !== null && focused.element === next) { BEFORE.set(next, valueOf(next)); host.onEditorFocus(next); host.fire(next, "focus", { relatedTarget: old, composed: true }, F); host.fire(next, "focusin", { relatedTarget: old, bubbles: true, composed: true }, F); }
};
/** Typing says "input" at once and "change" when the field is left. */
const BEFORE = field(), TYPED = host.typed = field();
const USED = field(); host.wasUsed = (e) => USED.has(e);
const commit = host.commit = (e) => { if (TYPED.get(e)) { TYPED.set(e, false); USED.set(e, true); if (valueOf(e) !== BEFORE.get(e)) host.fire(e, "change", { bubbles: true }); } };
const valueOf = (e) => isHtml(e, "input", "textarea", "select") ? e.value : undefined;
/** What has the focus in a document. For the page around a frame that is the frame. */
host.focused = (doc) => { let e = host.focusedElement(); while (e !== null && host.ownerOf(e) !== doc) e = host.infoOf(host.ownerOf(e)).frame?.element ?? null; if (e !== null) { const root = host.rootOf(e); return host.kind(root) === 9 ? e : host.HOST.get(root); } return doc.body; };
host.focusedElement = () => focused.element !== null && host.isInPage(focused.element) ? focused.element : null;
/** Something inside a frame has the focus; the frame itself hears nothing of it. */
host.setFocused = (e) => { if (focused.element !== e) { moveFocus(null); focused.element = e; host.onFocusMoved(e); host.onFocus?.(); } };
host.moveFocus = moveFocus; host.canFocus = canFocus;

// The classes

const PROTOS = {}; // name of an element -> its prototype
/** Defines a class: `C` holds the special parts, `mirrors` the properties that mirror attributes. */
const kind = (C, names, mirrors = {}) => { for (const k in mirrors) for (const m of [].concat(mirrors[k])) Array.isArray(m) ? mirror(C, k, ...m) : mirror(C, k, m); platform(C); if (names) for (const n of names.split(" ")) PROTOS[n] = C.prototype; return C; };
const many = (spec) => { for (const [name, names, mirrors] of spec) kind({ [name]: class extends HTMLElement {} }[name], names, mirrors); };
many([
  ["HTMLDivElement", "div", { text: "align" }], ["HTMLSpanElement", "span"], ["HTMLParagraphElement", "p", { text: "align" }], ["HTMLHeadingElement", "h1 h2 h3 h4 h5 h6", { text: "align" }], ["HTMLHeadElement", "head"], ["HTMLHtmlElement", "html", { text: "version" }],
  ["HTMLBRElement", "br", { text: "clear" }], ["HTMLHRElement", "hr", { text: "align color size width", bool: "noShade" }], ["HTMLPreElement", "pre listing xmp", { int: "width" }], ["HTMLQuoteElement", "blockquote q", { url: "cite" }], ["HTMLModElement", "ins del", { url: "cite", text: "dateTime" }],
  ["HTMLUListElement", "ul", { bool: "compact", text: "type" }], ["HTMLOListElement", "ol", { bool: "reversed compact", text: "type", int: [["start", 1]] }], ["HTMLLIElement", "li", { int: "value", text: "type" }], ["HTMLDListElement", "dl", { bool: "compact" }], ["HTMLMenuElement", "menu", { bool: "compact" }], ["HTMLDirectoryElement", "dir", { bool: "compact" }],
  ["HTMLMetaElement", "meta", { text: "name content httpEquiv:http-equiv media scheme" }], ["HTMLBaseElement", "base", { text: "target" }], ["HTMLTitleElement", "title"], ["HTMLTimeElement", "time", { text: "dateTime" }], ["HTMLDataElement", "data", { text: "value" }], ["HTMLMapElement", "map", { text: "name" }],
  ["HTMLPictureElement", "picture"], ["HTMLSourceElement", "source", { url: "src", text: "type srcset sizes media", size: "width height" }], ["HTMLTrackElement", "track", { url: "src", text: "kind srclang label", bool: "default" }], ["HTMLParamElement", "param", { text: "name value type valueType" }],
  ["HTMLEmbedElement", "embed", { url: "src", text: "type width height align name" }], ["HTMLObjectElement", "object", { url: "data", text: "type name useMap width height", }], ["HTMLUnknownElement", ""], ["HTMLFontElement", "font", { text: "color face size" }], ["HTMLFrameSetElement", "frameset", { text: "cols rows" }], ["HTMLFrameElement", "frame", { url: "src", text: "name" }], ["HTMLMarqueeElement", "marquee"], ["HTMLTableCaptionElement", "caption", { text: "align" }], ["HTMLDataListElement", "datalist"], ["HTMLSlotElement", "slot", { text: "name" }],
]);
PROTOS.slot.assignedNodes = function assignedNodes() { const root = host.rootOf(this), h = host.HOST.get(root); if (!h) return []; const name = attr(this, "name") ?? ""; return childrenOf(h).filter((n) => host.kind(n) === 1 ? (attr(n, "slot") ?? "") === name : name === "" && host.kind(n) === 3); };
PROTOS.slot.assignedElements = function assignedElements() { return this.assignedNodes().filter((n) => host.kind(n) === 1); };
defineProperty(PROTOS.title, "text", { get() { return host.text(this); }, set(v) { this.textContent = v; }, enumerable: true, configurable: true });
defineProperty(PROTOS.base, "href", { get() { const v = attr(this, "href"); return v === null ? host.ownerOf(this).baseURI : resolve(v, this); }, set(v) { setAttr(this, "href", String(v)); }, enumerable: true, configurable: true });
defineProperty(PROTOS.datalist, "options", { get() { return liveList(() => host.query(this, "option", true)); }, enumerable: true, configurable: true });
class HTMLBodyElement extends HTMLElement {} kind(HTMLBodyElement, "body", { text: "text link vLink aLink bgColor background" });
const viewOf = (e) => { const d = host.ownerOf(e); return d === document ? window : host.worldIn(d) ?? null; }, windowOf = (body) => viewOf(body) ?? {};
for (const n of OF_WINDOW) for (const proto of [HTMLBodyElement.prototype, PROTOS.frameset]) defineProperty(proto, "on" + n, { get() { return windowOf(this)["on" + n]; }, set(f) { windowOf(this)["on" + n] = f; }, enumerable: true, configurable: true });

/** The parts of a URL as properties, for links. */
const urlParts = (C) => { for (const name of ["protocol", "username", "password", "host", "hostname", "port", "pathname", "search", "hash"]) defineProperty(C.prototype, name, { get() { try { return new window.URL(this.href)[name]; } catch { return name === "protocol" ? ":" : ""; } }, set(v) { try { const u = new window.URL(this.href); u[name] = v; this.href = u.href; } catch {} }, enumerable: true, configurable: true }); defineProperty(C.prototype, "origin", { get() { try { return new window.URL(this.href).origin; } catch { return ""; } }, enumerable: true, configurable: true }); };
class HTMLAnchorElement extends HTMLElement { get text() { return host.text(this); } set text(v) { this.textContent = v; } toString() { return this.href; } }
kind(HTMLAnchorElement, "a", { url: "href", text: "target download ping rel hreflang type name charset coords rev shape", tokens: "relList:rel", one: [["referrerPolicy", ["no-referrer", "origin", "unsafe-url", "same-origin", "strict-origin", "origin-when-cross-origin", "no-referrer-when-downgrade", "strict-origin-when-cross-origin"]]] }); urlParts(HTMLAnchorElement);
class HTMLAreaElement extends HTMLElement { toString() { return this.href; } } kind(HTMLAreaElement, "area", { url: "href", text: "alt coords shape target download rel", tokens: "relList:rel" }); urlParts(HTMLAreaElement);
class HTMLTemplateElement extends HTMLElement { get content() { return host.contentOf(this); } get shadowRootMode() { const v = (attr(this, "shadowrootmode") ?? "").toLowerCase(); return v === "open" || v === "closed" ? v : ""; } set shadowRootMode(v) { setAttr(this, "shadowrootmode", String(v)); } get shadowRootSlotAssignment() { return /^manual$/i.test(attr(this, "shadowrootslotassignment") ?? "") ? "manual" : "named"; } set shadowRootSlotAssignment(v) { setAttr(this, "shadowrootslotassignment", String(v)); } } kind(HTMLTemplateElement, "template", { bool: "shadowRootDelegatesFocus shadowRootClonable shadowRootSerializable" });
class HTMLScriptElement extends HTMLElement { get text() { return childrenOf(this).filter((n) => host.kind(n) === 3).map(host.data).join(""); } set text(v) { this.textContent = v; } get async() { return has(this, "async") || FORCED.get(this) === true; } set async(v) { FORCED.set(this, false); if (v) setAttr(this, "async", ""); else removeAttr(this, "async"); } static supports(t) { return t === "classic" || t === "module" || t === "importmap"; } }
const FORCED = host.forcedAsync = field(); kind(HTMLScriptElement, "script", { url: "src", text: "type charset integrity event htmlFor:for referrerPolicy fetchPriority", bool: "defer noModule", maybe: "crossOrigin" });
class HTMLStyleElement extends HTMLElement { get sheet() { return host.sheetOf(this); } get disabled() { return this.sheet?.disabled ?? false; } set disabled(v) { if (this.sheet) this.sheet.disabled = !!v; } } kind(HTMLStyleElement, "style", { text: "media type" });
class HTMLLinkElement extends HTMLElement { get sheet() { return host.sheetOf(this); } } kind(HTMLLinkElement, "link", { url: "href", text: "rel media hreflang type as integrity charset rev target imageSrcset imageSizes referrerPolicy fetchPriority", maybe: "crossOrigin", tokens: ["relList:rel", "sizes"], bool: "disabled" });

// Pictures and media. Nothing is drawn or played, but pages wait for the events.

class HTMLImageElement extends HTMLElement {
  get width() { return integer(attr(this, "width")) ?? this.naturalWidth; } set width(v) { setAttr(this, "width", String(v >>> 0)); } get height() { return integer(attr(this, "height")) ?? this.naturalHeight; } set height(v) { setAttr(this, "height", String(v >>> 0)); }
  get naturalWidth() { return knownImage(this)?.width ?? 0; } get naturalHeight() { return knownImage(this)?.height ?? 0; } get complete() { host.askImage(this); return !has(this, "srcset") && (attr(this, "src") ?? "") === "" || !!knownImage(this)?.done; } get currentSrc() { return IMAGE.get(this)?.url ?? ""; } get x() { return this.offsetLeft; } get y() { return this.offsetTop; }
  decode() { host.askImage(this, true); const now = IMAGE.get(this), isDone = now?.done && !now.isOnWay, bad = () => fault("EncodingError", "The source image cannot be decoded."); return now === undefined || isDone && now.width === 0 ? Promise.reject(bad()) : isDone ? Promise.resolve() : new Promise((yes, no) => { (now.waits ??= []).push((isGood) => { if (isGood) yes(); else no(bad()); }); }); }
}
/** What is known of a picture. While it is on its way, only what its attributes say, and what was made up if it should have been there long ago. */
const knownImage = (e) => { host.waitForImage(e); host.askImage(e); const now = IMAGE.get(e); if (!now?.isOnWay || now.isNear) return now; now.isTold = true; const isSaid = has(e, "width") && has(e, "height"); return { done: false, width: isSaid ? now.width : 0, height: isSaid ? now.height : 0 }; };
const IMAGE = host.images = field();
kind(HTMLImageElement, "img", { url: "src lowsrc longDesc", text: "alt srcset sizes useMap name align border referrerPolicy fetchPriority", bool: "isMap", maybe: "crossOrigin", one: [["loading", ["eager", "lazy"], "eager"], ["decoding", ["sync", "async", "auto"], "auto"]], int: "hspace vspace" });
host.attrHooks.set("src", (e, value) => { if (isHtml(e, "img")) host.changeImage?.(e, value !== null); else if (value !== null && host.space(e) === 0) host.onSource?.(e, nameOf(e), value); });
for (const name of ["srcset", "sizes", "media", "type"]) host.attrHooks.set(name, (e) => { if (isHtml(e, "img", "source")) host.changeSource?.(e); });
// Subtitles are not fetched: a track knows what it is for and never gets any cues.
class TextTrack extends EventTarget { constructor(key, e) { if (key !== TRACKS) throw new TypeError("Illegal constructor"); super(); TRACKED.set(this, { e, mode: "disabled" }); } get kind() { return attr(TRACKED.get(this).e, "kind") ?? "subtitles"; } get label() { return attr(TRACKED.get(this).e, "label") ?? ""; } get language() { return attr(TRACKED.get(this).e, "srclang") ?? ""; } get id() { return attr(TRACKED.get(this).e, "id") ?? ""; } get mode() { return TRACKED.get(this).mode; } set mode(v) { if (["disabled", "hidden", "showing"].includes(v)) TRACKED.get(this).mode = v; } get cues() { return null; } get activeCues() { return null; } addCue() {} removeCue() {} }
const TRACKS = field(), TRACKED = new WeakMap(), trackOf = (e) => TRACKS.get(e) ?? TRACKS.set(e, new TextTrack(TRACKS, e)); platform(TextTrack);
defineProperty(window.HTMLTrackElement.prototype, "track", { get() { return trackOf(this); }, enumerable: true, configurable: true }); defineProperty(window.HTMLTrackElement.prototype, "readyState", { get() { return 0; }, enumerable: true, configurable: true });
class HTMLMediaElement extends HTMLElement {
  get paused() { return PLAYING.get(this) !== true; } get ended() { return false; } get duration() { return NaN; } get currentTime() { return 0; } set currentTime(v) {} get readyState() { return 0; } get networkState() { return has(this, "src") ? 3 : 0; } get currentSrc() { return ""; } get error() { return null; } get seeking() { return false; } get volume() { return VOLUME.get(this) ?? 1; } set volume(v) { if (!(v >= 0 && v <= 1)) throw fault("IndexSizeError", `The volume provided (${v}) is outside the range [0, 1].`); VOLUME.set(this, +v); } get muted() { return MUTED.get(this) ?? has(this, "muted"); } set muted(v) { MUTED.set(this, !!v); } get playbackRate() { return 1; } set playbackRate(v) {} get buffered() { return RANGES; } get seekable() { return RANGES; } get played() { return RANGES; } get srcObject() { return null; } set srcObject(v) {} get textTracks() { const l = [...childrenOf(this)].filter((e) => nameOf(e) === "track").map(trackOf); l.addEventListener = l.removeEventListener = () => {}; l.getTrackById = (id) => l.find((t) => t.id === id) ?? null; return l; }
  play() { return Promise.reject(fault("NotSupportedError", "The element has no supported sources.")); } pause() {} load() {} canPlayType() { return ""; } addTextTrack() { return {}; } captureStream() { return {}; }
}
const PLAYING = field(), VOLUME = field(), MUTED = field(), RANGES = { length: 0, start() { throw fault("IndexSizeError", "The index provided is out of range."); }, end() { throw fault("IndexSizeError", "The index provided is out of range."); } };
for (const [k, v] of Object.entries({ HAVE_NOTHING: 0, HAVE_METADATA: 1, HAVE_CURRENT_DATA: 2, HAVE_FUTURE_DATA: 3, HAVE_ENOUGH_DATA: 4, NETWORK_EMPTY: 0, NETWORK_IDLE: 1, NETWORK_LOADING: 2, NETWORK_NO_SOURCE: 3 })) for (const o of [HTMLMediaElement, HTMLMediaElement.prototype]) defineProperty(o, k, { value: v, enumerable: true });
kind(HTMLMediaElement, "", { url: "src", bool: "autoplay controls loop defaultMuted:muted", text: "preload", maybe: "crossOrigin" });
class HTMLAudioElement extends HTMLMediaElement {} kind(HTMLAudioElement, "audio");
class HTMLVideoElement extends HTMLMediaElement { get videoWidth() { return 0; } get videoHeight() { return 0; } requestVideoFrameCallback() { return 0; } } kind(HTMLVideoElement, "video", { size: "width height", url: "poster", bool: "playsInline" });
// What a canvas can do is in `56_canvas.js`.
class HTMLCanvasElement extends HTMLElement {}
kind(HTMLCanvasElement, "canvas"); mirror(HTMLCanvasElement, "size", "width", 300); mirror(HTMLCanvasElement, "size", "height", 150);
class HTMLIFrameElement extends HTMLElement { get contentWindow() { return host.isConnected(this) ? host.frameOf(this).window : null; } get contentDocument() { return host.isConnected(this) ? host.frameOf(this).document : null; } getSVGDocument() { return null; } }
kind(HTMLIFrameElement, "iframe", { url: "src", text: "srcdoc name width height align allow scrolling frameBorder marginHeight marginWidth referrerPolicy", tokens: "sandbox", bool: "allowFullscreen", one: [["loading", ["eager", "lazy"], "eager"]] });
class HTMLDetailsElement extends HTMLElement {} kind(HTMLDetailsElement, "details", { bool: "open", text: "name" });
host.attrHooks.set("open", (e, value, old) => { if (isHtml(e, "details") && (value === null) !== (old === null)) host.setTimer(() => host.fire(e, "toggle", {}), 0, false); });
class HTMLDialogElement extends HTMLElement { get returnValue() { return RETURNED.get(this) ?? ""; } set returnValue(v) { RETURNED.set(this, String(v)); } }
const RETURNED = field(); kind(HTMLDialogElement, "dialog", { bool: "open" });

// Tables

const spans = { size: [["colSpan", 1, 1, 1000]] };
class HTMLTableCellElement extends HTMLElement { get cellIndex() { const p = parentElement(this); return isHtml(p, "tr") ? cellsIn(p).indexOf(this) : -1; } get rowSpan() { const n = integer(attr(this, "rowspan")); return n === null || n < 0 ? 1 : Math.min(n, 65534); } set rowSpan(v) { v = v >>> 0; setAttr(this, "rowspan", String(v > 2147483647 ? 1 : v)); } }
kind(HTMLTableCellElement, "td th", { ...spans, text: "headers abbr scope align axis bgColor height width vAlign ch:char chOff:charoff", bool: "noWrap" });
class HTMLTableColElement extends HTMLElement {} kind(HTMLTableColElement, "col colgroup", { size: [["span", 1, 1, 1000]], text: "align width vAlign" });
const cellsIn = (row) => elementsIn(row).filter((e) => isHtml(e, "td", "th")), rowsIn = (part) => elementsIn(part).filter((e) => isHtml(e, "tr")), partsOf = (table, ...names) => elementsIn(table).filter((e) => isHtml(e, ...names));
const rowsOf = (table) => [...partsOf(table, "thead").flatMap(rowsIn), ...elementsIn(table).flatMap((e) => isHtml(e, "tr") ? [e] : isHtml(e, "tbody") ? rowsIn(e) : []), ...partsOf(table, "tfoot").flatMap(rowsIn)];
const liveCells = cachedLive(field(), cellsIn), livePartRows = cachedLive(field(), rowsIn), liveRows = cachedLive(field(), rowsOf), liveBodies = cachedLive(field(), (t) => partsOf(t, "tbody"));
const putAt = (parent, items, i, name, what) => { i = i === undefined ? -1 : i | 0; if (i < -1 || i > items.length) throw fault("IndexSizeError", `Failed to execute '${what}': The value provided (${i}) is outside the range [-1, ${items.length}].`); const e = host.ownerOf(parent).createElement(name); parent.insertBefore(e, i === -1 || i === items.length ? null : items[i]); return e; };
const dropAt = (items, i, what) => { i = i | 0; if (i < -1 || i >= items.length) throw fault("IndexSizeError", `Failed to execute '${what}': The value provided (${i}) is outside the range [0, ${items.length}).`); if (i === -1) i = items.length - 1; if (i >= 0) host.remove(items[i]); };
class HTMLTableRowElement extends HTMLElement { get cells() { return liveCells(this); } get rowIndex() { const t = above(this, (e) => isHtml(e, "table")); return t === null ? -1 : rowsOf(t).indexOf(this); } get sectionRowIndex() { const p = parentElement(this); return isHtml(p, "tbody", "thead", "tfoot", "table") ? rowsIn(p).indexOf(this) : -1; } insertCell(i = -1) { return putAt(this, cellsIn(this), i, "td", "insertCell"); } deleteCell(i) { dropAt(cellsIn(this), i, "deleteCell"); } }
kind(HTMLTableRowElement, "tr", { text: "align bgColor vAlign ch:char chOff:charoff" });
class HTMLTableSectionElement extends HTMLElement { get rows() { return livePartRows(this); } insertRow(i = -1) { return putAt(this, rowsIn(this), i, "tr", "insertRow"); } deleteRow(i) { dropAt(rowsIn(this), i, "deleteRow"); } }
kind(HTMLTableSectionElement, "tbody thead tfoot", { text: "align vAlign ch:char chOff:charoff" });
const partOf = function (name, get, put) { let e = this[get]; if (e === null) { e = host.ownerOf(this).createElement(name); this[get] = e; } return e; };
class HTMLTableElement extends HTMLElement {
  get rows() { return liveRows(brand(this, "table")); } get tBodies() { return liveBodies(this); } get caption() { return partsOf(this, "caption")[0] ?? null; } set caption(v) { this.caption?.remove(); if (v) this.insertBefore(v, this.firstChild); } get tHead() { return partsOf(this, "thead")[0] ?? null; } set tHead(v) { this.tHead?.remove(); if (v) this.insertBefore(v, elementsIn(this).find((e) => !isHtml(e, "caption", "colgroup")) ?? null); } get tFoot() { return partsOf(this, "tfoot")[0] ?? null; } set tFoot(v) { this.tFoot?.remove(); if (v) this.appendChild(v); }
  createCaption() { return call(partOf, this, "caption", "caption"); } createTHead() { return call(partOf, this, "thead", "tHead"); } createTFoot() { return call(partOf, this, "tfoot", "tFoot"); } createTBody() { const b = host.ownerOf(this).createElement("tbody"), last = partsOf(this, "tbody").pop(); this.insertBefore(b, last ? host.next(last) : null); return b; } deleteCaption() { this.caption?.remove(); } deleteTHead() { this.tHead?.remove(); } deleteTFoot() { this.tFoot?.remove(); }
  insertRow(i = -1) { const rows = rowsOf(this); i = i | 0; if (i < -1 || i > rows.length) throw fault("IndexSizeError", `Failed to execute 'insertRow' on 'HTMLTableElement': The index provided (${i}) is outside the range [-1, ${rows.length}].`); const row = host.ownerOf(this).createElement("tr"); if (rows.length === 0) { (partsOf(this, "tbody").pop() ?? this.appendChild(host.ownerOf(this).createElement("tbody"))).appendChild(row); return row; } if (i === -1 || i === rows.length) host.parent(rows[rows.length - 1]).appendChild(row); else host.parent(rows[i]).insertBefore(row, rows[i]); return row; }
  deleteRow(i) { dropAt(rowsOf(this), i, "deleteRow"); }
}
kind(HTMLTableElement, "table", { text: "align border frame rules summary width bgColor cellPadding cellSpacing" });

// Form controls

/** A field that style sheets and pictures of the page want to know as well. */
const told = (name) => { const f = field(); return { ...f, set: (e, v) => { host.setState(e, name, String(v)); return f.set(e, v); }, drop: (e) => { if (f.has(e)) host.setState(e, name); f.drop(e); } }; };
const mixed = new Set(), mixing = (e, v) => { if (mixed.has(e) !== v) { if (v) mixed.add(e); else mixed.delete(e); host.setMood("indeterminate", [...mixed]); } };
const VALUE = told("value"), CHECKED = told("checked"), SELECTED = told("selected"), FILES = field(), CUSTOM_ERROR = field(), CARET = field(), MIXED = { has: (e) => mixed.has(e), get: (e) => mixed.has(e) || undefined, set: (e, v) => { mixing(e, v === true); return v; }, drop: (e) => { mixing(e, false); } };
const isDisabled = host.isDisabled = (e) => isHtml(e, "input", "select", "textarea", "button", "option", "optgroup", "fieldset") && (has(e, "disabled") || above(e, (p) => isHtml(p, "fieldset") && has(p, "disabled") && !holdsLegend(p, e)) !== null);
const holdsLegend = (set, e) => { const l = elementsIn(set).find((c) => isHtml(c, "legend")); return l !== undefined && host.holds(l, e); };
const formOf = host.formOf = (e) => { const id = attr(e, "form"); if (id !== null && host.isConnected(e)) { const f = host.byId(host.rootOf(e), id); return isHtml(f, "form") ? f : null; } return above(e, (p) => isHtml(p, "form")); };
const LABELABLE = ["button", "input", "meter", "output", "progress", "select", "textarea"];
const labelsOf = (e) => host.nodeList(host.query(host.rootOf(e), "label", true).filter((l) => l.control === e));
/** What every control shares: its form, its labels and the checks before sending. */
const control = (C, checks = true) => {
  const shared = { get form() { return formOf(this); }, get labels() { return labelsOf(this); } };
  if (checks) Object.defineProperties(shared, Object.getOwnPropertyDescriptors({ get validity() { return validityOf(this); }, get validationMessage() { const v = validityOf(this); return v.valid ? "" : CUSTOM_ERROR.get(this) || messageFor(this, v); }, get willValidate() { return willCheck(this); }, checkValidity() { if (!willCheck(this) || validityOf(this).valid) return true; host.fire(this, "invalid", { cancelable: true }); return false; }, reportValidity() { return this.checkValidity(); }, setCustomValidity(v) { CUSTOM_ERROR.set(this, String(v)); } }));
  host.mix(C, shared);
};
const willCheck = (e) => !isDisabled(e) && !has(e, "readonly") && !(isHtml(e, "input", "button") && /^(hidden|button|reset)$/.test(e.type)) && !isHtml(e, "output", "fieldset", "object");
class ValidityState { constructor() { throw new TypeError("Illegal constructor"); } } platform(ValidityState);
const validityOf = (e) => {
  const v = { valueMissing: false, typeMismatch: false, patternMismatch: false, tooLong: false, tooShort: false, rangeUnderflow: false, rangeOverflow: false, stepMismatch: false, badInput: false, customError: !!CUSTOM_ERROR.get(e) };
  const type = e.type, value = isHtml(e, "input", "select", "textarea") ? e.value : "";
  if (has(e, "required") && !isDisabled(e)) v.valueMissing = type === "checkbox" ? !e.checked : type === "radio" ? !groupOf(e).some((r) => r.checked) : type === "file" ? e.files.length === 0 : value === "";
  if (value !== "" && isHtml(e, "input", "textarea")) {
    if (type === "email") v.typeMismatch = !(has(e, "multiple") ? value.split(",") : [value]).every((x) => /^[\w.!#$%&'*+/=?^`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i.test(x.trim()));
    if (type === "url") v.typeMismatch = host.parseUrl(value) === null;
    const pattern = attr(e, "pattern"); if (pattern !== null && /^(text|search|url|tel|email|password)$/.test(type)) try { v.patternMismatch = !new RegExp(`^(?:${pattern})$`, "u").test(value); } catch {}
    if (TYPED.has(e)) { const max = integer(attr(e, "maxlength")), min = integer(attr(e, "minlength")); v.tooLong = max !== null && max >= 0 && value.length > max; v.tooShort = min !== null && value.length < min; }
    // A slider has no value that it cannot have.
    if (/^(number|date|month|week|time|datetime-local)$/.test(type)) { const n = numberOf(type, value), low = numberOf(type, attr(e, "min") ?? ""), high = numberOf(type, attr(e, "max") ?? ""); v.rangeUnderflow = low !== null && n < low; v.rangeOverflow = high !== null && n > high; if (type === "number") { const step = attr(e, "step"), s = step === "any" ? 0 : +step > 0 ? +step : 1; if (s) { const off = Math.abs((n - (low ?? 0)) / s); v.stepMismatch = Math.abs(off - Math.round(off)) > 1e-9; } } }
  }
  v.valid = !Object.values(v).includes(true);
  return Object.assign(host.create(ValidityState.prototype), v);
};
const messageFor = (e, v) => v.valueMissing ? (e.type === "checkbox" ? "Please check this box if you want to proceed." : isHtml(e, "select") ? "Please select an item in the list." : "Please fill out this field.") : v.typeMismatch ? (e.type === "email" ? "Please enter an email address." : "Please enter a URL.") : v.patternMismatch ? "Please match the requested format." : v.rangeUnderflow ? `Value must be greater than or equal to ${attr(e, "min")}.` : v.rangeOverflow ? `Value must be less than or equal to ${attr(e, "max")}.` : v.stepMismatch ? "Please enter a valid value." : v.tooLong ? "Please shorten this text." : v.tooShort ? "Please lengthen this text." : "Invalid value.";
const numberOf = (type, v) => { if (v === "") return null; if (type === "number" || type === "range") return /^-?(\d+(\.\d+)?|\.\d+)(e[+-]?\d+)?$/i.test(v) ? +v : null; if (type === "time") { const m = /^(\d\d):(\d\d)(?::(\d\d(?:\.\d+)?))?$/.exec(v); return m === null ? null : (m[1] * 60 + +m[2]) * 60000 + (m[3] ?? 0) * 1000; } if (type === "week") { const m = /^(\d{4,})-W(\d\d)$/.exec(v); if (m === null) return null; const jan4 = Date.UTC(m[1], 0, 4); return jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * 864e5 + (m[2] - 1) * 6048e5; } const n = Date.parse(type === "month" ? v + "-01" : type === "datetime-local" ? v + "Z" : v); return Number.isNaN(n) ? null : n; };
const plain = (n) => String(+n.toFixed(10));
/** Where a slider begins and ends, how far it goes at once, and from where its steps count. */
const track = (e) => { const low = numberOf("range", attr(e, "min") ?? "") ?? 0, high = Math.max(low, numberOf("range", attr(e, "max") ?? "") ?? 100), s = attr(e, "step"); return { low, high, step: /^any$/i.test(s ?? "") ? 0 : +s > 0 ? +s : 1, from: numberOf("range", attr(e, "min") ?? "") ?? numberOf("range", attr(e, "value") ?? "") ?? 0 }; };
/** The nearest value that a slider can have; without one it stands in the middle. */
const slid = (e, n) => {
  const { low, high, step, from } = track(e); n = Math.min(high, Math.max(low, n ?? low + (high - low) / 2)); if (step === 0) return plain(n);
  const about = 1e-9; n = from + Math.floor((n - from) / step + 0.5 + about) * step; if (n > high + about) n -= step; if (n < low - about) n += step; return plain(n > high + about ? low : n);
};
const clean = (type, v, e) => {
  if (/^(text|search|tel|password)$/.test(type)) return v.replace(/[\r\n]/g, "");
  if (type === "email" || type === "url") return v.replace(/[\r\n]/g, "").trim();
  if (type === "number") return numberOf(type, v) === null ? "" : v;
  if (type === "range") return slid(e, numberOf(type, v));
  if (type === "color") return /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : "#000000";
  if (/^(date|month|week|time|datetime-local)$/.test(type)) return numberOf(type, v) === null ? "" : v;
  return v;
};
const TYPES = ["hidden", "text", "search", "tel", "url", "email", "password", "date", "month", "week", "time", "datetime-local", "number", "range", "color", "checkbox", "radio", "file", "submit", "image", "reset", "button"];
const groupOf = (e) => { const name = attr(e, "name"), form = formOf(e); return name ? host.query(host.rootOf(e), "input", true).filter((r) => r.type === "radio" && attr(r, "name") === name && formOf(r) === form) : [e]; };
/** Where the caret is: shared by `<input>` and `<textarea>`. */
const spanIn = (e) => { const n = e.value.length, c = CARET.get(e); return c === undefined ? [0, 0, "none"] : [Math.min(c[0], n), Math.min(c[1], n), c[2]]; }, telling = new Set();
/** Moves it. That is told a little later, and once however often it moved. */
const span = (e, a, b, d = "none") => {
  const was = spanIn(e), n = e.value.length; b = Math.min(b, n); a = Math.min(a, b); d = d === "forward" || d === "backward" ? d : "none"; CARET.set(e, [a, b, d]);
  if ((was[0] !== a || was[1] !== b || was[2] !== d) && !telling.has(e)) { telling.add(e); host.setTimer(() => { telling.delete(e); host.fire(e, "select", { bubbles: true }); }, 0, false); }
};
const caretToEnd = (e, was) => { const v = e.value; if (v !== was) CARET.set(e, [v.length, v.length, "none"]); };
const caret = (C, works) => {
  const need = (e, name) => { if (!works(e)) throw fault("InvalidStateError", `Failed to execute '${name}' on '${C.name}': The input element's type ('${e.type}') does not support selection.`); };
  host.mix(C, {
    get selectionStart() { return works(this) ? spanIn(this)[0] : null; }, set selectionStart(v) { need(this, "selectionStart"); const c = spanIn(this); v >>>= 0; span(this, v, Math.max(v, c[1]), c[2]); },
    get selectionEnd() { return works(this) ? spanIn(this)[1] : null; }, set selectionEnd(v) { need(this, "selectionEnd"); const c = spanIn(this); span(this, c[0], v >>> 0, c[2]); },
    get selectionDirection() { return works(this) ? spanIn(this)[2] : null; }, set selectionDirection(v) { need(this, "selectionDirection"); const c = spanIn(this); span(this, c[0], c[1], String(v)); },
    setSelectionRange(a, b, d = undefined) { need(this, "setSelectionRange"); span(this, a >>> 0, b >>> 0, d); }, select() { if (works(this)) span(this, 0, this.value.length); },
    setRangeText(text, from = undefined, to = undefined, mode = "preserve") {
      if (arguments.length === 0) throw new TypeError(`Failed to execute 'setRangeText' on '${C.name}': 1 argument required, but only 0 present.`);
      need(this, "setRangeText"); text = String(text); const v = this.value, [s, e, d] = spanIn(this); from = from === undefined ? s : from >>> 0; to = to === undefined ? e : to >>> 0;
      if (from > to) throw fault("IndexSizeError", "The provided start value is larger than the end value.");
      from = Math.min(from, v.length); to = Math.min(to, v.length); VALUE.set(this, v.slice(0, from) + text + v.slice(to)); const end = from + text.length, by = text.length - (to - from);
      if (mode === "select") span(this, from, end); else if (mode === "start") span(this, from, from); else if (mode === "end") span(this, end, end);
      else span(this, s > to ? s + by : s > from ? from : s, e > to ? e + by : e > from ? end : e, d);
    },
  });
};
host.caret = CARET; host.span = span;
const stepBy = function (n, by) { const s = +attr(this, "step") > 0 ? +attr(this, "step") : 1; const low = numberOf(this.type, attr(this, "min") ?? ""), high = numberOf(this.type, attr(this, "max") ?? ""); let v = (this.valueAsNumber || 0) + n * by * s; if (low !== null) v = Math.max(v, low); if (high !== null) v = Math.min(v, high); VALUE.set(this, clean(this.type, plain(v), this)); };
// Like a key that writes, these go past a setter that a script has put on the element: React looks at that one to tell its own changes from the user's.
/** Moves a slider and answers whether it went anywhere. */
const slide = (e, n) => { const was = e.value, now = slid(e, n); if (now === was) return false; VALUE.set(e, now); return true; };
host.slide = slide; host.trackOf = track;
class HTMLInputElement extends HTMLElement {
  get type() { const t = (attr(this, "type") ?? "text").toLowerCase(); return TYPES.includes(t) ? t : "text"; } set type(v) { setAttr(this, "type", String(v)); }
  get value() { const t = this.type; if (t === "file") { const f = FILES.get(this); return f?.length ? "C:\\fakepath\\" + f[0].name : ""; } if (/^(hidden|submit|image|reset|button)$/.test(t)) return attr(this, "value") ?? ""; if (t === "checkbox" || t === "radio") return attr(this, "value") ?? "on"; return clean(t, VALUE.has(this) ? VALUE.get(this) : attr(this, "value") ?? "", this); }
  set value(v) { v = v === null ? "" : String(v); const t = this.type; if (t === "file") { if (v !== "") throw fault("InvalidStateError", "Failed to set the 'value' property on 'HTMLInputElement': This input element accepts a filename, which may only be programmatically set to the empty string."); FILES.set(this, host.fileList([])); return; } if (/^(hidden|submit|image|reset|button|checkbox|radio)$/.test(t)) { setAttr(this, "value", v); return; } const was = this.value; VALUE.set(this, clean(t, v, this)); caretToEnd(this, was); }
  get checked() { return CHECKED.has(this) ? CHECKED.get(this) : has(this, "checked"); } set checked(v) { check(this, !!v); }
  get indeterminate() { return MIXED.get(this) === true; } set indeterminate(v) { MIXED.set(this, !!v); }
  get files() { return this.type === "file" ? FILES.get(this) ?? FILES.set(this, host.fileList([])) : null; } set files(v) { if (this.type === "file" && v) FILES.set(this, v); }
  get valueAsNumber() { return numberOf(this.type, this.value) ?? NaN; } set valueAsNumber(v) { this.value = /^(number|range)$/.test(this.type) ? String(v) : new Date(v).toISOString().slice(0, 10); } get valueAsDate() { const n = /^(date|month|week|time)$/.test(this.type) ? numberOf(this.type, this.value) : null; return n === null ? null : new Date(n); } set valueAsDate(v) { this.value = v === null ? "" : v.toISOString().slice(0, 10); }
  get width() { return integer(attr(this, "width")) ?? 0; } set width(v) { setAttr(this, "width", String(v)); } get height() { return integer(attr(this, "height")) ?? 0; } set height(v) { setAttr(this, "height", String(v)); } get list() { const id = attr(this, "list"); return id === null ? null : host.byId(host.rootOf(this), id); }
  stepUp(n = 1) { call(stepBy, this, n, 1); } stepDown(n = 1) { call(stepBy, this, n, -1); } showPicker() { if (this.type === "file" && !isDisabled(this)) host.onFilesWanted?.(this); }
}
const check = (e, v) => { if (v && e.type === "radio") for (const r of groupOf(e)) if (r !== e) CHECKED.set(r, false); CHECKED.set(e, v); };
const TEXTUAL = /^(text|search|tel|url|password)$/;
control(HTMLInputElement); caret(HTMLInputElement, (e) => TEXTUAL.test(e.type));
kind(HTMLInputElement, "input", { text: "name placeholder pattern min max step accept alt dirName defaultValue:value formTarget align useMap", bool: "disabled required readOnly multiple defaultChecked:checked formNoValidate", url: "src formAction", int: [["maxLength", -1], ["minLength", -1]], size: [["size", 20, 1]], one: [["formMethod", ["get", "post", "dialog"]], ["formEnctype", ["application/x-www-form-urlencoded", "multipart/form-data", "text/plain"]]] }); mirror(HTMLInputElement, "text", "autocomplete");
class HTMLTextAreaElement extends HTMLElement { get type() { return "textarea"; } get value() { return (VALUE.has(this) ? VALUE.get(this) : host.text(this)).replace(/\r\n?/g, "\n"); } set value(v) { const was = this.value; VALUE.set(this, v === null ? "" : String(v)); caretToEnd(this, was); } get defaultValue() { return host.text(this); } set defaultValue(v) { this.textContent = v; } get textLength() { return this.value.length; } }
control(HTMLTextAreaElement); caret(HTMLTextAreaElement, () => true); kind(HTMLTextAreaElement, "textarea", { text: "name placeholder wrap dirName autocomplete", bool: "disabled required readOnly", int: [["maxLength", -1], ["minLength", -1]], size: [["cols", 20, 1], ["rows", 2, 1]] });
class HTMLButtonElement extends HTMLElement {} control(HTMLButtonElement); kind(HTMLButtonElement, "button", { text: "name value formTarget", bool: "disabled formNoValidate", url: "formAction", one: [["type", ["submit", "reset", "button"], "submit"], ["formMethod", ["get", "post", "dialog"]], ["formEnctype", ["application/x-www-form-urlencoded", "multipart/form-data", "text/plain"]]] });
class HTMLLabelElement extends HTMLElement { get control() { const id = attr(this, "for"); if (id !== null) { const e = host.byId(host.rootOf(this), id); return e !== null && isLabelable(e) ? e : null; } return host.query(this, "*", true).find(isLabelable) ?? null; } get form() { return this.control === null ? null : formOf(this.control); } }
const isLabelable = (e) => isHtml(e, ...LABELABLE) && !(isHtml(e, "input") && e.type === "hidden"); kind(HTMLLabelElement, "label", { text: "htmlFor:for" });
class HTMLFieldSetElement extends HTMLElement { get type() { return "fieldset"; } get elements() { return liveList(() => listed(this)); } } control(HTMLFieldSetElement); kind(HTMLFieldSetElement, "fieldset", { text: "name", bool: "disabled" });
class HTMLLegendElement extends HTMLElement { get form() { const p = parentElement(this); return isHtml(p, "fieldset") ? formOf(p) : null; } } kind(HTMLLegendElement, "legend", { text: "align" });
class HTMLOutputElement extends HTMLElement { get type() { return "output"; } get value() { return host.text(this); } set value(v) { this.textContent = v; } get defaultValue() { return host.text(this); } } control(HTMLOutputElement); kind(HTMLOutputElement, "output", { text: "name", tokens: "htmlFor:for" });
const real = (e, a, by) => { const v = attr(e, a), n = v === null || v.trim() === "" ? NaN : +v; return Number.isFinite(n) ? n : by; };
class HTMLProgressElement extends HTMLElement { get max() { const m = real(this, "max", 1); return m > 0 ? m : 1; } set max(v) { setAttr(this, "max", String(+v)); } get value() { return Math.min(Math.max(real(this, "value", 0), 0), this.max); } set value(v) { setAttr(this, "value", String(+v)); } get position() { return has(this, "value") ? this.value / this.max : -1; } get labels() { return labelsOf(this); } } kind(HTMLProgressElement, "progress");
class HTMLMeterElement extends HTMLElement { get min() { return real(this, "min", 0); } set min(v) { setAttr(this, "min", String(+v)); } get max() { return Math.max(real(this, "max", 1), this.min); } set max(v) { setAttr(this, "max", String(+v)); } get value() { return Math.min(Math.max(real(this, "value", 0), this.min), this.max); } set value(v) { setAttr(this, "value", String(+v)); } get low() { return real(this, "low", this.min); } get high() { return real(this, "high", this.max); } get optimum() { return real(this, "optimum", (this.min + this.max) / 2); } get labels() { return labelsOf(this); } } kind(HTMLMeterElement, "meter");

// Select and option

/** The options of a select, also inside wrappers, but not inside another list or group of groups. */
const optionsOf = (s, inGroup = false, out = []) => { for (const e of elementsIn(s)) { if (isHtml(e, "option")) out.push(e); else if (!isHtml(e, "select", "datalist", "hr") && !(inGroup && isHtml(e, "optgroup"))) optionsOf(e, inGroup || isHtml(e, "optgroup"), out); } return out; };
const selectOf = (o) => { let group = false; for (let p = parentElement(o); p !== null; p = parentElement(p)) { if (isHtml(p, "select")) return p; if (isHtml(p, "datalist", "option", "hr")) return null; if (isHtml(p, "optgroup")) { if (group) return null; group = true; } } return null; };
/** A drop-down always shows something: without a choice, the first option that can be chosen. */
const chosen = (s) => {
  const all = optionsOf(s), on = all.filter((o) => SELECTED.has(o) ? SELECTED.get(o) : has(o, "selected"));
  if (has(s, "multiple")) return on;
  if (on.length) { let best = on[on.length - 1]; for (const o of on) if (LAST.get(s) === o) best = o; return [best]; }
  if (LAST.get(s) === NONE || s.size > 1) return [];
  const first = all.find((o) => !isDisabled(o));
  return first === undefined ? [] : [first];
};
const LAST = field(), NONE = {};
class HTMLOptionElement extends HTMLElement { get value() { return attr(this, "value") ?? this.text; } set value(v) { setAttr(this, "value", String(v)); } get text() { return host.text(this).replace(/[\t\n\f\r ]+/g, " ").trim(); } set text(v) { this.textContent = v; } get label() { return attr(this, "label") || this.text; } set label(v) { setAttr(this, "label", String(v)); } get index() { const s = selectOf(brand(this, "option")); return s === null ? 0 : optionsOf(s).indexOf(this); } get form() { const s = selectOf(this); return s === null ? null : formOf(s); }
  get selected() { const s = selectOf(this); return s === null ? (SELECTED.has(this) ? SELECTED.get(this) : has(this, "selected")) : chosen(s).includes(this); } set selected(v) { const s = selectOf(this); if (v && s !== null && !has(s, "multiple")) { choose(s, this); return; } SELECTED.set(this, !!v); if (s !== null && !v && LAST.get(s) === this) LAST.set(s, undefined); } }
kind(HTMLOptionElement, "option", { bool: "disabled defaultSelected:selected" });
const choose = host.choose = (s, option) => { for (const o of optionsOf(s)) SELECTED.set(o, o === option); LAST.set(s, option ?? NONE); };
class HTMLOptGroupElement extends HTMLElement {} kind(HTMLOptGroupElement, "optgroup", { bool: "disabled", text: "label" });
class HTMLOptionsCollection extends HTMLCollection {
  add(o, before = null) { OWNER_SELECT.get(this).add(o, before); } remove(i) { OWNER_SELECT.get(this).remove(i); }
}
platform(HTMLOptionsCollection);
const OWNER_SELECT = field(), OPTIONS = field(), CHOSEN = field();
class HTMLSelectElement extends HTMLElement {
  get type() { return has(this, "multiple") ? "select-multiple" : "select-one"; }
  get options() { let l = OPTIONS.get(this); if (l === undefined) { const inner = liveList(() => optionsOf(this), HTMLOptionsCollection); OWNER_SELECT.set(inner, this); l = new Proxy(inner, { get: (t, k) => k === "selectedIndex" ? this.selectedIndex : t[k], set: (t, k, v) => { if (k === "length") { const all = optionsOf(this); for (let i = all.length - 1; i >= v; i--) host.remove(all[i]); for (let i = all.length; i < v; i++) this.appendChild(host.ownerOf(this).createElement("option")); } else if (k === "selectedIndex") this.selectedIndex = v; else if (String(+k >>> 0) === k) putOption(this, +k, v); return true; } }); OWNER_SELECT.set(l, this); host.shareList(l, inner); OPTIONS.set(this, l); } return l; }
  get selectedOptions() { return CHOSEN.get(this) ?? CHOSEN.set(this, host.freshList(() => chosen(this))); }
  get selectedIndex() { const o = chosen(this)[0]; return o === undefined ? -1 : optionsOf(this).indexOf(o); } set selectedIndex(i) { choose(this, optionsOf(this)[i | 0]); }
  get value() { return chosen(this)[0]?.value ?? ""; } set value(v) { v = String(v); choose(this, optionsOf(this).find((o) => o.value === v)); }
  get length() { return optionsOf(brand(this, "select")).length; } set length(v) { brand(this, "select"); v = v >>> 0; if (v <= 100000) this.options.length = v; }
  item(i) { brand(this, "select"); if (arguments.length === 0) throw new TypeError("Failed to execute 'item' on 'HTMLSelectElement': 1 argument required, but only 0 present."); i = i >>> 0; return optionsOf(this)[i] ?? null; }
  namedItem(n) { brand(this, "select"); if (arguments.length === 0) throw new TypeError("Failed to execute 'namedItem' on 'HTMLSelectElement': 1 argument required, but only 0 present."); n = `${n}`; return this.options.namedItem(n); }
  add(o, before = null) { brand(this, "select"); if (!isHtml(o, "option", "optgroup")) throw new TypeError("Failed to execute 'add' on 'HTMLSelectElement': The provided value is not of type '(HTMLOptGroupElement or HTMLOptionElement)'."); let at = before ?? null; if (at !== null && !(isObject(at) && host.isNode(at) && host.kind(at) === 1 && host.space(at) === 0 && !host.NAMESPACE.has(at))) at = optionsOf(this)[at | 0] ?? null; else if (at !== null && (at === this || !host.holds(this, at))) throw fault("NotFoundError", "Failed to execute 'add' on 'HTMLSelectElement': The node before which the new node is to be inserted is not a child of this node."); (at === null ? this : host.parent(at)).insertBefore(o, at); }
  remove(...a) { brand(this, "select"); if (a.length === 0) return void host.remove(this); const i = a[0] | 0, o = optionsOf(this)[i]; if (o) host.remove(o); } showPicker() {}
  [Symbol.iterator]() { return optionsOf(this)[Symbol.iterator](); }
}
const putOption = (s, i, o) => { const all = optionsOf(s); if (o === null || o === undefined) { if (all[i]) host.remove(all[i]); return; } while (optionsOf(s).length < i) s.appendChild(host.ownerOf(s).createElement("option")); if (all[i]) s.replaceChild(o, all[i]); else s.appendChild(o); };
control(HTMLSelectElement); kind(HTMLSelectElement, "select", { text: "name autocomplete", bool: "disabled multiple required", size: "size" });
/** `select[0]` reads an option, like an array. Only the first ones, which is what old code uses. */
for (let i = 0; i < 64; i++) defineProperty(HTMLSelectElement.prototype, i, { get() { return optionsOf(this)[i]; }, set(v) { putOption(this, i, v); }, configurable: true });

// Forms

const listed = (root, form) => host.query(form === undefined ? root : host.rootOf(form), "button, fieldset, input, object, output, select, textarea", true).filter((e) => !(isHtml(e, "input") && e.type === "image") && (form === undefined || formOf(e) === form));
class RadioNodeList extends NodeList { get value() { for (const e of this) if (isHtml(e, "input") && e.type === "radio" && e.checked) return e.value; return ""; } set value(v) { for (const e of this) if (isHtml(e, "input") && e.type === "radio" && e.value === String(v)) { e.checked = true; return; } } } platform(RadioNodeList);
class HTMLFormControlsCollection extends HTMLCollection { namedItem(name) { name = String(name); const found = name === "" ? [] : host.itemsOf(this).filter((e) => attr(e, "id") === name || attr(e, "name") === name); return found.length === 0 ? null : found.length === 1 ? found[0] : host.nodeList(found, RadioNodeList); } } platform(HTMLFormControlsCollection);
const elementsOf = cachedLive(field(), (f) => listed(f, f), HTMLFormControlsCollection);
class HTMLFormElement extends HTMLElement {
  get elements() { return elementsOf(this); } get length() { return elementsOf(this).length; }
  get action() { const v = attr(this, "action"); return v ? resolve(v, this) : host.ownerOf(this).URL; } set action(v) { setAttr(this, "action", String(v)); }
  submit() { send(this, null); }
  requestSubmit(button = null) { if (button !== null && formOf(button) !== this) throw fault("NotFoundError", "The specified element is not owned by this form element."); trySubmit(this, button); }
  reset() { if (!host.fire(this, "reset", { bubbles: true, cancelable: true })) return; for (const e of listed(this, this)) resetControl(e); }
  checkValidity() { return listed(this, this).map((e) => typeof e.checkValidity !== "function" || e.checkValidity()).every(Boolean); } reportValidity() { return this.checkValidity(); }
  [Symbol.iterator]() { return elementsOf(this)[Symbol.iterator](); }
}
const METHODS = ["get", "post", "dialog"], ENCODINGS = ["application/x-www-form-urlencoded", "multipart/form-data", "text/plain"];
kind(HTMLFormElement, "form", { text: "name target acceptCharset:accept-charset autocomplete rel", bool: "noValidate", one: [["method", METHODS, "get"], ["enctype", ENCODINGS, ENCODINGS[0]], ["encoding:enctype", ENCODINGS, ENCODINGS[0]]] });
// `form.email` and `form[0]` find controls. Such names are looked up last, below the class.
const formProto = new Proxy(create(HTMLFormElement.prototype), { get(t, k, form) { if (k in t) return Reflect.get(t, k, form); if (typeof k !== "string" || !host.isNode(form)) return undefined; const all = elementsOf(form); return String(+k >>> 0) === k ? all[+k] : all.namedItem(k) ?? undefined; }, has(t, k) { return k in t; } });
/** A form as a handler sees it: the names of its fields count. */
host.withFields = (form) => new Proxy(form, { has: (t, k) => k in t || typeof k === "string" && elementsOf(t).namedItem(k) !== null, get(t, k) { const v = t[k]; return typeof v === "function" ? v.bind(t) : v; }, set(t, k, v) { t[k] = v; return true; } });
const resetControl = (e) => { if (isHtml(e, "input", "textarea")) { host.forget(e, [VALUE, CHECKED, CARET, FILES, TYPED, MIXED]); } else if (isHtml(e, "select")) { host.forget(e, [LAST]); for (const o of optionsOf(e)) host.forget(o, [SELECTED]); } };
const trySubmit = (form, button) => { if (!host.isConnected(form) || !host.maySubmit(form)) return; if (!has(form, "novalidate") && !(button && has(button, "formnovalidate")) && !form.checkValidity()) return; if (host.fire(form, "submit", { bubbles: true, cancelable: true, submitter: button }, window.SubmitEvent)) send(form, button); };
/** What custom elements have said is their value, and whether any has. */
const GIVEN = field(); let isAnyGiven = false;
const senders = (form) => { const all = listed(form, form); if (!isAnyGiven) return all; const known = new Set(all); return host.query(host.rootOf(form), "*", true).filter((e) => known.has(e) || GIVEN.has(e) && formOf(e) === form); };
/** The name and value pairs a form sends. */
host.entriesOf = (form, button) => {
  const out = [];
  for (const e of senders(form)) {
    const name = attr(e, "name"), type = e.type, given = GIVEN.get(e);
    if (given !== undefined) { if (has(e, "disabled") || given === null) continue; if (Array.isArray(given)) out.push(...given); else if (name) out.push([name, given]); continue; }
    if (!name || isDisabled(e) || above(e, (p) => isHtml(p, "datalist"))) continue;
    if (isHtml(e, "button") || /^(submit|reset|button|image)$/.test(type)) { if (e === button) out.push([name, e.value]); }
    else if (isHtml(e, "select")) for (const o of chosen(e)) { if (!isDisabled(o)) out.push([name, o.value]); }
    else if (type === "checkbox" || type === "radio") { if (e.checked) out.push([name, e.value]); }
    else if (type === "file") { const f = [...e.files]; if (f.length) for (const x of f) out.push([name, x]); else out.push([name, new window.File([], "", { type: "application/octet-stream" })]); }
    else if (isHtml(e, "input", "textarea")) out.push([name, e.value]);
  }
  return out;
};
/** The field `_charset_` is filled in by the browser if nobody can see it. */
host.isHidden = (form, name) => listed(form, form).some((e) => attr(e, "name") === name && e.type === "hidden");
const send = (form, button) => {
  const own = (a) => button !== null && has(button, "form" + a) ? button : form, method = own("method") === form ? form.method : button.formMethod || "get";
  if (method === "dialog") { above(form, (p) => isHtml(p, "dialog"))?.close(button?.value); return; }
  if (!host.maySubmit(form)) return;
  const data = new window.FormData(form, button), action = button !== null && attr(button, "formaction") ? button.formAction : form.action, target = (own("target") === form ? form.target : button.formTarget) || "";
  host.submitForm(form, { method, action, target, encoding: own("enctype") === form ? form.enctype : button.formEnctype || ENCODINGS[0], data });
};

// What a click does

const activates = (e) => { if (host.space(e) !== 0) return false; const n = nameOf(e); return (n === "a" || n === "area") && has(e, "href") || n === "button" || n === "input" || n === "label" || n === "summary"; };
const actor = (target) => { for (let e = target; e !== null && host.isNode(e); e = host.parent(e)) if (host.kind(e) === 1 && activates(e)) return e; return null; };
host.activate = (target, event) => {
  if (event.type !== "click" || !host.isNode(target)) return undefined;
  const e = actor(target);
  if (e === null || isDisabled(e)) return undefined;
  if (isHtml(e, "input")) {
    if (e.type === "checkbox") { const old = e.checked, mixed = e.indeterminate; CHECKED.set(e, !old); MIXED.set(e, false); return { e, undo: () => { CHECKED.set(e, old); MIXED.set(e, mixed); }, changed: true }; }
    if (e.type === "radio") { const old = groupOf(e).find((r) => r.checked); check(e, true); return { e, undo: () => { CHECKED.set(e, false); if (old) check(old, true); }, changed: old !== e }; }
  }
  return { e };
};
host.settle = (target, event, before, proceed) => {
  if (before === undefined) return;
  const { e, undo, changed } = before;
  if (!proceed) { undo?.(); return; }
  if (undo !== undefined) { if (changed && host.isConnected(e)) { host.fire(e, "input", { bubbles: true, composed: true }); host.fire(e, "change", { bubbles: true }); } return; }
  const n = nameOf(e);
  if (n === "label") { const c = e.control; if (c !== null && c !== target && !host.holds(c, target) && !isDisabled(c)) { focusOn(c); c.click(); } }
  else if (n === "summary") { const p = parentElement(e); if (isHtml(p, "details") && elementsIn(p).find((x) => isHtml(x, "summary")) === e) p.open = !p.open; }
  else if (n === "a" || n === "area") host.followLink(e, event);
  else if (isHtml(e, "input") && e.type === "file") host.onFilesWanted?.(e);
  else { const form = isHtml(e, "button") && has(e, "commandfor") ? null : formOf(e), type = e.type; if (form !== null && (type === "submit" || type === "image")) trySubmit(form, e); else if (form !== null && type === "reset") form.reset(); else host.obey(e); }
};
/** Enter in a text field presses the first submit button. */
host.submitImplicitly = (e) => { const form = formOf(e); if (form === null) return; const button = listed(form, form).find((b) => b.type === "submit"); if (button) { if (!isDisabled(button)) button.click(); } else trySubmit(form, null); };

// Custom elements that act as controls

class ElementInternals {
  #e; #validity = {}; #message = ""; #states = new Set();
  constructor(e, key) { if (key !== KEY) throw new TypeError("Illegal constructor"); this.#e = e; }
  get shadowRoot() { return host.SHADOW.get(this.#e) ?? null; } get form() { return formOf(this.#e); } get labels() { return labelsOf(this.#e); } get states() { return this.#states; } setFormValue(v) { isAnyGiven = true; GIVEN.set(this.#e, v === undefined || v === null ? null : v instanceof window.FormData ? [...v] : v instanceof window.File ? v : String(v)); } setValidity(f = {}, m = "") { this.#validity = f; this.#message = m; } get validity() { return { valid: !Object.values(this.#validity).some(Boolean), ...this.#validity }; } get validationMessage() { return this.#message; } get willValidate() { return true; } checkValidity() { return this.validity.valid; } reportValidity() { return this.validity.valid; }
}
platform(ElementInternals);

// Making elements with `new`

const maker = (name, C, build) => { const f = { [name]: function (...a) { if (new.target === undefined) throw new TypeError(`Failed to construct '${name}': Please use the 'new' operator, this DOM object constructor cannot be called as a function.`); const e = document.createElement(C); build(e, ...a); return e; } }[name]; f.prototype = PROTOS[C]; expose({ [name]: f }); };
maker("Image", "img", (e, w, h) => { if (w !== undefined) e.width = w; if (h !== undefined) e.height = h; });
maker("Audio", "audio", (e, src) => { e.preload = "auto"; if (src !== undefined) e.src = src; });
maker("Option", "option", (e, text = "", value = undefined, isDefault = false, isOn = false) => { if (text !== "") e.textContent = text; if (value !== undefined) e.setAttribute("value", value); if (isDefault) e.defaultSelected = true; if (isOn) SELECTED.set(e, true); });

// SVG and MathML: enough for scripts that build icons and charts

const ANIMATED = new WeakMap();
class SVGAnimatedString { get baseVal() { const [e, name] = ANIMATED.get(this); return attr(e, name) ?? ""; } set baseVal(v) { const [e, name] = ANIMATED.get(this); setAttr(e, name, String(v)); } get animVal() { return this.baseVal; } } platform(SVGAnimatedString);
class SVGAnimatedLength { get baseVal() { const [e, name] = ANIMATED.get(this), text = attr(e, name) ?? "0", value = parseFloat(text) || 0; return { value, valueInSpecifiedUnits: value, valueAsString: text, unitType: 1, convertToSpecifiedUnits() {}, newValueSpecifiedUnits(_, v) { setAttr(e, name, String(v)); } }; } get animVal() { return this.baseVal; } } platform(SVGAnimatedLength);
const animated = (e, name, C = SVGAnimatedString) => { const v = host.create(C.prototype); ANIMATED.set(v, [e, name]); return v; };
class SVGElement extends Element { get style() { return host.styleOf(this); } set style(v) { setAttr(this, "style", String(v)); } get dataset() { return DATASET.get(this) ?? DATASET.set(this, new Proxy(host.create(DOMStringMap.prototype), datasetHandler(this))); } get className() { return animated(this, "class"); } get ownerSVGElement() { return above(this, (p) => nameOf(p) === "svg"); } get viewportElement() { return this.ownerSVGElement; } focus() {} blur() {} get tabIndex() { return integer(attr(this, "tabindex")) ?? -1; } }
host.handlers(SVGElement.prototype, host.EVENT_NAMES); platform(SVGElement);
/** The box of a shape in its own numbers, then the matrix from those to the page if it is shown. */
const shapeOf = (e) => { if (!host.isConnected(e)) return [0, 0, 0, 0]; host.flatOf(e); return host.shapeAt(e); };
const toPage = (e) => { const m = shapeOf(e).slice(4); return m.length === 0 ? null : new window.DOMMatrix(m); };
class SVGGraphicsElement extends SVGElement {
  getBBox() { const [x, y, width, height] = shapeOf(this); return new window.DOMRect(x, y, width, height); }
  /** To the window of the closest `svg` around, and to that of the page. */
  getCTM() {
    const m = toPage(this), near = this.ownerSVGElement ?? this; if (m === null || nameOf(near) !== "svg") return null;
    if (near !== this && near.ownerSVGElement !== null) return toPage(host.parentElement(near)).inverse().multiply(m);
    const r = host.boxAt(near) ?? [0, 0], room = (side) => lengthIn(near, `border-${side}-width`) + lengthIn(near, `padding-${side}`);
    m.e -= r[0] + room("left"); m.f -= r[1] + room("top"); return m;
  }
  getScreenCTM() { const m = toPage(this); if (m !== null) { const s = host.scrollOf(this); m.e -= s.x; m.f -= s.y; } return m; }
} platform(SVGGraphicsElement);
const lengthIn = (e, name) => parseFloat(window.getComputedStyle(e).getPropertyValue(name)) || 0;
class SVGSVGElement extends SVGGraphicsElement { createSVGPoint() { return new window.DOMPoint(); } createSVGRect() { return new window.DOMRect(); } createSVGMatrix() { return new window.DOMMatrix(); } getElementById(id) { return host.byId(this, id); } } platform(SVGSVGElement);
const along = (e, far) => { shapeOf(e); return host.along(e, far); };
class SVGGeometryElement extends SVGGraphicsElement {
  getTotalLength() { return along(this, 0)[0]; } getPointAtLength(far) { const [, x, y] = along(this, +far || 0); return new window.DOMPoint(x, y); }
} platform(SVGGeometryElement);
class SVGTextContentElement extends SVGGraphicsElement { getComputedTextLength() { return shapeOf(this)[2]; } } platform(SVGTextContentElement);
const SVG_PROTOS = { svg: SVGSVGElement.prototype };
for (const [name, names, Base] of [["SVGGElement", "g", SVGGraphicsElement], ["SVGPathElement", "path", SVGGeometryElement], ["SVGCircleElement", "circle", SVGGeometryElement], ["SVGRectElement", "rect", SVGGeometryElement], ["SVGLineElement", "line", SVGGeometryElement], ["SVGEllipseElement", "ellipse", SVGGeometryElement], ["SVGPolygonElement", "polygon", SVGGeometryElement], ["SVGPolylineElement", "polyline", SVGGeometryElement], ["SVGTextElement", "text", SVGTextContentElement], ["SVGTSpanElement", "tspan", SVGTextContentElement], ["SVGUseElement", "use", SVGGraphicsElement], ["SVGImageElement", "image", SVGGraphicsElement], ["SVGForeignObjectElement", "foreignObject", SVGGraphicsElement], ["SVGAElement", "a", SVGGraphicsElement], ["SVGDefsElement", "defs", SVGGraphicsElement], ["SVGSymbolElement", "symbol", SVGElement], ["SVGStyleElement", "style", SVGElement], ["SVGTitleElement", "title", SVGElement]]) { const C = { [name]: class extends Base {} }[name]; platform(C); SVG_PROTOS[names] = C.prototype; }
class MathMLElement extends Element { get style() { return host.styleOf(this); } } host.handlers(MathMLElement.prototype, host.EVENT_NAMES); platform(MathMLElement);

const KNOWN = new Set("abbr acronym address article aside b basefont bdi bdo big center cite code dd dfn dt em figcaption figure footer header hgroup i kbd main mark nav nobr noembed noframes noscript plaintext rb rp rt rtc ruby s samp search section small strike strong sub summary sup tt u var wbr".split(" "));
const Unknown = window.HTMLUnknownElement.prototype;
host.setProto("element", HTMLElement.prototype);
host.setHook("adopt", (node) => {
  if (host.kind(node) !== 1) { host.adoptOther(node); return; }
  const space = host.space(node), name = nameOf(node);
  if (space === 0) { if (name === "form") setPrototypeOf(node, formProto); else { const p = PROTOS[name]; if (p !== undefined) setPrototypeOf(node, p); else if (!KNOWN.has(name) && !/^[a-z][^A-Z]*-/.test(name)) setPrototypeOf(node, Unknown); } }
  else setPrototypeOf(node, space === 1 ? SVG_PROTOS[name] ?? SVGElement.prototype : MathMLElement.prototype);
});
// The state of controls goes along with a copy.
host.onClone = host.onCloneDocument = (from, to) => { if (host.hasOtherSpaces || host.prefixes) { const a = host.query(from, "*", true), b = host.query(to, "*", true); if (host.kind(from) === 1) { a.push(from); b.push(to); } for (let i = 0; i < b.length; i++) { const known = host.NS.get(a[i]); if (known !== undefined) host.NS.set(b[i], new Map(known)); if (host.PREFIXED.has(a[i])) { host.PREFIXED.set(b[i], true); setPrototypeOf(b[i], Object.getPrototypeOf(a[i])); } if (host.NAMESPACE.has(a[i])) { host.NAMESPACE.set(b[i], host.NAMESPACE.get(a[i])); setPrototypeOf(b[i], Object.getPrototypeOf(a[i])); } } } if (host.kind(from) === 9) { const i = host.infoOf(from); host.docInfo.set(to, { url: i.url, type: i.type, isHtml: i.isHtml, mode: from.compatMode, roots: i.roots, ready: "complete" }); host.setQuirky(to, host.isQuirky(from)); setPrototypeOf(to, Object.getPrototypeOf(from)); for (const n of [to, ...host.query(to, "*", true)]) host.own(n, to); for (const s of host.byTag(to, "script")) host.started.set(s, true); } const a = [from, ...host.query(from, "input, textarea, script", true)], b = [to, ...host.query(to, "input, textarea, script", true)]; for (let i = 0; i < b.length; i++) for (const f of [VALUE, CHECKED, MIXED, host.started]) if (f.has(a[i])) f.set(b[i], f.get(a[i])); };
Object.assign(host, { isHtml, above, parentElement, VALUE, CHECKED, FILES, optionsOf, focusOn, HTMLElement });
})
