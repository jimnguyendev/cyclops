// What strings and regular expressions do together.
//
// The standard lets a page replace almost every step: `exec`, `flags`, `Symbol.replace`. As long as
// nobody did, the work is done in Blood in one go.
(function (host, window) {
"use strict";
const { def, constant, toObject, toInteger, isObject, call, speciesOf, iteratorClass } = host;
const { defineProperty, getOwnPropertyDescriptor, getPrototypeOf } = Object;
const { match: MATCH, matchAll: MATCH_ALL, replace: REPLACE, search: SEARCH, split: SPLIT } = Symbol;
const NativeRegExp = RegExp, proto = RegExp.prototype, nativeExec = proto.exec;
const max = Math.max, min = Math.min;

const FLAGS = [["hasIndices", "d"], ["global", "g"], ["ignoreCase", "i"], ["multiline", "m"], ["dotAll", "s"], ["unicode", "u"], ["unicodeSets", "v"], ["sticky", "y"]];
for (const [name, letter] of FLAGS) {
  const get = getOwnPropertyDescriptor({ get [name]() { const flags = host.regexFlags(this); if (flags === undefined) { if (this === proto) return undefined; throw new TypeError(`RegExp.prototype.${name} getter called on non-RegExp object`); } return flags.includes(letter); } }, name).get;
  defineProperty(proto, name, { get, enumerable: false, configurable: true });
}
const flagsGetter = getOwnPropertyDescriptor({ get flags() { if (!isObject(this)) throw new TypeError("RegExp.prototype.flags getter called on non-object"); let out = ""; for (const [name, letter] of FLAGS) if (this[name]) out += letter; return out; } }, "flags").get;
defineProperty(proto, "flags", { get: flagsGetter, enumerable: false, configurable: true });
const shown = (text) => {
  let out = "", inClass = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") { out += c + (text[++i] ?? ""); if (text[i] === "\n") out = out.slice(0, -1) + "n"; continue; }
    if (c === "[") inClass = true; else if (c === "]") inClass = false;
    out += c === "/" && !inClass ? "\\/" : c === "\n" ? "\\n" : c === "\r" ? "\\r" : c === "\u2028" ? "\\u2028" : c === "\u2029" ? "\\u2029" : c;
  }
  return out;
};
const untouched = { exec: nativeExec, flags: flagsGetter, global: getOwnPropertyDescriptor(proto, "global").get };
/** Whether `r` behaves the way it was built, so that the native code may do it all. */
const isPlain = (r) => host.regexFlags(r) !== undefined && getPrototypeOf(r) === proto && r.exec === nativeExec && !Object.hasOwn(r, "flags") && !Object.hasOwn(r, "global")
  && getOwnPropertyDescriptor(proto, "flags")?.get === untouched.flags && getOwnPropertyDescriptor(proto, "global")?.get === untouched.global;
const exec = (r, text) => {
  const f = r.exec;
  if (typeof f === "function" && f !== nativeExec) { const m = call(f, r, text); if (m !== null && !isObject(m)) throw new TypeError("object null is not a function"); return m; }
  return call(nativeExec, r, text);
};
const stepOn = (text, i, unicode) => { if (!unicode || i + 1 >= text.length) return i + 1; const c = text.charCodeAt(i), d = text.charCodeAt(i + 1); return c >= 0xd800 && c < 0xdc00 && d >= 0xdc00 && d < 0xe000 ? i + 2 : i + 1; };
const toLength = (v) => { v = toInteger(v); return v <= 0 ? 0 : min(v, 9007199254740991); };
const needObject = (r, name) => { if (!isObject(r)) throw new TypeError(`RegExp.prototype.${name} called on incompatible receiver`); };

/** Fills in `$1`, `$&`, `$<name>` and so on. */
const fillIn = (template, text, at, matched, groups, named) => {
  let out = "";
  for (let i = 0; i < template.length; i++) {
    const c = template[i], n = template[i + 1];
    if (c !== "$" || n === undefined) { out += c; continue; }
    if (n === "$") { out += "$"; i++; } else if (n === "&") { out += matched; i++; }
    else if (n === "`") { out += text.slice(0, at); i++; } else if (n === "'") { out += text.slice(min(at + matched.length, text.length)); i++; }
    else if (n >= "0" && n <= "9") {
      let size = 1, k = +n;
      const second = template[i + 2];
      if (second >= "0" && second <= "9" && second !== undefined && k * 10 + +second <= groups.length && k * 10 + +second > 0) { k = k * 10 + +second; size = 2; }
      if (k === 0 || k > groups.length) { out += "$"; continue; }
      out += groups[k - 1] ?? ""; i += size;
    } else if (n === "<" && named !== undefined) {
      const end = template.indexOf(">", i);
      if (end < 0) { out += "$"; continue; }
      const v = named[template.slice(i + 2, end)];
      out += v === undefined ? "" : String(v); i = end;
    } else out += "$";
  }
  return out;
};

class RegExpStringIterator {
  #r; #text; #global; #unicode; #done = false;
  constructor(r, text, global, unicode) { this.#r = r; this.#text = text; this.#global = global; this.#unicode = unicode; }
  next() {
    if (this.#done) return { value: undefined, done: true };
    const m = exec(this.#r, this.#text);
    if (m === null) { this.#done = true; return { value: undefined, done: true }; }
    if (!this.#global) this.#done = true;
    else if (String(m[0]) === "") this.#r.lastIndex = stepOn(this.#text, toLength(this.#r.lastIndex), this.#unicode);
    return { value: m, done: false };
  }
}
iteratorClass(RegExpStringIterator, "RegExp String Iterator");

def(proto, {
  get source() { const s = host.regexSource(this); if (s === undefined) { if (this === proto) return "(?:)"; throw new TypeError("RegExp.prototype.source getter called on non-RegExp object"); } return s === "" ? "(?:)" : shown(s); },
  test(text) { needObject(this, "test"); return exec(this, String(text)) !== null; },
  toString() { needObject(this, "toString"); return `/${this.source}/${this.flags}`; },
  compile() { return this; },
  [MATCH](text) {
    needObject(this, "@@match"); text = String(text);
    const flags = String(this.flags);
    if (!flags.includes("g")) return exec(this, text);
    const unicode = flags.includes("u") || flags.includes("v"), out = [];
    this.lastIndex = 0;
    for (;;) {
      const m = exec(this, text);
      if (m === null) return out.length === 0 ? null : out;
      const whole = String(m[0]);
      out.push(whole);
      if (whole === "") this.lastIndex = stepOn(text, toLength(this.lastIndex), unicode);
    }
  },
  [MATCH_ALL](text) {
    needObject(this, "@@matchAll"); text = String(text);
    const C = speciesOf(this, NativeRegExp), flags = String(this.flags), r = new C(this, flags);
    r.lastIndex = toLength(this.lastIndex);
    return new RegExpStringIterator(r, text, flags.includes("g"), flags.includes("u") || flags.includes("v"));
  },
  [SEARCH](text) {
    needObject(this, "@@search"); text = String(text);
    const before = this.lastIndex;
    if (!Object.is(before, 0)) this.lastIndex = 0;
    const m = exec(this, text);
    if (!Object.is(this.lastIndex, before)) this.lastIndex = before;
    return m === null ? -1 : m.index;
  },
  [REPLACE](text, by) {
    needObject(this, "@@replace");
    if (isPlain(this)) return host.regexReplace(this, String(text), by);
    text = String(text);
    const isCall = typeof by === "function";
    if (!isCall) by = String(by);
    const flags = String(this.flags), global = flags.includes("g"), unicode = flags.includes("u") || flags.includes("v");
    if (global) this.lastIndex = 0;
    const found = [];
    for (;;) {
      const m = exec(this, text);
      if (m === null) break;
      found.push(m);
      if (!global) break;
      if (String(m[0]) === "") this.lastIndex = stepOn(text, toLength(this.lastIndex), unicode);
    }
    let out = "", from = 0;
    for (const m of found) {
      const matched = String(m[0]), at = max(min(toInteger(m.index), text.length), 0), groups = [], n = toLength(m.length);
      for (let i = 1; i < n; i++) groups.push(m[i] === undefined ? undefined : String(m[i]));
      let named = m.groups, put;
      if (isCall) { const args = [matched, ...groups, at, text]; if (named !== undefined) args.push(named); put = String(by(...args)); }
      else { if (named !== undefined) named = toObject(named); put = fillIn(by, text, at, matched, groups, named); }
      if (at >= from) { out += text.slice(from, at) + put; from = at + matched.length; }
    }
    return from >= text.length ? out : out + text.slice(from);
  },
  [SPLIT](text, limit) {
    needObject(this, "@@split");
    if (isPlain(this) && this.constructor === NativeRegExp) return host.regexSplit(this, String(text), limit);
    text = String(text);
    const C = speciesOf(this, NativeRegExp), flags = String(this.flags), unicode = flags.includes("u") || flags.includes("v");
    const r = new C(this, flags.includes("y") ? flags : flags + "y"), out = [], most = limit === undefined ? 4294967295 : limit >>> 0;
    if (most === 0) return out;
    if (text.length === 0) { if (exec(r, text) === null) out.push(text); return out; }
    let from = 0, at = 0;
    while (at < text.length) {
      r.lastIndex = at;
      const m = exec(r, text);
      let end;
      if (m === null || (end = min(toLength(r.lastIndex), text.length)) === from) { at = stepOn(text, at, unicode); continue; }
      out.push(text.slice(from, at));
      if (out.length === most) return out;
      from = end;
      for (let i = 1; i < toLength(m.length); i++) { out.push(m[i]); if (out.length === most) return out; }
      at = from;
    }
    out.push(text.slice(from));
    return out;
  },
});
host.species(NativeRegExp);
def(NativeRegExp, { escape(text) {
  if (typeof text !== "string") throw new TypeError("Regular expression source must be a string");
  let out = "", isFirst = true;
  for (const c of text) {
    const code = c.codePointAt(0);
    if (isFirst && /[0-9A-Za-z]/.test(c)) out += "\\x" + code.toString(16).padStart(2, "0");
    else if ("^$\\.*+?()[]{}|/".includes(c)) out += "\\" + c;
    else if ("\t\n\v\f\r".includes(c)) out += "\\" + "tnvfr"["\t\n\v\f\r".indexOf(c)];
    else if (",-=<>#&!%:;@~'`\"".includes(c) || /\s/.test(c) || (code >= 0xd800 && code < 0xe000)) out += code < 256 ? "\\x" + code.toString(16).padStart(2, "0") : "\\u" + code.toString(16).padStart(4, "0");
    else out += c;
    isFirst = false;
  }
  return out;
} });

const isRegex = (v) => { if (!isObject(v)) return false; const m = v[MATCH]; return m !== undefined ? !!m : host.regexFlags(v) !== undefined; };
const need = (self, name) => { if (self === undefined || self === null) throw new TypeError(`String.prototype.${name} called on null or undefined`); };
/** Lets the argument do the work if it knows how. */
const delegate = (value, symbol) => { if (!isObject(value)) return undefined; const f = value[symbol]; return f === undefined || f === null ? undefined : host.needFunction(f); };
def(String.prototype, {
  match(r) { need(this, "match"); const f = delegate(r, MATCH); return f ? call(f, r, this) : new NativeRegExp(r)[MATCH](String(this)); },
  matchAll(r) {
    need(this, "matchAll");
    if (isRegex(r)) { const flags = r.flags; if (flags === undefined || flags === null || !String(flags).includes("g")) throw new TypeError("String.prototype.matchAll called with a non-global RegExp argument"); }
    const f = delegate(r, MATCH_ALL);
    return f ? call(f, r, this) : new NativeRegExp(r, "g")[MATCH_ALL](String(this));
  },
  search(r) { need(this, "search"); const f = delegate(r, SEARCH); return f ? call(f, r, this) : new NativeRegExp(r)[SEARCH](String(this)); },
  replace(what, by) { need(this, "replace"); const f = delegate(what, REPLACE); return f ? call(f, what, this, by) : host.replaceText(String(this), String(what), by, false); },
  replaceAll(what, by) {
    need(this, "replaceAll");
    if (isRegex(what)) { const flags = what.flags; if (flags === undefined || flags === null || !String(flags).includes("g")) throw new TypeError("replaceAll must be called with a global RegExp"); }
    const f = delegate(what, REPLACE);
    return f ? call(f, what, this, by) : host.replaceText(String(this), String(what), by, true);
  },
  split(by, limit) { need(this, "split"); const f = delegate(by, SPLIT); return f ? call(f, by, this, limit) : host.splitText(String(this), by, limit); },
  isWellFormed() { need(this, "isWellFormed"); return host.badUnit(String(this)) < 0; },
  toWellFormed() { need(this, "toWellFormed"); let s = String(this), i; while ((i = host.badUnit(s)) >= 0) s = s.slice(0, i) + "\ufffd" + s.slice(i + 1); return s; },
});
const html = (name, attr) => { const f = { [name](v) { need(this, name); return attr ? `<${html.tags[name]} ${attr}="${String(v).replaceAll('"', "&quot;")}">${this}</${html.tags[name]}>` : `<${html.tags[name]}>${this}</${html.tags[name]}>`; } }; if (!attr) defineProperty(f[name], "length", { value: 0, configurable: true }); def(String.prototype, f); };
html.tags = { anchor: "a", big: "big", blink: "blink", bold: "b", fixed: "tt", fontcolor: "font", fontsize: "font", italics: "i", link: "a", small: "small", strike: "strike", sub: "sub", sup: "sup" };
for (const name of Object.keys(html.tags)) html(name, { anchor: "name", fontcolor: "color", fontsize: "size", link: "href" }[name]);
host.alias(String.prototype, "trimLeft", "trimStart"); host.alias(String.prototype, "trimRight", "trimEnd");
def(String, { raw(strings, ...values) { const raw = toObject(toObject(strings).raw), n = toLength(raw.length); let out = ""; for (let i = 0; i < n; i++) { out += String(raw[i]); if (i + 1 < n && i < values.length) out += String(values[i]); } return out; } });
def(window, {
  escape(text) { text = String(text); let out = ""; for (let i = 0; i < text.length; i++) { const c = text[i], n = text.charCodeAt(i); out += /[A-Za-z0-9@*_+\-./]/.test(c) ? c : n < 256 ? "%" + n.toString(16).toUpperCase().padStart(2, "0") : "%u" + n.toString(16).toUpperCase().padStart(4, "0"); } return out; },
  unescape(text) { return String(text).replace(/%u([0-9a-fA-F]{4})|%([0-9a-fA-F]{2})/g, (_, a, b) => String.fromCharCode(parseInt(a ?? b, 16))); },
});
})
