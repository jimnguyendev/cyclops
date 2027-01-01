// The debugger's half that lives in the page: Runtime, DOM, Input, Accessibility.
//
// Loaded only when a debugger is attached. Blood hands over commands of the Chrome DevTools
// Protocol as (method, JSON, ticket) and gets the JSON of the answer back, or "" when the answer
// comes later as a "reply" request that carries the ticket.
(function (host, window) {
"use strict";
const { ask, attr, isHtml, parentElement: above } = host;
const { JSON } = host;
const { document, Error, Map, Object, Promise, Reflect, String, Array } = window;
const { getPrototypeOf, getOwnPropertyDescriptor } = Object;
const { editing } = host, { isField, textOf, spanOf, stepFrom, boxOf, place } = editing;
const then = Promise.prototype.then, call = Reflect.apply;
const setup = { generation: "0" };
host.showsMotion = true;
/** The window of the frame that the command is for. `undefined`: the page itself. */
let world;

class Refused { constructor(message, code = -32000) { this.message = message; this.code = code; } }
const refuse = (message, code) => { throw new Refused(message, code); };

// Handles: what the debugger may name later

const held = new Map(), groups = new Map(); let nextHandle = 1;
const hold = (value, group = "") => {
  const id = `${setup.generation}.${nextHandle++}`;
  held.set(id, { value, world });
  if (group !== "") { if (!groups.has(group)) groups.set(group, []); groups.get(group).push(id); }
  return id;
};
const heldValue = (id) => { if (!held.has(id)) refuse(String(id).startsWith(setup.generation + ".") ? "Could not find object with given id" : "Cannot find context with specified id"); return held.get(id).value; };

const nodeIds = host.weakKey(), nodes = new Map(); let nextNode = 1;
const idOf = (node) => { let id = host.weakGet(node, nodeIds); if (id === undefined) { id = +setup.generation * 1000000 + nextNode++; host.weakSet(node, nodeIds, id); nodes.set(id, node); } return id; };
const nodeOf = (p) => {
  if (p.objectId !== undefined) { const n = heldValue(p.objectId); return host.isNode(n) ? n : refuse("Object id doesn't reference a Node"); }
  return nodes.get(p.nodeId ?? p.backendNodeId) ?? refuse(p.nodeId === undefined && p.backendNodeId === undefined ? "Either nodeId, backendNodeId or objectId must be specified" : "Could not find node with given id");
};

// Describing values

const SPECIAL = [["Error", "error"], ["RegExp", "regexp"], ["Date", "date"], ["Map", "map"], ["Set", "set"], ["Promise", "promise"], ["ArrayBuffer", "arraybuffer"], ["Generator", "generator"], ["Proxy", "proxy"]];
const kindOf = (v) => {
  if (Array.isArray(v)) return "array";
  if (host.isNode(v)) return "node";
  for (const [name, subtype] of SPECIAL) if (host.isClass(v, name)) return subtype;
  if (host.viewInfo(v) !== undefined) return ArrayBuffer.isView(v) && v instanceof window.DataView ? "dataview" : "typedarray";
  if (v instanceof window.DOMException) return "error";
  if (v instanceof window.NodeList || v instanceof window.HTMLCollection) return "array";
  return v instanceof window.WeakMap ? "weakmap" : v instanceof window.WeakSet ? "weakset" : undefined;
};
const className = (v) => { try { for (let o = v; o !== null; o = getPrototypeOf(o)) { const d = getOwnPropertyDescriptor(o, "constructor"); if (d && typeof d.value === "function" && d.value.name) return d.value.name; } } catch {} return "Object"; };
const nameNode = (n) => { const k = host.kind(n); if (k === 1) { const id = attr(n, "id"), c = (attr(n, "class") ?? "").trim(); return host.name(n) + (id ? "#" + id : "") + (c ? "." + c.split(/\s+/).join(".") : ""); } return n.nodeName; };
const describe = (v, subtype, name) => {
  if (subtype === "array" || subtype === "typedarray") return `${name}(${v.length})`;
  if (subtype === "map" || subtype === "set") return `${name}(${v.size})`;
  if (subtype === "node") return nameNode(v);
  if (subtype === "error") { let s; try { s = v.stack; } catch {} return typeof s === "string" && s !== "" ? s : String(v); }
  if (subtype === "regexp" || subtype === "date") return String(v);
  return name;
};
/** A copy that JSON can carry, the way V8 makes one: no `toJSON`, functions as `{}`. */
const plain = (v, depth = 0, seen = []) => {
  if (v === null || typeof v === "string" || typeof v === "boolean" || typeof v === "number") return v;
  if (typeof v === "bigint") refuse("Object couldn't be returned by value");
  if (typeof v !== "object") return typeof v === "undefined" || typeof v === "symbol" ? undefined : {};
  if (depth > 1000 || seen.includes(v)) refuse("Object reference chain is too long");
  const inner = [...seen, v];
  if (Array.isArray(v)) { const out = []; for (let i = 0; i < v.length; i++) out[i] = plain(v[i], depth + 1, inner) ?? null; return out; }
  const out = Object.create(null);
  if (!host.isNode(v)) for (const k of Object.keys(v)) { const x = plain(v[k], depth + 1, inner); if (x !== undefined) out[k] = x; }
  return out;
};
const remote = (v, { byValue = false, group = "", preview = false } = {}) => {
  const type = typeof v;
  if (type === "undefined") return { type };
  if (type === "string" || type === "boolean") return { type, value: v };
  if (type === "number") { if (Number.isFinite(v) && !Object.is(v, -0)) return { type, value: v, description: String(v) }; const text = Object.is(v, -0) ? "-0" : String(v); return { type, unserializableValue: text, description: text }; }
  if (type === "bigint") return { type, unserializableValue: `${v}n`, description: `${v}n` };
  if (v === null) return { type: "object", subtype: "null", value: null };
  if (byValue) return type === "symbol" ? refuse("Object couldn't be returned by value") : { type, ...(type === "object" && Array.isArray(v) ? { subtype: "array" } : {}), value: plain(v) };
  if (type === "symbol") return { type, description: String(v), objectId: hold(v, group) };
  if (type === "function") return { type, className: "Function", description: Function.prototype.toString.call(v), objectId: hold(v, group) };
  const subtype = kindOf(v), name = subtype === "node" && host.kind(v) === 1 ? className(v) : className(v), out = { type, className: name, description: describe(v, subtype, name), objectId: hold(v, group) };
  if (subtype) out.subtype = subtype;
  if (preview) out.preview = previewOf(v, subtype, out.description);
  return out;
};
const previewOf = (v, subtype, description) => {
  const properties = [], list = subtype === "array" || subtype === "typedarray", limit = list ? 100 : 5; let overflow = false;
  for (const k of host.isNode(v) ? [] : Object.keys(v)) {
    if (properties.length >= limit) { overflow = true; break; }
    const d = getOwnPropertyDescriptor(v, k); if (!d) continue;
    if (d.get) { properties.push({ name: k, type: "accessor", value: "" }); continue; }
    const x = d.value, type = typeof x, s = type === "object" && x !== null ? kindOf(x) : x === null ? "null" : undefined;
    properties.push({ name: k, type, ...(s ? { subtype: s } : {}), value: type === "string" ? (x.length > 100 ? x.slice(0, 99) + "\u2026" : x) : type === "object" && x !== null ? describe(x, s, className(x)) : type === "function" ? "" : String(x) });
  }
  return { type: "object", ...(subtype ? { subtype } : {}), description, overflow, properties };
};
let exceptions = 0;
const placeOf = (e) => { const m = /(?:\(|at )([^()\s]*):(\d+):(\d+)\)?/.exec(typeof e?.stack === "string" ? e.stack : ""); return m ? { url: m[1], lineNumber: Math.max(0, m[2] - 1), columnNumber: Math.max(0, m[3] - 1) } : { lineNumber: 0, columnNumber: 0 }; };
const traceOf = (e) => { const callFrames = []; for (const m of (typeof e?.stack === "string" ? e.stack : "").matchAll(/^\s*at (?:(.*?) \()?(.*?):(\d+):(\d+)\)?$/gm)) callFrames.push({ functionName: m[1] ?? "", scriptId: "0", url: m[2], lineNumber: Math.max(0, m[3] - 1), columnNumber: Math.max(0, m[4] - 1) }); return { callFrames }; };
const failure = (e, options, text = "Uncaught") => { let place = {}, trace; try { place = placeOf(e); trace = traceOf(e); } catch {} return { exceptionId: ++exceptions, text, lineNumber: 0, columnNumber: 0, ...place, ...(trace?.callFrames.length ? { stackTrace: trace } : {}), exception: remote(e, { ...options, byValue: false }) }; };
const thrown = (e, options, text) => { const exceptionDetails = failure(e, options, text); return { result: exceptionDetails.exception, exceptionDetails }; };

// Runtime

/** Answers with a value, or once a promise has one. */
const deliver = (value, p, ticket, options) => {
  if (!p.awaitPromise || !host.isClass(value, "Promise") && typeof value?.then !== "function") return { result: remote(value, options) };
  const own = world, answer = (make) => { let text; world = own; try { text = JSON.stringify({ result: make() }); } catch (e) { text = JSON.stringify({ error: { code: e instanceof Refused ? e.code : -32000, message: e.message ?? String(e) } }); } finally { world = undefined; } host.request("reply", JSON.stringify({ ticket, text })); };
  const promise = host.isClass(value, "Promise") ? value : new Promise((yes) => yes(value));
  call(then, promise, [(v) => answer(() => ({ result: remote(v, options) })), (e) => answer(() => thrown(e, options, "Uncaught (in promise)"))]);
  return undefined;
};
const optionsOf = (p) => ({ byValue: !!p.returnByValue, group: p.objectGroup ?? "", preview: !!p.generatePreview });
const COMPILED = host.field();
const compile = (text) => { const g = world ?? window, compiled = COMPILED.get(g) ?? COMPILED.set(g, new Map()); let f = compiled.get(text); if (f === undefined) { f = host.load("(" + text + "\n)", "", world); if (compiled.size > 300) compiled.clear(); compiled.set(text, f); } return f; };
const argument = (a) => { if (a.objectId !== undefined) return heldValue(a.objectId); if (a.unserializableValue !== undefined) { const t = a.unserializableValue; return t === "-0" ? -0 : t.endsWith("n") ? window.BigInt(t.slice(0, -1)) : Number(t); } return a.value; };
const runtime = {
  "Runtime.evaluate"(p, ticket) { if (p.userGesture) host.onPress(false);
    const options = optionsOf(p); let value, text = String(p.expression);
    // The console lets one write `await` at the top.
    if (p.replMode && /\bawait\b/.test(text)) text = `(async () => (${text}\n))()`;
    try { value = p.includeCommandLineAPI ? withHelpers(() => host.load(text, "", world)) : host.load(text, "", world); } catch (e) { return thrown(e, options); }
    return deliver(value, p.replMode ? { awaitPromise: true } : p, ticket, options);
  },
  "Runtime.callFunctionOn"(p, ticket) { if (p.userGesture) host.onPress(false);
    if (p.objectId !== undefined && held.has(p.objectId)) world = held.get(p.objectId).world;
    const options = optionsOf(p), self = p.objectId === undefined ? undefined : heldValue(p.objectId), args = (p.arguments ?? []).map(argument); let f, value;
    try { f = compile(p.functionDeclaration); } catch (e) { return thrown(e, options); }
    if (typeof f !== "function") refuse("Given expression does not evaluate to a function");
    try { value = call(f, self === undefined && p.objectId === undefined ? world ?? window : self, args); } catch (e) { return thrown(e, options); }
    return deliver(value, p, ticket, options);
  },
  "Runtime.awaitPromise"(p, ticket) { return deliver(heldValue(p.promiseObjectId), { awaitPromise: true }, ticket, optionsOf(p)); },
  "Runtime.getProperties"(p) {
    const v = heldValue(p.objectId), result = [], options = { group: "", preview: !!p.generatePreview }, seen = new Set();
    for (let o = v; o !== null; o = getPrototypeOf(o)) {
      for (const k of Reflect.ownKeys(o)) {
        if (seen.has(k)) continue; seen.add(k);
        const d = getOwnPropertyDescriptor(o, k); if (d === undefined || (p.accessorPropertiesOnly && !d.get && !d.set) || (p.nonIndexedPropertiesOnly && typeof k === "string" && String(k >>> 0) === k)) continue;
        const item = { name: typeof k === "symbol" ? String(k) : k, configurable: d.configurable, enumerable: d.enumerable, isOwn: o === v };
        if (typeof k === "symbol") item.symbol = remote(k, options);
        if (d.get || d.set) { item.get = remote(d.get, options); item.set = remote(d.set, options); } else { item.value = remote(d.value, options); item.writable = d.writable; }
        result.push(item);
      }
      if (p.ownProperties !== false) break;
    }
    const proto = getPrototypeOf(v), internalProperties = [{ name: "[[Prototype]]", value: remote(proto, options) }];
    if (host.isClass(v, "Promise")) { const [state, x] = host.promiseState(v); internalProperties.push({ name: "[[PromiseState]]", value: remote(state) }, { name: "[[PromiseResult]]", value: remote(x, options) }); }
    if (host.isClass(v, "Map") || host.isClass(v, "Set")) internalProperties.push({ name: "[[Entries]]", value: remote([...v].map((x) => host.isClass(v, "Map") ? { key: x[0], value: x[1] } : { value: x }), options) });
    return { result, internalProperties };
  },
  "Runtime.releaseObject"(p) { held.delete(p.objectId); return {}; },
  "Runtime.releaseObjectGroup"(p) { for (const id of groups.get(p.objectGroup) ?? []) held.delete(id); groups.delete(p.objectGroup); return {}; },
  "Runtime.compileScript"(p) { try { new Function(p.expression); return {}; } catch (e) { return { exceptionDetails: failure(e, {}) }; } },
  "Runtime.globalLexicalScopeNames"() { return { names: [] }; },
};
const withHelpers = (f) => { const helpers = { $: (s, r = document) => r.querySelector(s), $$: (s, r = document) => [...r.querySelectorAll(s)], copy() {}, keys: Object.keys, values: Object.values }, added = []; for (const k of Object.keys(helpers)) if (!(k in window)) { Object.defineProperty(window, k, { value: helpers[k], configurable: true, writable: true }); added.push(k); } try { return f(); } finally { for (const k of added) delete window[k]; } };

// Console lines and uncaught errors carry handles, so that a client can look into them.
const say = host.log;
host.log = (kind, text, args) => {
  say(kind, text);
  ask("console", { type: kind, args: (args ?? [text]).map((a) => { try { return remote(a, { preview: true, group: "console" }); } catch { return { type: "string", value: String(text) }; } }), stackTrace: args ? traceOf(new Error()) : undefined });
};

// DOM

const childrenOf = (n) => host.childrenOf(n);
/** The debugger's name for a frame that is a part of the page, as `near_name` in `page/tab.blood` has it. */
const frameName = (f) => f === undefined ? setup.frame : setup.near.slice(0, 8) + String(f.number).padStart(6, "0") + setup.near.slice(14);
const frameNamed = (id) => typeof id === "string" && setup.near !== undefined && id.startsWith(setup.near.slice(0, 8)) && id.endsWith(setup.near.slice(14)) ? host.shownFrame(+id.slice(8, 14)) : undefined;
/** Where an element is in the window of the page. */
const rectIn = host.rectIn = (e) => { const r = host.rectOf(e), by = host.outerOf(e); return { x: r.x + by.x, y: r.y + by.y, width: r.width, height: r.height }; };
const describeNode = (n, depth, pierce) => {
  const kind = host.kind(n), id = idOf(n), kids = childrenOf(n);
  const out = { nodeId: id, backendNodeId: id, nodeType: kind, nodeName: n.nodeName, localName: kind === 1 ? n.localName : "", nodeValue: kind === 3 || kind === 8 ? host.data(n) : "" };
  const parent = host.parent(n); if (parent !== null) out.parentId = idOf(parent);
  if (kind === 1 || kind === 9 || kind === 11) out.childNodeCount = kids.length;
  if (kind === 1) {
    out.attributes = host.attrNames(n).flatMap((k) => [k, attr(n, k)]);
    const d = host.ownerOf(n); if (n === d.documentElement) { const f = d === document ? undefined : host.shownAround(d); if (d === document || f !== undefined) out.frameId = frameName(f); }
    if (isHtml(n, "iframe")) { const d = host.documentIn(n), f = d && host.shownAround(d), id = f ? frameName(f) : host.farFrame(n)?.id; if (id !== undefined) out.frameId = id; if (d) out.contentDocument = describeNode(d, pierce ? depth : 0, pierce); }
    const shadow = host.SHADOW.get(n); if (shadow) out.shadowRoots = [{ ...describeNode(shadow, pierce ? depth : 0, pierce), shadowRootType: shadow.mode }];
    if (isHtml(n, "template")) out.templateContent = describeNode(host.content(n), 0, false);
  } else if (kind === 9) Object.assign(out, { documentURL: n.URL, baseURL: n.baseURI, xmlVersion: "", compatibilityMode: n.compatMode === "BackCompat" ? "QuirksMode" : "NoQuirksMode" });
  else if (kind === 10) Object.assign(out, { publicId: n.publicId, systemId: n.systemId });
  if (depth !== 0 && kids.length) out.children = kids.map((c) => describeNode(c, depth - 1, pierce));
  return out;
};
const quad = (x, y, w, h) => [x, y, x + w, y, x + w, y + h, x, y + h];
const pixels = (s, name) => parseFloat(s[name]) || 0;
const boxModel = (e) => {
  const r = rectIn(host.kind(e) === 1 ? e : above(e) ?? refuse("Could not compute box model.")); if (r.width === 0 && r.height === 0) refuse("Could not compute box model.");
  const s = window.getComputedStyle(host.kind(e) === 1 ? e : above(e)), edge = (n, x) => ["Top", "Right", "Bottom", "Left"].map((k) => pixels(s, n + k + x)), b = edge("border", "Width"), p = edge("padding", ""), m = edge("margin", "");
  const inner = (x, y, w, h, [t, rr, bb, l]) => [x + l, y + t, Math.max(0, w - l - rr), Math.max(0, h - t - bb)], border = [r.x, r.y, r.width, r.height], padding = inner(...border, b), content = inner(...padding, p);
  return { model: { content: quad(...content), padding: quad(...padding), border: quad(...border), margin: quad(r.x - m[3], r.y - m[0], r.width + m[1] + m[3], r.height + m[0] + m[2]), width: Math.round(r.width), height: Math.round(r.height) } };
};
const select = (p, all) => { try { return all ? [...nodeOf(p).querySelectorAll(p.selector)] : nodeOf(p).querySelector(p.selector); } catch (e) { if (e instanceof Refused) throw e; refuse("DOM Error while querying"); } };
let searches = 0; const searchResults = new Map();
const dom = {
  "DOM.getDocument"(p) { return { root: describeNode(document, p.depth ?? 2, !!p.pierce) }; },
  "DOM.getFlattenedDocument"(p) { const nodes = [], walk = (n) => { nodes.push(describeNode(n, 0, false)); for (const c of childrenOf(n)) walk(c); }; walk(document); return { nodes }; },
  "DOM.describeNode"(p) { return { node: describeNode(nodeOf(p), p.depth ?? 0, !!p.pierce) }; },
  "DOM.requestNode"(p) { return { nodeId: idOf(nodeOf(p)) }; },
  "DOM.requestChildNodes"(p) { const n = nodeOf(p); ask("event", { method: "DOM.setChildNodes", params: { parentId: idOf(n), nodes: childrenOf(n).map((c) => describeNode(c, (p.depth ?? 1) - 1, !!p.pierce)) } }); return {}; },
  "DOM.pushNodesByBackendIdsToFrontend"(p) { return { nodeIds: p.backendNodeIds.map((id) => nodes.has(id) ? id : 0) }; },
  "DOM.resolveNode"(p) { return { object: remote(nodeOf(p), { group: p.objectGroup ?? "" }) }; },
  "DOM.querySelector"(p) { const n = select(p, false); return { nodeId: n === null ? 0 : idOf(n) }; },
  "DOM.querySelectorAll"(p) { return { nodeIds: select(p, true).map(idOf) }; },
  "DOM.getOuterHTML"(p) { const n = p.nodeId === undefined && p.backendNodeId === undefined && p.objectId === undefined ? document : nodeOf(p); return { outerHTML: host.outer(n) }; },
  "DOM.setOuterHTML"(p) { nodeOf(p).outerHTML = p.outerHTML; return {}; },
  "DOM.getAttributes"(p) { const n = nodeOf(p); return { attributes: host.attrNames(n).flatMap((k) => [k, attr(n, k)]) }; },
  "DOM.setAttributeValue"(p) { nodeOf(p).setAttribute(p.name, p.value); return {}; },
  "DOM.setAttributesAsText"(p) { const n = nodeOf(p); if (p.name) n.removeAttribute(p.name); const t = document.createElement("template"); t.innerHTML = `<p ${p.text}></p>`; for (const a of t.content.firstChild.attributes) n.setAttribute(a.name, a.value); return {}; },
  "DOM.removeAttribute"(p) { nodeOf(p).removeAttribute(p.name); return {}; },
  "DOM.setNodeValue"(p) { nodeOf(p).nodeValue = p.value; return {}; },
  "DOM.setNodeName"(p) { const n = nodeOf(p), e = document.createElement(p.name); for (const k of host.attrNames(n)) e.setAttribute(k, attr(n, k)); e.append(...n.childNodes); n.replaceWith(e); return { nodeId: idOf(e) }; },
  "DOM.removeNode"(p) { nodeOf(p).remove(); return {}; },
  "DOM.focus"(p) { const n = nodeOf(p); if (!host.canFocus(n) && !host.hasAttr(n, "tabindex")) refuse("Element is not focusable"); n.focus(); return {}; },
  "DOM.scrollIntoViewIfNeeded"(p) { const n = nodeOf(p), e = host.kind(n) === 1 ? n : above(n); if (e === null || !host.isConnected(e)) refuse("Node is detached from document"); const r = host.rectOf(e); if (r.width === 0 && r.height === 0) refuse("Node does not have a layout object"); host.scrollTo(e); return {}; },
  "DOM.getBoxModel"(p) { return boxModel(nodeOf(p)); },
  "DOM.getContentQuads"(p) { const n = nodeOf(p), e = host.kind(n) === 1 ? n : above(n), r = rectIn(e); if (r.width === 0 && r.height === 0) refuse("Could not compute content quads."); return { quads: [quad(r.x, r.y, r.width, r.height)] }; },
  "DOM.getNodeForLocation"(p) { const { e } = host.deepAt(p.x, p.y); if (e === null) refuse("No node found at given location"); const d = host.ownerOf(e); return { backendNodeId: idOf(e), nodeId: idOf(e), frameId: frameName(d === document ? undefined : host.shownAround(d)) }; },
  "DOM.getFrameOwner"(p) { const e = frameNamed(p.frameId)?.element ?? host.farFrameById(p.frameId) ?? refuse("Frame with the given id was not found."); return { backendNodeId: idOf(e), nodeId: idOf(e) }; },
  "DOM.performSearch"(p) { const q = p.query, low = q.toLowerCase(), found = []; let bySelector = []; try { bySelector = [...document.querySelectorAll(q)]; } catch {} const walk = (n) => { const kind = host.kind(n); if (kind === 3 ? host.data(n).toLowerCase().includes(low) : kind === 1 && (host.name(n).includes(low) || host.attrNames(n).some((k) => attr(n, k).toLowerCase().includes(low)) || bySelector.includes(n))) found.push(n); for (const c of childrenOf(n)) walk(c); }; walk(document); const searchId = `search-${++searches}`; searchResults.set(searchId, found); return { searchId, resultCount: found.length }; },
  "DOM.getSearchResults"(p) { return { nodeIds: (searchResults.get(p.searchId) ?? refuse("No search session with given id found")).slice(p.fromIndex, p.toIndex).map(idOf) }; },
  "DOM.discardSearchResults"(p) { searchResults.delete(p.searchId); return {}; },
  "CSS.getComputedStyleForNode"(p) { const s = window.getComputedStyle(nodeOf(p)); return { computedStyle: Array.from(s, (name) => ({ name, value: s.getPropertyValue(name) })) }; },
  "CSS.getInlineStylesForNode"(p) { const s = nodeOf(p).style; return { inlineStyle: { cssProperties: Array.from(s, (name) => ({ name, value: s.getPropertyValue(name) })), shorthandEntries: [], cssText: s.cssText } }; },
  "Page.captureScreenshot"(p, ticket) {
    if (p.format !== undefined && !/^(png|jpeg)$/.test(p.format)) refuse("Cyclops writes png and jpeg.");
    if (p.clip && !(p.clip.width > 0 && p.clip.height > 0)) refuse("Unable to capture screenshot");
    host.takePicture(p, ticket);
  },
  "Page.printToPDF"(p, ticket) {
    if (p.scale !== undefined && !(p.scale >= 0.1 && p.scale <= 2)) refuse("Scale is outside [0.1 - 2] range");
    const trouble = host.printPage(p, ticket); if (trouble !== undefined) refuse(trouble);
  },
  "Emulation.setDefaultBackgroundColorOverride"({ color: c }) { host.ground = c === undefined ? undefined : `rgba(${c.r},${c.g},${c.b},${c.a ?? 1})`; return {}; },
  "Page.getLayoutMetrics"() {
    const view = host.view, s = host.pageSize(), box = { x: 0, y: 0, width: s.width, height: s.height }, layout = { pageX: host.scroll.x, pageY: host.scroll.y, clientWidth: view.width, clientHeight: view.height }, visual = { offsetX: 0, offsetY: 0, ...layout, scale: 1, zoom: 1 };
    return { layoutViewport: layout, visualViewport: visual, contentSize: box, cssLayoutViewport: layout, cssVisualViewport: visual, cssContentSize: box };
  },
  "DOMDebugger.getEventListeners"(p) { heldValue(p.objectId); return { listeners: [] }; },
};

// Input

const BUTTONS = ["left", "middle", "right", "back", "forward"];
/** Elements that were taken away are not kept for the mouse having been there. */
const loose = (e) => e === null ? null : host.refOf(e), firm = (r) => r?.deref() ?? null;
const pointer = { overRef: null, downRef: null, get over() { return firm(this.overRef); }, set over(e) { this.overRef = loose(e); }, get down() { return firm(this.downRef); }, set down(e) { this.downRef = loose(e); }, x: 0, y: 0, clicks: 0, drag: null };
const flags = (p) => { const m = p.modifiers ?? 0; return { altKey: !!(m & 1), ctrlKey: !!(m & 2), metaKey: !!(m & 4), shiftKey: !!(m & 8) }; };
const path = (e) => { const out = []; for (; e !== null && e !== undefined; e = above(e)) out.push(e); return out; };
/** The window that an element is in. */
const windowOf = (e) => host.worldIn(host.ownerOf(e)) ?? window;
/** `p` counts from the corner of the page, and an event from that of the window it is in. */
const mouse = (target, type, p, more = {}) => {
  if (p.isTap && type.startsWith("pointer") || p.isHushed && type.startsWith("mouse")) return true;
  const by = host.outerOf(target);
  const button = Math.max(0, BUTTONS.indexOf(p.button)), init = { bubbles: true, cancelable: true, composed: true, view: windowOf(target), detail: type.startsWith("pointer") ? 0 : p.clickCount ?? 0, clientX: p.x - by.x, clientY: p.y - by.y, screenX: p.x, screenY: p.y, button: /move|over|out|enter|leave/.test(type) ? (type.startsWith("pointer") ? -1 : 0) : button, buttons: p.buttons ?? (/down/.test(type) ? [1, 4, 2, 8, 16][button] : 0), ...flags(p), ...more };
  const C = type.startsWith("pointer") || type === "click" || type === "contextmenu" || type === "auxclick" ? window.PointerEvent : type === "wheel" ? window.WheelEvent : window.MouseEvent;
  if (C === window.PointerEvent) Object.assign(init, { pointerId: 1, pointerType: p.pointerType ?? "mouse", isPrimary: true, width: 1, height: 1, pressure: init.buttons ? 0.5 : 0 }, more);
  return host.dispatch(target, host.trust(new C(type, init)));
};
const moveTo = (p) => {
  const target = host.deepAt(p.x, p.y).e ?? document.documentElement, over = pointer.over;
  if (target !== over) {
    host.setHovered(target); pointer.over = target;
    const now = under(target), was = over !== null && host.isInPage(over) ? under(over) : new Map();
    for (const d of was.keys()) if (!now.has(d)) cross(was.get(d), null, p);
    for (const [d, e] of [...now].reverse()) cross(was.get(d) ?? null, e, p);
  }
  pointer.x = p.x; pointer.y = p.y; return target;
};
/** What the mouse is over in the window of an element, and in those around it: there it is the frame. */
const under = (e) => { const out = new Map(); for (;;) { const d = host.ownerOf(e); out.set(d, e); if (d === document) return out; e = host.infoOf(d).frame.element; } };
/** The mouse goes from one element of a document to another. `null` is outside of its window. */
const cross = (old, target, p) => {
  if (old === target) return; const now = target === null ? [] : path(target), was = old === null ? [] : path(old);
  if (was.length) { for (const t of ["pointerout", "mouseout"]) mouse(old, t, p, { relatedTarget: target }); for (const e of was) if (!now.includes(e)) for (const t of ["pointerleave", "mouseleave"]) mouse(e, t, p, { bubbles: false, cancelable: false, relatedTarget: target }); }
  if (target === null) return;
  for (const t of ["pointerover", "mouseover"]) mouse(target, t, p, { relatedTarget: old });
  for (const e of now.reverse()) if (!was.includes(e)) for (const t of ["pointerenter", "mouseenter"]) mouse(e, t, p, { bubbles: false, cancelable: false, relatedTarget: old });
};
const focusFrom = (target) => { for (let e = target; e !== null; e = above(e)) if (host.canFocus(e) || host.hasAttr(e, "tabindex")) { if (host.focusedElement() !== e) e.focus(); return e; } if (host.focusedElement() !== null) host.moveFocus(null); return null; };
/** `dy` may be a function of how high the box is that scrolls. */
const scrollBy = (target, dx, dy) => { const down = (high) => typeof dy === "function" ? dy(high) : dy; for (let e = target; e !== null; e = above(e)) { const d = host.ownerOf(e); if (e === d.scrollingElement) break; const o = window.getComputedStyle(e).overflowY; if (o === "auto" || o === "scroll") { const { scrollTop, scrollLeft } = e; e.scrollTop += down(e.clientHeight); e.scrollLeft += dx; if (e.scrollTop !== scrollTop || e.scrollLeft !== scrollLeft) return; } } const w = windowOf(target), { scrollX, scrollY } = w; w.scrollBy(dx, down(w.innerHeight)); if (w.scrollX === scrollX && w.scrollY === scrollY && w !== window) scrollBy(host.infoOf(host.ownerOf(target)).frame.element, dx, dy); };
const nearestCommon = (a, b) => { const p = path(a); return path(b).find((e) => p.includes(e)) ?? null; };

// Where a press puts the caret, and what is selected by moving on

/** The place under the mouse: a letter in a field, or a node and a place in it. */
const spotAt = (e, x, y) => {
  const by = host.outerOf(e), s = host.scrollOf(e); x -= by.x; y -= by.y;
  if (isField(e)) { const v = textOf(e), text = isHtml(e, "input") && e.type === "password" ? "\u2022".repeat(v.length) : v, [px, py] = host.unmovedAt(e, x + s.x, y + s.y); host.layOut(e); return host.letterIn(e, text, px, py); }
  let at = host.caretAt(x, y, host.ownerOf(e)); if (at === null) return null;
  // Where there is no text yet, an editor wants the caret in its innermost block.
  while (host.kind(at[0]) === 1 && at[1] === 0) { const c = host.children(at[0])[0]; if (c === undefined || host.kind(c) !== 1 || /^(br|img|input|canvas|svg|video|button|textarea|select)$/.test(host.name(c))) break; at = [c, 0]; }
  return at;
};
const wordIn = (text, at) => {
  const from = Math.max(0, at - 200), piece = text.slice(from, at + 200); if (piece === "") return [at, at];
  const found = new Intl.Segmenter(undefined, { granularity: "word" }).segment(piece).containing(Math.min(at - from, piece.length - 1)); return [from + found.index, from + found.index + found.segment.length];
};
const canSelect = (e) => { for (let x = e; x !== null; x = above(x)) { if (boxOf(x) !== null) return true; if (isHtml(x, "button", "select", "option") || attr(x, "draggable") === "true") return false; } return !/^none/.test(window.getComputedStyle(e).userSelect); };
const spanTo = (e, a, b, back) => { if (a === b) host.caret.set(e, [a, a, "none"]); else host.span(e, a, b, back ? "backward" : "forward"); };
const isSlider = (e) => isHtml(e, "input") && e.type === "range";
/** Keys on a slider. Each is a change of its own. Answers false for a key that it does not know. */
const slideBy = (e, key) => {
  const { low, high, step } = host.trackOf(e), one = step || (high - low) / 100, far = Math.max(one, (high - low) / 10), back = /^rtl$/.test(window.getComputedStyle(e).direction) ? 1 : -1, now = +e.value;
  const to = { Home: low, End: high, ArrowLeft: now + back * one, ArrowRight: now - back * one, ArrowDown: now - one, ArrowUp: now + one, PageDown: now - far, PageUp: now + far }[key]; if (typeof to !== "number") return false;
  if (host.slide(e, to)) { host.fire(e, "input", { bubbles: true }); host.fire(e, "change", { bubbles: true }); } return true;
};
/** Its knob comes under the pointer. It is 16 pixels wide and stays within the track. */
const slideTo = (e, p) => {
  const r = host.rectOf(e), { low, high } = host.trackOf(e), part = Math.min(1, Math.max(0, (p.x - host.outerOf(e).x - r.x - 8) / Math.max(1, r.width - 16)));
  if (host.slide(e, low + (high - low) * (/^rtl$/.test(window.getComputedStyle(e).direction) ? 1 - part : part))) host.fire(e, "input", { bubbles: true });
};
const pressAt = (target, field, p) => {
  pointer.drag = null; if (isSlider(target)) { if (!target.matches(":disabled")) { pointer.drag = { slider: loose(target), was: target.value }; slideTo(target, p); } return; }
  const e = isField(field ?? null) ? field : null; if (e === null && !canSelect(target)) return;
  const at = spotAt(e ?? target, p.x, p.y); if (at === null) return;
  const s = window.getSelection(), count = p.clickCount ?? 1;
  if (e !== null) {
    if (count === 3) { e.select(); return; }
    if (count === 2) { const [a, b] = wordIn(textOf(e), at); spanTo(e, a, b); return; }
    const old = spanOf(e), from = flags(p).shiftKey ? (host.caret.get(e)?.[2] === "backward" ? old[1] : old[0]) : at; spanTo(e, Math.min(from, at), Math.max(from, at), at < from); pointer.drag = { field: loose(e), from };
    return;
  }
  const [n, i] = at;
  if (count === 3) { let box = host.kind(n) === 1 ? n : above(n); while (above(box) !== null && /^inline/.test(window.getComputedStyle(box).display)) box = above(box); s.selectAllChildren(box); return; }
  if (count === 2 && host.kind(n) === 3) { const [a, b] = wordIn(host.data(n), i); s.setBaseAndExtent(n, a, n, b); return; }
  if (flags(p).shiftKey && s.rangeCount > 0) s.extend(n, i); else s.collapse(n, i);
  pointer.drag = { field: null, from: [loose(s.anchorNode), s.anchorOffset] };
};
const dragTo = (p) => {
  if (pointer.drag.slider) { const e = firm(pointer.drag.slider); if (e !== null && host.isInPage(e) && isSlider(e)) slideTo(e, p); return; }
  const { field, from } = pointer.drag, e = firm(field);
  if (field !== null) { if (e === null || !host.isInPage(e)) return; const at = spotAt(e, p.x, p.y); spanTo(e, Math.min(from, at), Math.max(from, at), at < from); return; }
  const n = firm(from[0]); if (n === null || !host.isInPage(n)) return;
  const by = host.outerOf(n), at = host.caretAt(p.x - by.x, p.y - by.y, host.ownerOf(n)); if (at !== null) window.getSelection().setBaseAndExtent(n, Math.min(from[1], host.kind(n) === 3 ? host.data(n).length : host.children(n).length), at[0], at[1]);
};

// Fingers. Each belongs to what it came down on until it is lifted, and tells of itself as a pointer before it does as a touch.

const fingers = new Map(); let pointers = 1;
const touchOf = (f) => { const by = host.outerOf(f.target), s = host.scrollOf(f.target), x = f.x - by.x, y = f.y - by.y; return new window.Touch({ identifier: f.id, target: f.target, clientX: x, clientY: y, screenX: f.x, screenY: f.y, pageX: x + s.x, pageY: y + s.y }); };
const touch = (type, changed, p, target = changed[0].target) => {
  const on = [...fingers.values()].filter((f) => !changed.includes(f) || !/end|cancel/.test(type));
  return host.dispatch(target, host.trust(new window.TouchEvent(type, { bubbles: true, cancelable: type !== "touchcancel", composed: true, view: windowOf(target), touches: on.map(touchOf), targetTouches: on.filter((f) => f.target === target).map(touchOf), changedTouches: changed.map(touchOf), ...flags(p) })));
};
const point = (f, type, p, more = {}) => mouse(f.target, type, { x: f.x, y: f.y, modifiers: p.modifiers, pointerType: "touch", buttons: /up|out|leave|cancel/.test(type) ? 0 : 1 }, { pointerId: f.pointer, isPrimary: f.isFirst, ...more });
const around = (f, type, p) => { for (const target of type === "pointerenter" ? path(f.target).reverse() : path(f.target)) point({ ...f, target }, type, p, { bubbles: false, cancelable: false }); };
const press = (id, t, p) => {
  const f = { id, target: host.deepAt(t.x, t.y).e ?? document.documentElement, x: t.x, y: t.y, from: t, pointer: ++pointers, isFirst: fingers.size === 0, isTap: fingers.size === 0, isHushed: false };
  for (const other of fingers.values()) other.isTap = false;
  fingers.set(id, f); point(f, "pointerover", p); around(f, "pointerenter", p); f.isHushed = !point(f, "pointerdown", p); if (!touch("touchstart", [f], p)) f.isTap = false;
};
const lift = (f, p) => {
  const isEnd = p.type === "touchEnd"; point(f, isEnd ? "pointerup" : "pointercancel", p, isEnd ? {} : { cancelable: false }); point(f, "pointerout", p); around(f, "pointerleave", p);
  const go = touch(isEnd ? "touchend" : "touchcancel", [f], p); fingers.delete(f.id); if (!isEnd || !go || !f.isTap) return;
  for (const type of ["mousePressed", "mouseReleased"]) input["Input.dispatchMouseEvent"]({ type, x: f.from.x, y: f.from.y, modifiers: p.modifiers, button: "left", clickCount: 1, pointerType: "touch", isTap: true, isHushed: f.isHushed });
};
/** A finger that goes further than this does not tap. */
const SLIP = 15;
const input = {
  "Input.dispatchMouseEvent"(p) {
    const target = moveTo(p);
    if (p.type === "mouseMoved") { mouse(target, "pointermove", p); const go = mouse(target, "mousemove", p); if (pointer.drag !== null && go) { if (p.buttons === undefined ? p.button === "left" : p.buttons & 1) dragTo(p); else pointer.drag = null; } }
    else if (p.type === "mousePressed") {
      pointer.down = target; host.onPress(false); host.setActive(target); const go = mouse(target, "pointerdown", p) & mouse(target, "mousedown", p); const by = host.outerOf(target); host.dismiss(target, p.x - by.x, p.y - by.y);
      pointer.drag = null; if (go) { const e = focusFrom(target); if (p.button === "left" || p.button === undefined) pressAt(target, e, p); }
      if (p.button === "right") mouse(target, "contextmenu", p);
    } else if (p.type === "mouseReleased") {
      host.setActive(null); const { slider, was } = pointer.drag ?? {}, slid = firm(slider); pointer.drag = null; if (slid !== null && slid.value !== was) host.fire(slid, "change", { bubbles: true });
      mouse(target, "pointerup", { ...p, buttons: 0 }); mouse(target, "mouseup", { ...p, buttons: 0 });
      const down = pointer.down; pointer.down = null; const at = down === null || !host.isInPage(down) || !host.isInPage(target) ? null : nearestCommon(down, target);
      if (at !== null) { if (p.button === "left" || p.button === undefined) { mouse(at, "click", { ...p, buttons: 0 }); if (p.clickCount === 2) mouse(at, "dblclick", { ...p, buttons: 0 }); } else if (p.button !== "none") mouse(at, "auxclick", { ...p, buttons: 0 }); }
    } else if (p.type === "mouseWheel") { if (mouse(target, "wheel", p, { deltaX: p.deltaX ?? 0, deltaY: p.deltaY ?? 0, deltaMode: 0 })) scrollBy(target, p.deltaX ?? 0, p.deltaY ?? 0); }
    return {};
  },
  "Input.dispatchTouchEvent"(p) {
    if (!/^touch(Start|Move|End|Cancel)$/.test(p.type)) refuse("Invalid touch event type");
    if (/End|Cancel/.test(p.type)) { for (const f of [...fingers.values()]) lift(f, p); return {}; }
    const moved = [];
    for (const [i, t] of p.touchPoints.entries()) {
      const id = t.id ?? i, f = fingers.get(id); if (f === undefined) { press(id, t, p); continue; }
      if (f.x === t.x && f.y === t.y) continue;
      f.x = t.x; f.y = t.y; if (Math.hypot(f.x - f.from.x, f.y - f.from.y) > SLIP) f.isTap = false; point(f, "pointermove", p); moved.push(f);
    }
    // Each element hears of all of them.
    for (const target of new Set(moved.map((f) => f.target))) touch("touchmove", moved, p, target);
    return {};
  },
  "Input.emulateTouchFromMouseEvent"(p) { return input["Input.dispatchMouseEvent"](p); },
  "Input.dispatchKeyEvent"(p) {
    host.onPress(true);
    const target = host.focusedElement() ?? document.body ?? document.documentElement, key = p.key ?? p.text ?? "", init = { bubbles: true, cancelable: true, composed: true, view: windowOf(target), key, code: p.code ?? "", location: p.location ?? 0, repeat: !!p.autoRepeat, isComposing: editing.isComposing(), keyCode: p.windowsVirtualKeyCode ?? 0, which: p.windowsVirtualKeyCode ?? 0, ...flags(p) };
    const send = (type, more) => host.dispatch(target, host.trust(new window.KeyboardEvent(type, { ...init, ...more })));
    if (p.type === "keyUp") { send("keyup"); if (key === " " && isHtml(target, "button", "input") && /^(button|submit|reset|checkbox|radio)$/.test(target.type)) target.click(); return {}; }
    if (p.type !== "char" && !send("keydown")) return {};
    const text = p.text ?? "", focus = host.focusedElement() ?? target, isEdit = Object.hasOwn(EDITS, key), named = p.commands?.length ? p.commands.map((c) => c.replace(/:$/, "")) : SHORTCUTS[`${init.metaKey || init.ctrlKey ? "Ctrl+" : ""}${init.shiftKey ? "Shift+" : ""}${key.toLowerCase()}`];
    if (named !== undefined && !init.altKey) { editing.stopComposing(); for (const c of [named].flat()) if (c === "insertNewline") enter(focus, {}); else editing.command(focus, c); return {}; }
    if (isSlider(focus) && !(init.ctrlKey || init.altKey || init.metaKey) && slideBy(focus, key)) return {};
    if (key in SCROLLS && isIdle(focus) && !(init.shiftKey || init.ctrlKey || init.altKey || init.metaKey)) { scrollBy(focus, ...SCROLLS[key]); return {}; }
    if (isEdit) { editing.stopComposing(); EDITS[key](focus, init); return {}; }
    if (text !== "" && !init.ctrlKey && !init.metaKey) { editing.stopComposing(); const code = text === "\r" ? 13 : text.codePointAt(0); if (!send("keypress", { keyCode: code, charCode: code, which: code })) return {}; if (text === "\r" || text === "\n") enter(focus, init); else if (text === " " && isIdle(focus)) { if (!isHtml(focus, "button", "summary")) scrollBy(focus, 0, init.shiftKey ? (h) => -page(h) : page); } else editing.insertText(focus, text); }
    return {};
  },
  "Input.insertText"(p) { editing.insertText(host.focusedElement() ?? document.body, p.text); return {}; },
  "Input.imeSetComposition"(p) { editing.compose(host.focusedElement() ?? document.body, p.text); return {}; },
  "Input.setIgnoreInputEvents"() { return {}; },
  "Input.setInterceptDrags"() { return {}; },
};
const enter = (e, init) => {
  if (isHtml(e, "input")) { if (isField(e)) editing.announceBreak(e); host.commit(e); if (/^(checkbox|radio)$/.test(e.type) || !/^(submit|image|reset|button|file)$/.test(e.type)) host.submitImplicitly(e); else e.click(); return; }
  if (isHtml(e, "button", "a", "summary")) { e.click(); return; }
  editing.breakUp(e, init.shiftKey);
};
/** What keys together with Ctrl, or Cmd, do. */
const SHORTCUTS = Object.assign(Object.create(null), { "Ctrl+a": "selectAll", "Ctrl+c": "copy", "Ctrl+x": "cut", "Ctrl+v": "paste", "Ctrl+Shift+v": "pasteAndMatchStyle", "Ctrl+z": "undo", "Ctrl+y": "redo", "Ctrl+Shift+z": "redo", "Ctrl+b": "toggleBold", "Ctrl+i": "toggleItalic", "Ctrl+u": "toggleUnderline" });
const deletes = (i) => i.metaKey ? "lineboundary" : i.ctrlKey || i.altKey ? "word" : "character";
const unitOf = (step, init) => Math.abs(step) > 1 ? init.ctrlKey ? "documentboundary" : "lineboundary" : init.metaKey ? "lineboundary" : init.altKey || init.ctrlKey ? "word" : "character";
const walkCaret = (e, step, init) => {
  if (isField(e)) { stepIn(e, init, step < 0 ? -1 : 1, unitOf(step, init)); return; }
  if (boxOf(e) !== null) place(boxOf(e)); else if (!init.shiftKey) return;
  host.moveCaret(window.getSelection(), init.shiftKey, step < 0 ? -1 : 1, unitOf(step, init));
};
/** The same in a field, whose text is one string. */
const stepIn = (e, init, by, unit) => {
  const text = textOf(e), [a, b] = spanOf(e), isBack = host.caret.get(e)?.[2] === "backward", from = isBack ? b : a, now = isBack ? a : b;
  let to = !init.shiftKey && a !== b ? by < 0 ? a : b : now; if (unit !== "character" || init.shiftKey || a === b) to = stepFrom(text, to, by, unit);
  to = Math.max(0, Math.min(text.length, to)); if (init.shiftKey) spanTo(e, Math.min(from, to), Math.max(from, to), to < from); else spanTo(e, to, to);
};
const arrows = (e, by, init) => { if (isHtml(e, "textarea") || isField(e) && e.type !== "number") stepIn(e, init, by, init.metaKey || isHtml(e, "input") ? "documentboundary" : "line"); else if (boxOf(e) !== null) { place(boxOf(e)); host.moveCaret(window.getSelection(), init.shiftKey, by, init.metaKey ? "documentboundary" : init.altKey ? "paragraph" : "line"); } else if (isHtml(e, "select")) { const next = e.selectedIndex + by; if (next >= 0 && next < e.options.length) { e.selectedIndex = next; host.fire(e, "input", { bubbles: true }); host.fire(e, "change", { bubbles: true }); } } else if (isHtml(e, "input") && e.type === "number") { by < 0 ? e.stepUp() : e.stepDown(); host.fire(e, "input", { bubbles: true }); } };
/** How far keys scroll, across and down, where they have nothing to edit. */
const FAR = 1e7, page = (h) => Math.max(1, Math.floor(h * 0.875));
const SCROLLS = Object.assign(Object.create(null), { Home: [0, -FAR], End: [0, FAR], PageUp: [0, (h) => -page(h)], PageDown: [0, page], ArrowUp: [0, -40], ArrowDown: [0, 40], ArrowLeft: [-40, 0], ArrowRight: [40, 0] });
const isIdle = (e) => !isHtml(e, "input", "textarea", "select") && boxOf(e) === null;
const EDITS = Object.assign(Object.create(null), {
  Backspace: (e, i) => editing.erase(e, -1, deletes(i)), Delete: (e, i) => editing.erase(e, 1, deletes(i)), ArrowLeft: (e, i) => walkCaret(e, -1, i), ArrowRight: (e, i) => walkCaret(e, 1, i), Home: (e, i) => walkCaret(e, -Infinity, i), End: (e, i) => walkCaret(e, Infinity, i), ArrowUp: (e, i) => arrows(e, -1, i), ArrowDown: (e, i) => arrows(e, 1, i),
  Escape: () => { host.escape(); },
  Tab: (e, init) => { const all = host.query(host.ownerOf(e), "a[href], button, input, select, textarea, summary, iframe, [tabindex], [contenteditable]", true).filter((x) => host.canFocus(x) || host.hasAttr(x, "tabindex") && !(parseInt(attr(x, "tabindex")) < 0)).filter((x) => { const r = host.rectOf(x); return r.width > 0 || r.height > 0; }); const at = all.indexOf(e), next = all[init.shiftKey ? (at <= 0 ? all.length - 1 : at - 1) : (at + 1) % all.length]; if (next) { next.focus(); if (isField(next)) next.select(); } },
});

// Accessibility

const { roleOf, nameOf, isHidden } = host.a11y;
const axNode = (e, kids, parent) => {
  const role = roleOf(e) ?? (isHtml(e, "iframe") ? "Iframe" : "generic"), properties = [], add = (name, type, value) => properties.push({ name, value: { type, value } });
  if (host.canFocus(e) || host.hasAttr(e, "tabindex")) add("focusable", "booleanOrUndefined", true); if (host.focusedElement() === e) add("focused", "booleanOrUndefined", true);
  if (/^h[1-6]$/.test(host.name(e)) || attr(e, "aria-level")) add("level", "integer", +(attr(e, "aria-level") ?? host.name(e)[1]));
  if (e.disabled === true || attr(e, "aria-disabled") === "true") add("disabled", "boolean", true); if (e.required === true || attr(e, "aria-required") === "true") add("required", "boolean", true); if (e.readOnly === true) add("readonly", "boolean", true);
  if (isHtml(e, "input") && /^(checkbox|radio)$/.test(e.type)) add("checked", "tristate", String(e.checked)); else if (attr(e, "aria-checked") !== null) add("checked", "tristate", attr(e, "aria-checked"));
  for (const k of ["expanded", "selected", "pressed", "modal"]) if (attr(e, "aria-" + k) !== null) add(k, k === "pressed" ? "tristate" : "booleanOrUndefined", k === "pressed" ? attr(e, "aria-" + k) : attr(e, "aria-" + k) === "true"); if (isHtml(e, "option") && e.selected) add("selected", "booleanOrUndefined", true); if (isHtml(e, "a") && e.href) add("url", "string", e.href);
  const out = { nodeId: String(idOf(e)), ignored: role === "generic" || role === "none" || role === "presentation", role: { type: "role", value: role }, name: { type: "computedString", value: nameOf(e) }, properties, childIds: kids.map((k) => k.nodeId), backendDOMNodeId: idOf(e) };
  if (isField(e) || isHtml(e, "select")) out.value = { type: "string", value: e.value }; const d = attr(e, "aria-description") ?? (attr(e, "title") && attr(e, "title") !== out.name.value ? attr(e, "title") : null); if (d) out.description = { type: "computedString", value: d };
  if (parent) out.parentId = String(idOf(parent)); return out;
};
const axTree = (root, deep = Infinity) => {
  const out = [];
  const walk = (n, parent, depth) => {
    if (host.kind(n) === 3) { const text = host.data(n).replace(/\s+/g, " "); if (text.trim() === "") return null; const node = { nodeId: String(idOf(n)), ignored: false, role: { type: "internalRole", value: "StaticText" }, name: { type: "computedString", value: text }, properties: [], childIds: [], backendDOMNodeId: idOf(n), parentId: String(idOf(parent)) }; out.push(node); return node; }
    if (host.kind(n) !== 1 || isHidden(n)) return null; const at = out.length; out.push(null); const kids = []; if (depth < deep) for (const c of host.shown(n)) { const k = walk(c, n, depth + 1); if (k) kids.push(k); }
    return out[at] = axNode(n, kids, parent);
  };
  if (host.kind(root) === 9) {
    const top = root.documentElement, kids = []; out.push(null); if (top !== null) for (const c of host.childrenOf(top)) { const k = walk(c, root, 1); if (k) kids.push(k); } out[0] = { nodeId: String(idOf(root)), ignored: false, role: { type: "internalRole", value: "RootWebArea" }, name: { type: "computedString", value: root.title }, properties: [{ name: "focusable", value: { type: "booleanOrUndefined", value: true } }], childIds: kids.map((k) => k.nodeId), backendDOMNodeId: idOf(root), frameId: frameName(root === document ? undefined : host.shownAround(root)) }; } else walk(root, above(root), 0);
  return out;
};
const accessibility = {
  "Accessibility.getFullAXTree"(p) { return { nodes: axTree(frameNamed(p.frameId)?.document ?? document, p.depth ?? Infinity) }; },
  "Accessibility.getPartialAXTree"(p) { return { nodes: axTree(nodeOf(p), p.fetchRelatives === false ? 0 : 1) }; },
  "Accessibility.getRootAXNode"(p) { return { node: axTree(frameNamed(p.frameId)?.document ?? document, 0)[0] }; },
  "Accessibility.queryAXTree"(p) { const n = p.nodeId === undefined && p.backendNodeId === undefined && p.objectId === undefined ? document : nodeOf(p); return { nodes: axTree(n).filter((x) => !x.ignored && (p.role === undefined || x.role.value === p.role) && (p.accessibleName === undefined || x.name.value === p.accessibleName)) }; },
};

/** What is done over a frame of another origin, or typed while it has the focus, belongs to the page in it. */
let touched;
const passOn = (method, p) => {
  const isTouch = method === "Input.dispatchTouchEvent", at = isTouch ? p.touchPoints[0] : p, isPointer = isTouch || p.x !== undefined;
  if (at === undefined) { const f = touched; touched = undefined; if (f !== undefined) ask("input", { window: f.number, method, params: p }); return f !== undefined; }
  const e = isPointer ? host.deepAt(at.x, at.y).e : host.focusedElement(), f = host.farFrame(e); if (isTouch) touched = f; if (f === undefined) return false;
  if (isPointer) { const r = rectIn(e), move = (q) => ({ ...q, x: q.x - r.x - e.clientLeft, y: q.y - r.y - e.clientTop }); p = isTouch ? { ...p, touchPoints: p.touchPoints.map(move) } : move(p); }
  ask("input", { window: f.number, method, params: p }); return true;
};

const COMMANDS = Object.assign(Object.create(null), runtime, dom, input, accessibility);
// For agent.js, which adds its own.
host.commands = COMMANDS; host.Refused = Refused;
/** Scripts that look at pictures once wait for those that nobody has fetched yet: the page has loaded, so in Chrome they are all there. */
const ABOUT_PICTURES = /\bnatural(Width|Height)\b|\.complete\b/;
const looksAtPictures = (method, json) => (method === "Runtime.evaluate" || method === "Runtime.callFunctionOn") && json.length < 50000 && ABOUT_PICTURES.test(json);
host.setHook("command", (method, json, ticket) => {
  const own = world;
  if (looksAtPictures(method, json) && host.awaitImages(() => { world = own; const text = carryOut(method, json, ticket); if (text) host.request("reply", JSON.stringify({ ticket, text })); })) { world = undefined; return ""; }
  return carryOut(method, json, ticket);
});
/** While a dialog is open or a picture is on its way, commands go on, and what they are for is not what the script that waits was for. */
for (const name of ["dialog", "waitForImage"]) { const wait = host[name]; host[name] = (...about) => { const own = world; try { return wait(...about); } finally { world = own; } }; }
/** The answer to a command, or `""` if it comes later: when a promise is settled, or because a dialog has kept it waiting. */
const carryOut = (method, json, ticket) => { const before = host.waited, text = perform(method, json, ticket); if (!text || host.waited === before) return text; host.request("reply", JSON.stringify({ ticket, text })); return ""; };
const perform = (method, json, ticket) => {
  const run = COMMANDS[method]; if (run === undefined) { world = undefined; return null; }
  try { const p = JSON.parse(json); if (method.startsWith("Input.") && passOn(method, p)) return '{"result":{}}'; const r = run(p, ticket); return r === undefined ? "" : JSON.stringify({ result: r }); }
  catch (e) { if (e instanceof Refused) return JSON.stringify({ error: { code: e.code, message: e.message } }); return JSON.stringify({ error: { code: -32000, message: String(e?.message ?? e) } }); }
  finally { world = undefined; }
};
/** The next command is for a frame. */
host.setHook("inFrame", (n) => { const f = host.shownFrame(n); world = f === undefined ? undefined : host.worldIn(f.document); });
host.setHook("goFrame", (n, url) => { const f = host.shownFrame(n); if (f !== undefined) host.goFrame(f, url); });

// Frames that are a part of the page. A debugger may have scripts and functions of its own in each of them.
let firsts = []; const bound = new Set();
host.setHook("firsts", (json) => { firsts = JSON.parse(json); });
host.onBinding = (name) => { bound.add(name); };
host.onWorld = (g) => {
  const f = host.frameBehind(g); for (const name of bound) host.bind(name, g, f.number);
  for (const text of firsts) try { host.load(text, "", g); } catch (e) { host.reportIn(g, e); }
};
host.onFrame = (f, what) => {
  const { frame } = host.infoOf(host.ownerOf(f.element));
  ask("frameSeen", { what, window: f.number, parent: frame?.number ?? 0, url: f.url, name: attr(f.element, "name") || (attr(f.element, "id") ?? "") });
  if (what === "here" && (firsts.length > 0 || bound.size > 0)) host.worldIn(f.document);
};
host.setHook("debug", (json) => { Object.assign(setup, JSON.parse(json)); host.showFrames(); });
/** A page asks for files, which it may only after somebody has pressed something. Nobody sits here to choose
 *  them, but a client may have some. */
host.onFilesWanted = (e) => { if (!host.isPressed()) return; const d = host.ownerOf(e); ask("event", { method: "Page.fileChooserOpened", params: { frameId: frameName(d === document ? undefined : host.shownAround(d)), mode: e.multiple ? "selectMultiple" : "selectSingle", backendNodeId: idOf(e) } }); };
/** Finds the file input a debugger names, so that Blood can hand files to it. */
host.setHook("fileInput", (json) => { try { const n = nodeOf(JSON.parse(json)); return isHtml(n, "input") && n.type === "file" ? n : null; } catch { return null; } });
host.onUncaught = (error) => { ask("exception", failure(error, { preview: true })); };
})
