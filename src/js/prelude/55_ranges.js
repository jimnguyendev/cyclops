// Pieces of a document: ranges, the selection, and walks through a tree.
//
// A range stays where it is when the tree around it changes: what is typed in front of it moves it
// along, and what is removed around it lets it shrink. `50_dom.js` does that, with `host.followRange`.
(function (host, window) {
"use strict";
const { platform, def, fault, call, isObject, needNode, isAttr, isText, isData, parentOf, rootOf, indexOf, sizeOf, childrenOf, replaceData } = host;
const { document, DOMRect } = window;
const ELEMENT = 1, TEXT = 3, DOCUMENT = 9, DOCTYPE = 10, FRAGMENT = 11;
const { holds } = host, isInside = (n, top) => n === top || !isAttr(n) && !isAttr(top) && holds(top, n);
const wants = (n, args, what) => { if (args.length < n) throw new TypeError(`Failed to execute '${what}': ${n} argument${n > 1 ? "s" : ""} required, but only ${args.length} present.`); };

/** Whether white space in a text is shown as one space each. */
const collapses = host.collapses = (n) => { const e = host.parentElement(n); return e !== null && !/^(pre$|pre-wrap|break)/.test(window.getComputedStyle(e).whiteSpace); };
/** How far from the start of a piece `t` of a text the letter at `i` begins. */
/** How far from the left end of a piece of text a letter begins. */
const along = (n, t, i) => t.isBack ? t.width - ahead(n, t, i) : ahead(n, t, i);
const ahead = (n, t, i) => { if (i <= t.at) return 0; const end = t.at + t.length; if (i >= end) return t.width; const text = host.data(n).slice(t.at, i); return Math.min(t.width, host.widthIn(host.parentElement(n), collapses(n) ? text.replace(/[\t\n\f\r ]+/g, " ") : text)); };
/** Where one place is, seen from another: -1 before it, 0 there, 1 behind it. Both are in one tree. */
const compare = (a, i, b, j) => {
  if (a === b) return Math.sign(i - j);
  if (isInside(b, a)) { let c = b; while (parentOf(c) !== a) c = parentOf(c); return indexOf(c) < i ? 1 : -1; }
  if (isInside(a, b)) return -compare(b, j, a, i);
  return host.compare(a, b) ?? -1;
};
const checkPlace = (n, i) => { if (host.kindOf(n) === DOCTYPE) throw fault("InvalidNodeTypeError", `The node provided is of type '${n.nodeName}'.`); if (i > sizeOf(n)) throw fault("IndexSizeError", `The offset ${i} is larger than the node's length (${sizeOf(n)}).`); };
const parentFor = (n) => { const p = parentOf(needNode(n, "setStart")); if (p === null) throw fault("InvalidNodeTypeError", "the given Node has no parent."); return p; };

// What a range is made of: `{ a, i, b, j }`, its first node and the place in it, and its last.

const KEY = {}; let stateOf;
class AbstractRange {
  #s;
  constructor(key, s) { if (key !== KEY) throw new TypeError("Illegal constructor"); this.#s = s; }
  static { stateOf = (r) => r.#s; }
  get startContainer() { return this.#s.a; } get startOffset() { return this.#s.i; } get endContainer() { return this.#s.b; } get endOffset() { return this.#s.j; } get collapsed() { const s = this.#s; return s.a === s.b && s.i === s.j; }
}
platform(AbstractRange);
const followed = (a, i, b, j) => { const s = { a, i, b, j }; host.followRange(s); return s; };
const setStart = (s, n, i) => { checkPlace(n, i); if (rootOf(n) !== rootOf(s.b) || compare(n, i, s.b, s.j) > 0) { s.b = n; s.j = i; } s.a = n; s.i = i; };
const setEnd = (s, n, i) => { checkPlace(n, i); if (rootOf(n) !== rootOf(s.a) || compare(s.a, s.i, n, i) > 0) { s.a = n; s.i = i; } s.b = n; s.j = i; };
const select = (s, n) => { const p = parentFor(n), i = indexOf(n); s.a = s.b = p; s.i = i; s.j = i + 1; };
const commonOf = (s) => { let n = s.a; while (!isInside(s.b, n)) n = parentOf(n); return n; };
const isWithin = (s, n) => compare(n, 0, s.a, s.i) > 0 && compare(n, sizeOf(n), s.b, s.j) < 0;
/** Where a range is once all in it has gone. */
const restOf = (s) => { if (isInside(s.b, s.a)) return [s.a, s.i]; let n = s.a; for (let p; (p = parentOf(n)) !== null && !isInside(s.b, p);) n = p; return [parentOf(n), indexOf(n) + 1]; };
/** What is in the range as a fragment: a copy, or with `takes` the nodes themselves. */
const contents = (s, takes) => {
  const { a, i, b, j } = s, f = host.ownerOf(a).createDocumentFragment(); if (a === b && i === j) return f;
  const cut = (n, from, to) => { const c = n.cloneNode(); host.setData(c, host.data(n).slice(from, to)); f.appendChild(c); if (takes) replaceData(n, from, to - from, ""); };
  if (a === b && isData(a)) { cut(a, i, j); return f; }
  const common = commonOf(s), kids = childrenOf(common), first = isInside(b, a) ? null : kids.find((c) => isInside(a, c)), last = isInside(a, b) ? null : kids.find((c) => isInside(b, c)), whole = kids.filter((c) => isWithin(s, c));
  if (whole.some((c) => host.kind(c) === DOCTYPE)) throw fault("HierarchyRequestError", "A doctype cannot be taken out.");
  const rest = takes ? restOf(s) : null;
  const part = (n, s) => { const c = n.cloneNode(); f.appendChild(c); c.appendChild(contents(s, takes)); };
  if (first) { if (isData(first)) cut(a, i, sizeOf(a)); else part(first, { a, i, b: first, j: sizeOf(first) }); }
  for (const c of whole) f.appendChild(takes ? c : c.cloneNode(true));
  if (last) { if (isData(last)) cut(b, 0, j); else part(last, { a: last, i: 0, b, j }); }
  if (takes) { [s.a, s.i] = rest; s.b = s.a; s.j = s.i; }
  return f;
};
const empty = (s) => {
  const { a, i, b, j } = s; if (a === b && i === j) return; if (a === b && isData(a)) { replaceData(a, i, j - i, ""); return; }
  const gone = [], look = (n) => { for (const c of childrenOf(n)) if (isWithin(s, c)) gone.push(c); else look(c); }, rest = restOf(s); look(commonOf(s));
  if (isData(a)) replaceData(a, i, sizeOf(a) - i, ""); for (const n of gone) host.remove(n); if (isData(b)) replaceData(b, 0, j, "");
  [s.a, s.i] = rest; s.b = s.a; s.j = s.i;
};
const put = (s, node) => {
  const { a, i } = s, k = host.kindOf(a), refuse = (why) => { throw fault("HierarchyRequestError", `Failed to execute 'insertNode' on 'Range': ${why}`); };
  if (k === 7 || k === 8 || isText(a) && parentOf(a) === null || a === node || isAttr(a)) refuse("There is no place for a node here.");
  let before = isText(a) ? a : childrenOf(a)[i] ?? null; const parent = before === null ? a : parentOf(before); host.checkInsert(parent, node, before, "insertNode");
  if (isText(a)) before = host.splitText(a, i); if (before === node) before = host.next(before); if (parentOf(node) !== null) host.remove(node);
  const end = (before === null ? sizeOf(parent) : indexOf(before)) + (host.kind(node) === FRAGMENT ? sizeOf(node) : 1); host.put(parent, node, before);
  if (s.a === s.b && s.i === s.j) { s.b = parent; s.j = end; }
};
const touches = (s, n) => { if (rootOf(n) !== rootOf(s.a)) return false; const p = parentOf(n); if (p === null) return true; const i = indexOf(n); return compare(p, i, s.b, s.j) < 0 && compare(p, i + 1, s.a, s.i) > 0; };
const textOf = (s) => {
  if (s.a === s.b && isText(s.a)) return host.data(s.a).slice(s.i, s.j); let out = isText(s.a) ? host.data(s.a).slice(s.i) : "";
  const walk = (n) => { for (const c of childrenOf(n)) if (isText(c)) { if (isWithin(s, c)) out += host.data(c); } else walk(c); }; if (!isAttr(s.a)) walk(commonOf(s)); return isText(s.b) ? out + host.data(s.b).slice(0, s.j) : out;
};

class Range extends AbstractRange {
  constructor(key = undefined, s = undefined) { super(KEY, key === KEY ? s : followed(document, 0, document, 0)); }
  get commonAncestorContainer() { return commonOf(stateOf(this)); }
  setStart(n, i) { wants(2, arguments, "setStart' on 'Range"); setStart(stateOf(this), needNode(n, "setStart"), i >>> 0); } setEnd(n, i) { wants(2, arguments, "setEnd' on 'Range"); setEnd(stateOf(this), needNode(n, "setEnd"), i >>> 0); }
  setStartBefore(n) { const p = parentFor(n); setStart(stateOf(this), p, indexOf(n)); } setStartAfter(n) { const p = parentFor(n); setStart(stateOf(this), p, indexOf(n) + 1); } setEndBefore(n) { const p = parentFor(n); setEnd(stateOf(this), p, indexOf(n)); } setEndAfter(n) { const p = parentFor(n); setEnd(stateOf(this), p, indexOf(n) + 1); }
  collapse(toStart = false) { const s = stateOf(this); if (toStart) { s.b = s.a; s.j = s.i; } else { s.a = s.b; s.i = s.j; } }
  selectNode(n) { select(stateOf(this), n); } selectNodeContents(n) { needNode(n, "selectNodeContents"); checkPlace(n, 0); const s = stateOf(this); s.a = s.b = n; s.i = 0; s.j = sizeOf(n); }
  compareBoundaryPoints(how, other) {
    wants(2, arguments, "compareBoundaryPoints' on 'Range"); how = how & 0xffff; const s = stateOf(this), o = stateOf(other); if (how > 3) throw fault("NotSupportedError", "The comparison method provided must be one of 'START_TO_START', 'START_TO_END', 'END_TO_END', or 'END_TO_START'.");
    if (rootOf(s.a) !== rootOf(o.a)) throw fault("WrongDocumentError", "The two Ranges are not in the same tree."); const [a, i] = how === 0 || how === 3 ? [s.a, s.i] : [s.b, s.j], [b, j] = how < 2 ? [o.a, o.i] : [o.b, o.j]; return compare(a, i, b, j);
  }
  comparePoint(n, i) { wants(2, arguments, "comparePoint' on 'Range"); const s = stateOf(this); needNode(n, "comparePoint"); i = i >>> 0; if (rootOf(n) !== rootOf(s.a)) throw fault("WrongDocumentError", "The node provided is not in the same tree as the Range."); checkPlace(n, i); return compare(n, i, s.a, s.i) < 0 ? -1 : compare(n, i, s.b, s.j) > 0 ? 1 : 0; }
  isPointInRange(n, i) { wants(2, arguments, "isPointInRange' on 'Range"); const s = stateOf(this); needNode(n, "isPointInRange"); i = i >>> 0; if (rootOf(n) !== rootOf(s.a)) return false; checkPlace(n, i); return compare(n, i, s.a, s.i) >= 0 && compare(n, i, s.b, s.j) <= 0; }
  intersectsNode(n) { return touches(stateOf(this), needNode(n, "intersectsNode")); }
  cloneRange() { const s = stateOf(this); return new Range(KEY, followed(s.a, s.i, s.b, s.j)); } detach() {}
  cloneContents() { return contents(stateOf(this), false); } extractContents() { return contents(stateOf(this), true); } deleteContents() { empty(stateOf(this)); }
  insertNode(n) { put(stateOf(this), needNode(n, "insertNode")); }
  surroundContents(n) {
    needNode(n, "surroundContents"); const s = stateOf(this), common = commonOf(s); for (const end of [s.a, s.b]) for (let c = end; c !== common; c = parentOf(c)) if (!isText(c)) throw fault("InvalidStateError", "The Range has partially selected a non-Text node.");
    const k = host.kindOf(n); if (k === DOCUMENT || k === DOCTYPE || k === FRAGMENT) throw fault("InvalidNodeTypeError", `The node provided is of type '${n.nodeName}'.`); const f = contents(s, true); if (host.kindOf(n) === ELEMENT && host.first(n) !== null) host.replaceAll(n, null); put(s, n); n.appendChild(f); select(s, n);
  }
  createContextualFragment(html) { wants(1, arguments, "createContextualFragment' on 'Range"); const { a } = stateOf(this), e = host.kindOf(a) === ELEMENT ? a : host.parentElement(a); const f = host.fragmentOf(String(html), e === null || e === undefined || host.name(e) === "html" && host.space(e) === 0 ? host.ownerOf(a).createElement("body") : e); for (const s of host.query(f, "script", true)) host.started.drop(s); return f; }
  toString() { return textOf(stateOf(this)); }
  getClientRects() {
    const s = stateOf(this), common = commonOf(s); host.layOut(common); const out = [], isEmpty = this.collapsed;
    const walk = (n) => {
      if (isText(n)) { if (n !== common && !touches(s, n)) return; const from = n === s.a ? s.i : 0, end = n === s.b ? s.j : Infinity, box = host.parentElement(n);
        // Text of a drawing has no lines, only the box of the element that it is in.
        if (box instanceof SVGElement && host.space(box) !== 0) { const r = host.rectOf(box), each = r.width / Math.max(1, host.data(n).length); if (r.width > 0) out.push(new DOMRect(r.x + from * each, r.y, (Math.min(end, host.data(n).length) - from) * each, r.height)); return; }
        for (const t of host.spotsOf(n)) { const a = Math.max(from, t.at), b = Math.min(end, t.at + t.length); if (b < a || (b === a && !isEmpty)) continue; const x = along(n, t, a), z = along(n, t, b); out.push(host.seenRect(n, t.x + Math.min(x, z), t.y, Math.abs(z - x), t.height)); } return; }
      for (const c of childrenOf(n)) { if (n === common && (n === s.a && indexOf(c) < s.i || n === s.b && indexOf(c) >= s.j)) continue; if (host.kind(c) === ELEMENT && !holds(c, s.a) && !holds(c, s.b) && host.hasBox(c) && touches(s, c)) out.push(host.rectOf(c)); else walk(c); }
    };
    walk(common); return out;
  }
  getBoundingClientRect() { const all = this.getClientRects(); if (all.length === 0) return new DOMRect(); const x = Math.min(...all.map((r) => r.left)), y = Math.min(...all.map((r) => r.top)); return new DOMRect(x, y, Math.max(...all.map((r) => r.right)) - x, Math.max(...all.map((r) => r.bottom)) - y); }
}
platform(Range, { START_TO_START: 0, START_TO_END: 1, END_TO_END: 2, END_TO_START: 3 });
host.rangeIn = (doc) => new Range(KEY, followed(doc, 0, doc, 0));
class StaticRange extends AbstractRange {
  constructor(init) { wants(1, arguments, "StaticRange"); if (!isObject(init)) throw new TypeError("Failed to construct 'StaticRange': The provided value is not of type 'StaticRangeInit'."); const { startContainer: a, startOffset: i, endContainer: b, endOffset: j } = init; for (const n of [a, b]) if (!host.isNode(n)) throw new TypeError("Failed to construct 'StaticRange': a container is not of type 'Node'."); if (i === undefined || j === undefined) throw new TypeError("Failed to construct 'StaticRange': an offset is missing."); for (const n of [a, b]) if (host.kindOf(n) === DOCTYPE || isAttr(n)) throw fault("InvalidNodeTypeError", "Neither doctypes nor attributes can hold the end of a StaticRange."); super(KEY, { a, i: i >>> 0, b, j: j >>> 0 }); }
}
platform(StaticRange);

// Which letter is at a point

const caretKey = {}; class CaretPosition { constructor(key, n, i) { if (key !== caretKey) throw new TypeError("Illegal constructor"); this.offsetNode = n; this.offset = i; } getClientRect() { const r = new Range(); r.setStart(this.offsetNode, this.offset); r.collapse(true); return r.getClientRects()[0] ?? null; } } platform(CaretPosition);
const textsIn = (e, out = []) => { for (const c of host.shown(e)) if (host.kind(c) === TEXT) out.push(c); else textsIn(c, out); return out; };
/** The place between two letters of a piece that is nearest to `x`. */
const nearest = (n, t, x) => { let low = t.at, high = t.at + t.length; while (low < high) { const m = (low + high) >> 1, middle = t.x + (along(n, t, m) + along(n, t, m + 1)) / 2; if (t.isBack ? middle >= x : middle <= x) low = m + 1; else high = m; } return low; };
const caretAt = (x, y, d = document) => { const e = host.elementsAt(d, x, y)[0]; if (e === undefined) return null; const s = host.scrollOf(e), [px, py] = host.unmovedAt(e, x + s.x, y + s.y); let best = null; for (const n of textsIn(e)) for (const t of host.spotsOf(n)) { const dy = py < t.y ? t.y - py : py > t.y + t.height ? py - t.y - t.height : 0, dx = px < t.x ? t.x - px : px > t.x + t.width ? px - t.x - t.width : 0, d = dy * 1000 + dx; if (best === null || d < best[0]) best = [d, n, t]; } return best === null ? [e, 0] : [best[1], Math.min(nearest(best[1], best[2], px), sizeOf(best[1]))]; };
host.caretAt = caretAt;
def(window.Document.prototype, { caretPositionFromPoint(x, y) { const c = caretAt(+x, +y); return c === null ? null : new CaretPosition(caretKey, c[0], c[1]); }, caretRangeFromPoint(x = 0, y = 0) { const c = caretAt(+x, +y); if (c === null) return null; const r = new Range(); r.setStart(c[0], c[1]); r.collapse(true); return r; } });

// Where a caret can stand

const isBlockBox = host.isBlockBox = (e) => !/^(inline|contents|ruby|none)/.test(host.displayOf(e)), ATOMS = /^(img|input|button|canvas|svg|video|audio|textarea|select|iframe|object|embed|hr)$/;
/** The outermost element around `n` that can be edited, or the body. */
const editorOf = (n) => { let top = null; for (let e = host.kind(n) === ELEMENT ? n : host.parentElement(n); e !== null; e = host.parentElement(e)) { const v = e.getAttribute("contenteditable"); if (v === "false") break; if (v !== null) top = e; } return top; };
const inLine = (a, b) => { const m = a.y + a.height / 2, k = b.y + b.height / 2; return m >= b.y && m <= b.y + b.height || k >= a.y && k <= a.y + a.height; };
/**
 * What a caret passes in `top`, in order: letters, line breaks, pictures, and the edges between blocks.
 * A caret stands between two of them, so its place is a number. White space that is not shown is not in it.
 */
class Stops {
  constructor(top) {
    this.top = top; this.all = []; this.first = { at: [top, 0], ...host.rectOf(top).toJSON() }; host.layOut(top);
    // `edge`: a block began or ended since the last thing. `br`: a break that may be the last of its block, and then nobody passes it.
    let edge = null, br = null, any = false;
    const come = (at, box) => { if (!any) { this.first = { at, x: box.x, y: box.y, width: 0, height: box.height }; any = true; } else if (edge !== null) { this.all.push({ kind: "edge", from: edge.at ?? at, to: at, after: box }); br = null; } else if (br !== null) { br.after = box; this.all.push(br); br = null; } edge = null; };
    const put = (kind, from, to, box) => { come(from, box); this.all.push({ kind, from, to, x: box.x, y: box.y, width: box.width, height: box.height, t: box.t }); };
    const letters = (n) => {
      const text = host.data(n); let last = null;
      for (const t of host.spotsOf(n)) {
        // The space at which a line was broken. The layout may count it to the next line.
        if (last !== null && !inLine(last, t)) { if (text[t.at] === " " && t.length > 1) { t.at++; t.length--; } if (t.at > last.end) put("gap", [n, last.end], [n, t.at], { x: last.x + last.width, y: last.y, width: 0, height: last.height }); }
        const piece = text.slice(t.at, t.at + t.length), one = (i, size) => put("letter", [n, t.at + i], [n, t.at + i + size], { x: t.x, y: t.y, width: 0, height: t.height, t });
        if (/^[\x21-\x7e]*( [\x21-\x7e]+)* ?$/.test(piece)) for (let i = 0; i < piece.length; i++) one(i, 1); else { const isLoose = collapses(n); for (const g of isLoose ? piece.matchAll(/[\t\n\f\r ]+|[^\t\n\f\r ]+/g) : [{ 0: piece, index: 0 }]) if (isLoose && /^[\t\n\f\r ]/.test(g[0])) one(g.index, g[0].length); else for (const c of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(g[0])) one(g.index + c.index, c.segment.length); }
        last = { ...t, end: t.at + t.length };
      }
    };
    const walk = (e) => { let i = -1; for (const c of childrenOf(e)) {
      i++; if (isText(c)) { letters(c); continue; } if (host.kind(c) !== ELEMENT) continue; const name = host.name(c);
      if (name === "br") { const box = host.hasBox(c) ? host.rectOf(c) : host.rectOf(e); come([e, i], box); br = { kind: "br", from: [e, i], to: [e, i + 1] }; continue; }
      if (host.displayOf(c) === "none") continue;
      if (ATOMS.test(name) || c.getAttribute("contenteditable") === "false") { put("atom", [e, i], [e, i + 1], host.rectOf(c)); continue; }
      const block = isBlockBox(c); if (block) edge ??= { at: null }; if (block && edge.at === null) edge.at = [c, 0]; walk(c); if (block) edge = { at: null };
    } };
    walk(top); edge = null;
  }
  /** The node and the place in it. At the end of a letter rather than before the next, as typing goes on there. */
  placeOf(k) { const before = this.all[k - 1], next = this.all[k]; if (before?.kind === "letter" || before?.kind === "gap") return before.to; if (next?.kind === "letter") return next.from; return before === undefined ? this.first.at : before.to; }
  numberOf(n, i) { let low = 0, high = this.all.length; while (low < high) { const m = (low + high) >> 1, [a, j] = this.all[m].from, c = compare(n, i, a, j); if (c > 0 || c === 0 && this.all[m].kind === "edge") low = m + 1; else high = m; } return low; }
  boxOf(k) {
    const before = this.all[k - 1], next = this.all[k]; if (before === undefined) return this.first; if (before.kind === "edge" || before.kind === "br") return before.after;
    if (before.kind === "gap" && next !== undefined && next.kind !== "edge" && next.kind !== "br") return { x: next.x, y: next.y, width: 0, height: next.height };
    return { x: before.t === undefined ? before.x + before.width : before.x + along(before.to[0], before.t, before.to[1]), y: before.y, width: 0, height: before.height };
  }
  // Blocks may stand side by side, but no line goes on from one into the next.
  startOf(k) { const line = this.boxOf(k); while (k > 0 && this.all[k - 1].kind !== "edge" && inLine(this.boxOf(k - 1), line)) k--; return k; }
  endOf(k) { const line = this.boxOf(k), end = this.all.length; while (k < end && this.all[k].kind !== "edge" && inLine(this.boxOf(k + 1), line)) k++; return k; }
  /** The place in the line above or below that is nearest to `x`, of two as near the first. */
  nextLine(k, by, x) { let at = by < 0 ? this.startOf(k) - 1 : this.endOf(k) + 1; if (at < 0 || at > this.all.length) return k; const end = by < 0 ? this.startOf(at) : this.endOf(at); let best = at; for (; ; at += by) { if (Math.abs(this.boxOf(at).x - x) < Math.abs(this.boxOf(best).x - x) - by * 0.1) best = at; if (at === end) return best; } }
  nextWord(k, by) { const isWord = (i) => { const t = this.all[i]; return t?.kind === "letter" && /[\p{L}\p{N}\p{M}_]/u.test(host.data(t.from[0]).slice(t.from[1], t.to[1])); }, at = (i) => by < 0 ? i - 1 : i, isIn = (i) => at(i) >= 0 && at(i) < this.all.length; while (isIn(k) && !isWord(at(k))) k += by; while (isIn(k) && isWord(at(k))) k += by; return k; }
  move(k, by, unit, x) {
    const end = this.all.length, isBreak = (i) => this.all[i].kind === "edge" || this.all[i].kind === "br";
    switch (unit) {
      case "character": return Math.min(end, Math.max(0, k + by)); case "word": return this.nextWord(k, by); case "line": return this.nextLine(k, by, x);
      case "lineboundary": if (by < 0) return this.startOf(k); k = this.endOf(k); return this.all[k]?.kind === "gap" ? k + 1 : k;
      case "documentboundary": return by < 0 ? 0 : end;
      case "paragraph": case "paragraphboundary": if (unit === "paragraph") k = Math.min(end, Math.max(0, k + by)); if (by < 0) while (k > 0 && !isBreak(k - 1)) k--; else while (k < end && !isBreak(k)) k++; return k;
      default: return k;
    }
  }
}
/** What a place alone does not tell: how far along the line the caret was before it went up or down through shorter ones, and whether it is at the end of a line rather than at the start of the next. */
let last = null;
Object.assign(host, { editorOf, stopsIn: (top) => new Stops(top), moveCaret(s, extend, by, unit) {
  const n = s.focusNode; if (n === null) return; const stops = new Stops(editorOf(n) ?? (host.ownerOf(n).body ?? n)); let from = stops.numberOf(n, s.focusOffset);
  if (!extend && !s.isCollapsed) { const a = stops.numberOf(s.anchorNode, s.anchorOffset); from = by < 0 ? Math.min(a, from) : Math.max(a, from); if (unit === "character") { s.collapse(...stops.placeOf(from)); return; } }
  const was = last !== null && last.n === n && last.i === s.focusOffset ? last : null, isLine = unit === "line"; if (was?.isEnd && unit.startsWith("line")) from--;
  const x = isLine ? was?.x ?? stops.boxOf(from).x : undefined, to = stops.move(from, by, unit, x), [m, i] = stops.placeOf(to);
  if (extend) s.extend(m, i); else s.collapse(m, i); last = { n: m, i, x, isEnd: unit === "lineboundary" && by > 0 && stops.all[to - 1]?.kind === "gap" };
} });

// What is selected

const SELECTION = {};
/** Who selects something in an editor is in there with the focus, too. */
const takeFocus = (n) => { const box = editorOf(n); if (box !== null && host.focusedElement() !== box && !holds(box, host.focusedElement() ?? document) && host.canFocus(box)) host.moveFocus(box); };
class Selection {
  #r = null; #back = false; #told = false; #doc;
  constructor(key, doc) { if (key !== SELECTION) throw new TypeError("Illegal constructor"); this.#doc = doc; }
  /** The range, as long as it is in the document. */
  get #now() { return this.#r !== null && host.deepRootOf(stateOf(this.#r).a) === this.#doc ? this.#r : null; }
  get rangeCount() { return this.#now === null ? 0 : 1; } get isCollapsed() { return this.#now?.collapsed ?? true; } get type() { const r = this.#now; return r === null ? "None" : r.collapsed ? "Caret" : "Range"; } get direction() { const r = this.#now; return r === null || r.collapsed ? "none" : this.#back ? "backward" : "forward"; }
  get anchorNode() { const r = this.#now; return r === null ? null : this.#back ? r.endContainer : r.startContainer; } get anchorOffset() { const r = this.#now; return r === null ? 0 : this.#back ? r.endOffset : r.startOffset; } get focusNode() { const r = this.#now; return r === null ? null : this.#back ? r.startContainer : r.endContainer; } get focusOffset() { const r = this.#now; return r === null ? 0 : this.#back ? r.startOffset : r.endOffset; }
  get baseNode() { return this.anchorNode; } get baseOffset() { return this.anchorOffset; } get extentNode() { return this.focusNode; } get extentOffset() { return this.focusOffset; }
  #set(r, back = false) { this.#r = r; this.#back = back; if (r !== null) takeFocus(stateOf(r).a); if (this.#told) return; this.#told = true; host.setTimer(() => { this.#told = false; host.fire(this.#doc, "selectionchange", {}); }, 0, false); }
  #need(what) { const r = this.#now; if (r === null) throw fault("InvalidStateError", `Failed to execute '${what}' on 'Selection': there is no selection.`); return r; }
  getRangeAt(i) { wants(1, arguments, "getRangeAt' on 'Selection"); const r = this.#now; if (r === null || i >>> 0 !== 0) throw fault("IndexSizeError", `${i} is not a valid index.`); return r; }
  addRange(r) { const s = stateOf(r); if (this.#now === null && rootOf(s.a) === this.#doc) this.#set(r); } removeRange(r) { stateOf(r); if (r !== this.#now) throw fault("NotFoundError", "The given range isn't in the selection."); this.#set(null); } removeAllRanges() { if (this.#r !== null) this.#set(null); } empty() { this.removeAllRanges(); }
  collapse(n, i = 0) { wants(1, arguments, "collapse' on 'Selection"); if (n === null || n === undefined) { this.removeAllRanges(); return; } checkPlace(needNode(n, "collapse"), i >>> 0); if (host.deepRootOf(n) !== this.#doc) return; this.#set(new Range(KEY, followed(n, i >>> 0, n, i >>> 0))); } setPosition(n, i = 0) { this.collapse(n, i); }
  collapseToStart() { const { a, i } = stateOf(this.#need("collapseToStart")); this.#set(new Range(KEY, followed(a, i, a, i))); } collapseToEnd() { const { b, j } = stateOf(this.#need("collapseToEnd")); this.#set(new Range(KEY, followed(b, j, b, j))); }
  selectAllChildren(n) { needNode(n, "selectAllChildren"); checkPlace(n, 0); if (host.deepRootOf(n) !== this.#doc) return; this.#set(new Range(KEY, followed(n, 0, n, isAttr(n) ? 0 : childrenOf(n).length))); }
  extend(n, i = 0) { wants(1, arguments, "extend' on 'Selection"); needNode(n, "extend"); if (host.deepRootOf(n) !== this.#doc) return; this.#need("extend"); checkPlace(n, i >>> 0); const a = this.anchorNode, j = this.anchorOffset; if (rootOf(n) !== rootOf(a)) { this.collapse(n, i); return; } this.setBaseAndExtent(a, j, n, i); }
  setBaseAndExtent(a, i, b, j) { wants(4, arguments, "setBaseAndExtent' on 'Selection"); i = i >>> 0; j = j >>> 0; checkPlace(needNode(a, "setBaseAndExtent"), i); checkPlace(needNode(b, "setBaseAndExtent"), j); if (host.deepRootOf(a) !== this.#doc || host.deepRootOf(b) !== this.#doc) return; const back = compare(a, i, b, j) > 0; this.#set(new Range(KEY, back ? followed(b, j, a, i) : followed(a, i, b, j)), back); }
  containsNode(n, partly = false) { needNode(n, "containsNode"); const r = this.#now; if (r === null || rootOf(n) !== this.#doc) return false; const s = stateOf(r), p = parentOf(n); if (p === null) return partly; const i = indexOf(n); return partly ? touches(s, n) : compare(p, i, s.a, s.i) >= 0 && compare(p, i + 1, s.b, s.j) <= 0; }
  deleteFromDocument() { const r = this.#now; if (r !== null) empty(stateOf(r)); } modify(alter, direction, unit) { if (this.#now === null) return; const by = { forward: 1, right: 1, backward: -1, left: -1 }[String(direction).toLowerCase()], how = String(alter).toLowerCase(); if (by !== undefined && /^(move|extend)$/.test(how)) host.moveCaret(this, how === "extend", by, String(unit).toLowerCase()); } toString() { return this.#now?.toString() ?? ""; }
}
platform(Selection);
const selection = new Selection(SELECTION, document), inFrames = host.field();
def(window, { getSelection() { return selection; } });
/** Each document that is shown has one of its own. */
host.selectionOf = (doc) => { if (doc === document) return selection; if (host.worldIn(doc) === undefined) return null; let s = inFrames.get(doc); if (s === undefined) inFrames.set(doc, s = new Selection(SELECTION, doc)); return s; };

// Walking through a tree

const NodeFilter = { FILTER_ACCEPT: 1, FILTER_REJECT: 2, FILTER_SKIP: 3, SHOW_ALL: 0xffffffff, SHOW_ELEMENT: 1, SHOW_ATTRIBUTE: 2, SHOW_TEXT: 4, SHOW_CDATA_SECTION: 8, SHOW_ENTITY_REFERENCE: 16, SHOW_ENTITY: 32, SHOW_PROCESSING_INSTRUCTION: 64, SHOW_COMMENT: 128, SHOW_DOCUMENT: 256, SHOW_DOCUMENT_TYPE: 512, SHOW_DOCUMENT_FRAGMENT: 1024, SHOW_NOTATION: 2048 };
{ const C = function () { throw new TypeError("Illegal constructor"); }; Object.defineProperty(C, "name", { value: "NodeFilter" }); for (const k of Object.keys(NodeFilter)) Object.defineProperty(C, k, { value: NodeFilter[k], enumerable: true }); host.expose({ NodeFilter: C }); }
const WALK = {};
/** Asks the filter of the page about a node. It must not walk on while it is being asked. */
const ask = (w, n) => {
  if (w.isAsking) throw fault("InvalidStateError", "The filter is at work already."); if ((1 << (host.kindOf(n) - 1) & w.what) === 0) return 3; if (w.filter === null) return 1;
  w.isAsking = true; try { const f = w.filter; if (typeof f === "function") return call(f, undefined, n) & 0xffff; const g = f.acceptNode; if (typeof g !== "function") throw new TypeError("The filter has no function 'acceptNode'."); return call(g, f, n) & 0xffff; } finally { w.isAsking = false; }
};
const forWalk = (root, what, filter) => { needNode(root, "createTreeWalker"); if (filter !== null && filter !== undefined && !isObject(filter)) throw new TypeError("The filter is not an object."); return { root, what: what === undefined ? 0xffffffff : what >>> 0, filter: filter ?? null, isAsking: false, at: root, isBefore: true }; };
class TreeWalker {
  #w;
  constructor(key, w) { if (key !== WALK) throw new TypeError("Illegal constructor"); this.#w = w; }
  get root() { return this.#w.root; } get whatToShow() { return this.#w.what; } get filter() { return this.#w.filter; } get currentNode() { return this.#w.at; } set currentNode(n) { this.#w.at = needNode(n, "currentNode"); }
  #child(first) { const w = this.#w, step = first ? host.next : host.prev; let n = first ? host.firstOf(w.at) : host.lastOf(w.at); while (n !== null) { const r = ask(w, n); if (r === 1) return w.at = n; if (r === 3) { const c = first ? host.firstOf(n) : host.lastOf(n); if (c !== null) { n = c; continue; } } while (n !== null) { const s = step(n); if (s !== null) { n = s; break; } const p = parentOf(n); if (p === null || p === w.root || p === w.at) return null; n = p; } } return null; }
  firstChild() { return this.#child(true); } lastChild() { return this.#child(false); }
  #sibling(fwd) { const w = this.#w, step = fwd ? host.next : host.prev; let n = w.at; if (n === w.root || isAttr(n)) return null; for (;;) { let s = step(n); while (s !== null) { n = s; const r = ask(w, n); if (r === 1) return w.at = n; s = fwd ? host.firstOf(n) : host.lastOf(n); if (r === 2 || s === null) s = step(n); } n = parentOf(n); if (n === null || n === w.root || ask(w, n) === 1) return null; } }
  nextSibling() { return this.#sibling(true); } previousSibling() { return this.#sibling(false); }
  parentNode() { const w = this.#w; let n = w.at; while (n !== null && n !== w.root) { n = parentOf(n); if (n !== null && ask(w, n) === 1) return w.at = n; } return null; }
  nextNode() { const w = this.#w; let n = w.at, r = 1; for (;;) { while (r !== 2 && host.firstOf(n) !== null) { n = host.first(n); r = ask(w, n); if (r === 1) return w.at = n; } let t = n; for (;;) { if (t === null || t === w.root || isAttr(t)) return null; const s = host.next(t); if (s !== null) { n = s; break; } t = parentOf(t); } r = ask(w, n); if (r === 1) return w.at = n; } }
  previousNode() { const w = this.#w; let n = w.at; while (n !== w.root && !isAttr(n)) { let s = host.prev(n); while (s !== null) { n = s; let r = ask(w, n); while (r !== 2 && host.last(n) !== null) { n = host.last(n); r = ask(w, n); } if (r === 1) return w.at = n; s = host.prev(n); } if (n === w.root || parentOf(n) === null) return null; n = parentOf(n); if (ask(w, n) === 1) return w.at = n; } return null; }
}
platform(TreeWalker);
/** The node after or before `n` in the order of the text, inside `root`; `null` at the end. */
const following = (n, root, skips = false) => { if (!skips && host.firstOf(n) !== null) return host.first(n); for (; n !== null && n !== root && !isAttr(n); n = parentOf(n)) { const s = host.next(n); if (s !== null) return s; } return null; };
const lowest = (n) => { for (let c; (c = host.lastOf(n)) !== null;) n = c; return n; };
const preceding = (n, root) => { if (n === root || isAttr(n)) return null; const p = host.prev(n); return p === null ? parentOf(n) : lowest(p); };
class NodeIterator {
  #w;
  constructor(key, w) { if (key !== WALK) throw new TypeError("Illegal constructor"); this.#w = w; }
  get root() { return this.#w.root; } get whatToShow() { return this.#w.what; } get filter() { return this.#w.filter; } get referenceNode() { return this.#w.at; } get pointerBeforeReferenceNode() { return this.#w.isBefore; }
  #go(fwd) { const w = this.#w; let n = w.at, before = w.isBefore; for (;;) { if (before === fwd) before = !fwd; else { n = fwd ? following(n, w.root) : preceding(n, w.root); if (n === null) return null; } if (ask(w, n) === 1) { w.at = n; w.isBefore = before; return n; } } }
  nextNode() { return this.#go(true); } previousNode() { return this.#go(false); } detach() {}
}
platform(NodeIterator);
/** `gone` is about to leave the tree: an iterator that stands in it steps aside. */
host.stepAside = (w, gone) => {
  if (!isInside(w.at, gone) || isInside(w.root, gone)) return;
  if (w.isBefore) { const n = following(gone, w.root, true); if (n !== null) { w.at = n; return; } w.isBefore = false; }
  const p = host.prev(gone); w.at = p === null ? parentOf(gone) : lowest(p);
};
host.walker = (...a) => new TreeWalker(WALK, forWalk(...a)); host.nodeIterator = (...a) => { const w = forWalk(...a); host.followIterator(w); return new NodeIterator(WALK, w); };
})
