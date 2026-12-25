// The DOM: nodes, elements, documents, collections, attributes and what happens when they change.
//
// The tree itself lives in Blood (`src/dom`). A script sees one object per node, made on first
// use; `host.first(node)`, `host.attr(node, name)` and so on read the tree.
(function (host, window) {
"use strict";
const { JSON } = host; // not the page's
const { def, platform, fault, isObject, call, needFunction: need, STATE, weakKey, iteratorClass } = host;
const { defineProperty, setPrototypeOf, getPrototypeOf } = Object;
const EventTarget = window.EventTarget;
const ELEMENT = 1, TEXT = 3, COMMENT = 8, DOCUMENT = 9, DOCTYPE = 10, FRAGMENT = 11;
const HTML = "http://www.w3.org/1999/xhtml", SVG = "http://www.w3.org/2000/svg", MATH = "http://www.w3.org/1998/Math/MathML";
const isNode = (v) => host.isClass(v, "Node");
const illegal = () => { throw new TypeError("Illegal constructor"); };
/** A hidden field of a node that the tree in Blood does not know. */
const field = host.field = () => { const key = weakKey(); return { get: (o) => host.weakGet(o, key), set: (o, v) => { host.weakSet(o, key, v); return v; }, has: (o) => host.weakHas(o, key), drop: (o) => { host.weakDelete(o, key); } }; };
host.forget = (o, fields) => { for (const f of fields) f.drop(o); };
const OWNER = field(), SHADOW = field(), HOST = field(), STARTED = host.started = field(), CUSTOM = field(), LIVE = field();
const rootOf = host.rootOf;
/** The root, going on through shadow roots. */
const deepRootOf = (n) => { for (;;) { n = rootOf(n); const h = HOST.get(n); if (h === undefined) return n; n = h; } };
const isConnected = host.isConnected = (n) => host.kind(deepRootOf(n)) === DOCUMENT;
/** Whether `node` is `top` or somewhere below it. */
const holds = host.holds = (top, node) => host.isInside(node, top);
const needNode = (v, method) => { if (!isNode(v)) throw new TypeError(`Failed to execute '${method}' on 'Node': parameter 1 is not of type 'Node'.`); return v; };

// Watching for changes

const watchers = new Set();
let isWaiting = false;
const deliver = () => { isWaiting = false; for (const w of [...watchers]) w.flush(); };
/** Tells the observers whose target contains `node`. `make` builds the record, only if needed. */
const record = host.record = (type, node, make) => {
  if (watchers.size === 0) return;
  for (const w of watchers) {
    let wanted = false, wantsOld = false;
    for (const { target, options: o } of w.targets) {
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
    if (!isWaiting) { isWaiting = true; host.defer(deliver); }
  }
};
class MutationRecord { constructor() { illegal(); } }
platform(MutationRecord);
class MutationObserver {
  #w;
  constructor(f) { need(f); this.#w = { targets: [], queue: [], flush: () => { const q = this.#w.queue; if (q.length === 0) return; this.#w.queue = []; try { call(f, this, q, this); } catch (e) { host.report(e); } } }; }
  observe(target, options = {}) {
    needNode(target, "observe");
    const o = { ...options };
    if (o.attributes === undefined && (o.attributeOldValue !== undefined || o.attributeFilter !== undefined)) o.attributes = true;
    if (o.characterData === undefined && o.characterDataOldValue !== undefined) o.characterData = true;
    if (!o.childList && !o.attributes && !o.characterData) throw new TypeError("Failed to execute 'observe' on 'MutationObserver': The options object must set at least one of 'attributes', 'characterData', or 'childList' to true.");
    this.#w.targets = this.#w.targets.filter((t) => t.target !== target); this.#w.targets.push({ target, options: o }); watchers.add(this.#w);
  }
  disconnect() { this.#w.targets = []; this.#w.queue = []; watchers.delete(this.#w); }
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
const cachedLive = (key, find, C) => (node) => key.get(node) ?? key.set(node, live(() => find(node), C));
const childList = (key, find, C, elements) => (node) => key.get(node) ?? key.set(node, live(() => find(node), C, [node, elements]));

// Changing the tree

const childrenOf = host.children;
const canHold = (p) => { const k = host.kind(p); return k === ELEMENT || k === DOCUMENT || k === FRAGMENT; };
const customs = new Map(); // name -> definition
/** What an element does by itself once it is in the document: scripts run, styles "load". */
const inserted = (node) => { for (const e of host.special(node)) { if (host.name(e).includes("-")) { upgrade(e); react(e, "connectedCallback"); } else host.onInsert?.(e); } };
const removed = (node) => { if (customs.size > 0) for (const e of host.special(node)) react(e, "disconnectedCallback"); host.onRemove?.(node); };
const react = (e, name, ...args) => { const d = CUSTOM.get(e); if (d === undefined || d[name] === undefined) return; try { call(d[name], e, ...args); } catch (x) { host.report(x); } };
const check = (parent, child, before, method) => {
  const say = (name, why) => { throw fault(name, `Failed to execute '${method}' on 'Node': ${why}`); };
  if (!canHold(parent)) say("HierarchyRequestError", "This node type does not support this method.");
  const k = host.kind(child);
  if (child === parent || (k === ELEMENT || k === FRAGMENT) && host.first(child) !== null && holds(child, parent)) say("HierarchyRequestError", "The new child element contains the parent.");
  if (k === DOCUMENT) say("HierarchyRequestError", "Nodes of type '#document' may not be inserted inside nodes of type '" + parent.nodeName + "'.");
  if (before !== null && host.parent(before) !== parent) say("NotFoundError", "The node before which the new node is to be inserted is not a child of this node.");
  if (host.kind(parent) === DOCUMENT) {
    if (k === TEXT) say("HierarchyRequestError", "Nodes of type '#text' may not be inserted inside nodes of type '#document'.");
    const news = k === FRAGMENT ? childrenOf(child).filter((n) => host.kind(n) === ELEMENT).length : k === ELEMENT ? 1 : 0;
    if (news > 0 && news + childrenOf(parent).filter((n) => host.kind(n) === ELEMENT && n !== child).length > 1) say("HierarchyRequestError", "Only one element on document allowed.");
  } else if (k === DOCTYPE) say("HierarchyRequestError", "Nodes of type 'html' may not be inserted here.");
};
const remove = host.remove = (child) => {
  const parent = host.parent(child);
  if (parent === null) return;
  const wasConnected = (customs.size > 0 || host.onRemove) && isConnected(child), previousSibling = watchers.size ? host.prev(child) : null, nextSibling = watchers.size ? host.next(child) : null;
  if (watchers.size) record("childList", parent, () => ({ removedNodes: list([child]), previousSibling, nextSibling }));
  host.detach(child);
  if (wasConnected) removed(child);
};
const insert = host.put = (parent, child, before, method = "insertBefore") => {
  check(parent, child, before, method);
  if (before === child) before = host.next(child);
  const nodes = host.kind(child) === FRAGMENT ? childrenOf(child) : [child];
  if (host.kind(child) === FRAGMENT && nodes.length && watchers.size) record("childList", child, () => ({ removedNodes: list(nodes) }));
  for (const n of nodes) if (host.kind(child) !== FRAGMENT) remove(n);
  const doc = ownerOf(parent), previousSibling = watchers.size ? (before === null ? host.last(parent) : host.prev(before)) : null;
  for (const n of nodes) { if (OWNER.has(n) || doc !== document) own(n, doc); host.insert(parent, n, before); }
  if (nodes.length && watchers.size) record("childList", parent, () => ({ addedNodes: list(nodes), previousSibling, nextSibling: before }));
  if (nodes.length && isConnected(parent)) for (const n of nodes) if (host.kind(n) === ELEMENT) inserted(n);
  host.onChildren?.(parent);
  return child;
};
const own = (n, doc) => { OWNER.set(n, doc); if (host.first(n)) for (const c of childrenOf(n)) own(c, doc); };
const ownerOf = (n) => { if (host.kind(n) === DOCUMENT) return n; const o = OWNER.get(n); if (o !== undefined) return o; const r = deepRootOf(n); return host.kind(r) === DOCUMENT ? r : OWNER.get(r) ?? document; };
/** Strings become text nodes, several nodes a fragment: `append("a", b)`. */
const gather = (items, doc) => { const nodes = items.map((v) => isNode(v) ? v : doc.createTextNode(String(v))); if (nodes.length === 1) return nodes[0]; const f = doc.createDocumentFragment(); for (const n of nodes) insert(f, n, null); return f; };
/** All children go and `node` comes: one record, not one for each child. */
const replaceAll = (parent, node) => {
  if (node !== null) check(parent, node, null, "replaceChildren");
  const added = node === null ? [] : host.kind(node) === FRAGMENT ? childrenOf(node) : [node];
  for (const n of added) if (host.parent(n) !== parent) remove(n);
  const old = childrenOf(parent), connected = isConnected(parent);
  for (const c of old) { host.detach(c); if (connected) removed(c); }
  const doc = ownerOf(parent);
  for (const n of added) { if (OWNER.has(n) || doc !== document) own(n, doc); host.insert(parent, n, null); }
  if (old.length || added.length) record("childList", parent, () => ({ addedNodes: list(added), removedNodes: list(old) }));
  if (connected) for (const n of added) if (host.kind(n) === ELEMENT) inserted(n);
  host.onChildren?.(parent);
};
/** `context` says what the text is parsed inside of, which for the content of a template is the template. */
const setInner = (node, html, context = node) => {
  const old = watchers.size || customs.size || host.onRemove ? childrenOf(node) : [], connected = isConnected(node);
  if (old.length) { for (const c of old) { host.detach(c); if (connected) removed(c); } }
  host.setInner(context, html);
  // Scripts that came in as text never run, by the standard.
  if (/<script/i.test(html)) for (const s of host.byTag(node, "script")) STARTED.set(s, true);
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
  get nodeName() { const k = host.kind(this); return k === ELEMENT ? this.tagName : k === TEXT ? "#text" : k === COMMENT ? "#comment" : k === DOCUMENT ? "#document" : k === DOCTYPE ? host.name(this) : "#document-fragment"; }
  get nodeValue() { const k = host.kind(this); return k === TEXT || k === COMMENT ? host.data(this) : null; }
  set nodeValue(v) { const k = host.kind(this); if (k === TEXT || k === COMMENT) setData(this, v === null ? "" : String(v)); }
  get textContent() { const k = host.kind(this); return k === TEXT || k === COMMENT ? host.data(this) : k === DOCUMENT || k === DOCTYPE ? null : host.text(this); }
  set textContent(v) { const k = host.kind(this); v = v === null || v === undefined ? "" : String(v); if (k === TEXT || k === COMMENT) setData(this, v); else if (k === ELEMENT || k === FRAGMENT) replaceAll(this, v === "" ? null : ownerOf(this).createTextNode(v)); }
  get parentNode() { return host.parent(this); }
  get parentElement() { const p = host.parent(this); return p !== null && host.kind(p) === ELEMENT ? p : null; }
  get childNodes() { return childNodesOf(this); }
  get firstChild() { return host.first(this); } get lastChild() { return host.last(this); }
  get nextSibling() { return host.next(this); } get previousSibling() { return host.prev(this); }
  get ownerDocument() { return host.kind(this) === DOCUMENT ? null : ownerOf(this); }
  get isConnected() { return isConnected(this); }
  get baseURI() { return ownerOf(this).baseURI; }
  hasChildNodes() { return host.first(this) !== null; }
  appendChild(child) { return insert(this, needNode(child, "appendChild"), null, "appendChild"); }
  insertBefore(child, before) { needNode(child, "insertBefore"); if (arguments.length < 2) throw new TypeError("Failed to execute 'insertBefore' on 'Node': 2 arguments required, but only 1 present."); return insert(this, child, before ?? null); }
  removeChild(child) { needNode(child, "removeChild"); if (host.parent(child) !== this) throw fault("NotFoundError", "Failed to execute 'removeChild' on 'Node': The node to be removed is not a child of this node."); remove(child); return child; }
  replaceChild(child, old) { needNode(child, "replaceChild"); if (!isNode(old) || host.parent(old) !== this) throw fault("NotFoundError", "Failed to execute 'replaceChild' on 'Node': The node to be replaced is not a child of this node."); if (child === old) return old; if (child === this || holds(child, this)) throw fault("HierarchyRequestError", "Failed to execute 'replaceChild' on 'Node': The new child element contains the parent."); let next = host.next(old); if (next === child) next = host.next(child); remove(old); insert(this, child, next, "replaceChild"); return old; }
  cloneNode(deep = false) { const copy = host.copyNode(this, !!deep); const doc = ownerOf(this); if (doc !== document || OWNER.has(this)) own(copy, doc); if (host.kind(this) === ELEMENT) { host.onClone?.(this, copy); if (customs.size) for (const e of host.special(copy)) if (host.name(e).includes("-")) upgrade(e); } else if (host.kind(this) === DOCUMENT) host.onCloneDocument?.(this, copy); return copy; }
  contains(other) { return other !== null && other !== undefined && holds(this, other); }
  compareDocumentPosition(other) { if (ATTR.has(this) || ATTR.has(other)) return compareAttributes(this, other); needNode(other, "compareDocumentPosition"); if (this === other) return 0; const r = host.compare(this, other); if (r === undefined) return 37; if (holds(this, other)) return 20; if (holds(other, this)) return 10; return r < 0 ? 4 : 2; }
  getRootNode(options = undefined) { return options?.composed ? deepRootOf(this) : rootOf(this); }
  isSameNode(other) { return this === other; }
  isEqualNode(other) {
    if (other === null || host.kind(this) !== host.kind(other)) return false;
    const k = host.kind(this);
    if (k === ELEMENT || k === DOCTYPE) { if (host.name(this) !== host.name(other) || host.space(this) !== host.space(other)) return false; const a = host.attrNames(this); if (a.length !== host.attrNames(other).length || a.some((n) => host.attr(this, n) !== host.attr(other, n))) return false; }
    if ((k === TEXT || k === COMMENT) && host.data(this) !== host.data(other)) return false;
    const a = childrenOf(this), b = childrenOf(other);
    return a.length === b.length && a.every((c, i) => c.isEqualNode(b[i]));
  }
  normalize() { for (const c of childrenOf(this)) { if (host.kind(c) === TEXT) { if (host.data(c) === "") { remove(c); continue; } let n; while ((n = host.next(c)) !== null && host.kind(n) === TEXT) { setData(c, host.data(c) + host.data(n)); remove(n); } } else c.normalize(); } }
  lookupNamespaceURI(prefix) { const e = host.kind(this) === DOCUMENT ? this.documentElement : host.kind(this) === ELEMENT ? this : this.parentElement; return e && (prefix === null || prefix === "" || prefix === undefined) ? e.namespaceURI : null; }
  lookupPrefix() { return null; }
  isDefaultNamespace(ns) { return this.lookupNamespaceURI(null) === (ns || null); }
}
platform(Node, NODE);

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
  querySelector(s) { return host.query(this, String(s), false); },
  querySelectorAll(s) { return list(host.query(this, String(s), true)); },
  append(...items) { if (items.length) insert(this, gather(items, ownerOf(this)), null, "append"); },
  prepend(...items) { if (items.length) insert(this, gather(items, ownerOf(this)), host.first(this), "prepend"); },
  replaceChildren(...items) { const n = items.length ? gather(items, ownerOf(this)) : null; replaceAll(this, n); },
  moveBefore(child, before) { insert(this, child, before ?? null, "moveBefore"); },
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
const byClass = (root, names) => { const wanted = String(names).split(/[\t\n\f\r ]+/).filter(Boolean); if (wanted.length === 0) return live(() => []); const selector = wanted.map((n) => "." + escapeCss(n)).join(""); return live(() => host.query(root, selector, true)); };
const escapeCss = host.escapeCss = (text) => { text = String(text); let out = ""; for (let i = 0; i < text.length; i++) { const c = text[i], n = text.charCodeAt(i); if (n === 0) out += "\ufffd"; else if (n < 32 || n === 127 || (n >= 48 && n <= 57 && (i === 0 || (i === 1 && text[0] === "-")))) out += `\\${n.toString(16)} `; else if (i === 0 && c === "-" && text.length === 1) out += "\\-"; else if (n >= 128 || /[\w-]/.test(c)) out += c; else out += "\\" + c; } return out; };

// Text

const setData = host.setText = (node, v) => { const oldValue = host.data(node); host.setData(node, v); if (watchers.size) record("characterData", node, () => ({ oldValue })); const p = host.parent(node); if (p) host.onChildren?.(p); };
const checkRange = function (at, count) { const d = host.data(this); at = at >>> 0; if (at > d.length) throw fault("IndexSizeError", `The offset ${at} is greater than the node's length (${d.length}).`); return [d, at, Math.min(at + (count >>> 0), d.length)]; };
class CharacterData extends Node {
  get data() { return host.data(this); } set data(v) { setData(this, v === null ? "" : String(v)); }
  get length() { return host.data(this).length; }
  substringData(at, count) { const [d, a, b] = call(checkRange, this, at, count); return d.slice(a, b); }
  appendData(v) { setData(this, host.data(this) + v); }
  insertData(at, v) { const [d, a] = call(checkRange, this, at, 0); setData(this, d.slice(0, a) + v + d.slice(a)); }
  deleteData(at, count) { const [d, a, b] = call(checkRange, this, at, count); setData(this, d.slice(0, a) + d.slice(b)); }
  replaceData(at, count, v) { const [d, a, b] = call(checkRange, this, at, count); setData(this, d.slice(0, a) + v + d.slice(b)); }
}
mix(CharacterData, Child); mix(CharacterData, Sibling); platform(CharacterData);
class Text extends CharacterData {
  constructor(data = "") { return setPrototypeOf(host.createNode(TEXT, String(data)), new.target.prototype); }
  get wholeText() { let a = this; while (host.prev(a) && host.kind(host.prev(a)) === TEXT) a = host.prev(a); let out = ""; for (; a && host.kind(a) === TEXT; a = host.next(a)) out += host.data(a); return out; }
  splitText(at) { const d = host.data(this); if (at > d.length) throw fault("IndexSizeError", "The offset is larger than the Text node's length."); const rest = ownerOf(this).createTextNode(d.slice(at)); const p = host.parent(this); if (p) insert(p, rest, host.next(this)); setData(this, d.slice(0, at)); return rest; }
  get assignedSlot() { return null; }
}
platform(Text);
class CDATASection extends Text {} platform(CDATASection);
class Comment extends CharacterData { constructor(data = "") { return setPrototypeOf(host.createNode(COMMENT, String(data)), new.target.prototype); } }
platform(Comment);
class ProcessingInstruction extends CharacterData {} platform(ProcessingInstruction);
class DocumentType extends Node { get name() { return host.name(this); } get publicId() { return host.attr(this, "public") ?? ""; } get systemId() { return host.attr(this, "system") ?? ""; } }
mix(DocumentType, Child); platform(DocumentType);
class DocumentFragment extends Node { constructor() { return setPrototypeOf(host.createNode(FRAGMENT, ""), new.target.prototype); } getElementById(id) { return host.byId(this, String(id)); } }
mix(DocumentFragment, Parent); platform(DocumentFragment);
class ShadowRoot extends DocumentFragment {
  constructor() { illegal(); }
  get host() { return HOST.get(this); } get mode() { return SHADOW.get(this).mode; } get delegatesFocus() { return !!SHADOW.get(this).delegatesFocus; } get slotAssignment() { return SHADOW.get(this).slotAssignment ?? "named"; }
  get innerHTML() { return host.inner(this); } set innerHTML(v) { setInner(this, v === null ? "" : String(v)); } setHTMLUnsafe(v) { setInner(this, String(v)); } getHTML() { return host.inner(this); }
  get activeElement() { return null; } get styleSheets() { return []; } get adoptedStyleSheets() { return ADOPTED.get(this) ?? ADOPTED.set(this, []); } set adoptedStyleSheets(v) { ADOPTED.set(this, [...v]); }
  elementFromPoint(x, y) { return document.elementFromPoint(x, y); } elementsFromPoint(x, y) { return document.elementsFromPoint(x, y); }
}
const ADOPTED = host.adopted = field();
platform(ShadowRoot);

// Attributes

class Attr extends Node {
  constructor() { illegal(); }
  get nodeType() { return 2; } get nodeName() { return this.name; } get name() { return ATTR.get(this).name; } get localName() { const n = this.name; return n.slice(n.indexOf(":") + 1); } get prefix() { const n = this.name, i = n.indexOf(":"); return i < 0 ? null : n.slice(0, i); }
  get namespaceURI() { const a = ATTR.get(this); return (a.element ? NS.get(a.element)?.get(a.name) : a.ns) ?? (a.element && host.space(a.element) === 0 ? null : this.prefix === "xlink" ? "http://www.w3.org/1999/xlink" : this.prefix === "xml" ? "http://www.w3.org/XML/1998/namespace" : null); } get specified() { return true; }
  get ownerElement() { return ATTR.get(this).element; } get ownerDocument() { const a = ATTR.get(this); return a.element ? ownerOf(a.element) : a.doc; } getRootNode() { return this; } get parentNode() { return null; } get parentElement() { return null; } get childNodes() { return list([]); } get firstChild() { return null; } get isConnected() { return false; }
  get value() { const a = ATTR.get(this); return a.element ? host.attr(a.element, a.name) ?? "" : a.value; }
  set value(v) { const a = ATTR.get(this); if (a.element) setAttr(a.element, a.name, String(v)); else a.value = String(v); }
  cloneNode() { return newAttr(this.name, null, this.value, this.namespaceURI, this.ownerDocument); }
  isEqualNode(o) { return ATTR.has(o) && o.localName === this.localName && o.namespaceURI === this.namespaceURI && o.value === this.value; }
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
class NamedNodeMap { constructor() { illegal(); } get length() { return host.attrNames(LIVE.get(this)).length; } item(i) { const e = LIVE.get(this), n = host.attrNames(e)[i]; return n === undefined ? null : attrOf(e, n); } getNamedItem(n) { return attrOf(LIVE.get(this), String(n)); } getNamedItemNS(_, n) { return attrOf(LIVE.get(this), String(n)); } setNamedItem(a) { return LIVE.get(this).setAttributeNode(a); } setNamedItemNS(a) { return LIVE.get(this).setAttributeNode(a); } removeNamedItem(n) { const e = LIVE.get(this), a = attrOf(e, String(n)); if (a === null) throw fault("NotFoundError", `No item with name '${n}' was found.`); e.removeAttributeNode(a); return a; } }
platform(NamedNodeMap);
defineProperty(NamedNodeMap.prototype, Symbol.iterator, { value: Array.prototype.values, writable: true, configurable: true });
const attrMap = { get(t, k) { if (typeof k === "string") { if (String(+k >>> 0) === k) return t.item(+k) ?? undefined; if (!(k in t)) return attrOf(LIVE.get(t), k) ?? undefined; } return Reflect.get(t, k, t); }, has(t, k) { return k in t || (typeof k === "string" && (String(+k >>> 0) === k ? +k < t.length : host.hasAttr(LIVE.get(t), k))); }, ownKeys(t) { const names = host.attrNames(LIVE.get(t)); return [...names.map((_, i) => String(i)), ...names]; }, getOwnPropertyDescriptor(t, k) { const v = typeof k === "string" ? attrMap.get(t, k) : undefined; return v === undefined ? undefined : { value: v, configurable: true, enumerable: String(+k >>> 0) === k, writable: false }; } };
const checkName = (n) => { if (n === "" || /[\0\t\n\f\r />=]/.test(n)) throw fault("InvalidCharacterError", `'${n}' is not a valid attribute name.`); };
/** `on...`, `style`, `class` and custom elements want to know. */
const setAttr = host.changeAttr = (e, name, value) => {
  const oldValue = watchers.size || CUSTOM.has(e) || host.attrHooks.has(name) ? host.attr(e, name) : null;
  host.setAttr(e, name, value);
  if (watchers.size) record("attributes", e, () => ({ attributeName: name, oldValue }));
  const d = CUSTOM.get(e);
  if (d !== undefined && d.observed.includes(name)) react(e, "attributeChangedCallback", name, oldValue, value, null);
  host.attrHooks.get(name)?.(e, value, oldValue);
};
const removeAttr = (e, name) => {
  const oldValue = host.attr(e, name);
  if (oldValue === null) return;
  const node = ATTRS.get(e)?.get(name);
  if (node) { ATTR.set(node, { name, element: null, value: oldValue, ns: NS.get(e)?.get(name) ?? null, doc: ownerOf(e) }); ATTRS.get(e).delete(name); }
  NS.get(e)?.delete(name);
  host.removeAttr(e, name);
  if (watchers.size) record("attributes", e, () => ({ attributeName: name, oldValue }));
  const d = CUSTOM.get(e);
  if (d !== undefined && d.observed.includes(name)) react(e, "attributeChangedCallback", name, oldValue, null, null);
  host.attrHooks.get(name)?.(e, null, oldValue);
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
  toggle(name, force = undefined) { name = token(name); const has = tokens(this).includes(name); if (has) { if (force === undefined || !force) { this.remove(name); return false; } return true; } if (force === undefined || force) { this.add(name); return true; } return false; }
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

const serialize = (e) => host.outer(e);
const putBeside = function (where, make) {
    where = String(where).toLowerCase();
    const p = host.parent(this);
    if (where === "afterbegin") return insert(this, make(this), host.first(this));
    if (where === "beforeend") return insert(this, make(this), null);
    if (where !== "beforebegin" && where !== "afterend") throw fault("SyntaxError", `The value provided ('${where}') is not one of 'beforeBegin', 'afterBegin', 'beforeEnd', or 'afterEnd'.`);
    if (p === null || host.kind(p) === DOCUMENT) { if (p === null) return null; throw fault("NoModificationAllowedError", "The element has no parent."); }
    return insert(p, make(p), where === "beforebegin" ? this : host.next(this));
  };
class Element extends Node {
  get tagName() { const n = host.name(this); return host.space(this) === 0 && host.isHtmlDocument(ownerOf(this)) ? n.toUpperCase() : n; }
  get localName() { const n = host.name(this); return host.prefixes ? n.slice(n.indexOf(":") + 1) : n; } get prefix() { const n = host.name(this), i = host.prefixes ? n.indexOf(":") : -1; return i < 0 ? null : n.slice(0, i); }
  get namespaceURI() { return NAMESPACE.has(this) ? NAMESPACE.get(this) : [HTML, SVG, MATH][host.space(this)]; }
  get id() { return host.attr(this, "id") ?? ""; } set id(v) { setAttr(this, "id", String(v)); }
  get className() { return host.attr(this, "class") ?? ""; } set className(v) { setAttr(this, "class", String(v)); }
  get slot() { return host.attr(this, "slot") ?? ""; } set slot(v) { setAttr(this, "slot", String(v)); }
  get classList() { return tokenList(this, "class"); } set classList(v) { setAttr(this, "class", String(v)); }
  get part() { return tokenList(this, "part"); }
  get attributes() { let m = MAPS.get(this); if (m === undefined) { m = host.create(NamedNodeMap.prototype); LIVE.set(m, this); MAPS.set(this, m = new Proxy(m, attrMap)); LIVE.set(m, this); } return m; }
  getAttribute(name) { return host.attr(this, nameFor(this, name)); }
  getAttributeNS(_, name) { return host.attr(this, String(name)) ?? host.attrNames(this).filter((n) => n.endsWith(":" + name)).map((n) => host.attr(this, n))[0] ?? null; }
  getAttributeNames() { return host.attrNames(this); }
  hasAttribute(name) { return host.hasAttr(this, nameFor(this, name)); } hasAttributeNS(_, name) { return this.getAttributeNS(_, name) !== null; } hasAttributes() { return host.attrNames(this).length > 0; }
  setAttribute(name, value) { if (arguments.length < 2) throw new TypeError("Failed to execute 'setAttribute' on 'Element': 2 arguments required, but only " + arguments.length + " present."); name = nameFor(this, name); checkName(name); setAttr(this, name, String(value)); }
  setAttributeNS(ns, name, value) { name = String(name); checkName(name); if (ns) (NS.get(this) ?? NS.set(this, new Map())).set(name, String(ns)); setAttr(this, name, String(value)); }
  removeAttribute(name) { removeAttr(this, nameFor(this, name)); } removeAttributeNS(_, name) { removeAttr(this, String(name)); }
  toggleAttribute(name, force = undefined) { name = nameFor(this, name); checkName(name); if (host.hasAttr(this, name)) { if (force === undefined || !force) { removeAttr(this, name); return false; } return true; } if (force === undefined || force) { setAttr(this, name, ""); return true; } return false; }
  getAttributeNode(name) { return attrOf(this, nameFor(this, name)); } getAttributeNodeNS(_, name) { return attrOf(this, String(name)); }
  setAttributeNode(a) { const s = ATTR.get(a); if (s.element && s.element !== this) throw fault("InUseAttributeError", "The node provided is an attribute node that is already an attribute of another Element"); const old = attrOf(this, s.name), value = a.value; if (old === a) return a; if (old) removeAttr(this, s.name); ATTR.set(a, { name: s.name, element: this }); (ATTRS.get(this) ?? ATTRS.set(this, new Map())).set(s.name, a); setAttr(this, s.name, value); return old; }
  setAttributeNodeNS(a) { return this.setAttributeNode(a); } removeAttributeNode(a) { if (ATTR.get(a)?.element !== this) throw fault("NotFoundError", "The attribute is not on this element"); removeAttr(this, a.name); return a; }
  get innerHTML() { return host.inner(this); }
  set innerHTML(v) { setInner(host.content(this) ?? this, v === null ? "" : String(v), this); }
  get outerHTML() { return serialize(this); }
  set outerHTML(v) { const p = host.parent(this); if (p === null) return; const f = fragmentOf(String(v), p); insert(p, f, this); remove(this); }
  getHTML() { return host.inner(this); } setHTMLUnsafe(v) { this.innerHTML = v; }
  insertAdjacentHTML(where, html) { call(putBeside, this, where, (p) => fragmentOf(String(html), p)); }
  insertAdjacentElement(where, e) { return call(putBeside, this, where, () => needNode(e, "insertAdjacentElement")); }
  insertAdjacentText(where, text) { call(putBeside, this, where, () => ownerOf(this).createTextNode(String(text))); }
  matches(s) { return host.matches(this, String(s)); } webkitMatchesSelector(s) { return host.matches(this, String(s)); }
  closest(s) { s = String(s); for (let e = this; e !== null && host.kind(e) === ELEMENT; e = host.parent(e)) if (host.matches(e, s)) return e; return null; }
  getElementsByTagName(name) { return byTag(this, name); } getElementsByTagNameNS(ns, name) { return byTag(this, name); } getElementsByClassName(names) { return byClass(this, names); }
  attachShadow(init) {
    if (!isObject(init) || (init.mode !== "open" && init.mode !== "closed")) throw new TypeError("Failed to execute 'attachShadow' on 'Element': Failed to read the 'mode' property from 'ShadowRootInit': The provided value is not a valid enum value of type ShadowRootMode.");
    if (host.space(this) !== 0 || !(host.name(this).includes("-") || /^(article|aside|blockquote|body|div|footer|h[1-6]|header|main|nav|p|section|span)$/.test(host.name(this)))) throw fault("NotSupportedError", "This element does not support attachShadow");
    if (SHADOW.has(this)) throw fault("NotSupportedError", "Shadow root cannot be created on a host which already hosts a shadow tree.");
    const root = setPrototypeOf(host.createNode(FRAGMENT, ""), ShadowRoot.prototype);
    HOST.set(root, this); SHADOW.set(root, { ...init }); SHADOW.set(this, root); host.setShadow(this, root); host.shadows.push(root); own(root, ownerOf(this));
    return root;
  }
  get shadowRoot() { const r = SHADOW.get(this); return r !== undefined && r.mode === "open" ? r : null; }
  get assignedSlot() { return null; }
  // Sizes come from the rough layout in `55_layout.js`.
  getBoundingClientRect() { return host.rectOf(this); } getClientRects() { const r = host.rectOf(this); return r.width || r.height ? [r] : []; } checkVisibility() { return host.isVisible(this); }
  get clientWidth() { return host.flatOf(this).width; } get clientHeight() { return host.flatOf(this).height; } get clientTop() { return 0; } get clientLeft() { return 0; } get scrollWidth() { return host.flatOf(this).width; } get scrollHeight() { return host.flatOf(this).height; }
  get scrollTop() { return SCROLL.get(this)?.[1] ?? 0; } set scrollTop(v) { host.scrollElement(this, undefined, +v || 0); } get scrollLeft() { return SCROLL.get(this)?.[0] ?? 0; } set scrollLeft(v) { host.scrollElement(this, +v || 0, undefined); }
  scroll(...a) { this.scrollTo(...a); } scrollTo(x, y) { if (isObject(x)) { y = x.top; x = x.left; } host.scrollElement(this, x === undefined ? undefined : +x || 0, y === undefined ? undefined : +y || 0); } scrollBy(x, y) { if (isObject(x)) { y = x.top ?? 0; x = x.left ?? 0; } this.scrollTo(this.scrollLeft + x, this.scrollTop + y); }
  scrollIntoView() { host.scrollTo(this); } scrollIntoViewIfNeeded() { host.scrollTo(this); }
  requestFullscreen() { return Promise.resolve(); } requestPointerLock() {} setPointerCapture() {} releasePointerCapture() {} hasPointerCapture() { return false; }
  animate(frames, options) { return host.animation(this, options); } getAnimations() { return []; }
}
const MAPS = field(), NAMESPACE = field(), SCROLL = host.scrolled = field(); host.shadows = [];
mix(Element, Parent); mix(Element, Child); mix(Element, Sibling); platform(Element);
for (const name of ["role", "ariaLabel", "ariaHidden", "ariaExpanded", "ariaChecked", "ariaSelected", "ariaDisabled", "ariaPressed", "ariaCurrent", "ariaHasPopup", "ariaLive", "ariaModal", "ariaValueNow", "ariaValueText", "ariaRoleDescription"]) { const attr = name === "role" ? name : "aria-" + name.slice(4).toLowerCase(); defineProperty(Element.prototype, name, { get() { return host.attr(this, attr); }, set(v) { if (v === null) removeAttr(this, attr); else setAttr(this, attr, String(v)); }, enumerable: true, configurable: true }); }
/** Parses a piece of HTML the way it would be read inside `context`. */
const fragmentOf = host.fragmentOf = (html, context) => { const doc = ownerOf(context), t = host.createNode(ELEMENT, host.kind(context) === ELEMENT ? host.name(context) : "body", host.kind(context) === ELEMENT ? host.space(context) : 0); host.setInner(t, html); if (/<script/i.test(html)) for (const s of host.byTag(t, "script")) STARTED.set(s, true); const f = doc.createDocumentFragment(); for (const c of childrenOf(host.content(t) ?? t)) host.insert(f, c, null); return f; };

// Custom elements

const building = []; // the elements whose constructors run right now
const upgrade = (e) => {
  if (CUSTOM.has(e)) return;
  const d = customs.get(host.attr(e, "is") ?? host.name(e));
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
  for (const [name, d] of customs) if (d.C === target) { const e = host.createNode(ELEMENT, d.base ?? name); CUSTOM.set(e, d); return setPrototypeOf(e, target.prototype); }
  throw new TypeError("Illegal constructor");
};
const promises = new Map();
class CustomElementRegistry {
  define(name, C, options = undefined) {
    name = String(name); need(C);
    if (!/^[a-z][^A-Z\0\t\n\f\r />]*-[^A-Z\0\t\n\f\r />]*$/.test(name) || /^(annotation-xml|color-profile|font-face|font-face-(src|uri|format|name)|missing-glyph)$/.test(name)) throw fault("SyntaxError", `Failed to execute 'define' on 'CustomElementRegistry': "${name}" is not a valid custom element name`);
    if (customs.has(name)) throw fault("NotSupportedError", `Failed to execute 'define' on 'CustomElementRegistry': the name "${name}" has already been used with this registry`);
    for (const d of customs.values()) if (d.C === C) throw fault("NotSupportedError", "Failed to execute 'define' on 'CustomElementRegistry': this constructor has already been used with this registry");
    const p = C.prototype;
    if (!isObject(p)) throw new TypeError("Failed to execute 'define' on 'CustomElementRegistry': The callback provided as parameter 2 is not a constructor.");
    const d = { C, base: options?.extends === undefined ? undefined : String(options.extends), observed: [] };
    for (const k of ["connectedCallback", "disconnectedCallback", "adoptedCallback", "attributeChangedCallback"]) if (typeof p[k] === "function") d[k] = p[k];
    if (d.attributeChangedCallback && C.observedAttributes) d.observed = [...C.observedAttributes].map(String);
    customs.set(name, d);
    for (const e of d.base === undefined ? host.query(document, escapeCss(name), true) : host.query(document, `${d.base}[is="${name}"]`, true)) { upgrade(e); react(e, "connectedCallback"); }
    promises.get(name)?.resolve(C); promises.delete(name);
  }
  get(name) { return customs.get(String(name))?.C; }
  getName(C) { for (const [name, d] of customs) if (d.C === C) return name; return null; }
  whenDefined(name) { name = String(name); const d = customs.get(name); if (d) return Promise.resolve(d.C); if (!promises.has(name)) promises.set(name, Promise.withResolvers()); return promises.get(name).promise; }
  upgrade(root) { for (const e of host.special(root)) if (host.name(e).includes("-")) upgrade(e); }
}
platform(CustomElementRegistry);
host.expose({ customElements: host.create(CustomElementRegistry.prototype) });

// Document

const INFO = host.docInfo = field(); // what a document has besides its tree
const infoOf = (d) => INFO.get(d) ?? INFO.set(d, { url: "about:blank", ready: "complete", type: "text/html", isHtml: true });
host.isHtmlDocument = (d) => infoOf(d).isHtml;
const make = (doc, name, space, options) => {
  const e = host.createNode(ELEMENT, name, space);
  if (doc !== document) OWNER.set(e, doc);
  const is = isObject(options) ? options.is : undefined;
  if (is !== undefined) host.setAttr(e, "is", String(is));
  if (customs.size && space === 0 && (name.includes("-") || is !== undefined)) {
    const d = customs.get(is ?? name);
    if (d && !CUSTOM.has(e)) upgrade(e);
  }
  return e;
};
const tagged = (name) => (d) => host.query(d, name, true);
const [formsOf, imagesOf, linksOf, scriptsOf, embedsOf, anchorsOf] = ["form", "img", "a[href], area[href]", "script", "embed", "a[name]"].map((s) => cachedLive(field(), tagged(s), HTMLCollection));
const EVENTS = { event: "Event", events: "Event", htmlevents: "Event", customevent: "CustomEvent", mouseevent: "MouseEvent", mouseevents: "MouseEvent", uievent: "UIEvent", uievents: "UIEvent", keyboardevent: "KeyboardEvent", messageevent: "MessageEvent", focusevent: "FocusEvent", hashchangeevent: "HashChangeEvent", storageevent: "StorageEvent", touchevent: "TouchEvent", compositionevent: "CompositionEvent", dragevent: "DragEvent", beforeunloadevent: "BeforeUnloadEvent" };
class Document extends Node {
  constructor() { const d = setPrototypeOf(host.createNode(DOCUMENT, ""), Document.prototype); INFO.set(d, { url: "about:blank", ready: "complete", type: "application/xml", isHtml: false }); return d; }
  get documentElement() { return elementsIn(this)[0] ?? null; }
  get head() { const r = this.documentElement; return r === null ? null : childrenOf(r).find((c) => host.kind(c) === ELEMENT && host.name(c) === "head") ?? null; }
  get body() { const r = this.documentElement; return r === null ? null : childrenOf(r).find((c) => host.kind(c) === ELEMENT && (host.name(c) === "body" || host.name(c) === "frameset")) ?? null; }
  set body(v) { const b = this.body; if (b === v) return; if (!isNode(v) || !/^(body|frameset)$/.test(host.name(v))) throw fault("HierarchyRequestError", "The new body element is of type '" + v?.tagName + "'. It must be either a 'BODY' or 'FRAMESET' element."); if (b) this.documentElement.replaceChild(v, b); else this.documentElement.appendChild(v); }
  get doctype() { return childrenOf(this).find((c) => host.kind(c) === DOCTYPE) ?? null; }
  get title() { const t = host.query(this, "title", false); return t === null ? "" : host.text(t).replace(/[\t\n\f\r ]+/g, " ").trim(); }
  set title(v) { let t = host.query(this, "title", false); if (t === null) { if (!this.head) return; t = this.createElement("title"); this.head.appendChild(t); } t.textContent = v; }
  createElement(name, options = undefined) { name = String(name); if (!/^[A-Za-z_:\u0080-\u{10ffff}][^\0\t\n\f\r />]*$/u.test(name)) throw fault("InvalidCharacterError", `Failed to execute 'createElement' on 'Document': The tag name provided ('${name}') is not a valid name.`); return make(this, infoOf(this).isHtml ? name.toLowerCase() : name, 0, options); }
  createElementNS(ns, name, options = undefined) { name = String(name); if (!/^[A-Za-z_:\u0080-\u{10ffff}][^\0\t\n\f\r />]*$/u.test(name)) throw fault("InvalidCharacterError", `Failed to execute 'createElementNS' on 'Document': The qualified name provided ('${name}') contains the invalid character.`); ns = ns === "" || ns === null || ns === undefined ? null : String(ns); if (name.includes(":")) host.prefixes = true; const e = make(this, name, ns === SVG ? 1 : ns === MATH ? 2 : 0, options); if (ns !== HTML && ns !== SVG && ns !== MATH) { host.foreign = true; NAMESPACE.set(e, ns); setPrototypeOf(e, Element.prototype); } return e; }
  createTextNode(data) { const n = host.createNode(TEXT, String(data)); if (this !== document) OWNER.set(n, this); return n; }
  createComment(data) { const n = host.createNode(COMMENT, String(data)); if (this !== document) OWNER.set(n, this); return n; }
  createCDATASection(data) { return this.createTextNode(data); } createProcessingInstruction(target, data) { return this.createComment(`?${target} ${data}`); }
  createDocumentFragment() { const n = host.createNode(FRAGMENT, ""); if (this !== document) OWNER.set(n, this); return n; }
  createAttribute(name) { name = String(name); checkName(name); return newAttr(infoOf(this).isHtml ? name.toLowerCase() : name, null, "", null, this); } createAttributeNS(ns, name) { return newAttr(String(name), null, "", ns ? String(ns) : null, this); }
  createEvent(type) { const name = EVENTS[String(type).toLowerCase()]; if (name === undefined) throw fault("NotSupportedError", `The provided event type ('${type}') is invalid.`); const e = new window[name](""); return e; }
  importNode(n, deep = false) { const c = needNode(n, "importNode").cloneNode(deep); own(c, this); return c; }
  adoptNode(n) { needNode(n, "adoptNode"); remove(n); own(n, this); return n; }
  getElementById(id) { return host.byId(this, String(id)); }
  getElementsByTagName(name) { return byTag(this, name); } getElementsByTagNameNS(ns, name) { return byTag(this, name); } getElementsByClassName(names) { return byClass(this, names); }
  getElementsByName(name) { name = String(name); return live(() => host.query(this, "[name]", true).filter((e) => host.attr(e, "name") === name), NodeList); }
  get forms() { return formsOf(this); } get images() { return imagesOf(this); } get links() { return linksOf(this); } get scripts() { return scriptsOf(this); } get embeds() { return embedsOf(this); } get plugins() { return embedsOf(this); } get anchors() { return anchorsOf(this); }
  get readyState() { return infoOf(this).ready; } get URL() { return infoOf(this).url; } get documentURI() { return infoOf(this).url; } get contentType() { return infoOf(this).type; }
  get baseURI() { const b = host.query(this, "base[href]", false), own = infoOf(this).url === "about:blank" ? document === this ? infoOf(this).url : infoOf(document).url : infoOf(this).url; if (b === null) return own; const u = host.parseUrl(host.attr(b, "href"), host.parseUrl(own)); return u === null ? own : host.writeUrl(u); }
  get characterSet() { return "UTF-8"; } get charset() { return "UTF-8"; } get inputEncoding() { return "UTF-8"; } get compatMode() { const t = this.doctype, mode = infoOf(this).mode; return mode ?? ( t !== null && !/^(-\/\/(ietf|w3c)\/\/dtd html (2|3|4\.0 transitional)|html$)/i.test(t.publicId) ? "CSS1Compat" : "BackCompat"); }
  get defaultView() { return infoOf(this).window ?? null; } get location() { return infoOf(this).window?.location ?? null; } set location(v) { if (this.location) this.location.href = v; }
  get domain() { return this.location?.hostname ?? ""; } set domain(v) {} get referrer() { return infoOf(this).referrer ?? ""; } get lastModified() { const d = new Date(), p = (n) => String(n).padStart(2, "0"); return `${p(d.getMonth() + 1)}/${p(d.getDate())}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; }
  get cookie() { return this === document ? host.getCookies() : ""; } set cookie(v) { if (this === document) host.setCookie(String(v)); }
  get hidden() { return false; } get visibilityState() { return "visible"; } get activeElement() { return host.focused(this); } hasFocus() { return true; } get currentScript() { return host.currentScript ?? null; } get scrollingElement() { return this.documentElement; } get fullscreenElement() { return null; } get fullscreenEnabled() { return false; } get pointerLockElement() { return null; } exitFullscreen() { return Promise.resolve(); }
  get implementation() { return infoOf(this).implementation ??= (() => { const i = host.create(DOMImplementation.prototype); OWNER.set(i, this); return i; })(); }
  get styleSheets() { return host.styleSheets(this); } get adoptedStyleSheets() { return ADOPTED.get(this) ?? ADOPTED.set(this, []); } set adoptedStyleSheets(v) { ADOPTED.set(this, [...v]); }
  get dir() { return this.documentElement ? host.attr(this.documentElement, "dir") ?? "" : ""; } set dir(v) { if (this.documentElement) setAttr(this.documentElement, "dir", String(v)); } get designMode() { return "off"; } set designMode(v) {}
  write(...parts) { host.write(this, parts.join("")); } writeln(...parts) { host.write(this, parts.join("") + "\n"); }
  open() { host.openDocument(this); return this; } close() { host.closeDocument(this); }
  elementFromPoint(x, y) { return host.elementsAt(this, x, y)[0] ?? null; } elementsFromPoint(x, y) { return host.elementsAt(this, x, y); }
  createRange() { return new window.Range(this); } getSelection() { return window.getSelection(); } createTreeWalker(root, what, filter) { return host.walker(root, what, filter); } createNodeIterator(root, what, filter) { return host.nodeIterator(root, what, filter); }
  execCommand() { return false; } queryCommandSupported(c) { String(c); return false; } queryCommandEnabled() { return false; } queryCommandState() { return false; } queryCommandValue() { return ""; }
  get fonts() { return infoOf(this).fonts ??= host.fontSet(); } get timeline() { return { currentTime: host.now() }; } getAnimations() { return []; } startViewTransition(f) { const done = Promise.resolve().then(() => f?.()); return { finished: done, ready: done, updateCallbackDone: done, skipTransition() {} }; }
  hasStorageAccess() { return Promise.resolve(true); } requestStorageAccess() { return Promise.resolve(); }
  static parseHTMLUnsafe(html) { return newDocument(String(html)); }
}
mix(Document, Parent); platform(Document);
class HTMLDocument extends Document { constructor() { illegal(); } } platform(HTMLDocument);
class XMLDocument extends Document { constructor() { illegal(); } } platform(XMLDocument);
const newDocument = host.newDocument = (html, type = "text/html", isDead = false) => { const d = setPrototypeOf(host.parsePage(html, isDead), type === "text/html" ? HTMLDocument.prototype : XMLDocument.prototype); INFO.set(d, { url: infoOf(document).url, ready: "complete", type, isHtml: type === "text/html" || type === "application/xhtml+xml" }); for (const s of host.byTag(d, "script")) STARTED.set(s, true); return d; };
class DOMImplementation {
  constructor() { illegal(); }
  createHTMLDocument(title = undefined) { const d = newDocument(`<!DOCTYPE html><html><head>${title === undefined ? "" : "<title></title>"}</head><body></body></html>`); if (title !== undefined) d.title = title; return d; }
  createDocument(ns, name, doctype = null) { const d = new Document(); setPrototypeOf(d, XMLDocument.prototype); if (doctype) d.appendChild(doctype); if (name) d.appendChild(d.createElementNS(ns, name)); return d; }
  createDocumentType(name, pub, sys) { const t = host.createNode(DOCTYPE, String(name)); if (pub) host.setAttr(t, "public", String(pub)); if (sys) host.setAttr(t, "system", String(sys)); return t; }
  hasFeature() { return true; }
}
platform(DOMImplementation);
class DOMParser { parseFromString(text, type) { type = String(type); if (!/^(text\/html|text\/xml|application\/xml|application\/xhtml\+xml|image\/svg\+xml)$/.test(type)) throw new TypeError(`Failed to execute 'parseFromString' on 'DOMParser': The provided value '${type}' is not a valid enum value of type SupportedType.`); return type === "text/html" ? newDocument(String(text), type, true) : host.parseXml(String(text), type); } }
platform(DOMParser);
/** XML, read strictly: names keep their case and every element has to be closed. */
host.parseXml = (text, type) => {
  host.prefixes = true;
  const d = new Document(); setPrototypeOf(d, XMLDocument.prototype); INFO.set(d, { url: infoOf(document).url, ready: "complete", type, isHtml: false });
  const names = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" }, plain = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, h, n, w) => h ? String.fromCodePoint(parseInt(h, 16)) : n ? String.fromCodePoint(+n) : names[w] ?? m);
  const bad = (why) => { for (const c of childrenOf(d)) host.detach(c); const e = d.createElementNS("http://www.mozilla.org/newlayout/xml/parsererror.xml", "parsererror"); e.appendChild(d.createTextNode(why)); host.insert(d, e, null); return d; };
  const open = [d], spaces = [{}], token = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--([\s\S]*?)-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>[]*(?:\[[\s\S]*?\])?>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)|(<)/g;
  let m;
  while ((m = token.exec(text)) !== null) {
    const top = open[open.length - 1];
    if (m[8] !== undefined) return bad("error on line 1: StartTag: invalid element name");
    if (m[1] !== undefined) host.insert(top, d.createTextNode(m[1]), null);
    else if (m[2] !== undefined) host.insert(top, d.createComment(m[2]), null);
    else if (m[3] !== undefined) { if (open.length < 2 || host.name(top) !== m[3]) return bad(`error on line 1: Opening and ending tag mismatch: ${open.length < 2 ? "" : host.name(top)} and ${m[3]}`); open.pop(); spaces.pop(); }
    else if (m[4] !== undefined) {
      const scope = { ...spaces[spaces.length - 1] }, attrs = [];
      for (const a of m[5].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) { const v = plain(a[2] ?? a[3]); attrs.push([a[1], v]); if (a[1] === "xmlns") scope[""] = v; else if (a[1].startsWith("xmlns:")) scope[a[1].slice(6)] = v; }
      const colon = m[4].indexOf(":"), e = d.createElementNS(scope[colon < 0 ? "" : m[4].slice(0, colon)] ?? null, m[4]);
      for (const [k, v] of attrs) host.setAttr(e, k, v);
      if (open.length === 1 && d.documentElement) return bad("error on line 1: Extra content at the end of the document");
      host.insert(top, e, null);
      if (!m[6]) { open.push(e); spaces.push(scope); }
    } else if (m[7] !== undefined && open.length > 1) host.insert(top, d.createTextNode(plain(m[7])), null);
  }
  return open.length > 1 || !d.documentElement ? bad("error on line 1: Premature end of data") : d;
};
const xml = (n) => { const k = host.kind(n), safe = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); if (k === TEXT) return safe(host.data(n)); if (k === COMMENT) return `<!--${host.data(n)}-->`; if (k === DOCTYPE) return `<!DOCTYPE ${host.name(n)}>`; const inner = childrenOf(n).map(xml).join(""); if (k !== ELEMENT) return inner; const p = host.parent(n), ns = n.namespaceURI, attrs = host.attrNames(n).map((a) => ` ${a}="${safe(host.attr(n, a)).replace(/"/g, "&quot;")}"`).join(""); const space = ns && !host.hasAttr(n, "xmlns") && !(p && host.kind(p) === ELEMENT && p.namespaceURI === ns) ? ` xmlns="${ns}"` : ""; return inner === "" && ns !== HTML ? `<${host.name(n)}${space}${attrs}/>` : `<${host.name(n)}${space}${attrs}>${inner}</${host.name(n)}>`; };
class XMLSerializer { serializeToString(n) { return xml(needNode(n, "serializeToString")); } }
platform(XMLSerializer);

for (const [name, C] of [["element", Element], ["text", Text], ["comment", Comment], ["document", HTMLDocument], ["fragment", DocumentFragment]]) host.setProto(name, C.prototype);
const document = host.document();
// The prelude runs once for all pages, so the address comes later.
host.setHook("address", (url) => { INFO.get(document).url = url; });
INFO.set(document, { url: "about:blank", ready: "loading", type: "text/html", isHtml: true, window, referrer: "" });
host.upgrade = upgrade;
host.setInnerOf = setInner;
host.setHook("adopt", (node) => { if (host.kind(node) === DOCTYPE) setPrototypeOf(node, DocumentType.prototype); else if (host.space(node) === 0 && customs.size && host.name(node).includes("-")) { /* upgraded once it is in the document */ } });
host.eventParent = (node, event) => {
  if (!isNode(node)) return null;
  const p = host.parent(node);
  if (p !== null) return p;
  const h = HOST.get(node);
  if (h !== undefined) return event.composed || event[STATE].path[0].node !== node && !event[STATE].path.some((x) => x.node === h) && event.composed ? { retarget: h } : null;
  return node === document && event.type !== "load" ? window : null;
};
host.describeNode = (n) => { const k = host.kind(n); return k === ELEMENT ? host.outer(n).slice(0, 300) : k === TEXT ? JSON.stringify(host.data(n)) : k === DOCUMENT ? "#document" : n.nodeName; };
host.expose({ document });
defineProperty(window, "document", { value: document, writable: false, enumerable: true, configurable: true });
Object.assign(host, { own, NAMESPACE, insertNode: insert, childrenOf, elementsIn, HTML, SVG, isNode, setAttr2: setAttr, ownerOf, HTMLCollection, NodeList, Element, Document, live, cachedLive, SHADOW, HOST, infoOf, replaceAll });
})
