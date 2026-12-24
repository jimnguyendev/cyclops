// A rough layout: where things would be, near enough to click on them.
//
// Blocks stack, text wraps by an estimate of its width, rows of flex and tables share the space.
// Letters have the widths of the usual fonts, so sizes are near those of a real browser.
// Everything is worked out at once when a script first asks, and kept until something changes.
(function (host, window) {
"use strict";
const { platform, field, def, fault, isObject, call, view, specified, lengthOf, fontSize, expose } = host;
const { document, EventTarget, Node } = window;
const TEXT = 3, ELEMENT = 1;
/** The children as they are shown: a shadow tree instead of the element's own, and what fills a slot. */
const childrenOf = host.shown = (n) => { if (host.kind(n) === ELEMENT) { const s = host.SHADOW.get(n); if (s !== undefined) return host.children(s); if (host.name(n) === "slot") { const l = n.assignedNodes(); if (l.length) return l; } } return host.children(n); };

// Everything is worked out in `src/layout`. Boxes hold until the page or the window changes.

const layout = () => { host.indexStyles(); const r = host.askStyle(host.runLayout, view.width, view.height, host.scroll.x, host.scroll.y); return r; };
/** Where an element is on the page, or `undefined` if it is not shown. */
const boxAt = (e) => { const b = host.boxAt(e); return b === undefined ? undefined : { x: b[0], y: b[1], width: b[2], height: b[3], scroll: b[4] }; };
/** The pieces of a text, one for each line. `at` and `length` count characters. */
const spotsAt = (n) => { const all = host.spotsAt(n), out = []; for (let i = 0; i < all.length; i += 6) out.push({ x: all[i], y: all[i + 1], width: all[i + 2], height: all[i + 3], at: all[i + 4], length: all[i + 5] }); return out; };
const borderOf = (e, side) => { const s = specified(e, `border-${side}-style`); if (s === "none" || s === "hidden") return 0; const w = specified(e, `border-${side}-width`); return { thin: 1, medium: 3, thick: 5 }[w] ?? lengthOf(w, null, fontSize(e)) ?? 0; };
const displayOf = (e) => host.space(e) === 0 ? specified(e, "display") : host.name(e) === "svg" ? "inline-block" : specified(e, "display") === "none" ? "none" : "inline";

// What scripts ask

class DOMRectReadOnly { constructor(x = 0, y = 0, width = 0, height = 0) { RECT.set(this, { x: +x, y: +y, width: +width, height: +height }); } get x() { return RECT.get(this).x; } get y() { return RECT.get(this).y; } get width() { return RECT.get(this).width; } get height() { return RECT.get(this).height; } get left() { const r = RECT.get(this); return Math.min(r.x, r.x + r.width); } get top() { const r = RECT.get(this); return Math.min(r.y, r.y + r.height); } get right() { const r = RECT.get(this); return Math.max(r.x, r.x + r.width); } get bottom() { const r = RECT.get(this); return Math.max(r.y, r.y + r.height); } toJSON() { const { x, y, width, height, top, right, bottom, left } = this; return { x, y, width, height, top, right, bottom, left }; } static fromRect(r = {}) { return new this(r.x, r.y, r.width, r.height); } }
const RECT = field(); platform(DOMRectReadOnly);
class DOMRect extends DOMRectReadOnly { get x() { return RECT.get(this).x; } set x(v) { RECT.get(this).x = +v; } get y() { return RECT.get(this).y; } set y(v) { RECT.get(this).y = +v; } get width() { return RECT.get(this).width; } set width(v) { RECT.get(this).width = +v; } get height() { return RECT.get(this).height; } set height(v) { RECT.get(this).height = +v; } } platform(DOMRect);
host.scroll = { x: 0, y: 0 };
const boxOf = (e) => { if (!host.isConnected(e)) return undefined; layout(); return boxAt(e); };
host.hasBox = (e) => boxOf(e) !== undefined;
host.rectOf = (e) => { const b = boxOf(e); return b === undefined ? new DOMRect() : new DOMRect(b.x - host.scroll.x, b.y - host.scroll.y, b.width, b.height); };
host.contentSize = (e) => { if (boxOf(e) === undefined) return { width: 0, height: 0 }; const [width, height] = host.contentAt(e); return { width, height }; };
host.offsetParent = (e) => { if (boxOf(e) === undefined || specified(e, "position") === "fixed") return null; for (let p = host.parentElement(e); p !== null; p = host.parentElement(p)) if (host.name(p) === "body" || specified(p, "position") !== "static" || (/^(td|th|table)$/.test(host.name(p)) && specified(e, "position") === "static")) return p; return null; };
host.offsetOf = (e) => { const b = boxOf(e); if (b === undefined) return { x: 0, y: 0 }; const p = host.offsetParent(e), q = p === null || host.name(p) === "body" ? { x: 0, y: 0 } : boxAt(p) ?? { x: 0, y: 0 }; return { x: b.x - q.x, y: b.y - q.y }; };
host.isVisible = (e) => boxOf(e) !== undefined && specified(e, "visibility") === "visible";
/** The elements at a point of the window, the topmost first. */
host.elementsAt = (doc, x, y) => { if (doc !== document || !(x >= 0 && y >= 0 && x <= view.width && y <= view.height)) return []; layout(); const found = host.hitAt(x + host.scroll.x, y + host.scroll.y); return found.length ? found : [document.documentElement].filter(Boolean); };
host.pageSize = () => { if (document.documentElement === null || boxOf(document.documentElement) === undefined) return { width: view.width, height: view.height }; const [width, height] = host.pageExtent(); return { width: Math.max(view.width, Math.round(width)), height: Math.max(view.height, Math.round(height)) }; };
const limit = (v, max) => Math.min(Math.max(v, 0), Math.max(max, 0));
host.scrollPage = (x, y) => { const s = host.pageSize(), nx = limit(x ?? host.scroll.x, s.width - view.width), ny = limit(y ?? host.scroll.y, s.height - view.height); if (nx === host.scroll.x && ny === host.scroll.y) return; host.scroll.x = nx; host.scroll.y = ny; host.setTimer(() => { host.fire(document, "scroll", { bubbles: true }); checkWatchers(); }, 0, false); };
host.scrollElement = (e, x, y) => { if (e === document.documentElement || e === document.body) { host.scrollPage(x, y); return; } const b = boxOf(e), old = host.scrolled.get(e) ?? [0, 0], nx = Math.max(0, x ?? old[0]), ny = b?.scroll === undefined ? 0 : limit(y ?? old[1], b.scroll - b.height); if (nx === old[0] && ny === old[1]) return; host.scrolled.set(e, [nx, ny]); host.setScrolled(e, nx, ny); host.setTimer(() => { host.fire(e, "scroll", {}); checkWatchers(); }, 0, false); };
host.scrollTo = (e) => { const r = host.rectOf(e); for (let p = host.parentElement(e); p !== null; p = host.parentElement(p)) { const b = boxOf(p); if (b?.scroll > b?.height && p !== document.documentElement && p !== document.body) { const c = boxAt(e); host.scrollElement(p, undefined, (host.scrolled.get(p)?.[1] ?? 0) + c.y - b.y); } } if (r.top < 0 || r.bottom > view.height) host.scrollPage(undefined, host.scroll.y + r.top - Math.max(0, (view.height - r.height) / 2)); };
defineScroll("scrollWidth", (e) => e === document.documentElement || e === document.body ? host.pageSize().width : host.rectOf(e).width); defineScroll("scrollHeight", (e) => e === document.documentElement || e === document.body ? host.pageSize().height : boxOf(e)?.scroll ?? host.rectOf(e).height);
defineScroll("scrollTop", (e) => e === document.documentElement ? host.scroll.y : host.scrolled.get(e)?.[1] ?? 0, 1); defineScroll("scrollLeft", (e) => e === document.documentElement ? host.scroll.x : host.scrolled.get(e)?.[0] ?? 0, 1);
defineScroll("clientWidth", (e) => e === document.documentElement ? view.width : displayOf(e) === "inline" ? 0 : Math.round(host.rectOf(e).width - borderOf(e, "left") - borderOf(e, "right"))); defineScroll("clientHeight", (e) => e === document.documentElement ? view.height : displayOf(e) === "inline" ? 0 : Math.round(host.rectOf(e).height - borderOf(e, "top") - borderOf(e, "bottom")));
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

// Ranges and the selection

const sizeOf = (n) => host.kind(n) === TEXT || host.kind(n) === 8 ? host.data(n).length : host.children(n).length;
const indexOf = (n) => { let i = 0; while ((n = host.prev(n)) !== null) i++; return i; };
const compare = (a, i, b, j) => { if (a === b) return Math.sign(i - j); if (host.holds(a, b)) { let c = b; while (host.parent(c) !== a) c = host.parent(c); return indexOf(c) < i ? 1 : -1; } if (host.holds(b, a)) return -compare(b, j, a, i); return host.compare(a, b) ?? -1; };
class AbstractRange { constructor() { throw new TypeError("Illegal constructor"); } } platform(AbstractRange);
class Range {
  #a; #i = 0; #b; #j = 0;
  constructor(doc = document) { this.#a = this.#b = host.isNode(doc) ? doc : document; }
  get startContainer() { return this.#a; } get startOffset() { return this.#i; } get endContainer() { return this.#b; } get endOffset() { return this.#j; } get collapsed() { return this.#a === this.#b && this.#i === this.#j; } get commonAncestorContainer() { let n = this.#a; while (!host.holds(n, this.#b)) n = host.parent(n); return n; }
  #check(n, i) { if (!host.isNode(n)) throw new TypeError("parameter 1 is not of type 'Node'."); if (host.kind(n) === 10) throw fault("InvalidNodeTypeError", "The node provided is of type '" + n.nodeName + "'."); if (i > sizeOf(n)) throw fault("IndexSizeError", `The offset ${i} is larger than the node's length (${sizeOf(n)}).`); }
  setStart(n, i) { i = i >>> 0; this.#check(n, i); this.#a = n; this.#i = i; if (host.rootOf(n) !== host.rootOf(this.#b) || compare(n, i, this.#b, this.#j) > 0) { this.#b = n; this.#j = i; } } setEnd(n, i) { i = i >>> 0; this.#check(n, i); this.#b = n; this.#j = i; if (host.rootOf(n) !== host.rootOf(this.#a) || compare(this.#a, this.#i, n, i) > 0) { this.#a = n; this.#i = i; } }
  #up(n) { const p = host.isNode(n) ? host.parent(n) : null; if (p === null) throw fault("InvalidNodeTypeError", "the given Node has no parent."); return p; }
  setStartBefore(n) { this.setStart(this.#up(n), indexOf(n)); } setStartAfter(n) { this.setStart(this.#up(n), indexOf(n) + 1); } setEndBefore(n) { this.setEnd(this.#up(n), indexOf(n)); } setEndAfter(n) { this.setEnd(this.#up(n), indexOf(n) + 1); } collapse(toStart = false) { if (toStart) { this.#b = this.#a; this.#j = this.#i; } else { this.#a = this.#b; this.#i = this.#j; } } selectNode(n) { const p = this.#up(n), i = indexOf(n); this.setStart(p, i); this.setEnd(p, i + 1); } selectNodeContents(n) { this.#check(n, 0); this.setStart(n, 0); this.setEnd(n, sizeOf(n)); }
  compareBoundaryPoints(how, r) { const [a, i] = how === 0 || how === 3 ? [r.startContainer, r.startOffset] : [r.endContainer, r.endOffset], [b, j] = how === 0 || how === 1 ? [this.#a, this.#i] : [this.#b, this.#j]; return how === 0 ? compare(this.#a, this.#i, r.startContainer, r.startOffset) : how === 1 ? compare(this.#b, this.#j, r.startContainer, r.startOffset) : how === 2 ? compare(this.#b, this.#j, r.endContainer, r.endOffset) : compare(this.#a, this.#i, r.endContainer, r.endOffset); }
  comparePoint(n, i) { return compare(n, i, this.#a, this.#i) < 0 ? -1 : compare(n, i, this.#b, this.#j) > 0 ? 1 : 0; } isPointInRange(n, i) { return host.rootOf(n) === host.rootOf(this.#a) && this.comparePoint(n, i) === 0; } intersectsNode(n) { const p = host.parent(n); if (p === null) return true; const i = indexOf(n); return compare(p, i, this.#b, this.#j) < 0 && compare(p, i + 1, this.#a, this.#i) > 0; }
  cloneRange() { const r = new Range(); r.setStart(this.#a, this.#i); r.setEnd(this.#b, this.#j); return r; } detach() {}
  /** Goes over what is inside; `take` also removes it from the page. */
  #copy(take) {
    const f = host.ownerOf(this.#a).createDocumentFragment(); if (this.collapsed) return f;
    const a = this.#a, b = this.#b, i = this.#i, j = this.#j, common = this.commonAncestorContainer;
    if (take) { let n = a; if (!host.holds(a, b)) { while (host.parent(n) !== common) n = host.parent(n); this.#a = this.#b = common; this.#i = this.#j = indexOf(n) + 1; } else { this.#b = a; this.#j = i; } }
    const part = (n, into) => { // the part of `n` that is inside goes into `into`
      const s = compare(n, 0, a, i) >= 0 || (n !== a && !host.holds(n, a)), e = compare(n, sizeOf(n), b, j) <= 0;
      if (host.kind(n) === TEXT || host.kind(n) === 8) { const from = n === a ? i : 0, to = n === b ? j : sizeOf(n), whole = from === 0 && to === sizeOf(n); if (whole && take && n !== a && n !== b) { into.appendChild(n); return; } const c = n.cloneNode(); host.setData(c, host.data(n).slice(from, to)); into.appendChild(c); if (take) host.setText(n, host.data(n).slice(0, from) + host.data(n).slice(to)); return; }
      const inside = (n !== a || i === 0) && !host.holds(n, a) && !host.holds(n, b);
      if (inside) { into.appendChild(take ? n : n.cloneNode(true)); return; }
      const c = n.cloneNode(); into.appendChild(c); parts(n, c);
    };
    const parts = (n, into) => { host.children(n).forEach((c, k) => { const before = n === a && k < i || (n !== a && host.holds(n, a) && !host.holds(c, a) && host.compare(c, a) < 0), after = n === b && k >= j || (n !== b && host.holds(n, b) && !host.holds(c, b) && host.compare(c, b) > 0); if (!before && !after) part(c, into); }); };
    if (host.kind(common) === TEXT) part(common, f); else parts(common, f);
    return f;
  }
  cloneContents() { return this.#copy(false); } extractContents() { return this.#copy(true); } deleteContents() { this.#copy(true); }
  insertNode(n) { let at = this.#a, before; if (host.kind(at) === TEXT) { before = this.#i === 0 ? at : this.#i >= sizeOf(at) ? host.next(at) : at.splitText(this.#i); at = host.parent(before ?? this.#a); } else before = host.children(at)[this.#i] ?? null; const wasEmpty = this.collapsed, count = host.kind(n) === 11 ? host.children(n).length : 1; at.insertBefore(n, before); if (wasEmpty) this.setEnd(at, (before === null ? sizeOf(at) : indexOf(before))); } surroundContents(n) { const f = this.extractContents(); n.replaceChildren(); this.insertNode(n); n.appendChild(f); this.selectNode(n); } createContextualFragment(html) { const f = host.fragmentOf(String(html), host.kind(this.#a) === ELEMENT ? this.#a : host.parentElement(this.#a) ?? document.body); for (const s of host.query(f, "script", true)) host.started.drop(s); return f; }
  toString() { let out = ""; const walk = (n) => { if (host.kind(n) === TEXT) { if (this.intersectsNode(n)) out += host.data(n).slice(n === this.#a ? this.#i : 0, n === this.#b ? this.#j : undefined); } else for (const c of host.children(n)) walk(c); }; walk(this.commonAncestorContainer); return out; }
  getClientRects() { layout(); const out = [], common = this.commonAncestorContainer, walk = (n) => { if (host.kind(n) === TEXT) { if (n !== common && !this.intersectsNode(n)) return; const a = n === this.#a ? this.#i : 0, b = n === this.#b ? this.#j : Infinity; for (const t of spotsAt(n)) { const from = Math.max(a, t.at) - t.at, to = Math.min(b, t.at + t.length) - t.at; if (to < from || (to === from && !this.collapsed)) continue; const each = t.width / Math.max(1, t.length); out.push(new DOMRect(t.x + from * each - host.scroll.x, t.y - host.scroll.y, (to - from) * each, t.height)); } } else for (const c of host.children(n)) { if (n === common && (n === this.#a && indexOf(c) < this.#i || n === this.#b && indexOf(c) >= this.#j)) continue; if (host.kind(c) === ELEMENT && !host.holds(c, this.#a) && !host.holds(c, this.#b) && host.hasBox(c) && this.intersectsNode(c)) out.push(host.rectOf(c)); else walk(c); } }; walk(common); return out; }
  getBoundingClientRect() { const all = this.getClientRects(); if (all.length === 0) return new DOMRect(); const x = Math.min(...all.map((r) => r.left)), y = Math.min(...all.map((r) => r.top)); return new DOMRect(x, y, Math.max(...all.map((r) => r.right)) - x, Math.max(...all.map((r) => r.bottom)) - y); }
}
platform(Range, { START_TO_START: 0, START_TO_END: 1, END_TO_END: 2, END_TO_START: 3 });
class StaticRange { constructor(i) { Object.assign(this, i); } } platform(StaticRange);
class CaretPosition { constructor(n, i) { this.offsetNode = n; this.offset = i; } getClientRect() { const r = new Range(); r.setStart(this.offsetNode, this.offset); r.collapse(true); return r.getClientRects()[0] ?? null; } } platform(CaretPosition);
const textsIn = (e, out = []) => { for (const c of childrenOf(e)) if (host.kind(c) === TEXT) out.push(c); else textsIn(c, out); return out; };
const caretAt = (x, y) => { const e = host.elementsAt(document, x, y)[0]; if (e === undefined) return null; const px = x + host.scroll.x, py = y + host.scroll.y; let best = null; for (const n of textsIn(e)) for (const t of spotsAt(n)) { const dy = py < t.y ? t.y - py : py > t.y + t.height ? py - t.y - t.height : 0, dx = px < t.x ? t.x - px : px > t.x + t.width ? px - t.x - t.width : 0, d = dy * 1000 + dx; if (best === null || d < best[0]) best = [d, n, t.at + Math.min(t.length, Math.max(0, Math.round((px - t.x) / Math.max(t.width / Math.max(1, t.length), 0.01))))]; } return best === null ? [e, 0] : [best[1], Math.min(best[2], sizeOf(best[1]))]; };
def(window.Document.prototype, { caretPositionFromPoint(x, y) { const c = caretAt(+x, +y); return c === null ? null : new CaretPosition(c[0], c[1]); }, caretRangeFromPoint(x = 0, y = 0) { const c = caretAt(+x, +y); if (c === null) return null; const r = new Range(); r.setStart(c[0], c[1]); r.collapse(true); return r; } });
class Selection {
  #r = null; #back = false;
  constructor(key) { if (key !== RECT) throw new TypeError("Illegal constructor"); }
  get rangeCount() { return this.#r === null ? 0 : 1; } get anchorNode() { return this.#r === null ? null : this.#back ? this.#r.endContainer : this.#r.startContainer; } get anchorOffset() { return this.#r === null ? 0 : this.#back ? this.#r.endOffset : this.#r.startOffset; } get focusNode() { return this.#r === null ? null : this.#back ? this.#r.startContainer : this.#r.endContainer; } get focusOffset() { return this.#r === null ? 0 : this.#back ? this.#r.startOffset : this.#r.endOffset; } get isCollapsed() { return this.#r === null || this.#r.collapsed; } get type() { return this.#r === null ? "None" : this.#r.collapsed ? "Caret" : "Range"; }
  #set(r, back = false) { this.#r = r; this.#back = back; host.setTimer(() => host.fire(document, "selectionchange", {}), 0, false); }
  getRangeAt(i) { if (this.#r === null || i !== 0) throw fault("IndexSizeError", `${i} is not a valid index.`); return this.#r; } addRange(r) { if (this.#r === null) this.#set(r); } removeRange(r) { if (r === this.#r) this.#set(null); } removeAllRanges() { if (this.#r !== null) this.#set(null); } empty() { this.removeAllRanges(); }
  collapse(n, i = 0) { if (n === null) { this.removeAllRanges(); return; } const r = new Range(); r.setStart(n, i); r.collapse(true); this.#set(r); } setPosition(n, i = 0) { this.collapse(n, i); } collapseToStart() { const r = this.getRangeAt(0).cloneRange(); r.collapse(true); this.#set(r); } collapseToEnd() { const r = this.getRangeAt(0).cloneRange(); r.collapse(false); this.#set(r); }
  selectAllChildren(n) { const r = new Range(); r.selectNodeContents(n); this.#set(r); } extend(n, i = 0) { this.setBaseAndExtent(this.anchorNode, this.anchorOffset, n, i); } setBaseAndExtent(a, i, b, j) { const r = new Range(), back = compare(a, i, b, j) > 0; if (back) { r.setStart(b, j); r.setEnd(a, i); } else { r.setStart(a, i); r.setEnd(b, j); } this.#set(r, back); }
  containsNode(n, partly = false) { return this.#r !== null && this.#r.intersectsNode(n) && (partly || compare(host.parent(n), indexOf(n), this.#r.startContainer, this.#r.startOffset) >= 0 && compare(host.parent(n), indexOf(n) + 1, this.#r.endContainer, this.#r.endOffset) <= 0); } deleteFromDocument() { this.#r?.deleteContents(); } modify() {} toString() { return this.#r === null ? "" : this.#r.toString(); }
}
platform(Selection);
const selection = new Selection(RECT);
def(window, { getSelection() { return selection; } });

// Walking through a tree

const NodeFilter = { FILTER_ACCEPT: 1, FILTER_REJECT: 2, FILTER_SKIP: 3, SHOW_ALL: 0xffffffff, SHOW_ELEMENT: 1, SHOW_ATTRIBUTE: 2, SHOW_TEXT: 4, SHOW_CDATA_SECTION: 8, SHOW_PROCESSING_INSTRUCTION: 64, SHOW_COMMENT: 128, SHOW_DOCUMENT: 256, SHOW_DOCUMENT_TYPE: 512, SHOW_DOCUMENT_FRAGMENT: 1024 };
expose({ NodeFilter });
class TreeWalker {
  constructor(key, root, what, filter) { if (key !== RECT) throw new TypeError("Illegal constructor"); this.root = root; this.whatToShow = what; this.filter = filter; this.currentNode = root; }
  #ask(n) { if (((1 << (host.kind(n) - 1)) & this.whatToShow) === 0) return 3; const f = this.filter; return f === null ? 1 : typeof f === "function" ? call(f, undefined, n) : f.acceptNode(n); }
  #child(first) { let n = first ? host.first(this.currentNode) : host.last(this.currentNode); const step = first ? host.next : host.prev; while (n !== null) { const r = this.#ask(n); if (r === 1) return this.currentNode = n; if (r === 3) { const c = first ? host.first(n) : host.last(n); if (c !== null) { n = c; continue; } } while (n !== null) { const s = step(n); if (s !== null) { n = s; break; } const p = host.parent(n); if (p === null || p === this.root || p === this.currentNode) return null; n = p; } } return null; }
  firstChild() { return this.#child(true); } lastChild() { return this.#child(false); }
  #sibling(fwd) { let n = this.currentNode; if (n === this.root) return null; const step = fwd ? host.next : host.prev; for (;;) { let s = step(n); while (s !== null) { n = s; const r = this.#ask(n); if (r === 1) return this.currentNode = n; s = fwd ? host.first(n) : host.last(n); if (r === 2 || s === null) s = step(n); } n = host.parent(n); if (n === null || n === this.root || this.#ask(n) === 1) return null; } }
  nextSibling() { return this.#sibling(true); } previousSibling() { return this.#sibling(false); } parentNode() { let n = this.currentNode; while (n !== null && n !== this.root) { n = host.parent(n); if (n !== null && this.#ask(n) === 1) return this.currentNode = n; } return null; }
  nextNode() { let n = this.currentNode, r = 1; for (;;) { while (r !== 2 && host.first(n) !== null) { n = host.first(n); r = this.#ask(n); if (r === 1) return this.currentNode = n; } let t = n; for (;;) { if (t === this.root) return null; const s = host.next(t); if (s !== null) { n = s; break; } t = host.parent(t); if (t === null) return null; } r = this.#ask(n); if (r === 1) return this.currentNode = n; } }
  previousNode() { let n = this.currentNode; while (n !== this.root) { let s = host.prev(n); while (s !== null) { n = s; let r = this.#ask(n); while (r !== 2 && host.last(n) !== null) { n = host.last(n); r = this.#ask(n); } if (r === 1) return this.currentNode = n; s = host.prev(n); } if (n === this.root || host.parent(n) === null) return null; n = host.parent(n); if (this.#ask(n) === 1) return this.currentNode = n; } return null; }
}
platform(TreeWalker);
class NodeIterator { #w; #before = true; constructor(key, root, what, filter) { this.#w = new TreeWalker(key, root, what, filter); this.referenceNode = root; } get root() { return this.#w.root; } get whatToShow() { return this.#w.whatToShow; } get filter() { return this.#w.filter; } get pointerBeforeReferenceNode() { return this.#before; } #ok(n) { const f = this.filter; return ((1 << (host.kind(n) - 1)) & this.whatToShow) !== 0 && (f === null || (typeof f === "function" ? call(f, undefined, n) : f.acceptNode(n)) === 1); }
  nextNode() { let n = this.referenceNode; for (;;) { if (this.#before) this.#before = false; else { let t = host.first(n); while (t === null && n !== null) { if (n === this.root) return null; t = host.next(n); if (t === null) n = host.parent(n); } if (t === null) return null; n = t; } if (this.#ok(n)) return this.referenceNode = n; } } previousNode() { let n = this.referenceNode; for (;;) { if (!this.#before) this.#before = true; else { if (n === this.root) return null; let t = host.prev(n); if (t === null) t = host.parent(n); else while (host.last(t) !== null) t = host.last(t); if (t === null) return null; n = t; } if (this.#ok(n)) return this.referenceNode = n; } } detach() {} }
platform(NodeIterator);
const forWalk = (root, what, filter) => { if (!host.isNode(root)) throw new TypeError("parameter 1 is not of type 'Node'."); return [RECT, root, what === undefined || what === null ? 0xffffffff : what >>> 0, filter ?? null]; };
host.walker = (...a) => new TreeWalker(...forWalk(...a)); host.nodeIterator = (...a) => new NodeIterator(...forWalk(...a));

// Observers of size and place

const watchersOf = { size: new Set(), place: new Set() };
let isChecking = false;
const wantCheck = host.wantCheck = () => { if (isChecking || (watchersOf.size.size === 0 && watchersOf.place.size === 0)) return; isChecking = true; host.setTimer(() => { isChecking = false; checkWatchers(); }, 0, false); };
const checkWatchers = () => { for (const w of [...watchersOf.size, ...watchersOf.place]) w(); };
host.onChildren = wantCheck;
for (const a of ["class", "style", "hidden"]) { const old = host.attrHooks.get(a); host.attrHooks.set(a, old === undefined ? wantCheck : (...x) => { old(...x); wantCheck(); }); }
class ResizeObserver {
  #f; #on = new Map(); #run;
  constructor(f) { if (typeof f !== "function") throw new TypeError("Failed to construct 'ResizeObserver': parameter 1 is not of type 'Function'."); this.#f = f; this.#run = () => { const out = []; for (const [e, old] of this.#on) { const c = host.contentSize(e), r = host.rectOf(e); if (old !== null && old.width === c.width && old.height === c.height) continue; this.#on.set(e, { width: c.width, height: c.height }); const one = (w, h) => [{ inlineSize: w, blockSize: h }]; out.push({ target: e, contentRect: new DOMRectReadOnly(0, 0, c.width, c.height), borderBoxSize: one(r.width, r.height), contentBoxSize: one(c.width, c.height), devicePixelContentBoxSize: one(c.width * view.scale, c.height * view.scale) }); } if (out.length) try { call(this.#f, this, out, this); } catch (x) { host.report(x); } }; }
  observe(e) { if (!host.isNode(e)) throw new TypeError("parameter 1 is not of type 'Element'."); this.#on.set(e, null); watchersOf.size.add(this.#run); wantCheck(); } unobserve(e) { this.#on.delete(e); if (this.#on.size === 0) watchersOf.size.delete(this.#run); } disconnect() { this.#on.clear(); watchersOf.size.delete(this.#run); }
}
platform(ResizeObserver);
class IntersectionObserverEntry { constructor(i) { Object.assign(this, i); } } platform(IntersectionObserverEntry);
class IntersectionObserver {
  #f; #on = new Map(); #run; #queue = []; #margin;
  constructor(f, o = {}) { if (typeof f !== "function") throw new TypeError("Failed to construct 'IntersectionObserver': parameter 1 is not of type 'Function'."); this.#f = f; this.root = o.root ?? null; this.rootMargin = o.rootMargin || "0px 0px 0px 0px"; this.thresholds = [].concat(o.threshold ?? 0).sort((a, b) => a - b); const m = this.rootMargin.split(/\s+/); this.#margin = [m[0], m[1] ?? m[0], m[2] ?? m[0], m[3] ?? m[1] ?? m[0]];
    this.#run = () => { const box = this.root === null || this.root === document ? new DOMRect(0, 0, view.width, view.height) : host.rectOf(this.root), by = this.#margin.map((x, i) => lengthOf(x, i % 2 ? box.width : box.height, 16) ?? 0), t = box.top - by[0], r = box.right + by[1], b = box.bottom + by[2], l = box.left - by[3]; for (const [e, old] of this.#on) { const a = host.rectOf(e), has = host.hasBox(e), x = Math.max(a.left, l), y = Math.max(a.top, t), w = Math.min(a.right, r) - x, h = Math.min(a.bottom, b) - y, isIn = has && w >= 0 && h >= 0, area = a.width * a.height, ratio = !isIn ? 0 : area > 0 ? w * h / area : 1, level = isIn ? this.thresholds.filter((v) => ratio >= v).length + (ratio === 0 ? 0.5 : 0) : -1; if (level === old) continue; this.#on.set(e, level); if (old === undefined || (old >= 0) !== isIn || Math.floor(level) !== Math.floor(old)) this.#queue.push(new IntersectionObserverEntry({ target: e, isIntersecting: isIn && ratio >= Math.min(...this.thresholds, 1) - 1e-9, intersectionRatio: ratio, boundingClientRect: a, intersectionRect: isIn ? new DOMRect(x, y, w, h) : new DOMRect(), rootBounds: new DOMRect(l, t, r - l, b - t), time: host.now() })); } if (this.#queue.length) try { call(this.#f, this, this.takeRecords(), this); } catch (x) { host.report(x); } }; }
  observe(e) { if (!host.isNode(e)) throw new TypeError("parameter 1 is not of type 'Element'."); if (!this.#on.has(e)) this.#on.set(e, undefined); watchersOf.place.add(this.#run); wantCheck(); } unobserve(e) { this.#on.delete(e); if (this.#on.size === 0) watchersOf.place.delete(this.#run); } disconnect() { this.#on.clear(); watchersOf.place.delete(this.#run); } takeRecords() { const q = this.#queue; this.#queue = []; return q; }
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
const running = new Set(); host.handlers(Animation.prototype, ["onfinish", "oncancel", "onremove"]); platform(Animation);
class KeyframeEffect { #o; #f; constructor(target, frames, options = {}) { this.target = target; this.#f = frames; this.#o = typeof options === "number" ? { duration: options } : { ...options }; } getKeyframes() { return Array.isArray(this.#f) ? this.#f : [this.#f ?? {}]; } setKeyframes(f) { this.#f = f; } updateTiming(t) { Object.assign(this.#o, t); } getTiming() { return { delay: 0, direction: "normal", duration: "auto", easing: "linear", endDelay: 0, fill: "auto", iterationStart: 0, iterations: 1, ...this.#o }; } getComputedTiming() { const t = this.getTiming(), d = t.duration === "auto" ? 0 : t.duration, a = d * t.iterations || 0; return { ...t, duration: d, fill: t.fill === "auto" ? "none" : t.fill, activeDuration: a, endTime: Math.max(0, t.delay + a + t.endDelay), localTime: null, progress: null, currentIteration: null }; } } platform(KeyframeEffect);
def(window.Element.prototype, { animate(frames, options = {}) { const a = new Animation(new KeyframeEffect(this, frames, options)); if (isObject(options) && options.id !== undefined) a.id = String(options.id); a.play(); return a; }, getAnimations() { return [...running].filter((a) => a.effect?.target === this); } }); def(window.Document.prototype, { getAnimations() { return [...running]; } });
host.fontSet = () => { const f = new EventTarget(); Object.assign(f, { status: "loaded", size: 0, load: () => Promise.resolve([]), check: () => true, add() { return f; }, delete: () => false, clear() {}, has: () => false, forEach() {}, [Symbol.iterator]: () => [][Symbol.iterator]() }); f.ready = Promise.resolve(f); return f; };
class FontFace { constructor(family, source, d = {}) { this.family = family; this.source = source; this.status = "unloaded"; Object.assign(this, { style: "normal", weight: "normal", display: "auto" }, d); } load() { this.status = "loaded"; return Promise.resolve(this); } get loaded() { return Promise.resolve(this); } } platform(FontFace);
})
