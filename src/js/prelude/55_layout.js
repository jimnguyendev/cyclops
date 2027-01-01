// A rough layout: where things would be, near enough to click on them.
//
// Blocks stack, text wraps by an estimate of its width, rows of flex and tables share the space.
// Letters have the widths of the usual fonts, so sizes are near those of a real browser.
// Everything is worked out at once when a script first asks, and kept until something changes.
(function (host, window) {
"use strict";
const { platform, field, def, fault, isObject, call, view, specified, lengthOf, fontSize } = host;
const { document, EventTarget } = window;
const TEXT = 3, ELEMENT = 1;
/** The children as they are shown: a shadow tree instead of the element's own, and what fills a slot. */
const childrenOf = host.shown = (n) => { if (host.kind(n) === ELEMENT) { const s = host.SHADOW.get(n); if (s !== undefined) return host.children(s); if (host.name(n) === "slot") { const l = n.assignedNodes(); if (l.length) return l; } } return host.children(n); };

// Everything is worked out in `src/layout`. Boxes hold until the page or the window changes.

// The page in a frame is laid out by itself, in a window of its own.

const SCROLLED = field(), START = { x: 0, y: 0 };
/** The document that something is in. */
const docOf = (n) => host.hasFrames ? host.ownerOf(n) : document;
/** How far the window is scrolled that a node is in. */
const scrollOf = host.scrollOf = (n) => { const d = docOf(n); return d === document ? host.scroll : SCROLLED.get(d) ?? START; };
/** The size of the window that a document is in. Nothing if it is not shown. */
const windowAt = host.windowAt = (d) => {
  if (d === document) return view; const { frame } = host.infoOf(d);
  return frame === undefined || frame.document !== d || boxOf(frame.element) === undefined ? undefined : host.contentSize(frame.element);
};
/** `laying` goes up while a layout runs, and `runs` is the number of the last one. */
let laying = 0, runs = 0;
const layout = (d = document) => { laying++; try { return laidOut(d); } finally { laying--; } };
/** Runs the layout of the page that `e` is in, unless this is asked by the layout itself. */
host.settleLayout = (e) => { const d = docOf(e); if (laying === 0 && (d === document || windowAt(d) !== undefined)) layout(d); };
const laidOut = (d) => {
  if (d === document) {
    const run = () => { host.indexStyles(); return host.askStyle(host.runLayout, view.width, view.height, host.scroll.x, host.scroll.y); };
    // What `@container` changes is known only after a layout. It is no change that a transition starts from.
    host.indexStyles(); if (host.asksContainers) run();
    host.motionsAt?.(null); host.sampleLayout?.(); let now = run(); if (host.sampledBlindly?.()) { host.sampleLayout(); now = run(); } if (now !== runs) { runs = now; host.onLayout(); } return;
  }
  const w = windowAt(d), s = scrollOf(d); host.indexStyles(d); return host.askStyle(host.runLayout, w.width, w.height, s.x, s.y, d);
};
/** Where an element is on the page, or `undefined` if it is not shown. */
const boxAt = (e) => { const b = host.boxAt(e); return b === undefined ? undefined : { x: b[0], y: b[1], width: b[2], height: b[3], scroll: b[4] }; };
/** The pieces of a text, one for each line. `at` and `length` count characters. */
const spotsAt = (n) => { const all = host.spotsAt(n), out = []; for (let i = 0; i < all.length; i += 7) out.push({ x: all[i], y: all[i + 1], width: all[i + 2], height: all[i + 3], at: all[i + 4], length: all[i + 5], isBack: all[i + 6] === 1 }); return out; };
const borderOf = (e, side) => { const s = specified(e, `border-${side}-style`); if (s === "none" || s === "hidden") return 0; const w = specified(e, `border-${side}-width`); return { thin: 1, medium: 3, thick: 5 }[w] ?? lengthOf(w, null, fontSize(e)) ?? 0; };
const displayOf = (e) => host.space(e) === 0 ? host.displayOf(e) : host.name(e) === "svg" ? "inline-block" : specified(e, "display") === "none" ? "none" : "inline";

// What scripts ask

class DOMRectReadOnly { constructor(x = 0, y = 0, width = 0, height = 0) { RECT.set(this, { x: +x, y: +y, width: +width, height: +height }); } get x() { return RECT.get(this).x; } get y() { return RECT.get(this).y; } get width() { return RECT.get(this).width; } get height() { return RECT.get(this).height; } get left() { const r = RECT.get(this); return Math.min(r.x, r.x + r.width); } get top() { const r = RECT.get(this); return Math.min(r.y, r.y + r.height); } get right() { const r = RECT.get(this); return Math.max(r.x, r.x + r.width); } get bottom() { const r = RECT.get(this); return Math.max(r.y, r.y + r.height); } toJSON() { const { x, y, width, height, top, right, bottom, left } = this; return { x, y, width, height, top, right, bottom, left }; } static fromRect(r = {}) { return new this(r.x, r.y, r.width, r.height); } }
const RECT = field(); platform(DOMRectReadOnly);
class DOMRect extends DOMRectReadOnly { get x() { return RECT.get(this).x; } set x(v) { RECT.get(this).x = +v; } get y() { return RECT.get(this).y; } set y(v) { RECT.get(this).y = +v; } get width() { return RECT.get(this).width; } set width(v) { RECT.get(this).width = +v; } get height() { return RECT.get(this).height; } set height(v) { RECT.get(this).height = +v; } } platform(DOMRect);
host.scroll = { x: 0, y: 0 };
const boxOf = (e) => { if (!host.isConnected(e)) return undefined; const d = docOf(e); if (d !== document && windowAt(d) === undefined) return undefined; layout(d); return boxAt(e); };
host.hasBox = (e) => boxOf(e) !== undefined;
/** The box as it was laid out, before any `transform`. */
host.flatOf = (e) => { host.sizeImages(); const b = boxOf(e), s = scrollOf(e); return b === undefined ? new DOMRect() : new DOMRect(b.x - s.x, b.y - s.y, b.width, b.height); };
/** What of `n` lies in this box, as it is seen in the window. */
const seenAt = (n, x, y, width, height) => { const s = host.seenAt(n, x, y, width, height), by = scrollOf(n); return new DOMRect(s[0] - by.x, s[1] - by.y, s[2], s[3]); };
/** Whether a side of an `<img>` comes from its picture. */
host.dependsOnPicture = (e) => boxOf(e) !== undefined && (specified(e, "width") === "auto" || specified(e, "height") === "auto");
host.rectOf = (e) => { const b = boxOf(e); return b === undefined ? new DOMRect() : seenAt(e, b.x, b.y, b.width, b.height); };
host.contentSize = (e) => { host.sizeImages(); if (boxOf(e) === undefined) return { width: 0, height: 0 }; const [width, height] = host.contentAt(e); return { width, height }; };
host.offsetParent = (e) => { if (boxOf(e) === undefined || specified(e, "position") === "fixed") return null; for (let p = host.parentElement(e); p !== null; p = host.parentElement(p)) if (host.name(p) === "body" || specified(p, "position") !== "static" || (/^(td|th|table)$/.test(host.name(p)) && specified(e, "position") === "static")) return p; return null; };
/** Whether any box of the page was ever scrolled. */
let hasScrolled = false;
/** From the inner edge of the `offsetParent`, or the outer one if it is in a line, as if nothing in between had been scrolled. */
host.offsetOf = (e) => {
  const b = boxOf(e); if (b === undefined) return { x: 0, y: 0 };
  const p = host.offsetParent(e), q = p === null || host.name(p) === "body" ? undefined : boxAt(p);
  let x = b.x, y = b.y; if (q !== undefined) { const inLine = displayOf(p) === "inline"; x -= q.x + (inLine ? 0 : borderOf(p, "left")); y -= q.y + (inLine ? 0 : borderOf(p, "top")); }
  if (hasScrolled) for (let at = host.parentElement(e), how = specified(e, "position"); at !== null && how !== "fixed"; at = host.parentElement(at)) {
    const its = specified(at, "position"), by = host.scrolled.get(at);
    // What is absolute hangs on the next box that is not static, and only from there on it scrolls along.
    if (how !== "absolute" || its !== "static") { if (by !== undefined) { x += by[0]; y += by[1]; } how = its; }
    if (at === p) break;
  }
  return { x, y };
};
host.isVisible = (e) => boxOf(e) !== undefined && specified(e, "visibility") === "visible";
/** The elements at a point of the window, the topmost first. */
host.elementsAt = (doc, x, y) => { const w = windowAt(doc), s = scrollOf(doc); if (w === undefined || !(x >= 0 && y >= 0 && x <= w.width && y <= w.height)) return []; layout(doc); const found = host.hitAt(x + s.x, y + s.y, doc); return found.length ? found : [doc.documentElement].filter(Boolean); };
/** Where the page in a frame begins, in the window that the frame is in. */
const innerOf = (e) => { const r = host.rectOf(e), side = (name) => borderOf(e, name) + (lengthOf(specified(e, "padding-" + name), r.width, fontSize(e)) ?? 0); return { x: r.x + side("left"), y: r.y + side("top") }; };
/** The topmost element at a point, in the page or in a frame that is a part of it, and where the point is in there. */
host.deepAt = (x, y, d = document) => {
  const e = host.elementsAt(d, x, y)[0] ?? d.documentElement, inner = e !== null && host.isHtml(e, "iframe") ? host.documentIn(e) : null;
  if (inner === null || inner.documentElement === null || windowAt(inner) === undefined) return { e, x, y };
  const by = innerOf(e); return host.deepAt(x - by.x, y - by.y, inner);
};
/** Where the window that a node is in begins, in the window of the page. */
host.outerOf = (n) => { let x = 0, y = 0; for (let d = docOf(n); d !== document;) { const { frame } = host.infoOf(d); if (frame === undefined) break; const by = innerOf(frame.element); x += by.x; y += by.y; d = host.ownerOf(frame.element); } return { x, y }; };
host.pageSize = (d = document) => { const w = windowAt(d) ?? { width: 0, height: 0 }, top = d.documentElement; if (top === null || boxOf(top) === undefined) return { width: w.width, height: w.height }; const [width, height] = host.pageExtent(d); return { width: Math.max(w.width, Math.round(width)), height: Math.max(w.height, Math.round(height)) }; };
const isBack = (e) => specified(e, "direction") === "rtl";
/** Text that runs to the left begins at 0 too, and what is further left has places below that. */
const across = (e, v, max) => isBack(e) ? -limit(-v, max) || 0 : limit(v, max);
const limit = (v, max) => Math.min(Math.max(v, 0), Math.max(max, 0));
/** What has been scrolled says so once, however often it moved. */
const moving = new Set();
const moved = (target) => { if (moving.has(target)) return; moving.add(target); host.setTimer(() => { moving.delete(target); const bubbles = host.kind(target) === 9; host.fire(target, "scroll", { bubbles }); checkWatchers(); host.fire(target, "scrollend", { bubbles }); }, 0, false); };
host.scrollPage = (x, y, d = document) => { const s = host.pageSize(d), w = windowAt(d) ?? s, was = scrollOf(d), nx = limit(x ?? was.x, s.width - w.width), ny = limit(y ?? was.y, s.height - w.height); if (nx === was.x && ny === was.y) return; if (d === document) Object.assign(host.scroll, { x: nx, y: ny }); else SCROLLED.set(d, { x: nx, y: ny }); moved(d); };
/** `scrollTo` and, with `isBy`, `scrollBy` of a window. */
host.scrollWindow = (d, x, y, isBy = false) => { if (isObject(x)) { y = x.top; x = x.left; } const s = scrollOf(d), to = (v, now) => v === undefined ? undefined : (+v || 0) + (isBy ? now : 0); host.scrollPage(to(x, s.x), to(y, s.y), d); };
/** `isTop`: scrolling it scrolls the window. The other one of `html` and `body` scrolls only if it has a box for that. */
const isTop = (e) => e === docOf(e).scrollingElement, isPage = (e) => e === docOf(e).documentElement || e === docOf(e).body;
const isBox = (e) => isScroller(e) && !(isPage(e) && (isTop(e) || e === docOf(e).documentElement || /^(visible|clip)$/.test(specified(docOf(e).documentElement, "overflow-y"))));
/** How large the content of an element is, and how much of it can be seen at once. */
const reachOf = (e) => { if (boxOf(e) === undefined || displayOf(e) === "inline") return undefined; const [width, height] = host.extentAt(e), f = host.flatOf(e); return { width, height, w: f.width - borderOf(e, "left") - borderOf(e, "right"), h: f.height - borderOf(e, "top") - borderOf(e, "bottom") }; };
const isScroller = (e) => !/^(visible|clip)$/.test(specified(e, "overflow-y")) || !/^(visible|clip)$/.test(specified(e, "overflow-x"));
host.scrollElement = (e, x, y) => { if (isTop(e)) { host.scrollPage(x, y, docOf(e)); return; } const r = reachOf(e), old = host.scrolled.get(e) ?? [0, 0]; if (r === undefined || !isBox(e)) return; const nx = across(e, x ?? old[0], r.width - r.w), ny = limit(y ?? old[1], r.height - r.h); if (nx === old[0] && ny === old[1]) return; hasScrolled = true; host.scrolled.set(e, [nx, ny]); host.setScrolled(e, nx, ny); moved(e); };
/** How far to go so that what lies from `a` to `b` stands as `how` says in a window of some size. */
const goBy = (how, a, b, size) => how === "start" ? a : how === "end" ? b - size : how === "center" ? (a + b - size) / 2 : a >= 0 && b <= size || a < 0 && b > size ? 0 : a < 0 === b - a <= size ? a : b - size;
/**
 * Scrolls everything around `e` so that it can be seen. `block` and `inline` say where it is to stand.
 * In the windows around that of `e`, `inner` tells the place of what is to be seen.
 * With `isLoose`, what is sticky counts as being where it would be without that.
 */
host.reveal = (e, block, inline, isLoose = false, inner = undefined) => {
  const placeOf = (p) => { const r = inner?.() ?? host.rectOf(e); if (isLoose) { const [x, y] = host.stuckBy(e, p); r.x -= x; r.y -= y; } return r; };
  if (boxOf(e) === undefined) return;
  if (isBack(e)) inline = { start: "end", end: "start" }[inline] ?? inline;
  for (let p = host.parentElement(e); p !== null; p = host.parentElement(p)) if (isBox(p) && boxOf(p) !== undefined) { const r = reachOf(p); if (r === undefined || r.width <= r.w && r.height <= r.h) continue; const c = placeOf(p), q = host.rectOf(p), old = host.scrolled.get(p) ?? [0, 0], x = c.left - q.left - borderOf(p, "left"), y = c.top - q.top - borderOf(p, "top"); host.scrollElement(p, old[0] + goBy(inline, x, x + c.width, r.w), old[1] + goBy(block, y, y + c.height, r.h)); }
  const c = placeOf(null), d = docOf(e), w = windowAt(d), s = scrollOf(e); if (specified(e, "position") !== "fixed") host.scrollPage(s.x + goBy(inline, c.left, c.right, w.width), s.y + goBy(block, c.top, c.bottom, w.height), d);
  if (d !== document) { const { element } = host.infoOf(d).frame; host.reveal(element, block, inline, false, () => { const r = placeOf(null), by = innerOf(element); return new DOMRect(r.x + by.x, r.y + by.y, r.width, r.height); }); }
};
/** Brings something into view that is not, into the middle. */
host.scrollTo = (e) => { const r = host.rectOf(e), isOut = r.top < 0 || r.bottom > (windowAt(docOf(e)) ?? view).height; host.reveal(e, isOut ? "center" : "nearest", "nearest"); };
defineScroll("scrollWidth", (e) => isTop(e) && !isBox(e) ? host.pageSize(docOf(e)).width : reachOf(e)?.width ?? 0); defineScroll("scrollHeight", (e) => isTop(e) && !isBox(e) ? host.pageSize(docOf(e)).height : reachOf(e)?.height ?? 0);
defineScroll("clientTop", (e) => displayOf(e) === "inline" || boxOf(e) === undefined ? 0 : borderOf(e, "top")); defineScroll("clientLeft", (e) => displayOf(e) === "inline" || boxOf(e) === undefined ? 0 : borderOf(e, "left"));
defineScroll("scrollTop", (e) => isTop(e) ? scrollOf(e).y : host.scrolled.get(e)?.[1] ?? 0, 1); defineScroll("scrollLeft", (e) => isTop(e) ? scrollOf(e).x : host.scrolled.get(e)?.[0] ?? 0, 1);
defineScroll("clientWidth", (e) => isTop(e) ? windowAt(docOf(e))?.width ?? 0 : /^(inline|contents|none)$/.test(displayOf(e)) ? 0 : Math.round(host.flatOf(e).width - borderOf(e, "left") - borderOf(e, "right"))); defineScroll("clientHeight", (e) => isTop(e) ? windowAt(docOf(e))?.height ?? 0 : /^(inline|contents|none)$/.test(displayOf(e)) ? 0 : Math.round(host.flatOf(e).height - borderOf(e, "top") - borderOf(e, "bottom")));
function defineScroll(name, read) { const old = Object.getOwnPropertyDescriptor(window.Element.prototype, name); Object.defineProperty(window.Element.prototype, name, { ...old, get: Object.getOwnPropertyDescriptor({ get [name]() { return Math.round(read(this)); } }, name).get }); }
/** The words on the page as a person would read them: `innerText`. */
host.visibleText = (root) => {
  if (host.kind(root) === ELEMENT) { host.indexStyles(host.rootOf(root)); const words = host.askStyle(host.wordsIn, root); if (words !== undefined) return words; }
  let out = "", want = 0, space = false, first = false, kept = 0;
  const folded = (n, c) => host.name(n) === "details" && host.attr(n, "open") === null && c !== host.children(n).find((x) => host.kind(x) === ELEMENT && host.name(x) === "summary");
  const hidden = (e) => specified(e, "visibility") !== "visible";
  const line = (n) => { want = Math.max(want, n); space = false; };
  const put = (t) => { if (t === "") return; if (out !== "" && want > 0) out += "\n".repeat(want); else if (space && out !== "" && !/\s$/.test(out)) out += " "; want = 0; space = first = false; out += t; };
  const walk = (n) => { const inBoxes = host.kind(n) === ELEMENT && /flex|grid/.test(displayOf(n)); for (const c of childrenOf(n)) {
    if (host.kind(n) === ELEMENT && folded(n, c)) continue;
    if (host.kind(c) === TEXT) { if (hidden(n)) continue; let t = host.data(c); const white = specified(n, "white-space"); if (/^(pre|break)/.test(white)) { put(white === "pre-line" ? t.replace(/[ \t\f\r]*\n[ \t\f\r]*/g, "\n").replace(/[ \t\f\r]+/g, " ") : t); kept = out.length; continue; } t = t.replace(/[\t\n\f\r ]+/g, " "); if (t[0] === " ") { space ||= !first; t = t.slice(1); } const end = t.endsWith(" "); if (end) t = t.slice(0, -1); const how = specified(n, "text-transform"); put(how === "uppercase" ? t.toUpperCase() : how === "lowercase" ? t.toLowerCase() : t); if (end) space ||= !first; }
    else if (host.kind(c) === ELEMENT) { const d = displayOf(c), name = host.name(c); if (d === "none" || /^(script|style|noscript|template|textarea|video|audio|canvas|iframe)$/.test(name)) continue; if (name === "select") { for (const o of host.query(c, "option", true)) { line(1); put(host.text(o).replace(/\s+/g, " ").trim()); } line(1); continue; } if (name === "br") { if (out !== "" || want === 0) { out += "\n".repeat(want) + "\n"; kept = out.length; want = 0; space = false; } continue; } if (d === "table-cell") { walk(c); if (host.next(c) !== null) { out += "\t"; space = false; } continue; } const isBlock = (inBoxes && d !== "contents") || !/^(inline|contents|ruby)/.test(d); if (!isBlock && d.startsWith("inline-")) { const len = out.length, had = space, was = first; first = true; walk(c); if (out.length !== len) space = false; else { space = had; first = was; } continue; } const breaks = isBlock && !hidden(c); if (breaks) line(name === "p" ? 2 : 1); walk(c); if (breaks) line(name === "p" ? 2 : 1); }
  } };
  if (host.kind(root) === ELEMENT && displayOf(root) === "none") return host.text(root);
  walk(root);
  const all = out.replace(/\t+(?=\n|$)/g, "").replace(/^\n+/, ""); return kept === out.length ? all : all.replace(/\n+$/, "");
};

window.DOMRect ??= DOMRect; Object.assign(host, { layOut: (n) => layout(n === undefined ? document : docOf(n)), spotsOf: spotsAt, seenRect: seenAt });

// Observers of size and place

const watchersOf = { size: host.circle(), place: host.circle() };
/** What an observer looks at, each with what was seen last. It holds none of it, see `host.circle`. */
class Sights {
  #on = new Map(); #circle; #owner;
  constructor(circle, owner) { this.#circle = circle; this.#owner = owner; }
  has(e) { return this.#on.has(host.refOf(e)); } set(e, seen) { this.#on.set(host.refOf(e), seen); }
  add(e, seen) { this.set(e, seen); this.#circle.join(this.#owner, e); host.onWatch?.(); }
  drop(e) { this.#on.delete(host.refOf(e)); this.#circle.part(this.#owner, e); if (this.#on.size === 0) this.#circle.leave(this.#owner); }
  clear() { for (const [e] of this) this.drop(e); this.#on.clear(); this.#circle.leave(this.#owner); }
  *[Symbol.iterator]() { for (const [ref, seen] of [...this.#on]) { const e = ref.deref(); if (e === undefined) this.#on.delete(ref); else yield [e, seen]; } }
}
let isChecking = false;
const wantCheck = host.wantCheck = () => { if (isChecking || (watchersOf.size.size === 0 && watchersOf.place.size === 0)) return; isChecking = true; host.setTimer(() => { isChecking = false; checkWatchers(); }, 0, false); };
host.isWatching = () => watchersOf.size.size > 0 || watchersOf.place.size > 0;
const checkWatchers = host.checkWatchers = () => { for (const w of [...watchersOf.size, ...watchersOf.place]) RUNS.get(w)(); };
const RUNS = field();
host.onChildren = () => { wantCheck(); if (host.wantsLook) host.lookSoon(); };
for (const a of ["class", "style", "hidden"]) { const old = host.attrHooks.get(a); host.attrHooks.set(a, old === undefined ? wantCheck : (...x) => { old(...x); wantCheck(); }); }
class ResizeObserver {
  #f; #on = new Sights(watchersOf.size, this);
  constructor(f) { if (typeof f !== "function") throw new TypeError("Failed to construct 'ResizeObserver': parameter 1 is not of type 'Function'."); this.#f = f; RUNS.set(this, () => { const out = []; for (const [e, old] of this.#on) { const c = host.contentSize(e), r = host.flatOf(e); if (old !== null && old.width === c.width && old.height === c.height) continue; this.#on.set(e, { width: c.width, height: c.height }); const one = (w, h) => [{ inlineSize: w, blockSize: h }]; out.push({ target: e, contentRect: new DOMRectReadOnly(0, 0, c.width, c.height), borderBoxSize: one(r.width, r.height), contentBoxSize: one(c.width, c.height), devicePixelContentBoxSize: one(c.width * view.scale, c.height * view.scale) }); } if (out.length) try { call(this.#f, this, out, this); } catch (x) { host.report(x); } }); }
  observe(e) { if (!host.isNode(e)) throw new TypeError("parameter 1 is not of type 'Element'."); this.#on.add(e, null); wantCheck(); } unobserve(e) { this.#on.drop(e); } disconnect() { this.#on.clear(); }
}
platform(ResizeObserver);
class IntersectionObserverEntry { constructor(i) { Object.assign(this, i); } } platform(IntersectionObserverEntry);
/** What the frames around an element let be seen of it, in the window of the page. `x` and `y` lead there from its own. */
const partInPage = (e, r) => {
  let { left, top, right, bottom } = r, x = 0, y = 0;
  for (let d = docOf(e); d !== document;) {
    const w = windowAt(d), { frame } = host.infoOf(d); if (w === undefined || frame === undefined) break; const by = innerOf(frame.element);
    left = Math.max(left, 0) + by.x; top = Math.max(top, 0) + by.y; right = Math.min(right, w.width) + by.x; bottom = Math.min(bottom, w.height) + by.y; x += by.x; y += by.y; d = host.ownerOf(frame.element);
  }
  return { left, top, right, bottom, x, y };
};
class IntersectionObserver {
  #f; #on = new Sights(watchersOf.place, this); #queue = []; #margin;
  constructor(f, o = {}) { if (typeof f !== "function") throw new TypeError("Failed to construct 'IntersectionObserver': parameter 1 is not of type 'Function'."); this.#f = f; this.root = o.root ?? null; this.rootMargin = o.rootMargin || "0px 0px 0px 0px"; this.thresholds = [].concat(o.threshold ?? 0).sort((a, b) => a - b); const m = this.rootMargin.split(/\s+/); this.#margin = [m[0], m[1] ?? m[0], m[2] ?? m[0], m[3] ?? m[1] ?? m[0]];
    RUNS.set(this, () => { const root = this.root, size = root === null ? view : host.kind(root) === 9 ? windowAt(root) ?? view : undefined, box = size !== undefined ? new DOMRect(0, 0, size.width, size.height) : host.rectOf(root), by = this.#margin.map((x, i) => lengthOf(x, i % 2 ? box.width : box.height, 16) ?? 0), t = box.top - by[0], r = box.right + by[1], b = box.bottom + by[2], l = box.left - by[3]; for (const [e, old] of this.#on) { const a = host.rectOf(e), has = host.hasBox(e), p = root === null ? partInPage(e, a) : { left: a.left, top: a.top, right: a.right, bottom: a.bottom, x: 0, y: 0 }, x = Math.max(p.left, l), y = Math.max(p.top, t), w = Math.min(p.right, r) - x, h = Math.min(p.bottom, b) - y, isIn = has && w >= 0 && h >= 0, area = a.width * a.height, ratio = !isIn ? 0 : area > 0 ? w * h / area : 1, level = isIn ? this.thresholds.filter((v) => ratio >= v).length + (ratio === 0 ? 0.5 : 0) : -1; if (level === old) continue; this.#on.set(e, level); if (old === undefined || (old >= 0) !== isIn || Math.floor(level) !== Math.floor(old)) this.#queue.push(new IntersectionObserverEntry({ target: e, isIntersecting: isIn && ratio >= Math.min(...this.thresholds, 1) - 1e-9, intersectionRatio: ratio, boundingClientRect: a, intersectionRect: isIn ? new DOMRect(x - p.x, y - p.y, w, h) : new DOMRect(), rootBounds: new DOMRect(l, t, r - l, b - t), time: host.now() })); } if (this.#queue.length) try { call(this.#f, this, this.takeRecords(), this); } catch (x) { host.report(x); } }); }
  observe(e) { if (!host.isNode(e)) throw new TypeError("parameter 1 is not of type 'Element'."); if (!this.#on.has(e)) this.#on.add(e, undefined); wantCheck(); } unobserve(e) { this.#on.drop(e); } disconnect() { this.#on.clear(); } takeRecords() { const q = this.#queue; this.#queue = []; return q; }
}
platform(IntersectionObserver);

// What a script moves. What is seen of it on the way comes from `58_motions.js`, which hears of every change here.

class Animation extends EventTarget {
  #timer; #done = Promise.withResolvers(); #state = "idle"; #held = null; #start = null; #rate = 1;
  /** One of a style sheet, whose time is kept elsewhere. */
  static { host.adoptAnimation = (a) => { if (a.#state === "finished") a.#renew(); a.#state = "running"; a.#start = host.now(); a.#held = null; }; host.forgetAnimation = (a, yes) => { if (yes) running.delete(a); else if (a.#state === "running") running.add(a); }; }
  constructor(effect = null) { super(); this.effect = effect; this.id = ""; this.#done.promise.catch(() => {}); }
  get finished() { return this.#done.promise; } get ready() { return Promise.resolve(this); } get pending() { return false; } get timeline() { return document.timeline; } get replaceState() { return "active"; }
  get #end() { return this.effect?.getComputedTiming().endTime ?? 0; }
  get playState() { return this.#state; }
  get currentTime() { return this.#held ?? (this.#start === null ? null : (host.frameTime() - this.#start) * this.#rate); }
  set currentTime(v) { if (v === null) return; v = +v; if (this.#state === "finished" && (this.#rate < 0 ? v > 0 : v < this.#end)) { this.#renew(); this.#state = "running"; } if (this.#state === "running") this.#go(v); else { this.#held = v; if (this.#state === "idle") this.#state = "paused"; } host.onAnimated?.(this); }
  get startTime() { return this.#start; } set startTime(v) { if (v === null) { this.pause(); return; } this.#state = "running"; this.#go((host.now() - v) * this.#rate); host.onAnimated?.(this); }
  get playbackRate() { return this.#rate; } set playbackRate(v) { const t = this.currentTime; this.#rate = +v; if (t !== null && this.#state === "running" && this.#timer !== undefined) this.#go(t); } updatePlaybackRate(v) { this.playbackRate = v; }
  #renew() { this.#done = Promise.withResolvers(); this.#done.promise.catch(() => {}); }
  /** Goes on from `t`, and is over when there is nothing left. */
  #go(t) {
    host.clearTimer(this.#timer); const now = host.nextFrame(), rate = this.#rate, left = rate > 0 ? (this.#end - t) / rate : rate < 0 ? t / -rate : Infinity;
    if (rate === 0) { this.#held = t; this.#start = now; } else { this.#held = null; this.#start = now - t / rate; }
    if (left !== Infinity) this.#timer = host.setTimer(() => this.#over(), Math.max(0, left), false); running.add(this);
  }
  #over() {
    if (this.#state === "finished") return; host.clearTimer(this.#timer); this.#state = "finished"; this.#held = this.#rate < 0 ? 0 : this.#end; this.#start ??= host.now() - this.#held;
    running.delete(this); host.onAnimated?.(this); this.#done.resolve(this); host.fire(this, "finish", { currentTime: this.#held });
  }
  play() { let t = this.currentTime; if (this.#state === "finished") this.#renew(); if (this.#rate < 0 ? t === null || t <= 0 || t > this.#end : t === null || t < 0 || t >= this.#end) t = this.#rate < 0 ? this.#end : 0; this.#state = "running"; this.#go(t); host.onAnimated?.(this); }
  pause() { if (this.#state === "paused") return; const t = this.currentTime ?? (this.#rate < 0 ? this.#end : 0); host.clearTimer(this.#timer); this.#state = "paused"; this.#held = t; this.#start = null; host.onAnimated?.(this); }
  finish() { if (this.#rate === 0 || this.#rate > 0 && this.#end === Infinity) throw fault("InvalidStateError", "Failed to execute 'finish' on 'Animation': Cannot finish Animation with an infinite target effect end."); this.#over(); }
  cancel() { host.clearTimer(this.#timer); if (this.#state === "idle") return; const wasOver = this.#state === "finished"; this.#state = "idle"; this.#held = this.#start = null; running.delete(this); host.onAnimated?.(this); if (!wasOver) this.#done.reject(fault("AbortError", "The user aborted a request.")); this.#renew(); host.fire(this, "cancel", {}); }
  reverse() { const t = this.currentTime; this.#rate = -this.#rate; if (this.#state === "running" && t !== null) { this.#go(t); host.onAnimated?.(this); } else this.play(); }
  commitStyles() { const e = this.effect?.target; if (e) for (const [name, v] of host.shownBy?.(this) ?? []) e.style.setProperty(name, v); } persist() {}
}
/** Those that run. One that never ends lives as long as its element. */
const RUNNING = field(), all = new Set(), running = { add(a) { const e = a.effect?.target; all.add(host.refOf(a)); if (e) (RUNNING.get(e) ?? RUNNING.set(e, new Set())).add(a); }, delete(a) { const e = a.effect?.target; all.delete(host.refOf(a)); if (e) RUNNING.get(e)?.delete(a); }, *[Symbol.iterator]() { for (const r of all) { const a = r.deref(); if (a === undefined) all.delete(r); else yield a; } } };
host.handlers(Animation.prototype, ["onfinish", "oncancel", "onremove"]); platform(Animation);
const NUMBERS = ["delay", "endDelay", "iterationStart", "iterations"];
/** Times as they were given, without what was left out. Throws for what is no time. */
const timesIn = (given) => {
  const out = {}; for (const [k, v] of Object.entries(given)) if (v !== undefined) out[k] = v;
  for (const k of NUMBERS) if (k in out) { const v = +out[k]; if (Number.isNaN(v) || (k.startsWith("iteration") ? v < 0 : false) || k !== "iterations" && !Number.isFinite(v)) throw new TypeError(`Failed to read '${k}': The provided value is not valid.`); out[k] = v; }
  if ("duration" in out && out.duration !== "auto") { const v = typeof out.duration === "string" ? NaN : +out.duration; if (Number.isNaN(v) || v < 0) throw new TypeError("duration must be non-negative or auto"); out.duration = v; }
  for (const k of ["direction", "easing", "fill"]) if (k in out) out[k] = String(out[k]);
  return out;
};
class KeyframeEffect { #o; #f; #read;
  /** The frames as they were given, or nothing if this is about a `::before` or adds to what is there, which is not shown. */
  static { host.framesGiven = (x) => #f in x && !x.#o.pseudoElement && (x.#o.composite ?? "replace") === "replace" ? x.#read : undefined; }
  constructor(target, frames, options = {}) { this.target = target; this.#o = timesIn(typeof options === "number" ? { duration: options } : { ...options }); this.#read = host.framesIn(frames); this.#f = frames; } getKeyframes() { return Array.isArray(this.#f) ? this.#f : [this.#f ?? {}]; } setKeyframes(f) { this.#read = host.framesIn(f); this.#f = f; host.onFrames(this); } updateTiming(t) { Object.assign(this.#o, timesIn({ ...t })); host.onFrames(this); } getTiming() { return { delay: 0, direction: "normal", duration: "auto", easing: "linear", endDelay: 0, fill: "auto", iterationStart: 0, iterations: 1, ...this.#o }; } getComputedTiming() { const t = this.getTiming(), d = t.duration === "auto" ? 0 : t.duration, a = d * t.iterations || 0; return { ...t, duration: d, fill: t.fill === "auto" ? "none" : t.fill, activeDuration: a, endTime: Math.max(0, t.delay + a + t.endDelay), localTime: null, progress: null, currentIteration: null }; } } platform(KeyframeEffect);
def(window.Element.prototype, { animate(frames, options = {}) { const a = new Animation(new KeyframeEffect(this, frames, options)); if (isObject(options) && options.timeline !== undefined && options.timeline !== document.timeline) host.isElsewhere(a); if (isObject(options) && options.id !== undefined) a.id = String(options.id); a.play(); return a; }, getAnimations() { return [...running].filter((a) => a.effect?.target === this); } }); def(window.Document.prototype, { getAnimations() { return [...running]; } });
})
