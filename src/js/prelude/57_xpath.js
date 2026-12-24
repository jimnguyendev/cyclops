// XPath 1.0: `document.evaluate`, `XPathEvaluator`, `XPathExpression` and `XPathResult`.
//
// An expression is read once into a tree of functions of (node, position, size). A node set is an
// array in document order without repeats; inside a step, nodes are in the order of the axis.
(function (host, window) {
"use strict";
const { platform, fault, field, isObject, mix } = host;
const HTML = "http://www.w3.org/1999/xhtml";
const build = () => {

// Values

const stringOf = (n) => { const t = n.nodeType; return t === 9 ? n.documentElement?.textContent ?? "" : t === 2 ? n.value : t === 1 || t === 11 ? n.textContent : n.data ?? ""; };
const numberText = (n) => {
  const t = String(n), at = t.indexOf("e");
  if (at < 0) return t;
  // XPath has no exponents, so the digits are written out.
  const digits = t.slice(0, at).replace(/[-.]/g, ""), e = +t.slice(at + 1), sign = n < 0 ? "-" : "";
  return e < 0 ? `${sign}0.${"0".repeat(-e - 1)}${digits}` : sign + digits.padEnd(e + 1, "0");
};
const str = (v) => typeof v === "string" ? v : typeof v === "number" ? numberText(v) : typeof v === "boolean" ? String(v) : v.length ? stringOf(v[0]) : "";
const num = (v) => typeof v === "number" ? v : typeof v === "boolean" ? +v : /^[\t\n\r ]*-?(\d+(\.\d*)?|\.\d+)[\t\n\r ]*$/.test(v = str(v)) ? +v : NaN;
const bool = (v) => typeof v === "number" ? v !== 0 && v === v : typeof v === "boolean" ? v : v.length > 0;
const nodes = (v) => { if (!Array.isArray(v)) throw new TypeError("Failed to execute 'evaluate': The value is not a node set."); return v; };
const order = (a, b) => a === b ? 0 : a.compareDocumentPosition(b) & 4 ? -1 : 1;
const sorted = (list) => {
  if (list.length < 2) return list;
  const all = [...new Set(list)];
  for (let i = 1; i < all.length; i++) if (order(all[i - 1], all[i]) > 0) return all.sort(order);
  return all;
};

// Comparing: a node set equals something if any of its nodes does.

const TESTS = { "=": (a, b) => a === b, "!=": (a, b) => a !== b, "<": (a, b) => a < b, "<=": (a, b) => a <= b, ">": (a, b) => a > b, ">=": (a, b) => a >= b };
const compare = (op, a, b) => {
  const test = TESTS[op], equality = op === "=" || op === "!=";
  if (Array.isArray(a) && Array.isArray(b)) { const right = b.map(stringOf); return a.some((n) => { const x = stringOf(n); return right.some((y) => equality ? test(x, y) : test(num(x), num(y))); }); }
  if (Array.isArray(a) || Array.isArray(b)) {
    const left = Array.isArray(a), set = left ? a : b, other = left ? b : a;
    if (typeof other === "boolean") { const x = bool(set); return equality ? test(x, other) : left ? test(+x, +other) : test(+other, +x); }
    return set.some((n) => { let x = stringOf(n), y = other; if (!equality || typeof other === "number") { x = num(x); y = num(other); } return left ? test(x, y) : test(y, x); });
  }
  if (!equality) return test(num(a), num(b));
  if (typeof a === "boolean" || typeof b === "boolean") return test(bool(a), bool(b));
  if (typeof a === "number" || typeof b === "number") return test(num(a), num(b));
  return test(a, b);
};

// Axes: the nodes to look at, nearest first.

const up = (n) => n.nodeType === 2 ? n.ownerElement : n.parentNode;
const kids = (n, out) => { if (n.nodeType !== 2) for (let c = n.firstChild; c !== null; c = c.nextSibling) if (c.nodeType !== 10) out.push(c); return out; };
const below = (n, out) => { if (n.nodeType !== 2) for (let c = n.firstChild; c !== null; c = c.nextSibling) if (c.nodeType !== 10) { out.push(c); below(c, out); } return out; };
const siblings = (n, step) => { const out = []; if (n.nodeType !== 2) for (let c = n[step]; c !== null; c = c[step]) if (c.nodeType !== 10) out.push(c); return out; };
const AXES = {
  child: (n) => kids(n, []),
  descendant: (n) => below(n, []),
  "descendant-or-self": (n) => below(n, [n]),
  self: (n) => [n],
  parent: (n) => { const p = up(n); return p === null ? [] : [p]; },
  ancestor: (n) => { const out = []; for (let p = up(n); p !== null; p = up(p)) out.push(p); return out; },
  "ancestor-or-self": (n) => [n, ...AXES.ancestor(n)],
  "following-sibling": (n) => siblings(n, "nextSibling"),
  "preceding-sibling": (n) => siblings(n, "previousSibling"),
  following: (n) => {
    const out = [];
    if (n.nodeType === 2) { n = n.ownerElement; if (n === null) return out; below(n, out); }
    for (; n !== null; n = n.parentNode) for (const s of siblings(n, "nextSibling")) { out.push(s); below(s, out); }
    return out;
  },
  preceding: (n) => {
    const out = [];
    if (n.nodeType === 2) n = n.ownerElement;
    for (; n !== null; n = n.parentNode) for (const s of siblings(n, "previousSibling")) out.push(...below(s, [s]).reverse());
    return out;
  },
  attribute: (n) => n.nodeType === 1 ? n.getAttributeNames().filter((a) => a !== "xmlns" && !a.startsWith("xmlns:")).map((a) => n.getAttributeNode(a)).filter(Boolean) : [],
  namespace: () => [],
};
const REVERSE = new Set(["ancestor", "ancestor-or-self", "preceding", "preceding-sibling"]);

// Functions: name -> [fewest arguments, most, (context node, position, size, ...values)]

const space = /[\t\n\r ]+/g;
const trim = (s) => s.replace(space, " ").replace(/^ | $/g, "");
const named = (list, node) => list === undefined ? node : nodes(list)[0];
const expanded = (n) => n && (n.nodeType === 1 || n.nodeType === 2 || n.nodeType === 7);
const text = (v, node) => v === undefined ? stringOf(node) : str(v);
const FUNCTIONS = {
  last: [0, 0, (c, p, s) => s], position: [0, 0, (c, p) => p], true: [0, 0, () => true], false: [0, 0, () => false],
  count: [1, 1, (c, p, s, v) => nodes(v).length],
  id: [1, 1, (c, p, s, v) => { const doc = c.ownerDocument ?? c, ids = (Array.isArray(v) ? v.map(stringOf).join(" ") : str(v)).split(space).filter(Boolean); return sorted(ids.map((i) => doc.getElementById(i)).filter(Boolean)); }],
  "local-name": [0, 1, (c, p, s, v) => { const n = named(v, c); return expanded(n) ? n.localName ?? n.target : ""; }],
  "namespace-uri": [0, 1, (c, p, s, v) => { const n = named(v, c); return expanded(n) ? n.namespaceURI ?? "" : ""; }],
  name: [0, 1, (c, p, s, v) => { const n = named(v, c); return !expanded(n) ? "" : n.prefix ? `${n.prefix}:${n.localName}` : n.localName ?? n.target; }],
  string: [0, 1, (c, p, s, v) => text(v, c)],
  concat: [2, 99, (c, p, s, ...v) => v.map(str).join("")],
  "starts-with": [2, 2, (c, p, s, a, b) => str(a).startsWith(str(b))],
  contains: [2, 2, (c, p, s, a, b) => str(a).includes(str(b))],
  "substring-before": [2, 2, (c, p, s, a, b) => { a = str(a); const i = a.indexOf(str(b)); return i < 0 ? "" : a.slice(0, i); }],
  "substring-after": [2, 2, (c, p, s, a, b) => { a = str(a); b = str(b); const i = a.indexOf(b); return i < 0 ? "" : a.slice(i + b.length); }],
  substring: [2, 3, (c, p, s, a, from, length) => { a = str(a); const x = Math.round(num(from)), y = length === undefined ? Infinity : x + Math.round(num(length)); return x !== x || y !== y ? "" : a.slice(Math.max(0, x - 1), Math.max(0, y - 1)); }],
  "string-length": [0, 1, (c, p, s, v) => [...text(v, c)].length],
  "normalize-space": [0, 1, (c, p, s, v) => trim(text(v, c))],
  translate: [3, 3, (c, p, s, a, from, to) => { const f = [...str(from)], t = [...str(to)]; let out = ""; for (const ch of str(a)) { const i = f.indexOf(ch); out += i < 0 ? ch : t[i] ?? ""; } return out; }],
  boolean: [1, 1, (c, p, s, v) => bool(v)], not: [1, 1, (c, p, s, v) => !bool(v)],
  lang: [1, 1, (c, p, s, v) => { const want = str(v).toLowerCase(); for (let n = c; n !== null; n = up(n)) { if (n.nodeType !== 1) continue; const has = n.getAttribute("xml:lang"); if (has !== null) return has.toLowerCase() === want || has.toLowerCase().startsWith(want + "-"); } return false; }],
  number: [0, 1, (c, p, s, v) => num(v === undefined ? stringOf(c) : v)],
  sum: [1, 1, (c, p, s, v) => nodes(v).reduce((a, n) => a + num(stringOf(n)), 0)],
  floor: [1, 1, (c, p, s, v) => Math.floor(num(v))], ceiling: [1, 1, (c, p, s, v) => Math.ceil(num(v))], round: [1, 1, (c, p, s, v) => Math.round(num(v))],
};

// Reading an expression

const TOKEN = /[\t\n\r ]*(?:(\d+(?:\.\d*)?|\.\d+)|("[^"]*"|'[^']*')|(\/\/|::|\.\.|!=|<=|>=|[()[\]@,|+\-=<>/.$*])|([\p{L}_][\p{L}\p{N}\p{M}_.\-\u00b7]*(?::(?:\*|[\p{L}_][\p{L}\p{N}\p{M}_.\-\u00b7]*))?))/uy;
const OPERATORS = new Set(["@", "::", "(", "[", ",", "and", "or", "mod", "div", "*", "/", "//", "|", "+", "-", "=", "!=", "<", "<=", ">", ">="]);
const compile = (source, resolver) => {
  const bad = () => { throw fault("SyntaxError", `Failed to execute 'evaluate' on 'Document': The string '${source}' is not a valid XPath expression.`); };
  const tokens = [];
  const end = source.replace(/[\t\n\r ]+$/, "").length;
  for (TOKEN.lastIndex = 0; TOKEN.lastIndex < end;) {
    const m = TOKEN.exec(source) ?? bad();
    const [, number, literal, sign, name] = m, last = tokens.at(-1);
    // After an operand, `*` multiplies and a name is an operator.
    const operand = last !== undefined && !last.op;
    let t;
    if (number !== undefined) t = { number: +number };
    else if (literal !== undefined) t = { literal: literal.slice(1, -1) };
    else if (sign !== undefined) t = sign === "*" && !operand ? { name: "*" } : { sign, op: OPERATORS.has(sign) };
    else if (operand) { if (name !== "and" && name !== "or" && name !== "mod" && name !== "div") bad(); t = { sign: name, op: true }; }
    else t = { name };
    tokens.push(t);
  }
  let at = 0;
  const sign = () => tokens[at]?.sign;
  const take = (s) => { if (sign() !== s) return false; at++; return true; };
  const want = (s) => { if (!take(s)) bad(); };

  const namespace = (prefix) => {
    if (prefix === "xml") return "http://www.w3.org/XML/1998/namespace";
    const found = typeof resolver === "function" ? resolver(prefix) : resolver?.lookupNamespaceURI?.(prefix);
    if (!found) throw fault("NamespaceError", `Failed to execute 'evaluate' on 'Document': The string '${source}' contains unresolvable namespaces.`);
    return String(found);
  };
  /** The test of a step: does this node of the axis belong? */
  const nodeTest = (axis) => {
    const t = tokens[at++], name = t?.name ?? bad(), principal = axis === "attribute" ? 2 : 1;
    if (sign() === "(") {
      at++;
      let target;
      if (name === "processing-instruction" && tokens[at]?.literal !== undefined) target = tokens[at++].literal;
      want(")");
      if (name === "node") return null;
      if (name === "text") return (n) => n.nodeType === 3 || n.nodeType === 4;
      if (name === "comment") return (n) => n.nodeType === 8;
      if (name === "processing-instruction") return (n) => n.nodeType === 7 && (target === undefined || n.target === target);
      return bad();
    }
    if (name === "*") return (n) => n.nodeType === principal;
    const colon = name.indexOf(":"), local = name.slice(colon + 1), uri = colon < 0 ? null : namespace(name.slice(0, colon));
    if (local === "*") return (n) => n.nodeType === principal && n.namespaceURI === uri;
    const lower = local.toLowerCase();
    return (n) => {
      if (n.nodeType !== principal) return false;
      // As in browsers: on an HTML page, names of HTML elements and their attributes ignore case.
      const e = principal === 2 ? n.ownerElement : n;
      if (uri === null && e !== null && e.namespaceURI === HTML && host.isHtmlDocument(e.ownerDocument)) return n.localName === lower && (principal === 1 || n.namespaceURI === null);
      return n.localName === local && n.namespaceURI === uri;
    };
  };
  const predicates = () => { const out = []; while (take("[")) { out.push(expr()); want("]"); } return out; };
  const filter = (list, tests) => {
    for (const test of tests) { const kept = []; for (let i = 0; i < list.length; i++) { const v = test(list[i], i + 1, list.length); if (typeof v === "number" ? v === i + 1 : bool(v)) kept.push(list[i]); } list = kept; }
    return list;
  };
  const step = () => {
    if (take(".")) return { axis: "self", test: null, tests: [] };
    if (take("..")) return { axis: "parent", test: null, tests: [] };
    let axis = "child";
    if (take("@")) axis = "attribute";
    else if (tokens[at + 1]?.sign === "::") { axis = tokens[at].name; if (!Object.hasOwn(AXES, axis)) bad(); at += 2; }
    const test = nodeTest(axis), from = at, tests = predicates();
    // Whether a predicate may depend on the place of a node among its neighbours.
    let depth = 0, positional = false;
    for (let i = from; i < at; i++) {
      const t = tokens[i];
      if (t.sign === "[" || t.sign === "(") depth++; else if (t.sign === "]" || t.sign === ")") depth--;
      if (t.name === "position" || t.name === "last" || (t.number !== undefined && depth === 1) || (tokens[i - 1]?.sign === "[" && tokens[i + 1]?.sign === "(" && /^(count|sum|number|string-length|floor|ceiling|round)$/.test(t.name)) || (t.sign === "$")) positional = true;
    }
    return { axis, test, tests, positional };
  };
  const walk = (start, steps) => (c, p, s) => {
    let set = nodes(start(c, p, s));
    for (const { axis, test, tests } of steps) {
      const out = [], run = AXES[axis];
      for (const n of set) { let found = run(n); if (test !== null) found = found.filter(test); found = filter(found, tests); for (const x of found) out.push(x); }
      set = set.length > 1 ? sorted(out) : REVERSE.has(axis) ? out.reverse() : out;
    }
    return set;
  };
  /** `a//b` is every `b` below `a`: one walk instead of one for each node, when places do not matter. */
  const DEEP = { axis: "descendant-or-self", test: null, tests: [] };
  const relative = (steps) => {
    for (;;) {
      const next = step();
      const last = steps.at(-1);
      if (last === DEEP && next.axis === "child" && !next.positional) steps[steps.length - 1] = { ...next, axis: "descendant" };
      else steps.push(next);
      if (take("//")) steps.push(DEEP); else if (!take("/")) return steps;
    }
  };
  const startsStep = () => { const t = tokens[at]; if (t === undefined) return false; if (t.sign !== undefined) return t.sign === "." || t.sign === ".." || t.sign === "@"; if (t.name === undefined) return false; return tokens[at + 1]?.sign !== "(" || /^(node|text|comment|processing-instruction)$/.test(t.name); };
  const root = (c) => [(c.nodeType === 2 ? c.ownerElement ?? c : c).getRootNode()];
  const path = () => {
    if (take("/")) return walk(root, startsStep() ? relative([]) : []);
    if (take("//")) return walk(root, relative([DEEP]));
    if (startsStep()) return walk((c) => [c], relative([]));
    let found = primary();
    const tests = predicates();
    if (tests.length) { const inner = found; found = (c, p, s) => filter(nodes(inner(c, p, s)), tests); }
    if (take("//")) return walk(found, relative([DEEP]));
    return take("/") ? walk(found, relative([])) : found;
  };
  const primary = () => {
    const t = tokens[at++] ?? bad();
    if (t.number !== undefined) return () => t.number;
    if (t.literal !== undefined) return () => t.literal;
    if (t.sign === "(") { const inner = expr(); want(")"); return inner; }
    const f = t.name !== undefined && Object.hasOwn(FUNCTIONS, t.name) ? FUNCTIONS[t.name] : bad(), args = [];
    want("(");
    if (!take(")")) { do args.push(expr()); while (take(",")); want(")"); }
    const [least, most, run] = f;
    if (args.length < least || args.length > most) bad();
    return (c, p, s) => run(c, p, s, ...args.map((a) => a(c, p, s)));
  };
  const union = () => {
    let left = path();
    while (take("|")) { const a = left, b = path(); left = (c, p, s) => sorted([...nodes(a(c, p, s)), ...nodes(b(c, p, s))]); }
    return left;
  };
  const unary = () => { if (!take("-")) return union(); const v = unary(); return (c, p, s) => -num(v(c, p, s)); };
  // Binary operators, from the loosest to the tightest.
  const LEVELS = [["or"], ["and"], ["=", "!="], ["<", "<=", ">", ">="], ["+", "-"], ["*", "div", "mod"]];
  const ARITHMETIC = { "+": (a, b) => a + b, "-": (a, b) => a - b, "*": (a, b) => a * b, div: (a, b) => a / b, mod: (a, b) => a % b };
  const binary = (level) => {
    if (level === LEVELS.length) return unary();
    let left = binary(level + 1);
    for (;;) {
      // A `*` here follows an operand, so it was read as a sign and not as a name.
      const op = sign();
      if (!LEVELS[level].includes(op)) return left;
      at++;
      const a = left, b = binary(level + 1), math = ARITHMETIC[op];
      left = op === "or" ? (c, p, s) => bool(a(c, p, s)) || bool(b(c, p, s)) : op === "and" ? (c, p, s) => bool(a(c, p, s)) && bool(b(c, p, s))
        : math ? (c, p, s) => math(num(a(c, p, s)), num(b(c, p, s))) : (c, p, s) => compare(op, a(c, p, s), b(c, p, s));
    }
  };
  const expr = () => binary(0);
  const whole = expr();
  if (at !== tokens.length) bad();
  return whole;
};

// Results

const RESULT = field();
const TYPES = { ANY_TYPE: 0, NUMBER_TYPE: 1, STRING_TYPE: 2, BOOLEAN_TYPE: 3, UNORDERED_NODE_ITERATOR_TYPE: 4, ORDERED_NODE_ITERATOR_TYPE: 5, UNORDERED_NODE_SNAPSHOT_TYPE: 6, ORDERED_NODE_SNAPSHOT_TYPE: 7, ANY_UNORDERED_NODE_TYPE: 8, FIRST_ORDERED_NODE_TYPE: 9 };
const read = (result, types, what) => { const r = RESULT.get(result); if (!types.includes(r.type)) throw new TypeError(`Failed to ${what} on 'XPathResult': The result type is not the one asked for.`); return r; };
class XPathResult {
  constructor() { throw new TypeError("Illegal constructor"); }
  get resultType() { return RESULT.get(this).type; }
  get numberValue() { return read(this, [1], "read the 'numberValue' property").value; }
  get stringValue() { return read(this, [2], "read the 'stringValue' property").value; }
  get booleanValue() { return read(this, [3], "read the 'booleanValue' property").value; }
  get singleNodeValue() { return read(this, [8, 9], "read the 'singleNodeValue' property").value[0] ?? null; }
  get snapshotLength() { return read(this, [6, 7], "read the 'snapshotLength' property").value.length; }
  get invalidIteratorState() { const r = RESULT.get(this); return (r.type === 4 || r.type === 5) && r.changes !== host.changes(); }
  iterateNext() { const r = read(this, [4, 5], "execute 'iterateNext'"); if (r.changes !== host.changes()) throw fault("InvalidStateError", "Failed to execute 'iterateNext' on 'XPathResult': The document has mutated since the result was returned."); return r.value[r.at++] ?? null; }
  snapshotItem(i) { return read(this, [6, 7], "execute 'snapshotItem'").value[i >>> 0] ?? null; }
}
platform(XPathResult, TYPES);

const run = (program, node, type, result) => {
  if (!host.isNode(node) && !(isObject(node) && node.nodeType === 2)) throw new TypeError("Failed to execute 'evaluate': parameter 2 is not of type 'Node'.");
  if (node.nodeType === 10 || node.nodeType === 11) throw fault("NotSupportedError", "Failed to execute 'evaluate' on 'Document': The node provided is of a type that cannot be a context node.");
  let value = program(node, 1, 1);
  type = type >>> 0;
  if (type === 0 || type > 9) type = typeof value === "number" ? 1 : typeof value === "string" ? 2 : typeof value === "boolean" ? 3 : 4;
  if (type === 1) value = num(value); else if (type === 2) value = str(value); else if (type === 3) value = bool(value); else if (!Array.isArray(value)) throw new TypeError("Failed to execute 'evaluate' on 'Document': The result is not a node set, and therefore cannot be converted to the desired type.");
  const out = RESULT.has(result) ? result : host.create(XPathResult.prototype);
  RESULT.set(out, { type, value, at: 0, changes: host.changes() });
  return out;
};

const PROGRAM = field();
class XPathExpression {
  constructor() { throw new TypeError("Illegal constructor"); }
  evaluate(contextNode, type = 0, result = null) { return run(PROGRAM.get(this), contextNode, type, result); }
}
platform(XPathExpression);
const evaluator = {
  createExpression(expression, resolver = null) { const e = host.create(XPathExpression.prototype); PROGRAM.set(e, compile(String(expression), resolver)); return e; },
  createNSResolver(node) { return node; },
  evaluate(expression, contextNode, resolver = null, type = 0, result = null) { return run(compile(String(expression), resolver), contextNode, type, result); },
};
class XPathEvaluator {}
mix(XPathEvaluator, evaluator); platform(XPathEvaluator);
return evaluator;
};
const xpath = host.lazy(["XPathResult", "XPathExpression", "XPathEvaluator"], build);
mix(window.Document, {
  createExpression(expression, resolver = null) { return xpath().createExpression(expression, resolver); },
  createNSResolver(node) { return node; },
  evaluate(expression, contextNode, resolver = null, type = 0, result = null) { return xpath().evaluate(expression, contextNode, resolver, type, result); },
});
})
