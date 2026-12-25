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

const layout = () => { host.motionsAt?.(null); host.indexStyles(); const r = host.askStyle(host.runLayout, view.width, view.height, host.scroll.x, host.scroll.y); return r; };
/** Where an element is on the page, or `undefined` if it is not shown. */
const boxAt = (e) => { const b = host.boxAt(e); return b === undefined ? undefined : { x: b[0], y: b[1], width: b[2], height: b[3], scroll: b[4] }; };
/** The pieces of a text, one for each line. `at` and `length` count characters. */
const spotsAt = (n) => { const all = host.spotsAt(n), out = []; for (let i = 0; i < all.length; i += 6) out.push({ x: all[i], y: all[i + 1], width: all[i + 2], height: all[i + 3], at: all[i + 4], length: all[i + 5] }); return out; };
const borderOf = (e, side) => { const s = specified(e, `border-${side}-style`); if (s === "none" || s === "hidden") return 0; const w = specified(e, `border-${side}-width`); return { thin: 1, medium: 3, thick: 5 }[w] ?? lengthOf(w, null, fontSize(e)) ?? 0; };
const displayOf = (e) => host.space(e) === 0 ? host.displayOf(e) : host.name(e) === "svg" ? "inline-block" : specified(e, "display") === "none" ? "none" : "inline";

// What scripts ask

class DOMRectReadOnly { constructor(x = 0, y = 0, width = 0, height = 0) { RECT.set(this, { x: +x, y: +y, width: +width, height: +height }); } get x() { return RECT.get(this).x; } get y() { return RECT.get(this).y; } get width() { return RECT.get(this).width; } get height() { return RECT.get(this).height; } get left() { const r = RECT.get(this); return Math.min(r.x, r.x + r.width); } get top() { const r = RECT.get(this); return Math.min(r.y, r.y + r.height); } get right() { const r = RECT.get(this); return Math.max(r.x, r.x + r.width); } get bottom() { const r = RECT.get(this); return Math.max(r.y, r.y + r.height); } toJSON() { const { x, y, width, height, top, right, bottom, left } = this; return { x, y, width, height, top, right, bottom, left }; } static fromRect(r = {}) { return new this(r.x, r.y, r.width, r.height); } }
const RECT = field(); platform(DOMRectReadOnly);
class DOMRect extends DOMRectReadOnly { get x() { return RECT.get(this).x; } set x(v) { RECT.get(this).x = +v; } get y() { return RECT.get(this).y; } set y(v) { RECT.get(this).y = +v; } get width() { return RECT.get(this).width; } set width(v) { RECT.get(this).width = +v; } get height() { return RECT.get(this).height; } set height(v) { RECT.get(this).height = +v; } } platform(DOMRect);
host.scroll = { x: 0, y: 0 };
const boxOf = (e) => { if (!host.isConnected(e)) return undefined; layout(); return boxAt(e); };
host.hasBox = (e) => boxOf(e) !== undefined;
/** The box as it was laid out, before any `transform`. */
host.flatOf = (e) => { const b = boxOf(e); return b === undefined ? new DOMRect() : new DOMRect(b.x - host.scroll.x, b.y - host.scroll.y, b.width, b.height); };
/** What of `n` lies in this box, as it is seen in the window. */
const seenAt = (n, x, y, width, height) => { const s = host.seenAt(n, x, y, width, height); return new DOMRect(s[0] - host.scroll.x, s[1] - host.scroll.y, s[2], s[3]); };
host.rectOf = (e) => { const b = boxOf(e); return b === undefined ? new DOMRect() : seenAt(e, b.x, b.y, b.width, b.height); };
host.contentSize = (e) => { if (boxOf(e) === undefined) return { width: 0, height: 0 }; const [width, height] = host.contentAt(e); return { width, height }; };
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
host.elementsAt = (doc, x, y) => { if (doc !== document || !(x >= 0 && y >= 0 && x <= view.width && y <= view.height)) return []; layout(); const found = host.hitAt(x + host.scroll.x, y + host.scroll.y); return found.length ? found : [document.documentElement].filter(Boolean); };
host.pageSize = () => { if (document.documentElement === null || boxOf(document.documentElement) === undefined) return { width: view.width, height: view.height }; const [width, height] = host.pageExtent(); return { width: Math.max(view.width, Math.round(width)), height: Math.max(view.height, Math.round(height)) }; };
const limit = (v, max) => Math.min(Math.max(v, 0), Math.max(max, 0));
/** What has been scrolled says so once, however often it moved. */
const moving = new Set();
const moved = (target) => { if (moving.has(target)) return; moving.add(target); host.setTimer(() => { moving.delete(target); const bubbles = target === document; host.fire(target, "scroll", { bubbles }); checkWatchers(); host.fire(target, "scrollend", { bubbles }); }, 0, false); };
host.scrollPage = (x, y) => { const s = host.pageSize(), nx = limit(x ?? host.scroll.x, s.width - view.width), ny = limit(y ?? host.scroll.y, s.height - view.height); if (nx === host.scroll.x && ny === host.scroll.y) return; host.scroll.x = nx; host.scroll.y = ny; moved(document); };
const isPage = (e) => e === document.documentElement || e === document.body;
/** How large the content of an element is, and how much of it can be seen at once. */
const reachOf = (e) => { if (boxOf(e) === undefined || displayOf(e) === "inline") return undefined; const [width, height] = host.extentAt(e), f = host.flatOf(e); return { width, height, w: f.width - borderOf(e, "left") - borderOf(e, "right"), h: f.height - borderOf(e, "top") - borderOf(e, "bottom") }; };
const isScroller = (e) => !/^(visible|clip)$/.test(specified(e, "overflow-y")) || !/^(visible|clip)$/.test(specified(e, "overflow-x"));
host.scrollElement = (e, x, y) => { if (isPage(e)) { host.scrollPage(x, y); return; } const r = reachOf(e), old = host.scrolled.get(e) ?? [0, 0]; if (r === undefined || !isScroller(e)) return; const nx = limit(x ?? old[0], r.width - r.w), ny = limit(y ?? old[1], r.height - r.h); if (nx === old[0] && ny === old[1]) return; hasScrolled = true; host.scrolled.set(e, [nx, ny]); host.setScrolled(e, nx, ny); moved(e); };
/** How far to go so that what lies from `a` to `b` stands as `how` says in a window of some size. */
const goBy = (how, a, b, size) => how === "start" ? a : how === "end" ? b - size : how === "center" ? (a + b - size) / 2 : a >= 0 && b <= size || a < 0 && b > size ? 0 : a < 0 === b - a <= size ? a : b - size;
/**
 * Scrolls everything around `e` so that it can be seen. `block` and `inline` say where it is to stand.
 * With `isLoose`, what is sticky counts as being where it would be without that.
 */
host.reveal = (e, block, inline, isLoose = false) => {
  const placeOf = (p) => { const r = host.rectOf(e); if (isLoose) { const [x, y] = host.stuckBy(e, p); r.x -= x; r.y -= y; } return r; };
  if (boxOf(e) === undefined) return;
  for (let p = host.parentElement(e); p !== null; p = host.parentElement(p)) if (!isPage(p) && isScroller(p) && boxOf(p) !== undefined) { const r = reachOf(p); if (r === undefined || r.width <= r.w && r.height <= r.h) continue; const c = placeOf(p), q = host.rectOf(p), old = host.scrolled.get(p) ?? [0, 0], x = c.left - q.left - borderOf(p, "left"), y = c.top - q.top - borderOf(p, "top"); host.scrollElement(p, old[0] + goBy(inline, x, x + c.width, r.w), old[1] + goBy(block, y, y + c.height, r.h)); }
  const c = placeOf(null); if (specified(e, "position") !== "fixed") host.scrollPage(host.scroll.x + goBy(inline, c.left, c.right, view.width), host.scroll.y + goBy(block, c.top, c.bottom, view.height));
};
/** Brings something into view that is not, into the middle. */
host.scrollTo = (e) => { const r = host.rectOf(e), isOut = r.top < 0 || r.bottom > view.height; host.reveal(e, isOut ? "center" : "nearest", "nearest"); };
defineScroll("scrollWidth", (e) => isPage(e) ? host.pageSize().width : reachOf(e)?.width ?? 0); defineScroll("scrollHeight", (e) => isPage(e) ? host.pageSize().height : reachOf(e)?.height ?? 0);
defineScroll("clientTop", (e) => displayOf(e) === "inline" || boxOf(e) === undefined ? 0 : borderOf(e, "top")); defineScroll("clientLeft", (e) => displayOf(e) === "inline" || boxOf(e) === undefined ? 0 : borderOf(e, "left"));
defineScroll("scrollTop", (e) => e === document.documentElement ? host.scroll.y : host.scrolled.get(e)?.[1] ?? 0, 1); defineScroll("scrollLeft", (e) => e === document.documentElement ? host.scroll.x : host.scrolled.get(e)?.[0] ?? 0, 1);
defineScroll("clientWidth", (e) => e === document.documentElement ? view.width : displayOf(e) === "inline" ? 0 : Math.round(host.flatOf(e).width - borderOf(e, "left") - borderOf(e, "right"))); defineScroll("clientHeight", (e) => e === document.documentElement ? view.height : displayOf(e) === "inline" ? 0 : Math.round(host.flatOf(e).height - borderOf(e, "top") - borderOf(e, "bottom")));
function defineScroll(name, read) { const old = Object.getOwnPropertyDescriptor(window.Element.prototype, name); Object.defineProperty(window.Element.prototype, name, { ...old, get: Object.getOwnPropertyDescriptor({ get [name]() { return Math.round(read(this)); } }, name).get }); }
/** The words on the page as a person would read them: `innerText`. */
host.visibleText = (root) => {
  let out = "", want = 0, space = false;
  const hidden = (e) => specified(e, "visibility") !== "visible";
  const line = (n) => { want = Math.max(want, n); space = false; };
  const put = (t) => { if (t === "") return; if (out !== "" && want > 0) out += "\n".repeat(want); else if (space && out !== "" && !/\s$/.test(out)) out += " "; want = 0; space = false; out += t; };
  const walk = (n) => { const inBoxes = host.kind(n) === ELEMENT && /flex|grid/.test(displayOf(n)); for (const c of childrenOf(n)) {
    if (host.kind(c) === TEXT) { if (hidden(n)) continue; let t = host.data(c); if (/^pre/.test(specified(n, "white-space"))) { put(t); continue; } t = t.replace(/[\t\n\f\r ]+/g, " "); if (t[0] === " ") { space = true; t = t.slice(1); } const end = t.endsWith(" "); if (end) t = t.slice(0, -1); const how = specified(n, "text-transform"); put(how === "uppercase" ? t.toUpperCase() : how === "lowercase" ? t.toLowerCase() : t); if (end) space = true; }
    else if (host.kind(c) === ELEMENT) { const d = displayOf(c), name = host.name(c); if (d === "none" || /^(script|style|noscript|template|textarea|video|audio|canvas|iframe)$/.test(name)) continue; if (name === "select") { for (const o of host.query(c, "option", true)) { line(1); put(host.text(o).replace(/\s+/g, " ").trim()); } line(1); continue; } if (name === "br") { if (out !== "" || want === 0) { out += "\n".repeat(want) + "\n"; want = 0; space = false; } continue; } if (d === "table-cell") { walk(c); if (host.next(c) !== null) { out += "\t"; space = false; } continue; } const isBlock = (inBoxes && d !== "contents") || !/^(inline|contents|ruby)/.test(d); if (isBlock) line(name === "p" ? 2 : 1); walk(c); if (isBlock) line(name === "p" ? 2 : 1); }
  } };
  if (host.kind(root) === ELEMENT && displayOf(root) === "none") return host.text(root);
  walk(root);
  return out.replace(/\t+(?=\n|$)/g, "").replace(/^\n+|\n+$/g, "");
};

window.DOMRect ??= DOMRect; Object.assign(host, { layOut: layout, spotsOf: spotsAt, seenRect: seenAt });

// Observers of size and place

const watchersOf = { size: host.circle(), place: host.circle() };
/** What an observer looks at, each with what was seen last. It holds none of it, see `host.circle`. */
class Sights {
  #on = new Map(); #circle; #owner;
  constructor(circle, owner) { this.#circle = circle; this.#owner = owner; }
  has(e) { return this.#on.has(host.refOf(e)); } set(e, seen) { this.#on.set(host.refOf(e), seen); }
  add(e, seen) { this.set(e, seen); this.#circle.join(this.#owner, e); }
  drop(e) { this.#on.delete(host.refOf(e)); this.#circle.part(this.#owner, e); if (this.#on.size === 0) this.#circle.leave(this.#owner); }
  clear() { for (const [e] of this) this.drop(e); this.#on.clear(); this.#circle.leave(this.#owner); }
  *[Symbol.iterator]() { for (const [ref, seen] of [...this.#on]) { const e = ref.deref(); if (e === undefined) this.#on.delete(ref); else yield [e, seen]; } }
}
let isChecking = false;
const wantCheck = host.wantCheck = () => { if (isChecking || (watchersOf.size.size === 0 && watchersOf.place.size === 0)) return; isChecking = true; host.setTimer(() => { isChecking = false; checkWatchers(); }, 0, false); };
const checkWatchers = () => { for (const w of [...watchersOf.size, ...watchersOf.place]) RUNS.get(w)(); };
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
class IntersectionObserver {
  #f; #on = new Sights(watchersOf.place, this); #queue = []; #margin;
  constructor(f, o = {}) { if (typeof f !== "function") throw new TypeError("Failed to construct 'IntersectionObserver': parameter 1 is not of type 'Function'."); this.#f = f; this.root = o.root ?? null; this.rootMargin = o.rootMargin || "0px 0px 0px 0px"; this.thresholds = [].concat(o.threshold ?? 0).sort((a, b) => a - b); const m = this.rootMargin.split(/\s+/); this.#margin = [m[0], m[1] ?? m[0], m[2] ?? m[0], m[3] ?? m[1] ?? m[0]];
    RUNS.set(this, () => { const box = this.root === null || this.root === document ? new DOMRect(0, 0, view.width, view.height) : host.rectOf(this.root), by = this.#margin.map((x, i) => lengthOf(x, i % 2 ? box.width : box.height, 16) ?? 0), t = box.top - by[0], r = box.right + by[1], b = box.bottom + by[2], l = box.left - by[3]; for (const [e, old] of this.#on) { const a = host.rectOf(e), has = host.hasBox(e), x = Math.max(a.left, l), y = Math.max(a.top, t), w = Math.min(a.right, r) - x, h = Math.min(a.bottom, b) - y, isIn = has && w >= 0 && h >= 0, area = a.width * a.height, ratio = !isIn ? 0 : area > 0 ? w * h / area : 1, level = isIn ? this.thresholds.filter((v) => ratio >= v).length + (ratio === 0 ? 0.5 : 0) : -1; if (level === old) continue; this.#on.set(e, level); if (old === undefined || (old >= 0) !== isIn || Math.floor(level) !== Math.floor(old)) this.#queue.push(new IntersectionObserverEntry({ target: e, isIntersecting: isIn && ratio >= Math.min(...this.thresholds, 1) - 1e-9, intersectionRatio: ratio, boundingClientRect: a, intersectionRect: isIn ? new DOMRect(x, y, w, h) : new DOMRect(), rootBounds: new DOMRect(l, t, r - l, b - t), time: host.now() })); } if (this.#queue.length) try { call(this.#f, this, this.takeRecords(), this); } catch (x) { host.report(x); } }); }
  observe(e) { if (!host.isNode(e)) throw new TypeError("parameter 1 is not of type 'Element'."); if (!this.#on.has(e)) this.#on.add(e, undefined); wantCheck(); } unobserve(e) { this.#on.drop(e); } disconnect() { this.#on.clear(); } takeRecords() { const q = this.#queue; this.#queue = []; return q; }
}
platform(IntersectionObserver);

// Animations have no frames in between: they wait their time and are finished.

class Animation extends EventTarget {
  #timer; #done = Promise.withResolvers();
  constructor(effect = null) { super(); this.effect = effect; this.id = ""; this.playbackRate = 1; this.startTime = null; this.currentTime = null; this.playState = "idle"; this.#done.promise.catch(() => {}); }
  get finished() { return this.#done.promise; } get ready() { return Promise.resolve(this); } get pending() { return false; } get timeline() { return document.timeline; }
  play() { this.playState = "running"; this.startTime = host.now(); this.currentTime ??= 0; const t = this.effect?.getComputedTiming().endTime ?? 0; if (this.#timer) host.clearTimer(this.#timer); if (t !== Infinity) this.#timer = host.setTimer(() => this.finish(), Math.max(0, t - this.currentTime), false); running.add(this); } pause() { if (this.#timer) host.clearTimer(this.#timer); this.playState = "paused"; } finish() { if (this.playState === "finished") return; if (this.#timer) host.clearTimer(this.#timer); this.playState = "finished"; this.currentTime = this.effect?.getComputedTiming().endTime ?? 0; running.delete(this); this.#done.resolve(this); host.fire(this, "finish", { currentTime: this.currentTime }); }
  cancel() { if (this.#timer) host.clearTimer(this.#timer); if (this.playState === "idle") return; this.playState = "idle"; this.currentTime = null; running.delete(this); this.#done.reject(fault("AbortError", "The user aborted a request.")); host.fire(this, "cancel", {}); } reverse() { this.playbackRate = -this.playbackRate; this.play(); } updatePlaybackRate(v) { this.playbackRate = v; } commitStyles() {} persist() {}
}
/** Those that run. One that never ends lives as long as its element. */
const RUNNING = field(), all = new Set(), running = { add(a) { const e = a.effect?.target; all.add(host.refOf(a)); if (e) (RUNNING.get(e) ?? RUNNING.set(e, new Set())).add(a); }, delete(a) { const e = a.effect?.target; all.delete(host.refOf(a)); if (e) RUNNING.get(e)?.delete(a); }, *[Symbol.iterator]() { for (const r of all) { const a = r.deref(); if (a === undefined) all.delete(r); else yield a; } } };
host.handlers(Animation.prototype, ["onfinish", "oncancel", "onremove"]); platform(Animation);
class KeyframeEffect { #o; #f; constructor(target, frames, options = {}) { this.target = target; this.#f = frames; this.#o = typeof options === "number" ? { duration: options } : { ...options }; } getKeyframes() { return Array.isArray(this.#f) ? this.#f : [this.#f ?? {}]; } setKeyframes(f) { this.#f = f; } updateTiming(t) { Object.assign(this.#o, t); } getTiming() { return { delay: 0, direction: "normal", duration: "auto", easing: "linear", endDelay: 0, fill: "auto", iterationStart: 0, iterations: 1, ...this.#o }; } getComputedTiming() { const t = this.getTiming(), d = t.duration === "auto" ? 0 : t.duration, a = d * t.iterations || 0; return { ...t, duration: d, fill: t.fill === "auto" ? "none" : t.fill, activeDuration: a, endTime: Math.max(0, t.delay + a + t.endDelay), localTime: null, progress: null, currentIteration: null }; } } platform(KeyframeEffect);
def(window.Element.prototype, { animate(frames, options = {}) { const a = new Animation(new KeyframeEffect(this, frames, options)); if (isObject(options) && options.id !== undefined) a.id = String(options.id); a.play(); return a; }, getAnimations() { return [...running].filter((a) => a.effect?.target === this); } }); def(window.Document.prototype, { getAnimations() { return [...running]; } });
})
