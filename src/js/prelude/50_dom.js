// The DOM: nodes, elements, documents, collections, attributes and what happens when they change.
//
// The tree itself lives in Blood (`src/dom`). A script sees one object per node, made on first
// use; `host.first(node)`, `host.attr(node, name)` and so on read the tree.
(function (host, window) {
"use strict";
const { JSON } = host; // not the page's
const { def, platform, fault, isObject, call, needFunction: need, STATE, weakKey } = host;
const { defineProperty, setPrototypeOf, getPrototypeOf } = Object;
const EventTarget = window.EventTarget;
const ELEMENT = 1, TEXT = 3, CDATA = 4, INSTRUCTION = 7, COMMENT = 8, DOCUMENT = 9, DOCTYPE = 10, FRAGMENT = 11;
const XML = "http://www.w3.org/XML/1998/namespace", XMLNS = "http://www.w3.org/2000/xmlns/", XLINK = "http://www.w3.org/1999/xlink", HTML = "http://www.w3.org/1999/xhtml", SVG = "http://www.w3.org/2000/svg", MATH = "http://www.w3.org/1998/Math/MathML";
const isNode = (v) => host.isClass(v, "Node");
const illegal = () => { throw new TypeError("Illegal constructor"); };
/** A hidden field of a node that the tree in Blood does not know. */
const field = host.field = () => { const key = weakKey(); return { get: (o) => host.weakGet(o, key), set: (o, v) => { host.weakSet(o, key, v); return v; }, has: (o) => host.weakHas(o, key), drop: (o) => { host.weakDelete(o, key); } }; };
host.forget = (o, fields) => { for (const f of fields) f.drop(o); };
const OWNER = field(), SHADOW = field(), HOST = field(), STARTED = host.started = field(), CUSTOM = field(), LIVE = field();
/** `n` belongs to `doc`, which need not be the page. */
const disown = (n, doc) => { OWNER.set(n, doc); if (isNode(n)) host.setForeign(n); };
const rootOf = host.rootOf;
/** The root, going on through shadow roots. */
const deepRootOf = (n) => { for (;;) { n = rootOf(n); const h = HOST.get(n); if (h === undefined) return n; n = h; } };
const isConnected = host.isConnected = (n) => host.kind(deepRootOf(n)) === DOCUMENT;
/** Whether `node` is `top` or somewhere below it. */
const holds = host.holds = (top, node) => host.isInside(node, top);
const needNode = (v, method) => { if (!isNode(v) && !ATTR.has(v)) throw new TypeError(`Failed to execute '${method}' on 'Node': parameter 1 is not of type 'Node'.`); return v; };

// Watching for changes

const Loose = WeakRef, REF = field(), WATCHED = field(); // a node -> a loose reference to it; a node -> who watches it
/** Always the same one, so that it can stand for the node in a map. */
const refOf = host.refOf = (o) => REF.get(o) ?? REF.set(o, new Loose(o));
/**
 * Everybody who watches elements in one way. A watcher lives as long as an element that it watches, or
 * as long as the page holds it, and nobody here holds either of them. Many pages never say
 * `disconnect`, and each element they ever watched would stay for good.
 */
const circle = host.circle = () => {
  const refs = new Set();
  return {
    get size() { return refs.size; },
    /** From now on `node` keeps `w`. */
    join(w, node) { (WATCHED.get(node) ?? WATCHED.set(node, new Set())).add(w); refs.add(refOf(w)); },
    part(w, node) { WATCHED.get(node)?.delete(w); }, leave(w) { refs.delete(refOf(w)); },
    *[Symbol.iterator]() { for (const r of refs) { const w = r.deref(); if (w === undefined) refs.delete(r); else yield w; } },
  };
};
const watchers = circle(), full = new Set(); host.isWatched = () => watchers.size > 0; // the second: those with something to tell
const deliver = () => { const all = [...full].sort((a, b) => a.number - b.number); full.clear(); for (const w of all) w.flush(); };
/** Tells the observers whose target contains `node`. `make` builds the record, only if needed. */
const record = host.record = (type, node, make) => {
  if (watchers.size === 0) return;
  for (const w of watchers) {
    let wanted = false, wantsOld = false;
    for (const { ref, options: o } of w.targets) {
      const target = ref.deref(); if (target === undefined) continue;
      if (target !== node && !(o.subtree && holds(target, node))) continue;
      const r = make(true);
      if (!o[type] || (type === "attributes" && o.attributeFilter && !o.attributeFilter.includes(r.attributeName))) continue;
      wanted = true;
      wantsOld ||= type === "attributes" ? !!o.attributeOldValue : !!o.characterDataOldValue;
    }
    if (!wanted) continue;
    const r = { addedNodes: list([]), removedNodes: list([]), previousSibling: null, nextSibling: null, attributeName: null, attributeNamespace: null, oldValue: null, ...make(false) };
    if (!wantsOld) r.oldValue = null;
    w.queue.push(setPrototypeOf({ type, target: node, ...r }, MutationRecord.prototype));
    if (full.size === 0) host.defer(deliver); full.add(w);
  }
};
class MutationRecord { constructor() { illegal(); } }
platform(MutationRecord);
let observers = 0;
class MutationObserver {
  #w;
  constructor(f) { need(f); this.#w = { number: observers++, targets: [], queue: [], flush: () => { const q = this.#w.queue; if (q.length === 0) return; this.#w.queue = []; try { call(f, this, q, this); } catch (e) { host.report(e); } } }; }
  observe(target, options = {}) {
    needNode(target, "observe");
    const o = { ...options };
    if (o.attributes === undefined && (o.attributeOldValue !== undefined || o.attributeFilter !== undefined)) o.attributes = true;
    if (o.characterData === undefined && o.characterDataOldValue !== undefined) o.characterData = true;
    if (!o.childList && !o.attributes && !o.characterData) throw new TypeError("Failed to execute 'observe' on 'MutationObserver': The options object must set at least one of 'attributes', 'characterData', or 'childList' to true.");
    const ref = refOf(target), w = this.#w; w.targets = w.targets.filter((t) => t.ref !== ref && t.ref.deref() !== undefined); w.targets.push({ ref, options: o }); watchers.join(w, target);
  }
  disconnect() { const w = this.#w; for (const { ref } of w.targets) { const node = ref.deref(); if (node !== undefined) watchers.part(w, node); } w.targets = []; w.queue = []; full.delete(w); watchers.leave(w); }
  takeRecords() { const q = this.#w.queue; this.#w.queue = []; return q; }
}
platform(MutationObserver);
window.WebKitMutationObserver = MutationObserver;

// Lists of nodes

const listProto = (name, extra) => {
  const C = { [name]: class {
    constructor() { illegal(); }
    get length() { return LIVE.has(this) ? sizeOf(this) : host.weakGet(this, ITEMS).length; }
    item(i) { return this[i >>> 0] ?? null; }
  } }[name];
  def(C.prototype, extra); platform(C);
  defineProperty(C.prototype, Symbol.iterator, { value: Array.prototype.values, writable: true, configurable: true });
  return C;
};
const ITEMS = weakKey();
const arrayPart = { forEach(f, self = undefined) { const n = this.length; for (let i = 0; i < n; i++) call(f, self, this[i], i, this); }, entries: Array.prototype.entries, keys: Array.prototype.keys, values: Array.prototype.values };
const NodeList = listProto("NodeList", arrayPart);
/** The nodes in a list right now. */
const itemsOf = host.itemsOf = (l) => LIVE.has(l) ? LIVE.get(l)() : host.weakGet(l, ITEMS);
const named = (items, name) => name === "" ? null : items.find((e) => host.attr(e, "id") === name || (host.space(e) === 0 && host.attr(e, "name") === name)) ?? null;
const HTMLCollection = listProto("HTMLCollection", { namedItem(name) { return named(itemsOf(this), String(name)); } });
/** A list that stays as it is, like the answer of `querySelectorAll`. */
const list = host.nodeList = (items, C = NodeList) => { const o = host.create(C.prototype); host.weakSet(o, ITEMS, items); for (let i = 0; i < items.length; i++) defineProperty(o, i, { value: items[i], enumerable: true, configurable: true, writable: false }); return o; };
/** The lists of a node's own children, `[node, only elements?]`: read by position without building a list. */
const KIDS = field();
const sizeOf = (l) => { const k = KIDS.get(l); return k ? host.childCount(k[0], k[1]) : LIVE.get(l)().length; };
const itemAt = (l, n) => { const k = KIDS.get(l); return k ? host.childAt(k[0], n, k[1]) : LIVE.get(l)()[n]; };
const liveHandler = {
  get(t, key, self) {
    if (typeof key === "string") { const n = +key; if (n >= 0 && String(n >>> 0) === key) return itemAt(t, n); if (!(key in t)) { const v = t.namedItem?.(key); return v === null ? undefined : v; } }
    return Reflect.get(t, key, t);
  },
  has(t, key) { if (typeof key === "string" && String(+key >>> 0) === key) return +key < sizeOf(t); return key in t || (typeof key === "string" && !!t.namedItem && t.namedItem(key) !== null); },
  ownKeys(t) { const items = LIVE.get(t)(), own = Reflect.ownKeys(t), out = items.map((_, i) => String(i)), at = out.length; if (t.namedItem) for (const e of items) for (const n of [host.attr(e, "id"), host.attr(e, "name")]) if (n && !out.includes(n) && !own.includes(n)) out.push(n); out.splice(at, 0, ...own); return out; },
  getOwnPropertyDescriptor(t, key) { const v = typeof key === "string" ? liveHandler.get(t, key, t) : undefined; return v !== undefined && !(key in t) ? { value: v, enumerable: String(+key >>> 0) === key, configurable: true, writable: false } : Reflect.getOwnPropertyDescriptor(t, key); },
  set(t, key, v) { return typeof key === "string" && String(+key >>> 0) === key ? false : Reflect.set(t, key, v); },
  deleteProperty(t, key) { return !Reflect.getOwnPropertyDescriptor(t, key) && liveHandler.get(t, key, t) !== undefined && !(key in t) ? false : Reflect.deleteProperty(t, key); },
  defineProperty(t, key, d) { return typeof key === "string" && String(+key >>> 0) === key ? false : Reflect.defineProperty(t, key, d); },
};
/** A list that follows the tree. It is only counted again after something changed. */
const live = host.liveList = (find, C = HTMLCollection, kids = undefined) => {
  let items, at = -1;
  const o = host.create(C.prototype);
  LIVE.set(o, () => { const now = host.changes(); if (now !== at) { items = find(); at = now; } return items; });
  const p = new Proxy(o, liveHandler);
  LIVE.set(p, LIVE.get(o));
  if (kids) { KIDS.set(o, kids); KIDS.set(p, kids); }
  return p;
};
/** For lists that depend on more than the tree, like the chosen options: found anew each time. */
host.freshList = (find, C = HTMLCollection) => { const o = host.create(C.prototype); LIVE.set(o, find); const p = new Proxy(o, liveHandler); LIVE.set(p, find); return p; };
host.shareList = (to, from) => { LIVE.set(to, LIVE.get(from)); };
host.sizeOfList = (l) => sizeOf(l);
const cachedLive = (key, find, C) => (node) => key.get(node) ?? key.set(node, live(() => find(node), C));
const childList = (key, find, C, elements) => (node) => key.get(node) ?? key.set(node, live(() => find(node), C, [node, elements]));

// Changing the tree

const childrenOf = host.children;
const canHold = (p) => { const k = host.kind(p); return k === ELEMENT || k === DOCUMENT || k === FRAGMENT; };
const customs = new Map(), REGISTRY = field(), DEFINED = field(); let isCustom = false; // name -> definition
/** The definitions that count in a document. A frame has its own. */
const customsIn = (d) => d === document ? customs : infoOf(d).customs ?? customs;
/** What an element does by itself once it is in the document: scripts run, styles "load". */
const inserted = (node) => {
  for (const e of host.special(node)) { const isOwn = host.name(e).includes("-"); if (isOwn || isCustom && host.attr(e, "is") !== null) { upgrade(e); react(e, "connectedCallback"); } if (!isOwn) host.onInsert?.(e); }
};
const removed = (node) => { if (isCustom) for (const e of host.special(node)) react(e, "disconnectedCallback"); host.onRemove?.(node); };
const leavers = new Set();
/** `f` hears of every node that leaves the page. Listening costs time, so it only begins when somebody must know. */
host.whenRemoved = (f) => { leavers.add(f); host.onRemove = (n) => { for (const l of leavers) l(n); }; };
const react = (e, name, ...args) => { const d = CUSTOM.get(e); if (d === undefined || d[name] === undefined) return; try { call(d[name], e, ...args); } catch (x) { host.report(x); } };
const isElement = (n) => host.kind(n) === ELEMENT, isDoctype = (n) => host.kind(n) === DOCTYPE;
/** The rules for where a node may go. `old` is the one it is to replace, if any. */
const check = host.checkInsert = (parent, child, before, method, old = null) => {
  const say = (name, why) => { throw fault(name, `Failed to execute '${method}' on 'Node': ${why}`); };
  if (isAttr(parent) || !canHold(parent)) say("HierarchyRequestError", "This node type does not support this method.");
  const k = kindOf(child), next = old ?? before;
  if (child === parent || (k === ELEMENT || k === FRAGMENT) && (host.first(child) !== null || SHADOW.has(child) || host.name(child) === "template")) for (let p = parent; p !== undefined; p = HOST.get(rootOf(p)) ?? CONTENT.get(rootOf(p))) if (holds(child, p)) say("HierarchyRequestError", "The new child element contains the parent.");
  if (next !== null && parentOf(next) !== parent) say("NotFoundError", "The node before which the new node is to be inserted is not a child of this node.");
  if (k === DOCUMENT || k === 2) say("HierarchyRequestError", `Nodes of type '${child.nodeName}' may not be inserted inside nodes of type '${parent.nodeName}'.`);
  if (host.kind(parent) !== DOCUMENT) { if (k === DOCTYPE) say("HierarchyRequestError", "Nodes of type 'html' may not be inserted here."); return; }
  if (k === TEXT || k === CDATA) say("HierarchyRequestError", "Nodes of type '#text' may not be inserted inside nodes of type '#document'.");
  const kids = childrenOf(parent), others = old === null ? kids : kids.filter((n) => n !== old), at = next === null ? kids.length : kids.indexOf(next), news = k === FRAGMENT ? childrenOf(child) : [child], count = news.filter(isElement).length;
  if (k === FRAGMENT && news.some((n) => host.kind(n) === TEXT || host.kind(n) === CDATA)) say("HierarchyRequestError", "A document holds no text.");
  if (count > 0 && (count > 1 || others.some(isElement))) say("HierarchyRequestError", "Only one element on document allowed.");
  if (count > 0 && kids.slice(at).some((n) => n !== old && isDoctype(n))) say("HierarchyRequestError", "The element would stand before the doctype.");
  if (k === DOCTYPE && (others.some(isDoctype) || kids.slice(0, at).some(isElement))) say("HierarchyRequestError", "There is a doctype already, or an element before it.");
};
const CONTENT = field(); // the content of a template knows it, from when a script first sees it
host.contentOf = (t) => { const c = host.content(t); if (c !== null && !CONTENT.has(c)) CONTENT.set(c, t); return c; };
const isAttr = host.isAttr = (n) => ATTR.has(n), kindOf = host.kindOf = (n) => isAttr(n) ? 2 : host.kind(n), parentOf = host.parentOf = (n) => isAttr(n) ? null : host.parent(n);
const isText = host.isText = (n) => { const k = kindOf(n); return k === TEXT || k === CDATA; }, isData = host.isData = (n) => { const k = kindOf(n); return k === TEXT || k === CDATA || k === COMMENT || k === INSTRUCTION; };
host.firstOf = (n) => isAttr(n) ? null : host.first(n); host.lastOf = (n) => isAttr(n) ? null : host.last(n); host.needNode = needNode; host.deepRootOf = (n) => isAttr(n) ? n : deepRootOf(n);
const indexOf = host.indexOf = (n) => host.index(n);
/** How many places a node has for the end of a range: letters, or children. */
host.sizeOf = (n) => { const k = kindOf(n); return k === 2 || k === DOCTYPE ? 0 : isData(n) ? host.data(n).length : host.childCount(n, false); };

// Ranges and iterators stay with their nodes when these move. Nobody tells us when a script has let
// go of one, so they are held loosely.

const ranges = new Set(), iterators = new Set();
host.followRange = (s) => { ranges.add(new Loose(s)); }; host.followIterator = (w) => { iterators.add(new Loose(w)); };
const each = (all, f) => { for (const loose of all) { const s = loose.deref(); if (s === undefined) all.delete(loose); else f(s); } };
/** `child` is about to leave `parent`. */
const left = (parent, child) => {
  if (ranges.size > 0) { let i = -1; each(ranges, (s) => { if (rootOf2(s.a) !== rootOf(parent)) return; if (i < 0) i = indexOf(child); if (inside(child, s.a)) { s.a = parent; s.i = i; } else if (s.a === parent && s.i > i) s.i--; if (inside(child, s.b)) { s.b = parent; s.j = i; } else if (s.b === parent && s.j > i) s.j--; }); }
  if (iterators.size > 0) each(iterators, (w) => host.stepAside(w, child));
};
const inside = (top, n) => !isAttr(n) && holds(top, n), rootOf2 = (n) => isAttr(n) ? n : rootOf(n);
/** `count` nodes come into `parent`, in front of `before`. */
const joined = (parent, before, count) => { if (ranges.size === 0 || before === null) return; const i = indexOf(before); each(ranges, (s) => { if (s.a === parent && s.i > i) s.i += count; if (s.b === parent && s.j > i) s.j += count; }); };
/** Puts `v` in the place of `count` letters. */
const replaceData = host.replaceData = (node, at, count, v) => {
  const d = host.data(node); setData(node, at === 0 && count >= d.length ? v : d.slice(0, at) + v + d.slice(at + count)); if (ranges.size === 0) return;
  const move = (i) => i <= at ? i : i <= at + count ? at : i + v.length - count; each(ranges, (s) => { if (s.a === node) s.i = move(s.i); if (s.b === node) s.j = move(s.j); });
};
const splitText = host.splitText = (node, at) => {
  const d = host.data(node), doc = ownerOf(node), rest = host.kind(node) === CDATA ? cdata(doc, d.slice(at)) : doc.createTextNode(d.slice(at)), p = host.parent(node); if (host.kind(node) === TEXT && getPrototypeOf(rest) !== Text.prototype) setPrototypeOf(rest, Text.prototype);
  if (p !== null) { insert(p, rest, host.next(node)); if (ranges.size > 0) { const i = indexOf(node); each(ranges, (s) => { if (s.a === node && s.i > at) { s.a = rest; s.i -= at; } if (s.b === node && s.j > at) { s.b = rest; s.j -= at; } if (s.a === p && s.i === i + 1) s.i++; if (s.b === p && s.j === i + 1) s.j++; }); } }
  replaceData(node, at, d.length - at, ""); return rest;
};
const cdata = (doc, data) => { const n = host.createNode(TEXT, data, "#cdata-section"); if (doc !== document) disown(n, doc); return n; };

const remove = host.remove = (child, isQuiet = false) => {
  const parent = host.parent(child);
  if (parent === null) return;
  const wasConnected = (isCustom || host.onRemove) && isConnected(child), previousSibling = watchers.size ? host.prev(child) : null, nextSibling = watchers.size ? host.next(child) : null;
  if (ranges.size > 0 || iterators.size > 0) left(parent, child);
  if (watchers.size && !isQuiet) record("childList", parent, () => ({ removedNodes: list([child]), previousSibling, nextSibling }));
  host.detach(child);
  if (wasConnected) removed(child);
};
/** Most nodes go where they may, with nobody watching. That is one step in Blood, or `false` and nothing happened. */
const putPlain = (parent, child, before) => {
  if (ranges.size > 0 || iterators.size > 0 || watchers.size > 0) return false;
  const how = host.putPlain(parent, child, before, !isCustom && !host.onRemove); if (!(how > 0)) return false;
  if (how === 3) inserted(child);
  host.onChildren?.(parent); return true;
};
const insert = host.put = (parent, child, before, method = "insertBefore") => {
  if (putPlain(parent, child, before)) return child;
  check(parent, child, before, method);
  return place(parent, child, before === child ? host.next(child) : before);
};
/** Puts a node where it may go. */
const place = host.place = (parent, child, before, isQuiet = false) => {
  const isMany = host.kind(child) === FRAGMENT, nodes = isMany ? childrenOf(child) : [child];
  if (isMany && nodes.length > 0 && (ranges.size > 0 || iterators.size > 0)) for (const n of nodes) left(child, n);
  if (isMany && nodes.length && watchers.size) record("childList", child, () => ({ removedNodes: list(nodes) }));
  if (nodes.length > 0) joined(parent, before, nodes.length);
  if (!isMany) remove(child);
  const doc = ownerOf(parent), previousSibling = watchers.size ? (before === null ? host.last(parent) : host.prev(before)) : null;
  for (const n of nodes) { if (OWNER.has(n) || doc !== document) own(n, doc); host.insert(parent, n, before); }
  if (nodes.length && watchers.size && !isQuiet) record("childList", parent, () => ({ addedNodes: list(nodes), previousSibling, nextSibling: before }));
  if (nodes.length && isConnected(parent)) for (const n of nodes) if (host.kind(n) === ELEMENT) inserted(n);
  host.onChildren?.(parent);
  return child;
};
const swap = (parent, child, old) => {
  check(parent, child, null, "replaceChild", old); let next = host.next(old); if (next === child) next = host.next(child);
  const previousSibling = host.prev(old), isThere = child !== old; if (isThere) remove(old, true); const added = host.kind(child) === FRAGMENT ? childrenOf(child) : [child];
  place(parent, child, next, true); if (watchers.size) record("childList", parent, () => ({ addedNodes: list(added), removedNodes: list(isThere ? [old] : []), previousSibling, nextSibling: next })); return old;
};
const own = (n, doc) => { disown(n, doc); if (host.first(n)) for (const c of childrenOf(n)) own(c, doc); };
const ownerOf = (n) => { if (host.kind(n) === DOCUMENT) return n; const o = OWNER.get(n); if (o !== undefined) return o; const r = deepRootOf(n); return host.kind(r) === DOCUMENT ? r : OWNER.get(r) ?? document; };
/** Strings become text nodes, several nodes a fragment: `append("a", b)`. */
const gather = (items, doc) => { const nodes = items.map((v) => isNode(v) ? v : doc.createTextNode(String(v))); if (nodes.length === 1) return nodes[0]; const f = doc.createDocumentFragment(); for (const n of nodes) insert(f, n, null); return f; };
/** All children go and `node` comes: one record, not one for each child. */
const replaceAll = (parent, node) => {
  const added = node === null ? [] : host.kind(node) === FRAGMENT ? childrenOf(node) : [node], old = childrenOf(parent);
  for (const c of old) remove(c, true);
  if (node !== null) place(parent, node, null, true); else host.onChildren?.(parent);
  if (watchers.size && (old.length || added.length)) record("childList", parent, () => ({ addedNodes: list(added), removedNodes: list(old) }));
};
/** `context` says what the text is parsed inside of, which for the content of a template is the template. */
const setInner = (node, html, context = node, roots = false) => {
  const old = watchers.size || isCustom || ranges.size || iterators.size || host.onRemove ? childrenOf(node) : [], connected = isConnected(node);
  if (old.length) { for (const c of old) { if (ranges.size > 0 || iterators.size > 0) left(node, c); host.detach(c); if (connected) removed(c); } }
  host.setInner(context, html, roots); if (roots) host.meetRoots();
  // Scripts that came in as text never run, by the standard.
  if (/<script/i.test(html)) for (const s of host.query(node, "script", true, true)) STARTED.set(s, true);
  if (watchers.size) { const added = childrenOf(node); if (old.length || added.length) record("childList", node, () => ({ addedNodes: list(added), removedNodes: list(old) })); }
  if (connected) for (const c of childrenOf(node)) if (host.kind(c) === ELEMENT) inserted(c);
  host.onChildren?.(node);
};

// Node

const NODE = { ELEMENT_NODE: 1, ATTRIBUTE_NODE: 2, TEXT_NODE: 3, CDATA_SECTION_NODE: 4, PROCESSING_INSTRUCTION_NODE: 7, COMMENT_NODE: 8, DOCUMENT_NODE: 9, DOCUMENT_TYPE_NODE: 10, DOCUMENT_FRAGMENT_NODE: 11, DOCUMENT_POSITION_DISCONNECTED: 1, DOCUMENT_POSITION_PRECEDING: 2, DOCUMENT_POSITION_FOLLOWING: 4, DOCUMENT_POSITION_CONTAINS: 8, DOCUMENT_POSITION_CONTAINED_BY: 16, DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC: 32 };
const childNodesOf = childList(field(), childrenOf, NodeList, false);
class Node extends EventTarget {
  constructor() { illegal(); }
  get nodeType() { return host.kind(this); }
  get nodeName() { const k = host.kind(this); return k === ELEMENT ? this.tagName : k === TEXT ? "#text" : k === COMMENT ? "#comment" : k === DOCUMENT ? "#document" : k === DOCTYPE || k === CDATA || k === INSTRUCTION ? host.name(this) : "#document-fragment"; }
  get nodeValue() { return isData(this) ? host.data(this) : null; }
  set nodeValue(v) { if (isData(this)) replaceData(this, 0, Infinity, v === null || v === undefined ? "" : String(v)); }
  get textContent() { const k = host.kind(this); return isData(this) ? host.data(this) : k === DOCUMENT || k === DOCTYPE ? null : host.text(this); }
  set textContent(v) { const k = host.kind(this); v = v === null || v === undefined ? "" : String(v); if (isData(this)) replaceData(this, 0, Infinity, v); else if (k === ELEMENT || k === FRAGMENT) replaceAll(this, v === "" ? null : ownerOf(this).createTextNode(v)); }
  get parentNode() { return host.parent(this); }
  get parentElement() { const p = host.parent(this); return p !== null && host.kind(p) === ELEMENT ? p : null; }
  get childNodes() { return childNodesOf(this); }
  get firstChild() { return host.first(this); } get lastChild() { return host.last(this); }
  get nextSibling() { return host.next(this); } get previousSibling() { return host.prev(this); }
  get ownerDocument() { return host.kind(this) === DOCUMENT ? null : ownerOf(this); }
  get isConnected() { return isConnected(this); }
  get baseURI() { return ownerOf(this).baseURI; }
  hasChildNodes() { return host.first(this) !== null; }
  appendChild(child) { return putPlain(this, child, null) ? child : insert(this, needNode(child, "appendChild"), null, "appendChild"); }
  insertBefore(child, before) { if (arguments.length < 2) throw new TypeError(`Failed to execute 'insertBefore' on 'Node': 2 arguments required, but only ${arguments.length} present.`); needNode(child, "insertBefore"); if (before !== null && before !== undefined && !isNode(before)) throw new TypeError("Failed to execute 'insertBefore' on 'Node': parameter 2 is not of type 'Node'."); return insert(this, child, before ?? null); }
  removeChild(child) { needNode(child, "removeChild"); if (parentOf(child) !== this) throw fault("NotFoundError", "Failed to execute 'removeChild' on 'Node': The node to be removed is not a child of this node."); remove(child); return child; }
  replaceChild(child, old) { needNode(child, "replaceChild"); return swap(this, child, needNode(old, "replaceChild")); }
  cloneNode(deep = false) { const copy = host.copyNode(this, !!deep); const doc = ownerOf(this); if (doc !== document || OWNER.has(this)) own(copy, doc); if (hasClonable) cloneRoots(this, copy); if (host.kind(this) === ELEMENT) { host.onClone?.(this, copy); if (customs.size) for (const e of host.special(copy)) if (host.name(e).includes("-")) upgrade(e); } else if (host.kind(this) === DOCUMENT) host.onCloneDocument?.(this, copy); return copy; }
  contains(other) { if (other === null || other === undefined) return false; needNode(other, "contains"); return this === other || !isAttr(this) && !isAttr(other) && holds(this, other); }
  compareDocumentPosition(other) { if (ATTR.has(this) || ATTR.has(other)) return compareAttributes(this, other); needNode(other, "compareDocumentPosition"); if (this === other) return 0; const r = host.compare(this, other); if (r === undefined) return serial(other) < serial(this) ? 35 : 37; if (holds(this, other)) return 20; if (holds(other, this)) return 10; return r < 0 ? 4 : 2; }
  getRootNode(options = undefined) { return options?.composed ? deepRootOf(this) : rootOf(this); }
  isSameNode(other) { return this === other; }
  isEqualNode(other) {
    if (other === null || other === undefined) return false; needNode(other, "isEqualNode"); if (this === other) return true;
    const k = kindOf(this); if (k !== kindOf(other)) return false; if (k === 2) return other.localName === this.localName && other.namespaceURI === this.namespaceURI && other.value === this.value;
    if (isData(this)) return host.data(this) === host.data(other) && host.name(this) === host.name(other);
    if (k === ELEMENT) { if (this.localName !== other.localName || this.prefix !== other.prefix || this.namespaceURI !== other.namespaceURI) return false; const a = host.attrNames(this); if (a.length !== host.attrNames(other).length || a.some((n) => { const m = nameIn(other, spaceOf(this, n), localOf(this, n)); return m === undefined || host.attr(this, n) !== host.attr(other, m); })) return false; }
    if (k === DOCTYPE && (host.name(this) !== host.name(other) || this.publicId !== other.publicId || this.systemId !== other.systemId)) return false;
    const a = childrenOf(this), b = childrenOf(other); return a.length === b.length && a.every((c, i) => c.isEqualNode(b[i]));
  }
  normalize() {
    for (const c of childrenOf(this)) {
      if (host.kind(c) !== TEXT) { if (host.first(c) !== null) c.normalize(); continue; } if (host.parent(c) !== this) continue; let length = host.data(c).length; if (length === 0) { remove(c); continue; }
      const more = []; for (let n = host.next(c); n !== null && host.kind(n) === TEXT; n = host.next(n)) more.push(n); if (more.length === 0) continue;
      replaceData(c, length, 0, more.map((n) => host.data(n)).join(""));
      for (const n of more) { if (ranges.size > 0) { const i = indexOf(n); each(ranges, (s) => { if (s.a === n) { s.a = c; s.i += length; } else if (s.a === this && s.i === i) { s.a = c; s.i = length; } if (s.b === n) { s.b = c; s.j += length; } else if (s.b === this && s.j === i) { s.b = c; s.j = length; } }); } length += host.data(n).length; }
      for (const n of more) remove(n);
    }
  }
  lookupNamespaceURI(prefix) { return findSpace(this, prefix === undefined || prefix === null || prefix === "" ? null : String(prefix)); }
  lookupPrefix(ns) { if (ns === null || ns === undefined || ns === "") return null; ns = String(ns); for (let e = scopeOf(this); e !== null; e = this2(e)) { if (e.namespaceURI === ns && e.prefix !== null) return e.prefix; for (const n of host.attrNames(e)) if (n.startsWith("xmlns:") && host.attr(e, n) === ns) return n.slice(6); } return null; }
  isDefaultNamespace(ns) { return findSpace(this, null) === (ns === undefined || ns === null || ns === "" ? null : String(ns)); }
}
platform(Node, NODE);
const this2 = (e) => { const p = host.parent(e); return p !== null && host.kind(p) === ELEMENT ? p : null; };
/** The element whose names hold for a node. */
const scopeOf = (n) => { const k = kindOf(n); return k === ELEMENT ? n : k === 2 ? n.ownerElement : k === DOCUMENT ? n.documentElement : k === DOCTYPE || k === FRAGMENT ? null : this2(n); };
const findSpace = (n, prefix) => { for (let e = scopeOf(n); e !== null; e = this2(e)) { if (prefix === "xml") return XML; if (prefix === "xmlns") return XMLNS; if (e.namespaceURI !== null && e.prefix === prefix) return e.namespaceURI; const v = host.attr(e, prefix === null ? "xmlns" : `xmlns:${prefix}`); if (v !== null) return v === "" ? null : v; } return null; };

// The parts several classes share

const mix = host.mix = (C, source) => { for (const k of Reflect.ownKeys(source)) defineProperty(C.prototype, k, { ...Object.getOwnPropertyDescriptor(source, k), enumerable: typeof k === "string" }); };
const elementsIn = (n) => childrenOf(n).filter((c) => host.kind(c) === ELEMENT);
const childElements = childList(field(), elementsIn, HTMLCollection, true);
const nextElement = (n, step) => { while ((n = step(n)) !== null && host.kind(n) !== ELEMENT); return n; };
const Parent = {
  get children() { return childElements(this); },
  get firstElementChild() { const f = host.first(this); return f === null || host.kind(f) === ELEMENT ? f : nextElement(f, host.next); },
  get lastElementChild() { const f = host.last(this); return f === null || host.kind(f) === ELEMENT ? f : nextElement(f, host.prev); },
  get childElementCount() { return elementsIn(this).length; },
  querySelector(s) { s = String(s); host.beforeMatch(s); return host.query(this, s, false); },
  querySelectorAll(s) { s = String(s); host.beforeMatch(s); return list(host.query(this, s, true)); },
  append(...items) { if (items.length) insert(this, gather(items, ownerOf(this)), null, "append"); },
  prepend(...items) { if (items.length) insert(this, gather(items, ownerOf(this)), host.first(this), "prepend"); },
  replaceChildren(...items) { const n = items.length ? gather(items, ownerOf(this)) : null; if (n !== null) check(this, n, null, "replaceChildren"); replaceAll(this, n); },
  /** A frame that is moved this way keeps its page. */
  moveBefore(child, before) { host.isMoving = host.isNode(child) && host.isConnected(child) && host.isConnected(this); try { insert(this, child, before ?? null, "moveBefore"); } finally { host.isMoving = false; } },
};
const Child = {
  before(...items) { const p = host.parent(this); if (p === null) return; let prev = host.prev(this); while (prev !== null && items.includes(prev)) prev = host.prev(prev); const n = gather(items, ownerOf(this)); insert(p, n, prev === null ? host.first(p) : host.next(prev), "before"); },
  after(...items) { const p = host.parent(this); if (p === null) return; let next = host.next(this); while (next !== null && items.includes(next)) next = host.next(next); insert(p, gather(items, ownerOf(this)), next, "after"); },
  replaceWith(...items) { const p = host.parent(this); if (p === null) return; let next = host.next(this); while (next !== null && items.includes(next)) next = host.next(next); const n = gather(items, ownerOf(this)); if (host.parent(this) === p) remove(this); insert(p, n, next, "replaceWith"); },
  remove() { remove(this); },
};
const Sibling = { get nextElementSibling() { return nextElement(this, host.next); }, get previousElementSibling() { return nextElement(this, host.prev); } };
const byTag = (root, name) => { name = String(name); return live(() => name === "*" ? host.byTag(root, "*") : byName(root, name)); };
const byName = (root, name) => { const lower = name.toLowerCase(), found = host.byTag(root, lower); return lower === name ? found : [...found.filter((e) => host.space(e) === 0), ...host.byTag(root, name).filter((e) => host.space(e) !== 0)]; };
const byTagIn = (root, ns, name) => { ns = ns === "" || ns === null || ns === undefined ? null : String(ns); name = String(name); return live(() => host.byTag(root, "*").filter((e) => (name === "*" || e.localName === name) && (ns === "*" || e.namespaceURI === ns))); };
const byClass = (root, names) => { const wanted = String(names).split(/[\t\n\f\r ]+/).filter(Boolean); if (wanted.length === 0) return live(() => []); const selector = wanted.map((n) => "." + escapeCss(n)).join(""); return live(() => host.query(root, selector, true)); };
const escapeCss = host.escapeCss = (text) => { text = String(text); let out = ""; for (let i = 0; i < text.length; i++) { const c = text[i], n = text.charCodeAt(i); if (n === 0) out += "\ufffd"; else if (n < 32 || n === 127 || (n >= 48 && n <= 57 && (i === 0 || (i === 1 && text[0] === "-")))) out += `\\${n.toString(16)} `; else if (i === 0 && c === "-" && text.length === 1) out += "\\-"; else if (n >= 128 || /[\w-]/.test(c)) out += c; else out += "\\" + c; } return out; };

// Text

const setData = host.setText = (node, v) => { const oldValue = host.data(node); host.setData(node, v); if (watchers.size) record("characterData", node, () => ({ oldValue })); const p = host.parent(node); if (p) host.onChildren?.(p); };
const checkRange = function (at, count) { const d = host.data(this); at = at >>> 0; if (at > d.length) throw fault("IndexSizeError", `The offset ${at} is greater than the node's length (${d.length}).`); return [d, at, Math.min(at + (count >>> 0), d.length)]; };
const enough = (args, n, what) => { if (args.length < n) throw new TypeError(`Failed to execute '${what}: ${n} argument${n > 1 ? "s" : ""} required, but only ${args.length} present.`); };
class CharacterData extends Node {
  get data() { return host.data(this); } set data(v) { replaceData(this, 0, Infinity, v === null ? "" : String(v)); }
  get length() { return host.data(this).length; }
  substringData(at, count) { enough(arguments, 2, "substringData' on 'CharacterData'"); const [d, a, b] = call(checkRange, this, at, count); return d.slice(a, b); }
  appendData(v) { enough(arguments, 1, "appendData' on 'CharacterData'"); replaceData(this, host.data(this).length, 0, String(v)); }
  insertData(at, v) { enough(arguments, 2, "insertData' on 'CharacterData'"); v = String(v); const [, a] = call(checkRange, this, at, 0); replaceData(this, a, 0, v); }
  deleteData(at, count) { enough(arguments, 2, "deleteData' on 'CharacterData'"); const [, a, b] = call(checkRange, this, at, count); replaceData(this, a, b - a, ""); }
  replaceData(at, count, v) { enough(arguments, 3, "replaceData' on 'CharacterData'"); v = String(v); const [, a, b] = call(checkRange, this, at, count); replaceData(this, a, b - a, v); }
}
mix(CharacterData, Child); mix(CharacterData, Sibling); platform(CharacterData);
class Text extends CharacterData {
  constructor(data = "") { return setPrototypeOf(host.createNode(TEXT, String(data)), new.target.prototype); }
  get wholeText() { let a = this, p; while ((p = host.prev(a)) !== null && isText(p)) a = p; let out = ""; for (; a !== null && isText(a); a = host.next(a)) out += host.data(a); return out; }
  splitText(at) { enough(arguments, 1, "splitText' on 'Text'"); at = at >>> 0; if (at > host.data(this).length) throw fault("IndexSizeError", "The offset is larger than the Text node's length."); return splitText(this, at); }
  get assignedSlot() { return slotFor(this); }
}
platform(Text);
class CDATASection extends Text { constructor() { illegal(); } } platform(CDATASection);
class Comment extends CharacterData { constructor(data = "") { return setPrototypeOf(host.createNode(COMMENT, String(data)), new.target.prototype); } }
platform(Comment);
class ProcessingInstruction extends CharacterData { constructor() { illegal(); } get target() { return host.name(this); } get sheet() { return null; } } platform(ProcessingInstruction);
class DocumentType extends Node { get name() { return host.name(this); } get publicId() { return host.attr(this, "public") ?? ""; } get systemId() { return host.attr(this, "system") ?? ""; } }
mix(DocumentType, Child); platform(DocumentType);
class DocumentFragment extends Node { constructor() { return setPrototypeOf(host.createNode(FRAGMENT, ""), new.target.prototype); } getElementById(id) { return host.byId(this, String(id)); } }
mix(DocumentFragment, Parent); platform(DocumentFragment);
/** What somebody who stands at `from` may know of `n`: itself, or the element in whose shadow tree it is. */
const shownTo = host.shownTo = (n, from) => {
  for (let h; (h = HOST.get(rootOf(n))) !== undefined; n = h) { const r = rootOf(n); for (let f = from; f !== undefined; f = HOST.get(rootOf(f))) if (rootOf(f) === r) return n; }
  return n;
};
const seenFrom = (root, x, y) => { const all = host.elementsAt(ownerOf(root), x, y); return host.shadows.length === 0 ? all : [...new Set(all.map((e) => shownTo(e, root)))]; };
class ShadowRoot extends DocumentFragment {
  constructor() { illegal(); }
  get host() { return HOST.get(this); } get mode() { return SHADOW.get(this).mode; } get delegatesFocus() { return !!SHADOW.get(this).delegatesFocus; } get slotAssignment() { return SHADOW.get(this).slotAssignment ?? "named"; } get clonable() { return !!SHADOW.get(this).clonable; } get serializable() { return !!SHADOW.get(this).serializable; }
  get innerHTML() { return host.inner(this); } set innerHTML(v) { setInner(this, v === null ? "" : String(v)); } setHTMLUnsafe(v) { setInner(this, String(v), this, true); } getHTML(options = undefined) { return innerWithRoots(this, options); }
  get activeElement() { return null; } get styleSheets() { return []; } get adoptedStyleSheets() { return ADOPTED.get(this) ?? ADOPTED.set(this, []); } set adoptedStyleSheets(v) { ADOPTED.set(this, [...v]); }
  elementFromPoint(x, y) { return seenFrom(this, x, y)[0] ?? null; } elementsFromPoint(x, y) { return seenFrom(this, x, y); }
}
const ADOPTED = host.adopted = field();
platform(ShadowRoot);

// Attributes

class Attr extends Node {
  constructor() { illegal(); }
  get nodeType() { return 2; } get nodeName() { return this.name; } get name() { return ATTR.get(this).name; } get localName() { const n = this.name; return this.namespaceURI === null ? n : n.slice(n.indexOf(":") + 1); } get prefix() { const n = this.name, i = n.indexOf(":"); return i < 0 || this.namespaceURI === null ? null : n.slice(0, i); }
  get namespaceURI() { const a = ATTR.get(this); return a.element ? spaceOf(a.element, a.name) : a.ns; } get specified() { return true; }
  get ownerElement() { return ATTR.get(this).element; } get ownerDocument() { const a = ATTR.get(this); return a.element ? ownerOf(a.element) : a.doc; } getRootNode() { return this; } get parentNode() { return null; } get parentElement() { return null; } get childNodes() { return list([]); } get firstChild() { return null; } get isConnected() { return false; }
  get value() { const a = ATTR.get(this); return a.element ? host.attr(a.element, a.name) ?? "" : a.value; }
  set value(v) { const a = ATTR.get(this); if (a.element) setAttr(a.element, a.name, String(v)); else a.value = String(v); }
  cloneNode() { return newAttr(this.name, null, this.value, this.namespaceURI, this.ownerDocument); }
  get nodeValue() { return this.value; } set nodeValue(v) { this.value = v; } get textContent() { return this.value; } set textContent(v) { this.value = v; }
}
const ATTR = field(), ATTRS = field(), NS = field();
platform(Attr);
const newAttr = (name, element, value = "", ns = null, doc = document) => { const a = host.create(Attr.prototype); ATTR.set(a, { name, element, value, ns, doc }); return a; };
/** `other` as seen from `self`, when one of them is an attribute: it sits on its element, before the children. */
const compareAttributes = (self, other) => {
  if (!ATTR.has(other)) needNode(other, "compareDocumentPosition");
  if (self === other) return 0;
  const a = ATTR.has(other) ? other : null, b = ATTR.has(self) ? self : null, x = a ? a.ownerElement : other, y = b ? b.ownerElement : self;
  if (a && b && x && x === y) { const names = host.attrNames(x); return names.indexOf(a.name) < names.indexOf(b.name) ? 34 : 36; }
  // Apart from each other: any order will do, as long as it is the same from both sides.
  if (!x || !y || rootOf(x) !== rootOf(y)) return serial(other) < serial(self) ? 35 : 37;
  if (x === y) return b ? 10 : 20;
  if (holds(x, y)) return a ? 2 : 10;
  if (holds(y, x)) return b ? 4 : 20;
  return host.compare(y, x) < 0 ? 4 : 2;
};
const SERIAL = field();
let serials = 0;
const serial = (n) => SERIAL.get(n) ?? SERIAL.set(n, ++serials);
const attrOf = (e, name) => { if (!host.hasAttr(e, name)) return null; const known = ATTRS.get(e) ?? ATTRS.set(e, new Map()); let a = known.get(name); if (a === undefined) known.set(name, a = newAttr(name, e)); return a; };
class NamedNodeMap { constructor() { illegal(); } get length() { return host.attrNames(LIVE.get(this)).length; } item(i) { const e = LIVE.get(this), n = host.attrNames(e)[i]; return n === undefined ? null : attrOf(e, n); } getNamedItem(n) { return attrOf(LIVE.get(this), String(n)); } getNamedItemNS(ns, n) { const e = LIVE.get(this), name = nameIn(e, ns, String(n)); return name === undefined ? null : attrOf(e, name); } setNamedItem(a) { return LIVE.get(this).setAttributeNode(a); } setNamedItemNS(a) { return LIVE.get(this).setAttributeNode(a); } removeNamedItem(n) { const e = LIVE.get(this), a = attrOf(e, String(n)); if (a === null) throw fault("NotFoundError", `No item with name '${n}' was found.`); e.removeAttributeNode(a); return a; } removeNamedItemNS(ns, n) { const e = LIVE.get(this), a = this.getNamedItemNS(ns, n); if (a === null) throw fault("NotFoundError", `No item with name '${n}' was found.`); e.removeAttributeNode(a); return a; } }
platform(NamedNodeMap);
defineProperty(NamedNodeMap.prototype, Symbol.iterator, { value: Array.prototype.values, writable: true, configurable: true });
const attrMap = { get(t, k) { if (typeof k === "string") { if (String(+k >>> 0) === k) return t.item(+k) ?? undefined; if (!(k in t)) return attrOf(LIVE.get(t), k) ?? undefined; } return Reflect.get(t, k, t); }, has(t, k) { return k in t || (typeof k === "string" && (String(+k >>> 0) === k ? +k < t.length : host.hasAttr(LIVE.get(t), k))); }, ownKeys(t) { const names = host.attrNames(LIVE.get(t)); return [...names.map((_, i) => String(i)), ...names]; }, getOwnPropertyDescriptor(t, k) { const v = typeof k === "string" ? attrMap.get(t, k) : undefined; return v === undefined ? undefined : { value: v, configurable: true, enumerable: String(+k >>> 0) === k, writable: false }; } };
/** The namespace of an attribute, and its name without the prefix. */
const spaceOf = (e, name) => { const known = NS.get(e)?.get(name); if (known !== undefined) return known; if (host.space(e) === 0 && !NAMESPACE.has(e)) return null; return name === "xmlns" || name === "xmlns:xlink" ? XMLNS : /^xlink:(actuate|arcrole|href|role|show|title|type)$/.test(name) ? XLINK : /^xml:(lang|space)$/.test(name) ? XML : null; };
const localOf = (e, name) => name.includes(":") && spaceOf(e, name) !== null ? name.slice(name.indexOf(":") + 1) : name;
/** The full name of the attribute of `e` with this namespace and local name. */
const nameIn = (e, ns, local) => { ns = ns === "" || ns === undefined ? null : ns; if (ns !== null) ns = String(ns); return host.attrNames(e).find((n) => localOf(e, n) === local && spaceOf(e, n) === ns); };
/** `[namespace, prefix, local name]` of a name with a prefix, if it is a good one. */
const extract = (ns, name, isGood) => {
  ns = ns === "" || ns === null || ns === undefined ? null : String(ns); const i = name.indexOf(":"), prefix = i < 0 ? null : name.slice(0, i), local = i < 0 ? name : name.slice(i + 1), bad = (why) => { throw fault("NamespaceError", `The namespace URI provided ('${ns ?? ""}') is not valid for the qualified name provided ('${name}')${why}.`); };
  if (prefix !== null && (prefix === "" || /[\0\t\n\f\r />]/.test(prefix)) || !isGood(local)) throw fault("InvalidCharacterError", `The qualified name provided ('${name}') contains an invalid character.`);
  if (prefix !== null && ns === null || prefix === "xml" && ns !== XML || (name === "xmlns" || prefix === "xmlns") !== (ns === XMLNS)) bad(""); return [ns, prefix, local];
};
const isAttrName = (n) => n !== "" && !/[\0\t\n\f\r />=]/.test(n), isTagName = (n) => /^[A-Za-z][^\0\t\n\f\r />]*$/.test(n) || /^[:_\u0080-\u{10ffff}][-.:\w\u0080-\u{10ffff}]*$/u.test(n);
const checkName = (n) => { if (n === "" || /[\0\t\n\f\r />=]/.test(n)) throw fault("InvalidCharacterError", `'${n}' is not a valid attribute name.`); };
/** `on...`, `style`, `class` and custom elements want to know. */
const setAttr = host.changeAttr = (e, name, value) => {
  const oldValue = watchers.size || CUSTOM.has(e) || host.attrHooks.has(name) ? host.attr(e, name) : null;
  host.setAttr(e, name, value);
  if (watchers.size) record("attributes", e, () => ({ attributeName: localOf(e, name), attributeNamespace: spaceOf(e, name), oldValue }));
  const d = CUSTOM.get(e);
  if (d !== undefined && d.observed.includes(name)) react(e, "attributeChangedCallback", name, oldValue, value, null);
  if (host.attrHooks.has(name) && spaceOf(e, name) === null) host.attrHooks.get(name)(e, value, oldValue); if (host.wantsLook) host.lookSoon();
};
const removeAttr = (e, name) => {
  const oldValue = host.attr(e, name);
  if (oldValue === null) return;
  const node = ATTRS.get(e)?.get(name);
  if (node) { ATTR.set(node, { name, element: null, value: oldValue, ns: NS.get(e)?.get(name) ?? null, doc: ownerOf(e) }); ATTRS.get(e).delete(name); }
  const attributeName = localOf(e, name), attributeNamespace = spaceOf(e, name); NS.get(e)?.delete(name);
  host.removeAttr(e, name);
  if (watchers.size) record("attributes", e, () => ({ attributeName, attributeNamespace, oldValue }));
  const d = CUSTOM.get(e);
  if (d !== undefined && d.observed.includes(name)) react(e, "attributeChangedCallback", name, oldValue, null, null);
  if (attributeNamespace === null) host.attrHooks.get(name)?.(e, null, oldValue); if (host.wantsLook) host.lookSoon();
};
host.attrHooks = new Map();
host.dropAttr = removeAttr;
const nameFor = (e, name) => { name = String(name); return host.space(e) === 0 && /[A-Z]/.test(name) ? name.toLowerCase() : name; };

class DOMTokenList {
  constructor() { illegal(); }
  get length() { return tokens(this).length; } get value() { const { e, name } = LIVE.get(this); return host.attr(e, name) ?? ""; } set value(v) { const { e, name } = LIVE.get(this); setAttr(e, name, String(v)); }
  item(i) { return tokens(this)[i] ?? null; } contains(t) { return tokens(this).includes(String(t)); }
  add(...names) { const l = tokens(this); for (const n of names.map(token)) if (!l.includes(n)) l.push(n); store(this, l); }
  remove(...names) { names = names.map(token); const l = tokens(this).filter((t) => !names.includes(t)); store(this, l, true); }
  toggle(name, force = undefined) { name = token(name); const l = tokens(this), has = l.includes(name), wanted = force === undefined ? !has : !!force; if (has !== wanted) store(this, wanted ? [...l, name] : l.filter((t) => t !== name), true); return wanted; }
  replace(a, b) { a = token(a); b = token(b); const l = tokens(this), i = l.indexOf(a); if (i < 0) return false; l[i] = b; store(this, [...new Set(l)]); return true; }
  supports() { return true; } toString() { return this.value; }
}
def(DOMTokenList.prototype, arrayPart); platform(DOMTokenList);
defineProperty(DOMTokenList.prototype, Symbol.iterator, { value: Array.prototype.values, writable: true, configurable: true });
const token = (t) => { t = String(t); if (t === "") throw fault("SyntaxError", "The token provided must not be empty."); if (/[\t\n\f\r ]/.test(t)) throw fault("InvalidCharacterError", `The token provided ('${t}') contains HTML space characters, which are not valid in tokens.`); return t; };
const tokens = (l) => { const { e, name } = LIVE.get(l), v = host.attr(e, name); return v === null ? [] : [...new Set(v.split(/[\t\n\f\r ]+/).filter(Boolean))]; };
const store = (l, items, onlyIfThere) => { const { e, name } = LIVE.get(l); if (items.length === 0 && !host.hasAttr(e, name)) return; setAttr(e, name, items.join(" ")); };
const tokenHandler = { get(t, k) { return typeof k === "string" && String(+k >>> 0) === k ? tokens(t)[+k] : Reflect.get(t, k, t); }, set(t, k, v) { return Reflect.set(t, k, v, t); }, has(t, k) { return typeof k === "string" && String(+k >>> 0) === k ? +k < tokens(t).length : k in t; }, ownKeys(t) { return tokens(t).map((_, i) => String(i)); }, getOwnPropertyDescriptor(t, k) { const v = tokenHandler.get(t, k); return v === undefined ? undefined : { value: v, configurable: true, enumerable: true, writable: false }; } };
/** The object behind `classList`, `relList` and so on. */
const tokenList = host.tokenList = (e, name) => { const all = TOKENS.get(e) ?? TOKENS.set(e, {}); return all[name] ??= (() => { const l = host.create(DOMTokenList.prototype); const p = new Proxy(l, tokenHandler), about = { e, name }; LIVE.set(l, about); LIVE.set(p, about); return p; })(); };
const TOKENS = field();

// Element

const serialize = (e) => host.outer(e), isXml = (e) => host.hasXml && !infoOf(ownerOf(e)).isHtml;
const putBeside = function (where, make) {
    where = String(where).toLowerCase();
    const p = host.parent(this);
    if (where === "afterbegin") return insert(this, make(this), host.first(this));
    if (where === "beforeend") return insert(this, make(this), null);
    if (where !== "beforebegin" && where !== "afterend") throw fault("SyntaxError", `The value provided ('${where}') is not one of 'beforeBegin', 'afterBegin', 'beforeEnd', or 'afterEnd'.`);
    if (p === null || host.kind(p) === DOCUMENT) { if (p === null) return null; throw fault("NoModificationAllowedError", "The element has no parent."); }
    return insert(p, make(p), where === "beforebegin" ? this : host.next(this));
  };
const upper = (n) => n.replace(/[a-z]+/g, (m) => m.toUpperCase()), lower = (n) => n.replace(/[A-Z]+/g, (m) => m.toLowerCase());
const PREFIXED = host.PREFIXED = field(); // elements whose name has a prefix that means something
class Element extends Node {
  get tagName() { const n = host.name(this); return host.space(this) === 0 && !(host.hasOtherSpaces && NAMESPACE.has(this)) && host.isHtmlDocument(ownerOf(this)) ? upper(n) : n; }
  get localName() { const n = host.name(this); return host.prefixes && PREFIXED.has(this) ? n.slice(n.indexOf(":") + 1) : n; } get prefix() { const n = host.name(this); return host.prefixes && PREFIXED.has(this) ? n.slice(0, n.indexOf(":")) : null; }
  get namespaceURI() { return NAMESPACE.has(this) ? NAMESPACE.get(this) : [HTML, SVG, MATH][host.space(this)]; }
  get id() { return host.attr(this, "id") ?? ""; } set id(v) { setAttr(this, "id", String(v)); }
  get className() { return host.attr(this, "class") ?? ""; } set className(v) { setAttr(this, "class", String(v)); }
  get slot() { return host.attr(this, "slot") ?? ""; } set slot(v) { setAttr(this, "slot", String(v)); }
  get classList() { return tokenList(this, "class"); } set classList(v) { setAttr(this, "class", String(v)); }
  get part() { return tokenList(this, "part"); }
  get attributes() { let m = MAPS.get(this); if (m === undefined) { m = host.create(NamedNodeMap.prototype); LIVE.set(m, this); MAPS.set(this, m = new Proxy(m, attrMap)); LIVE.set(m, this); } return m; }
  getAttribute(name) { return host.attr(this, nameFor(this, name)); }
  getAttributeNS(ns, name) { const n = nameIn(this, ns, String(name)); return n === undefined ? null : host.attr(this, n); }
  getAttributeNames() { return host.attrNames(this); }
  hasAttribute(name) { return host.hasAttr(this, nameFor(this, name)); } hasAttributeNS(ns, name) { return nameIn(this, ns, String(name)) !== undefined; } hasAttributes() { return host.attrNames(this).length > 0; }
  setAttribute(name, value) { if (arguments.length < 2) throw new TypeError("Failed to execute 'setAttribute' on 'Element': 2 arguments required, but only " + arguments.length + " present."); name = nameFor(this, name); checkName(name); setAttr(this, name, String(value)); }
  setAttributeNS(ns, name, value) { enough(arguments, 3, "setAttributeNS' on 'Element'"); name = String(name); value = String(value); const [space, , local] = extract(ns, name, isAttrName), there = nameIn(this, space, local) ?? name; if (space !== null && there === name) host.prefixes = true, (NS.get(this) ?? NS.set(this, new Map())).set(name, space); setAttr(this, there, value); }
  removeAttribute(name) { removeAttr(this, nameFor(this, name)); } removeAttributeNS(ns, name) { const n = nameIn(this, ns, String(name)); if (n !== undefined) removeAttr(this, n); }
  toggleAttribute(name, force = undefined) { name = nameFor(this, name); checkName(name); if (host.hasAttr(this, name)) { if (force === undefined || !force) { removeAttr(this, name); return false; } return true; } if (force === undefined || force) { setAttr(this, name, ""); return true; } return false; }
  getAttributeNode(name) { return attrOf(this, nameFor(this, name)); } getAttributeNodeNS(ns, name) { const n = nameIn(this, ns, String(name)); return n === undefined ? null : attrOf(this, n); }
  setAttributeNode(a) { const s = ATTR.get(a); if (s === undefined) throw new TypeError("Failed to execute 'setAttributeNode' on 'Element': parameter 1 is not of type 'Attr'."); if (s.element && s.element !== this) throw fault("InUseAttributeError", "The node provided is an attribute node that is already an attribute of another Element"); const old = attrOf(this, s.name), value = a.value; if (old === a) return a; if (old) removeAttr(this, s.name); if (s.ns) host.prefixes = true, (NS.get(this) ?? NS.set(this, new Map())).set(s.name, s.ns); ATTR.set(a, { name: s.name, element: this }); (ATTRS.get(this) ?? ATTRS.set(this, new Map())).set(s.name, a); setAttr(this, s.name, value); return old; }
  setAttributeNodeNS(a) { return this.setAttributeNode(a); } removeAttributeNode(a) { if (ATTR.get(a)?.element !== this) throw fault("NotFoundError", "The attribute is not on this element"); removeAttr(this, a.name); return a; }
  get innerHTML() { return isXml(this) ? host.innerXml(this) : host.inner(this); }
  set innerHTML(v) { v = v === null ? "" : String(v); if (isXml(this)) replaceAll(host.content(this) ?? this, host.xmlFragment(v, this)); else setInner(host.content(this) ?? this, v, this); }
  get outerHTML() { return isXml(this) ? host.writeXml(this) : serialize(this); }
  set outerHTML(v) { const p = host.parent(this); if (p === null) return; const f = fragmentOf(String(v), p); insert(p, f, this); remove(this); }
  getHTML(options = undefined) { return isXml(this) ? host.innerXml(this) : innerWithRoots(this, options); } setHTMLUnsafe(v) { if (isXml(this)) this.innerHTML = String(v); else setInner(host.content(this) ?? this, String(v), this, true); }
  insertAdjacentHTML(where, html) { call(putBeside, this, where, (p) => fragmentOf(String(html), p)); }
  insertAdjacentElement(where, e) { return call(putBeside, this, where, () => needNode(e, "insertAdjacentElement")); }
  insertAdjacentText(where, text) { call(putBeside, this, where, () => ownerOf(this).createTextNode(String(text))); }
  matches(s) { enough(arguments, 1, "matches' on 'Element'"); s = String(s); host.beforeMatch(s); return host.matches(this, s); } webkitMatchesSelector(s) { enough(arguments, 1, "webkitMatchesSelector' on 'Element'"); return this.matches(s); }
  closest(s) { enough(arguments, 1, "closest' on 'Element'"); s = String(s); host.beforeMatch(s); for (let e = this; e !== null && host.kind(e) === ELEMENT; e = host.parent(e)) if (host.matches(e, s)) return e; return null; }
  getElementsByTagName(name) { return byTag(this, name); } getElementsByTagNameNS(ns, name) { return byTagIn(this, ns, name); } getElementsByClassName(names) { return byClass(this, names); }
  attachShadow(init) {
    if (!isObject(init) || (init.mode !== "open" && init.mode !== "closed")) throw new TypeError("Failed to execute 'attachShadow' on 'Element': Failed to read the 'mode' property from 'ShadowRootInit': The provided value is not a valid enum value of type ShadowRootMode.");
    if (host.space(this) !== 0 || !(host.name(this).includes("-") || /^(article|aside|blockquote|body|div|footer|h[1-6]|header|main|nav|p|section|span)$/.test(host.name(this)))) throw fault("NotSupportedError", "This element does not support attachShadow");
    if (isShadowless(this)) throw fault("NotSupportedError", "Failed to execute 'attachShadow' on 'Element': attachShadow() is disabled by disabledFeatures static field.");
    const old = SHADOW.get(this), about = old && SHADOW.get(old);
    if (old !== undefined && !(about.isDeclared && about.mode === init.mode)) throw fault("NotSupportedError", "Shadow root cannot be created on a host which already hosts a shadow tree.");
    // One that came with the page is taken over, and emptied.
    if (old !== undefined) { about.isDeclared = false; for (const c of childrenOf(old)) remove(c); return old; }
    const root = host.createNode(FRAGMENT, ""); putOn(this, root, { ...init }); return root;
  }
  get shadowRoot() { const r = SHADOW.get(this); return r !== undefined && r.mode === "open" ? r : null; }
  get assignedSlot() { return slotFor(this); }
  // Sizes come from the rough layout in `55_layout.js`.
  getBoundingClientRect() { host.waitForImage(this, true); host.sizeImages(); return host.rectOf(this); } getClientRects() { host.waitForImage(this, true); host.sizeImages(); const r = host.rectOf(this); return r.width || r.height ? [r] : []; } checkVisibility() { return host.isVisible(this); }
  get clientWidth() { return host.flatOf(this).width; } get clientHeight() { return host.flatOf(this).height; } get clientTop() { return 0; } get clientLeft() { return 0; } get scrollWidth() { return host.flatOf(this).width; } get scrollHeight() { return host.flatOf(this).height; }
  get scrollTop() { return SCROLL.get(this)?.[1] ?? 0; } set scrollTop(v) { host.scrollElement(this, undefined, +v || 0); } get scrollLeft() { return SCROLL.get(this)?.[0] ?? 0; } set scrollLeft(v) { host.scrollElement(this, +v || 0, undefined); }
  scroll(...a) { this.scrollTo(...a); } scrollTo(x, y) { if (isObject(x)) { y = x.top; x = x.left; } host.scrollElement(this, x === undefined ? undefined : +x || 0, y === undefined ? undefined : +y || 0); } scrollBy(x, y) { if (isObject(x)) { y = x.top ?? 0; x = x.left ?? 0; } this.scrollTo(this.scrollLeft + x, this.scrollTop + y); }
  scrollIntoView(how = undefined) { const o = isObject(how) ? how : {}, at = (v, usual) => /^(start|center|end|nearest)$/.test(v) ? v : usual; host.reveal(this, how === false ? "end" : at(o.block, "start"), at(o.inline, "nearest"), true); } scrollIntoViewIfNeeded() { host.scrollTo(this); }
  requestFullscreen() { return Promise.resolve(); } requestPointerLock() {} setPointerCapture() {} releasePointerCapture() {} hasPointerCapture() { return false; }
  animate(frames, options) { return host.animation(this, options); } getAnimations() { return []; }
}
const MAPS = field(), NAMESPACE = field(), SCROLL = host.scrolled = field(); host.shadows = [];
mix(Element, Parent); mix(Element, Child); mix(Element, Sibling); platform(Element);
for (const name of ["role", "ariaLabel", "ariaHidden", "ariaExpanded", "ariaChecked", "ariaSelected", "ariaDisabled", "ariaPressed", "ariaCurrent", "ariaHasPopup", "ariaLive", "ariaModal", "ariaValueNow", "ariaValueText", "ariaRoleDescription"]) { const attr = name === "role" ? name : "aria-" + name.slice(4).toLowerCase(); defineProperty(Element.prototype, name, { get() { return host.attr(this, attr); }, set(v) { if (v === null) removeAttr(this, attr); else setAttr(this, attr, String(v)); }, enumerable: true, configurable: true }); }
/** Parses a piece of HTML the way it would be read inside `context`. */
const fragmentOf = host.fragmentOf = (html, context, roots = false) => { if (isXml(context)) return host.xmlFragment(html, context); const doc = ownerOf(context), t = host.createNode(ELEMENT, host.kind(context) === ELEMENT ? host.name(context) : "body", host.kind(context) === ELEMENT ? host.space(context) : 0); host.setInner(t, html, roots); if (roots) host.meetRoots(); if (/<script/i.test(html)) for (const s of host.query(t, "script", true, true)) STARTED.set(s, true); const f = doc.createDocumentFragment(); for (const c of childrenOf(host.content(t) ?? t)) host.insert(f, c, null); return f; };

// Custom elements

const building = []; // the elements whose constructors run right now
/** The slot of an open shadow tree that shows a node. */
const slotFor = (n) => {
  const p = host.parent(n), root = p === null || host.kind(p) !== ELEMENT ? undefined : SHADOW.get(p), about = root && SHADOW.get(root); if (about?.mode !== "open" || about.slotAssignment === "manual") return null;
  const name = host.kind(n) === ELEMENT ? host.attr(n, "slot") ?? "" : ""; return host.query(root, "slot", true).find((s) => (host.attr(s, "name") ?? "") === name) ?? null;
};
/** Whether the class of a custom element says that it has no shadow tree. */
const isShadowless = (e) => isCustom && !!customsIn(ownerOf(e)).get(host.attr(e, "is") ?? host.name(e))?.isShadowless;
let hasClonable = false, hasShadowless = false;
/** Makes `root` the shadow tree of `e`. */
const putOn = (e, root, about) => {
  setPrototypeOf(root, ShadowRoot.prototype); HOST.set(root, e); SHADOW.set(root, about); SHADOW.set(e, root); host.setShadow(e, root); own(root, ownerOf(e));
  if (!about.isListed) host.shadows.push(root); about.isListed = true; if (about.clonable) hasClonable = true;
};
/*
 * Shadow trees that came with the page. The parser puts what is in `<template shadowrootmode>` into them
 * from the start, and keeps the template, which is in no tree.
 */
const TEMPLATE = field();
host.isRoot = (n) => TEMPLATE.has(n); host.isDeclared = (e) => SHADOW.has(e) && !!SHADOW.get(SHADOW.get(e)).isDeclared;
/** Puts a root on its element. If that cannot have it, the template is one like any other, and is the answer. */
host.putRoot = (e, root) => {
  const t = TEMPLATE.get(root); if (SHADOW.has(e) && SHADOW.get(e) !== root || isShadowless(e)) return t;
  const is = (name) => host.hasAttr(t, `shadowroot${name}`);
  putOn(e, root, { ...SHADOW.get(root), mode: host.attr(t, "shadowrootmode").toLowerCase(), delegatesFocus: is("delegatesfocus"), clonable: is("clonable"), serializable: is("serializable"), slotAssignment: /^manual$/i.test(host.attr(t, "shadowrootslotassignment") ?? "") ? "manual" : "named", isDeclared: true }); return null;
};
/** The page is not read that far yet. */
host.takeRoot = (root) => { const e = HOST.get(root); if (e === undefined) return; host.setShadow(e, null); SHADOW.drop(e); HOST.drop(root); };
/** Hears of the roots that the parser has made, and must before a script does. */
host.meetRoots = () => {
  const all = host.takeRoots(); if (all === undefined) return;
  for (let i = 0; i < all.length; i += 3) {
    const [e, root, t] = [all[i], all[i + 1], all[i + 2]]; TEMPLATE.set(root, t); if (e === null) continue;
    if (host.putRoot(e, root) !== null) { host.setShadow(e, null); host.insert(e, t, host.first(e)); }
  }
};
/** What the parser has read before a script defined the class of an element that has no shadow tree. */
host.dropRoots = (node) => {
  if (!hasShadowless || host.kind(node) !== ELEMENT) return;
  for (const e of host.special(node)) if (host.isDeclared(e) && isShadowless(e)) { const root = SHADOW.get(e); host.takeRoot(root); host.insert(e, TEMPLATE.get(root), host.first(e)); }
};
/** Copies of elements have copies of their shadow trees, if these allow it. */
const cloneRoots = (from, to) => {
  const a = host.byTag(from, "*"), b = host.byTag(to, "*"); if (host.kind(from) === ELEMENT) { a.push(from); b.push(to); }
  for (let i = 0; i < b.length; i++) {
    if (host.name(a[i]) === "template" && host.content(b[i]) !== null) { cloneRoots(host.content(a[i]), host.content(b[i])); continue; }
    const root = SHADOW.get(a[i]), about = root && SHADOW.get(root); if (!about?.clonable) continue;
    const copy = host.copyNode(root, true); putOn(b[i], copy, { ...about, isListed: false }); host.onClone?.(root, copy); cloneRoots(root, copy);
  }
};
/** What `getHTML` answers. For as long as it is written, the shadow trees that are asked for are templates again. */
const innerWithRoots = (node, options) => {
  const top = host.content(node) ?? node, isAll = !!options?.serializableShadowRoots, some = new Set(options?.shadowRoots ?? []); for (const r of some) if (!SHADOW.has(r) || !HOST.has(r)) throw new TypeError("Failed to execute 'getHTML': Failed to read the 'shadowRoots' property from 'GetHTMLOptions': Failed to convert value to 'ShadowRoot'.");
  if (!isAll && some.size === 0) return host.inner(node);
  const made = [], visit = (n) => {
    const all = host.byTag(n, "*"); if (n === top && host.kind(n) === ELEMENT) all.push(n);
    for (const e of all) {
      const c = host.content(e); if (c !== null) { visit(c); continue; }
      const root = SHADOW.get(e); if (root === undefined) continue; const { mode, delegatesFocus, serializable, clonable, slotAssignment } = SHADOW.get(root); if (!some.has(root) && !(isAll && serializable)) continue;
      visit(root); const t = host.createNode(ELEMENT, "template"); host.setAttr(t, "shadowrootmode", mode);
      for (const [is, name] of [[delegatesFocus, "delegatesfocus"], [serializable, "serializable"], [slotAssignment === "manual", "slotassignment"], [clonable, "clonable"]]) if (is) host.setAttr(t, `shadowroot${name}`, name === "slotassignment" ? "manual" : "");
      host.setContent(t, root); made.push([e, t]);
    }
  };
  visit(top); for (const [e, t] of made) host.insert(e, t, host.first(e));
  try { return host.inner(top); } finally { for (const [, t] of made) { host.detach(t); host.setContent(t, host.createNode(FRAGMENT, "")); } }
};
const upgrade = (e) => {
  if (CUSTOM.has(e)) return;
  const d = customsIn(ownerOf(e)).get(host.attr(e, "is") ?? host.name(e));
  if (d === undefined || (d.base !== undefined && d.base !== host.name(e))) return;
  CUSTOM.set(e, d);
  setPrototypeOf(e, d.C.prototype);
  building.push(e);
  try { new d.C(); } catch (x) { building.length = Math.max(0, building.indexOf(e)); host.report(x); return; }
  if (building[building.length - 1] === e) building.pop();
  for (const name of d.observed) if (host.hasAttr(e, name)) react(e, "attributeChangedCallback", name, null, host.attr(e, name), null);
};
/** What `super()` of a custom element answers: the element being built, or a new one. */
host.buildElement = (target) => {
  const waiting = building.pop();
  if (waiting !== undefined && getPrototypeOf(waiting) === target.prototype) return waiting;
  if (waiting !== undefined) building.push(waiting);
  const known = DEFINED.get(target);
  if (known !== undefined) { const { name, d } = known, e = host.createNode(ELEMENT, d.base ?? name); CUSTOM.set(e, d); return setPrototypeOf(e, target.prototype); }
  throw new TypeError("Illegal constructor");
};
/** Gives the frame with the document `d` a registry of its own, or one it had. */
host.newRegistry = (d, old) => { const r = old ?? host.create(CustomElementRegistry.prototype), all = old ? REGISTRY.get(old).customs : new Map(); REGISTRY.set(r, { customs: all, document: d, promises: REGISTRY.get(r)?.promises ?? new Map() }); infoOf(d).customs = all; return r; };
const promised = new Map(), registry = (r) => REGISTRY.get(r) ?? { customs, document, promises: promised };
class CustomElementRegistry {
  define(name, C, options = undefined) {
    const { customs, document, promises } = registry(this); name = String(name); need(C);
    if (!/^[a-z][^A-Z\0\t\n\f\r />]*-[^A-Z\0\t\n\f\r />]*$/.test(name) || /^(annotation-xml|color-profile|font-face|font-face-(src|uri|format|name)|missing-glyph)$/.test(name)) throw fault("SyntaxError", `Failed to execute 'define' on 'CustomElementRegistry': "${name}" is not a valid custom element name`);
    if (customs.has(name)) throw fault("NotSupportedError", `Failed to execute 'define' on 'CustomElementRegistry': the name "${name}" has already been used with this registry`);
    for (const d of customs.values()) if (d.C === C) throw fault("NotSupportedError", "Failed to execute 'define' on 'CustomElementRegistry': this constructor has already been used with this registry");
    const p = C.prototype;
    if (!isObject(p)) throw new TypeError("Failed to execute 'define' on 'CustomElementRegistry': The callback provided as parameter 2 is not a constructor.");
    const d = { C, base: options?.extends === undefined ? undefined : String(options.extends), observed: [], isShadowless: false };
    for (const k of ["connectedCallback", "disconnectedCallback", "adoptedCallback", "attributeChangedCallback"]) if (typeof p[k] === "function") d[k] = p[k];
    if (d.attributeChangedCallback && C.observedAttributes) d.observed = [...C.observedAttributes].map(String);
    if (C.disabledFeatures !== undefined) d.isShadowless = [...C.disabledFeatures].map(String).includes("shadow"); if (d.isShadowless) hasShadowless = true;
    customs.set(name, d); DEFINED.set(C, { name, d }); isCustom = true; host.define(name);
    for (const e of d.base === undefined ? host.query(document, escapeCss(name), true, true) : host.query(document, `${d.base}[is="${name}"]`, true, true)) { upgrade(e); react(e, "connectedCallback"); }
    promises.get(name)?.resolve(C); promises.delete(name);
  }
  get(name) { return registry(this).customs.get(String(name))?.C; }
  getName(C) { for (const [name, d] of registry(this).customs) if (d.C === C) return name; return null; }
  whenDefined(name) { name = String(name); const { customs, promises } = registry(this), d = customs.get(name); if (d) return Promise.resolve(d.C); if (!promises.has(name)) promises.set(name, Promise.withResolvers()); return promises.get(name).promise; }
  upgrade(root) { for (const e of host.special(root)) if (host.name(e).includes("-")) upgrade(e); }
}
platform(CustomElementRegistry);
host.expose({ customElements: host.create(CustomElementRegistry.prototype) });

// Document

const INFO = host.docInfo = field(); // what a document has besides its tree
const infoOf = (d) => INFO.get(d) ?? INFO.set(d, { url: "about:blank", ready: "complete", type: "text/html", isHtml: true });
host.isHtmlDocument = (d) => infoOf(d).isHtml;
/** Names that were asked for before, as they are written in the tree. None of a custom element. */
const TAGS = new Map();
const make = (doc, name, space, options) => {
  const e = host.createNode(ELEMENT, name, space);
  if (doc !== document) disown(e, doc);
  const is = isObject(options) ? options.is : undefined;
  if (is !== undefined) host.setAttr(e, "is", String(is));
  if (isCustom && space === 0 && (name.includes("-") || is !== undefined)) {
    const d = customsIn(doc).get(is ?? name);
    if (d && !CUSTOM.has(e)) upgrade(e);
  }
  return e;
};
const instruction = (doc, target, data) => { const n = host.createNode(COMMENT, data, target); if (doc !== document) disown(n, doc); return n; };
const tagged = (name) => (d) => host.query(d, name, true);
const [formsOf, imagesOf, linksOf, scriptsOf, embedsOf, anchorsOf] = ["form", "img", "a[href], area[href]", "script", "embed", "a[name]"].map((s) => cachedLive(field(), tagged(s), HTMLCollection));
const EVENTS = { event: "Event", events: "Event", htmlevents: "Event", customevent: "CustomEvent", mouseevent: "MouseEvent", mouseevents: "MouseEvent", uievent: "UIEvent", uievents: "UIEvent", keyboardevent: "KeyboardEvent", messageevent: "MessageEvent", focusevent: "FocusEvent", hashchangeevent: "HashChangeEvent", storageevent: "StorageEvent", touchevent: "TouchEvent", compositionevent: "CompositionEvent", textevent: "TextEvent", dragevent: "DragEvent", beforeunloadevent: "BeforeUnloadEvent" };
const noCookies = (what, how) => { if (host.isShut()) throw fault("SecurityError", `Failed to ${what} the 'cookie' property ${how} 'Document': ${host.isSealed ? "The document is sandboxed and lacks the 'allow-same-origin' flag" : "Cookies are disabled inside 'data:' URLs"}.`); };
class Document extends Node {
  constructor() { host.hasXml = true; const d = setPrototypeOf(host.createNode(DOCUMENT, ""), Document.prototype); INFO.set(d, { url: "about:blank", ready: "complete", type: "application/xml", isHtml: false }); return d; }
  get documentElement() { return elementsIn(this)[0] ?? null; }
  get head() { const r = this.documentElement; return r === null ? null : childrenOf(r).find((c) => host.kind(c) === ELEMENT && host.name(c) === "head") ?? null; }
  get body() { const r = this.documentElement; return r === null ? null : childrenOf(r).find((c) => host.kind(c) === ELEMENT && (host.name(c) === "body" || host.name(c) === "frameset")) ?? null; }
  set body(v) { const b = this.body; if (b === v) return; if (!isNode(v) || !/^(body|frameset)$/.test(host.name(v))) throw fault("HierarchyRequestError", "The new body element is of type '" + v?.tagName + "'. It must be either a 'BODY' or 'FRAMESET' element."); if (b) this.documentElement.replaceChild(v, b); else this.documentElement.appendChild(v); }
  get doctype() { return childrenOf(this).find((c) => host.kind(c) === DOCTYPE) ?? null; }
  get title() { const t = host.query(this, "title", false); return t === null ? "" : host.text(t).replace(/[\t\n\f\r ]+/g, " ").trim(); }
  set title(v) { let t = host.query(this, "title", false); if (t === null) { if (!this.head) return; t = this.createElement("title"); this.head.appendChild(t); } t.textContent = v; }
  createElement(name, options = undefined) {
    if (this === document && options === undefined && TAGS.has(name)) return host.createNode(ELEMENT, TAGS.get(name), 0);
    enough(arguments, 1, "createElement' on 'Document'"); name = String(name); if (!isTagName(name)) throw fault("InvalidCharacterError", `Failed to execute 'createElement' on 'Document': The tag name provided ('${name}') is not a valid name.`); const { isHtml, type } = infoOf(this), e = make(this, isHtml ? lower(name) : name, 0, options); if (!isHtml && type !== "application/xhtml+xml") { host.hasOtherSpaces = true; NAMESPACE.set(e, null); setPrototypeOf(e, Element.prototype); } else if (isHtml && this === document && !name.includes("-") && TAGS.size < 300) TAGS.set(name, lower(name)); return e;
  }
  createElementNS(ns, name, options = undefined) { enough(arguments, 2, "createElementNS' on 'Document'"); name = String(name); const [space, prefix] = extract(ns, name, isTagName), e = make(this, name, space === SVG ? 1 : space === MATH ? 2 : 0, options); if (prefix !== null) { host.prefixes = true; PREFIXED.set(e, true); } if (space !== HTML && space !== SVG && space !== MATH) { host.hasOtherSpaces = true; NAMESPACE.set(e, space); setPrototypeOf(e, Element.prototype); } return e; }
  createTextNode(data) { const n = host.createNode(TEXT, String(data)); if (this !== document) disown(n, this); return n; }
  createComment(data) { const n = host.createNode(COMMENT, String(data)); if (this !== document) disown(n, this); return n; }
  createCDATASection(data) { enough(arguments, 1, "createCDATASection' on 'Document'"); data = String(data); if (infoOf(this).isHtml) throw fault("NotSupportedError", "This operation is not supported for HTML documents."); if (data.includes("]]>")) throw fault("InvalidCharacterError", "String cannot contain ']]>' since that is the end delimiter of a CData section."); return cdata(this, data); }
  createProcessingInstruction(target, data) { enough(arguments, 2, "createProcessingInstruction' on 'Document'"); target = String(target); data = String(data); if (!/^[:A-Z_a-z\u00c0-\u{effff}][-.:\w\u00b7\u00c0-\u{effff}]*$/u.test(target) || /[\u00d7\u00f7]/.test(target)) throw fault("InvalidCharacterError", `The target provided ('${target}') is not a valid name.`); if (data.includes("?>")) throw fault("InvalidCharacterError", "The data provided contains '?>'."); return instruction(this, target, data); }
  createDocumentFragment() { const n = host.createNode(FRAGMENT, ""); if (this !== document) disown(n, this); return n; }
  createAttribute(name) { name = String(name); checkName(name); return newAttr(infoOf(this).isHtml ? name.toLowerCase() : name, null, "", null, this); } createAttributeNS(ns, name) { enough(arguments, 2, "createAttributeNS' on 'Document'"); name = String(name); return newAttr(name, null, "", extract(ns, name, isAttrName)[0], this); }
  createEvent(type) { const name = EVENTS[String(type).toLowerCase()]; if (name === undefined) throw fault("NotSupportedError", `The provided event type ('${type}') is invalid.`); const e = new window[name](""); e[STATE].isBlank = true; return e; }
  importNode(n, deep = false) { const k = kindOf(needNode(n, "importNode")); if (k === DOCUMENT || k === FRAGMENT && HOST.has(n)) throw fault("NotSupportedError", "The node provided is a document or a shadow root, which may not be imported."); if (isObject(deep)) deep = !deep.selfOnly; const c = n.cloneNode(deep); if (k === 2) ATTR.get(c).doc = this; else own(c, this); return c; }
  adoptNode(n) { const k = kindOf(needNode(n, "adoptNode")); if (k === DOCUMENT) throw fault("NotSupportedError", "The node provided is of type '#document', which may not be adopted."); if (k === FRAGMENT && HOST.has(n)) throw fault("HierarchyRequestError", "The node provided is a shadow root, which may not be adopted."); if (k === 2) { n.ownerElement?.removeAttributeNode(n); ATTR.get(n).doc = this; return n; } remove(n); own(n, this); return n; }
  getElementById(id) { return host.byId(this, String(id)); }
  getElementsByTagName(name) { return byTag(this, name); } getElementsByTagNameNS(ns, name) { return byTagIn(this, ns, name); } getElementsByClassName(names) { return byClass(this, names); }
  getElementsByName(name) { name = String(name); return live(() => host.query(this, "[name]", true).filter((e) => host.attr(e, "name") === name), NodeList); }
  get forms() { return formsOf(this); } get images() { return imagesOf(this); } get links() { return linksOf(this); } get scripts() { return scriptsOf(this); } get embeds() { return embedsOf(this); } get plugins() { return embedsOf(this); } get anchors() { return anchorsOf(this); }
  get readyState() { return infoOf(this).ready; } get URL() { return infoOf(this).url; } get documentURI() { return infoOf(this).url; } get contentType() { return infoOf(this).type; }
  get baseURI() { const b = host.hasBase() ? host.query(this, "base[href]", false) : null, own = /^about:(blank|srcdoc)$/.test(infoOf(this).url) ? document === this ? infoOf(this).base ?? infoOf(this).url : infoOf(document).base ?? infoOf(document).url : infoOf(this).url; if (b === null) return own; const u = host.parseUrl(host.attr(b, "href"), host.parseUrl(own)); return u === null ? own : host.writeUrl(u); }
  get characterSet() { return infoOf(this).charset ?? "UTF-8"; } get charset() { return infoOf(this).charset ?? "UTF-8"; } get inputEncoding() { return infoOf(this).charset ?? "UTF-8"; } get compatMode() { if (!infoOf(this).isHtml) return "CSS1Compat"; const t = this.doctype, mode = infoOf(this).mode; return mode ?? ( t !== null && !/^(-\/\/(ietf|w3c)\/\/dtd html (2|3|4\.0 transitional)|html$)/i.test(t.publicId) ? "CSS1Compat" : "BackCompat"); }
  get defaultView() { return infoOf(this).window ?? null; } get location() { return infoOf(this).window?.location ?? null; } set location(v) { if (this.location) this.location.href = v; }
  get domain() { return this.location?.hostname ?? ""; } set domain(v) {} get referrer() { return infoOf(this).referrer ?? ""; } get lastModified() { const d = new Date(), p = (n) => String(n).padStart(2, "0"); return `${p(d.getMonth() + 1)}/${p(d.getDate())}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; }
  get cookie() { noCookies("read", "from"); return host.mayRun(this) ? host.getCookies() : ""; } set cookie(v) { noCookies("set", "on"); if (host.mayRun(this)) host.setCookie(String(v)); }
  get hidden() { return false; } get visibilityState() { return "visible"; } get activeElement() { return host.focused(this); } hasFocus() { return true; } get currentScript() { const s = host.currentScript ?? null; return s !== null && ownerOf(s) === this ? s : null; } get scrollingElement() { return this.compatMode === "BackCompat" ? this.body : this.documentElement; } get fullscreenElement() { return null; } get fullscreenEnabled() { return false; } get pointerLockElement() { return null; } exitFullscreen() { return Promise.resolve(); }
  get implementation() { return infoOf(this).implementation ??= (() => { const i = host.create(DOMImplementation.prototype); disown(i, this); return i; })(); }
  get styleSheets() { return host.styleSheets(this); } get adoptedStyleSheets() { return ADOPTED.get(this) ?? ADOPTED.set(this, []); } set adoptedStyleSheets(v) { ADOPTED.set(this, [...v]); }
  get dir() { return this.documentElement ? host.attr(this.documentElement, "dir") ?? "" : ""; } set dir(v) { if (this.documentElement) setAttr(this.documentElement, "dir", String(v)); } get designMode() { return "off"; } set designMode(v) {}
  write(...parts) { host.write(this, parts.map(String).join("")); } writeln(...parts) { host.write(this, parts.map(String).join("") + "\n"); }
  open() { host.openDocument(this); return this; } close() { host.closeDocument(this); }
  elementFromPoint(x, y) { return seenFrom(this, x, y)[0] ?? null; } elementsFromPoint(x, y) { return seenFrom(this, x, y); }
  createRange() { return host.rangeIn(this); } getSelection() { return host.selectionOf(this); } createTreeWalker(root, what, filter) { return host.walker(root, what, filter); } createNodeIterator(root, what, filter) { return host.nodeIterator(root, what, filter); }
  execCommand(c, _ = false, value = "") { return host.execCommand(this, c, value); } queryCommandSupported(c) { return host.isCommand(c); } queryCommandEnabled(c) { return host.canCommand(this, c); } queryCommandState(c) { return host.commandState(this, c); } queryCommandValue(c) { return host.commandValue(this, c); }
  get fonts() { return infoOf(this).fonts ??= host.fontSet(); } get timeline() { return { currentTime: host.now() }; } getAnimations() { return []; } startViewTransition(f) { const done = Promise.resolve().then(() => f?.()); return { finished: done, ready: done, updateCallbackDone: done, skipTransition() {} }; }
  hasStorageAccess() { return Promise.resolve(true); } requestStorageAccess() { return Promise.resolve(); }
  static parseHTMLUnsafe(html) { return newDocument(String(html), "text/html", true, true); }
}
mix(Document, Parent); platform(Document);
class HTMLDocument extends Document { constructor() { illegal(); } } platform(HTMLDocument);
class XMLDocument extends Document { constructor() { illegal(); } } platform(XMLDocument);
const newDocument = host.newDocument = (html, type = "text/html", isDead = false, roots = false) => { const d = setPrototypeOf(host.parsePage(html, isDead, roots), type === "text/html" ? HTMLDocument.prototype : XMLDocument.prototype); INFO.set(d, { url: infoOf(document).url, ready: "complete", type, isHtml: type === "text/html" || type === "application/xhtml+xml", roots }); if (roots) host.meetRoots(); for (const s of host.query(d, "script", true, true)) STARTED.set(s, true); return d; };
class DOMImplementation {
  constructor() { illegal(); }
  createHTMLDocument(title = undefined) { const d = newDocument(`<!DOCTYPE html><html><head>${title === undefined ? "" : "<title></title>"}</head><body></body></html>`); if (title !== undefined) d.title = title; return d; }
  createDocument(ns, name, doctype = null) { enough(arguments, 2, "createDocument' on 'DOMImplementation'"); if (doctype !== null && doctype !== undefined && !host.isClass(doctype, "DocumentType")) { if (!isNode(doctype) || kindOf(doctype) !== DOCTYPE) throw new TypeError("Failed to execute 'createDocument' on 'DOMImplementation': parameter 3 is not of type 'DocumentType'."); } const d = new Document(); setPrototypeOf(d, XMLDocument.prototype); infoOf(d).type = ns === HTML ? "application/xhtml+xml" : ns === SVG ? "image/svg+xml" : "application/xml"; name = name === null ? "" : String(name); const e = name === "" ? null : d.createElementNS(ns, name); if (doctype) d.appendChild(doctype); if (e !== null) d.appendChild(e); return d; }
  createDocumentType(name, pub, sys) { enough(arguments, 3, "createDocumentType' on 'DOMImplementation'"); name = String(name); pub = String(pub); sys = String(sys); if (/[\0\t\n\f\r >]/.test(name)) throw fault("InvalidCharacterError", `The qualified name provided ('${name}') contains an invalid character.`); const t = host.createNode(DOCTYPE, name), doc = OWNER.get(this); if (doc !== undefined && doc !== document) disown(t, doc); setPrototypeOf(t, DocumentType.prototype); if (pub) host.setAttr(t, "public", String(pub)); if (sys) host.setAttr(t, "system", String(sys)); return t; }
  hasFeature() { return true; }
}
platform(DOMImplementation);
/** XML, read strictly: names keep their case and every element has to be closed. */
for (const [name, C] of [["element", Element], ["text", Text], ["comment", Comment], ["document", HTMLDocument], ["fragment", DocumentFragment]]) host.setProto(name, C.prototype);
const document = host.document();
// The prelude runs once for all pages, so the address comes later.
host.setHook("address", (url) => { INFO.get(document).url = url; });
INFO.set(document, { url: "about:blank", ready: "loading", type: "text/html", isHtml: true, window, referrer: "" });
host.upgrade = upgrade;
/** Nodes that are not elements, but are of a class of their own. */
host.adoptOther = (node) => { const k = host.kind(node); setPrototypeOf(node, (k === DOCTYPE ? DocumentType : k === CDATA ? CDATASection : ProcessingInstruction).prototype); };
host.eventParent = (node, event) => {
  if (!isNode(node)) return null;
  const p = host.parent(node);
  if (p !== null) return p;
  const h = HOST.get(node);
  if (h !== undefined) return event.composed || event[STATE].path[0].node !== node && !event[STATE].path.some((x) => x.node === h) && event.composed ? [h] : null;
  return event.type === "load" ? null : node === document ? window : INFO.get(node)?.world ?? null;
};
host.describeNode = (n) => { const k = host.kind(n); return k === ELEMENT ? host.outer(n).slice(0, 300) : k === TEXT ? JSON.stringify(host.data(n)) : k === DOCUMENT ? "#document" : n.nodeName; };
/** The windows of frames, see 72_frames.js. */
const WORLD = host.WORLD = field(); host.isWorld = (it) => WORLD.has(it);
host.windowOf = (node) => WORLD.has(node) ? node : isNode(node) ? infoOf(ownerOf(node)).world : undefined;
host.expose({ document });
defineProperty(window, "document", { value: document, writable: false, enumerable: true, configurable: true });
Object.assign(host, { own, attrSpace: spaceOf, NAMESPACE, NS, insertNode: insert, childrenOf, elementsIn, HTML, SVG, isNode, setAttr2: setAttr, ownerOf, rootOf: rootOf2, HTMLCollection, NodeList, Element, Document, live, cachedLive, SHADOW, HOST, infoOf, replaceAll });
})
