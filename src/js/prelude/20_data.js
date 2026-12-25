// Map and Set extras, typed arrays, DataView, Date and a small Intl.
(function (host, window) {
"use strict";
const { def, constant, tag, expose, alias, toObject, toInteger, isObject, call, species, speciesOf, ArrayIterator, mergeSort, needFunction: need } = host;
const { defineProperty, getPrototypeOf, setPrototypeOf } = Object;
const max = Math.max, min = Math.min, floor = Math.floor;
const toLength = (v) => { v = toInteger(v); return v <= 0 ? 0 : min(v, 9007199254740991); };
const toIndex = (v) => { v = toInteger(v); if (v < 0 || v > 9007199254740991) throw new RangeError("Invalid index"); return v; };
const place = (v, length, other) => { if (v === undefined) return other; v = toInteger(v); return v < 0 ? max(0, length + v) : min(v, length); };

// Map and Set

const mapProto = Map.prototype, setProto = Set.prototype;
def(mapProto, { forEach(f, self = undefined) { const items = mapProto.entries.call(this); need(f); for (const [k, v] of items) call(f, self, v, k, this); } });
def(setProto, { forEach(f, self = undefined) { const items = setProto.values.call(this); need(f); for (const v of items) call(f, self, v, v, this); } });
alias(mapProto, Symbol.iterator, "entries"); alias(setProto, "keys", "values"); alias(setProto, Symbol.iterator, "values");
tag(mapProto, "Map"); tag(setProto, "Set"); species(Map); species(Set);
def(Map, { groupBy(items, f) { need(f); const out = new Map(); let i = 0; for (const v of items) { const k = f(v, i++), list = out.get(k); if (list) list.push(v); else out.set(k, [v]); } return out; } });
host.setHook("fillMap", (map, items) => { const add = need(map.set); for (const item of items) { if (!isObject(item)) throw new TypeError(`Iterator value ${String(item)} is not an entry object`); call(add, map, item[0], item[1]); } });
host.setHook("fillSet", (set, items) => { const add = need(set.add); for (const item of items) call(add, set, item); });
/** Anything with `size`, `has` and `keys` counts as a set. */
const record = (o) => {
  if (!isObject(o)) throw new TypeError("The other value is not an object");
  const size = +o.size;
  if (size !== size) throw new TypeError("The 'size' property is not a number");
  const n = toInteger(size);
  if (n < 0) throw new RangeError(`'${n}' is an invalid size`);
  const has = need(o.has), keys = need(o.keys);
  return { size: n, has: (v) => !!call(has, o, v), keys: () => { const it = call(keys, o); if (!isObject(it)) throw new TypeError("keys() did not return an object"); const next = it.next; return { [Symbol.iterator]: () => ({ next: () => call(next, it), return: () => { const f = it.return; return f === undefined ? {} : call(f, it) ?? {}; } }) }; } };
};
const own = (s) => setProto.values.call(s);
def(setProto, {
  union(o) { own(this); const r = record(o), keys = r.keys(), out = new Set(own(this)); for (const v of keys) out.add(v); return out; },
  intersection(o) { own(this); const r = record(o), out = new Set(); if (this.size <= r.size) { for (const v of own(this)) if (r.has(v)) out.add(v); } else for (const v of r.keys()) if (setProto.has.call(this, v)) out.add(v); return out; },
  difference(o) { own(this); const r = record(o), out = new Set(own(this)); if (this.size <= r.size) { for (const v of own(this)) if (r.has(v)) out.delete(v); } else for (const v of r.keys()) out.delete(v); return out; },
  symmetricDifference(o) { own(this); const r = record(o), keys = r.keys(), out = new Set(own(this)); for (const v of keys) if (setProto.has.call(this, v)) out.delete(v); else out.add(v); return out; },
  isSubsetOf(o) { own(this); const r = record(o); if (this.size > r.size) return false; for (const v of own(this)) if (!r.has(v)) return false; return true; },
  isSupersetOf(o) { own(this); const r = record(o); if (this.size < r.size) return false; for (const v of r.keys()) if (!setProto.has.call(this, v)) return false; return true; },
  isDisjointFrom(o) { own(this); const r = record(o); if (this.size <= r.size) { for (const v of own(this)) if (r.has(v)) return false; } else for (const v of r.keys()) if (setProto.has.call(this, v)) return false; return true; },
});

def(Proxy, { revocable(target, handler) { const proxy = new Proxy(target, handler); let f = { "": () => { if (f) { f = null; host.proxyParts(proxy, true); } } }[""]; return { proxy, revoke: f }; } });

// Buffers

const NativeBuffer = ArrayBuffer;
species(NativeBuffer); tag(NativeBuffer.prototype, "ArrayBuffer");
const sizeOf = Object.getOwnPropertyDescriptor(NativeBuffer.prototype, "byteLength").get;
const infoOf = host.typedInfo;
const Uint8 = Uint8Array;
/** Buffers whose bytes went to somebody else. */
const GONE = new WeakSet(); host.isGone = (b) => GONE.has(b);
/** Moves the bytes of a buffer, into another of the same size or a new one. The old one is empty from then on. */
host.moveBuffer = (b, to = undefined) => { const made = host.moveBytes(b, to); if (made === false) throw new TypeError("Cannot perform ArrayBuffer.prototype.transfer on a non-detachable ArrayBuffer"); GONE.add(b); return made; };
const moveTo = (b, size) => {
  const had = call(sizeOf, b), n = size === undefined ? had : Math.trunc(+size) || 0;
  if (n < 0 || n > Number.MAX_SAFE_INTEGER) throw new RangeError("Invalid array buffer length");
  if (GONE.has(b)) throw new TypeError("Cannot perform ArrayBuffer.prototype.transfer on a detached ArrayBuffer");
  const all = host.moveBuffer(b); if (n === had) return all;
  const out = new NativeBuffer(n); new Uint8(out).set(new Uint8(all, 0, Math.min(n, had))); return out;
};
def(NativeBuffer, { isView(v) { return infoOf(v) !== undefined || views.has(v); } });
def(NativeBuffer.prototype, {
  get maxByteLength() { return call(sizeOf, this); }, get resizable() { call(sizeOf, this); return false; }, get detached() { call(sizeOf, this); return GONE.has(this); },
  transfer(size = undefined) { return moveTo(this, size); }, transferToFixedLength(size = undefined) { return moveTo(this, size); },
});

const TypedArray = function TypedArray() { throw new TypeError("Abstract class TypedArray not directly constructable"); };
const KINDS = { Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array, BigInt64Array, BigUint64Array };
const typedProto = getPrototypeOf(Uint8.prototype);
defineProperty(TypedArray, "prototype", { value: typedProto, writable: false, enumerable: false, configurable: false });
defineProperty(TypedArray, "length", { value: 0, configurable: true });
def(typedProto, { constructor: TypedArray });
for (const name of Object.keys(KINDS)) {
  const C = KINDS[name], size = infoOf(new C(0))[3];
  setPrototypeOf(C, TypedArray);
  constant(C, { BYTES_PER_ELEMENT: size }); constant(C.prototype, { BYTES_PER_ELEMENT: size });
}
species(TypedArray);
/** The length, after making sure that `this` is a typed array. */
const len = (a) => call(host.typedLength, a);
const sameKind = (a, ...args) => {
  const D = KINDS[infoOf(a)[4]], C = speciesOf(a, D), out = new C(...args), n = len(out);
  if (args.length === 1 && typeof args[0] === "number" && n < args[0]) throw new TypeError("Derived TypedArray constructor created an array which was too small");
  return out;
};
/** What the array takes: a number, or a BigInt. */
const item = (a, v) => infoOf(a)[4].startsWith("Big") ? BigInt.asIntN(64, v) : +v;
const fresh = (a, n) => new KINDS[infoOf(a)[4]](n);
const order = (f) => f === undefined ? (a, b) => a < b ? -1 : a > b ? 1 : a !== a ? (b !== b ? 0 : 1) : b !== b ? -1 : a === 0 && b === 0 ? (Object.is(a, -0) ? (Object.is(b, -0) ? 0 : -1) : Object.is(b, -0) ? 1 : 0) : 0 : (a, b) => { const r = +f(a, b); return r !== r ? 0 : r; };
/** Where `v` is in a typed array of `n` elements from place `i` on, or -1. */
const findIn = (list, v, i, n) => { if (typeof v === "number") return host.typedFind(list, v, i); for (; i < n; i++) if (list[i] === v) return i; return -1; };
// The interpreter knows this getter and does not call it.
defineProperty(host.typedLength, "name", { value: "get length", configurable: true });
defineProperty(typedProto, "length", { get: host.typedLength, configurable: true });
def(typedProto, {
  get buffer() { const i = infoOf(this); if (i === undefined) throw new TypeError("this is not a typed array."); return i[0]; },
  get byteOffset() { const i = infoOf(this); if (i === undefined) throw new TypeError("this is not a typed array."); return i[1]; },
  get byteLength() { const i = infoOf(this); if (i === undefined) throw new TypeError("this is not a typed array."); return i[2] * i[3]; },
  get [Symbol.toStringTag]() { return infoOf(this)?.[4]; },
  at(i) { const n = len(this); i = toInteger(i); return this[i < 0 ? n + i : i]; },
  set(source, to = undefined) { len(this); const at = toInteger(to); if (at < 0) throw new RangeError("offset is out of bounds"); host.typedSet(this, source, at); },
  subarray(from, to) { const i = infoOf(this); if (i === undefined) throw new TypeError("this is not a typed array."); const a = place(from, i[2], 0), b = place(to, i[2], i[2]); return new (speciesOf(this, KINDS[i[4]]))(i[0], i[1] + a * i[3], max(b - a, 0)); },
  slice(from, to) { const n = len(this), a = place(from, n, 0), b = place(to, n, n), out = sameKind(this, max(b - a, 0)); if (b > a) { if (infoOf(out)[4] === infoOf(this)[4]) host.typedSet(out, this.subarray === typedProto.subarray ? new KINDS[infoOf(this)[4]](this.buffer, this.byteOffset + a * infoOf(this)[3], b - a) : this.subarray(a, b), 0); else for (let i = a; i < b; i++) out[i - a] = this[i]; } return out; },
  fill(v, from = undefined, to = undefined) { const n = len(this); v = item(this, v); const a = place(from, n, 0), b = place(to, n, n); host.typedFill(this, v, a, b); return this; },
  forEach(f, self = undefined) { const n = len(this); need(f); for (let i = 0; i < n; i++) call(f, self, this[i], i, this); },
  map(f, self = undefined) { const n = len(this); need(f); const out = sameKind(this, n); for (let i = 0; i < n; i++) out[i] = call(f, self, this[i], i, this); return out; },
  filter(f, self = undefined) { const n = len(this); need(f); const kept = []; for (let i = 0; i < n; i++) { const v = this[i]; if (call(f, self, v, i, this)) kept.push(v); } const out = sameKind(this, kept.length); for (let i = 0; i < kept.length; i++) out[i] = kept[i]; return out; },
  some(f, self = undefined) { const n = len(this); need(f); for (let i = 0; i < n; i++) if (call(f, self, this[i], i, this)) return true; return false; },
  every(f, self = undefined) { const n = len(this); need(f); for (let i = 0; i < n; i++) if (!call(f, self, this[i], i, this)) return false; return true; },
  find(f, self = undefined) { const n = len(this); need(f); for (let i = 0; i < n; i++) { const v = this[i]; if (call(f, self, v, i, this)) return v; } },
  findIndex(f, self = undefined) { const n = len(this); need(f); for (let i = 0; i < n; i++) if (call(f, self, this[i], i, this)) return i; return -1; },
  findLast(f, self = undefined) { const n = len(this); need(f); for (let i = n - 1; i >= 0; i--) { const v = this[i]; if (call(f, self, v, i, this)) return v; } },
  findLastIndex(f, self = undefined) { const n = len(this); need(f); for (let i = n - 1; i >= 0; i--) if (call(f, self, this[i], i, this)) return i; return -1; },
  reduce(f, first = undefined) { const n = len(this); need(f); let i = 0, v = first; if (arguments.length < 2) { if (n === 0) throw new TypeError("Reduce of empty array with no initial value"); v = this[i++]; } for (; i < n; i++) v = f(v, this[i], i, this); return v; },
  reduceRight(f, first = undefined) { const n = len(this); need(f); let i = n - 1, v = first; if (arguments.length < 2) { if (n === 0) throw new TypeError("Reduce of empty array with no initial value"); v = this[i--]; } for (; i >= 0; i--) v = f(v, this[i], i, this); return v; },
  indexOf(v, from = undefined) { const n = len(this); return findIn(this, v, place(from, n, 0), n); },
  lastIndexOf(v) { const n = len(this); let i = arguments.length > 1 ? toInteger(arguments[1]) : n - 1; i = i < 0 ? n + i : min(i, n - 1); for (; i >= 0; i--) if (this[i] === v) return i; return -1; },
  includes(v, from = undefined) { const n = len(this); let i = place(from, n, 0); if (v === v) return findIn(this, v, i, n) >= 0; for (; i < n; i++) { const x = this[i]; if (x !== x) return true; } return false; },
  join(by) { const n = len(this), sep = by === undefined ? "," : String(by), parts = []; for (let i = 0; i < n; i++) parts.push(this[i]); return parts.join(sep); },
  reverse() { const n = len(this); for (let i = 0, j = n - 1; i < j; i++, j--) { const x = this[i]; this[i] = this[j]; this[j] = x; } return this; },
  sort(f) { if (f !== undefined && typeof f !== "function") throw new TypeError("The comparison function must be either a function or undefined"); const n = len(this), list = []; for (let i = 0; i < n; i++) list.push(this[i]); mergeSort(list, order(f)); for (let i = 0; i < n; i++) this[i] = list[i]; return this; },
  copyWithin(target, start) { const n = len(this), to = place(target, n, 0), from = place(start, n, 0), end = place(arguments[2], n, n), count = min(end - from, n - to); if (count > 0) { const i = infoOf(this); host.typedSet(this, new KINDS[i[4]](i[0], i[1] + from * i[3], count), to); } return this; },
  toReversed() { const n = len(this), out = fresh(this, n); for (let i = 0; i < n; i++) out[i] = this[n - 1 - i]; return out; },
  toSorted(f) { if (f !== undefined && typeof f !== "function") throw new TypeError("The comparison function must be either a function or undefined"); const n = len(this), out = fresh(this, n); for (let i = 0; i < n; i++) out[i] = this[i]; return typedProto.sort.call(out, f); },
  with(index, v) { const n = len(this), i = toInteger(index), at = i < 0 ? n + i : i; v = item(this, v); if (at < 0 || at >= len(this)) throw new RangeError("Invalid typed array index"); const out = fresh(this, n); for (let k = 0; k < n; k++) out[k] = k === at ? v : this[k]; return out; },
  keys() { len(this); return new ArrayIterator(this, 1); }, entries() { len(this); return new ArrayIterator(this, 2); }, values() { len(this); return new ArrayIterator(this, 0); },
  toLocaleString() { const n = len(this), out = []; for (let i = 0; i < n; i++) out.push(String(this[i].toLocaleString())); return out.join(","); },
});
alias(typedProto, Symbol.iterator, "values");
defineProperty(typedProto, "toString", { value: Array.prototype.toString, writable: true, enumerable: false, configurable: true });
const makeTyped = (C, n) => { if (typeof C !== "function") throw new TypeError(`${String(C)} is not a constructor`); const out = new C(n); if (len(out) < n) throw new TypeError("Derived TypedArray constructor created an array which was too small"); return out; };
def(TypedArray, {
  from(source, f = undefined, self = undefined) {
    if (f !== undefined) need(f);
    if (typeof this !== "function") throw new TypeError(`${String(this)} is not a constructor`);
    const list = source[Symbol.iterator] !== undefined && source[Symbol.iterator] !== null ? [...source] : toObject(source), n = toLength(list.length), out = makeTyped(this, n);
    for (let i = 0; i < n; i++) out[i] = f === undefined ? list[i] : call(f, self, list[i], i);
    return out;
  },
  of(...items) { const out = makeTyped(this, items.length); for (let i = 0; i < items.length; i++) out[i] = items[i]; return out; },
});

// Base64 and hex on Uint8Array

const toBase64 = (bytes) => { const [buffer, at, n] = host.typedInfo(bytes); return host.base64Of(buffer, at, n); };
/** The bytes of a base64 text, or `undefined` if it is not one. */
const fromBase64 = (text) => { const buffer = host.bytesOfBase64(text); return buffer === undefined ? undefined : new Uint8(buffer); };
def(Uint8.prototype, {
  toHex() { let out = ""; for (let i = 0; i < len(this); i++) out += (this[i] < 16 ? "0" : "") + this[i].toString(16); return out; },
  toBase64(options = undefined) { let text = toBase64(this); if (options?.alphabet === "base64url") text = text.replace(/\+/g, "-").replace(/\//g, "_"); return options?.omitPadding ? text.replace(/=+$/, "") : text; },
});
def(Uint8, {
  fromBase64(text, options = undefined) { if (typeof text !== "string") throw new TypeError("expected a string"); if (options?.alphabet === "base64url") text = text.replace(/-/g, "+").replace(/_/g, "/"); const out = fromBase64(text); if (out === undefined) throw new SyntaxError("The string to be decoded is not correctly encoded"); return out; },
  fromHex(text) { if (typeof text !== "string") throw new TypeError("expected a string"); if (text.length % 2 || /[^0-9a-fA-F]/.test(text)) throw new SyntaxError("Input string must contain hex characters in even length"); const out = new Uint8(text.length / 2); for (let i = 0; i < out.length; i++) out[i] = parseInt(text.slice(i * 2, i * 2 + 2), 16); return out; },
});

// DataView

const views = new WeakMap();
const view = (v) => { const d = views.get(v); if (d === undefined) throw new TypeError("Receiver is not a DataView"); return d; };
class DataView {
  constructor(buffer) {
    if (!host.isClass(buffer, "ArrayBuffer")) throw new TypeError("First argument to DataView constructor must be an ArrayBuffer");
    const from = toIndex(arguments[1]), size = call(sizeOf, buffer);
    if (from > size) throw new RangeError(`Start offset ${from} is outside the bounds of the buffer`);
    const length = arguments[2] === undefined ? size - from : toIndex(arguments[2]);
    if (from + length > size) throw new RangeError(`Invalid DataView length ${length}`);
    views.set(this, { buffer, from, length });
  }
  get buffer() { return view(this).buffer; }
  get byteOffset() { return view(this).from; }
  get byteLength() { return view(this).length; }
}
tag(DataView.prototype, "DataView"); tag(BigInt.prototype, "BigInt"); def(BigInt.prototype, { toLocaleString() { return this.toString().replace(/\B(?=(\d{3})+$)/g, ","); } });
for (const [name, size] of [["Int8", 1], ["Uint8", 1], ["Int16", 2], ["Uint16", 2], ["Int32", 4], ["Uint32", 4], ["Float32", 4], ["Float64", 8], ["BigInt64", 8], ["BigUint64", 8]]) {
  const check = (d, at) => { if (at + size > d.length) throw new RangeError("Offset is outside the bounds of the DataView"); return d.from + at; };
  def(DataView.prototype, {
    ["get" + name](at, little = undefined) { const d = view(this); at = toIndex(at); return host.readBytes(d.buffer, name, check(d, at), !!little); },
    ["set" + name](at, v, little = undefined) { const d = view(this); at = toIndex(at); v = name.startsWith("Big") ? BigInt.asIntN(64, v) : +v; host.writeBytes(d.buffer, name, check(d, at), !!little, v); },
  });
}
expose({ DataView });

// Date. A time is a number of milliseconds since 1970 in UTC; the zone of the page is UTC too,
// which keeps results the same on every computer.

const DAY = 86400000;
const daysTo = (y, m) => { // days from 1970 to the first of month `m` in year `y`
  y += floor(m / 12); m = ((m % 12) + 12) % 12;
  const a = m < 2 ? y - 1 : y, era = floor(a / 400), yoe = a - era * 400, mp = (m + 10) % 12, doy = floor((153 * mp + 2) / 5);
  return era * 146097 + yoe * 365 + floor(yoe / 4) - floor(yoe / 100) + doy - 719468;
};
const makeTime = (y, m = 0, d = 1, h = 0, min = 0, s = 0, ms = 0) => {
  for (const v of [y, m, d, h, min, s, ms]) if (v - v !== 0) return NaN;
  y = toInteger(y); m = toInteger(m);
  if (Math.abs(y) > 400000 || Math.abs(m) > 5000000) return NaN;
  return (daysTo(y, m) + toInteger(d) - 1) * DAY + toInteger(h) * 3600000 + toInteger(min) * 60000 + toInteger(s) * 1000 + toInteger(ms);
};
const clip = (t) => t - t !== 0 || Math.abs(t) > 8.64e15 ? NaN : toInteger(t) + 0;
const split = (t) => {
  const day = floor(t / DAY), rest = t - day * DAY, z = day + 719468, era = floor(z / 146097), doe = z - era * 146097;
  const yoe = floor((doe - floor(doe / 1460) + floor(doe / 36524) - floor(doe / 146096)) / 365), doy = doe - (365 * yoe + floor(yoe / 4) - floor(yoe / 100)), mp = floor((5 * doy + 2) / 153);
  const m = mp < 10 ? mp + 2 : mp - 10;
  return [yoe + era * 400 + (m < 2 ? 1 : 0), m, doy - floor((153 * mp + 2) / 5) + 1, floor(rest / 3600000), floor(rest / 60000) % 60, floor(rest / 1000) % 60, rest % 1000, ((day + 4) % 7 + 7) % 7];
};
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const p2 = (n) => n < 10 ? "0" + n : "" + n, p3 = (n) => n < 10 ? "00" + n : n < 100 ? "0" + n : "" + n;
const yearText = (y) => y < 0 ? "-" + String(-y).padStart(6, "0") : String(y).padStart(4, "0");
const ISO = /^([+-]\d{6}|\d{4})(?:-(\d\d)(?:-(\d\d))?)?(?:T(\d\d):(\d\d)(?::(\d\d)(?:[.,](\d{1,9}))?)?(Z|[+-]\d\d:?\d\d)?)?$/;
const parseDate = (text) => {
  let m = ISO.exec(text);
  if (m) {
    if (m[1] === "-000000") return NaN;
    const mo = m[2] === undefined ? 1 : +m[2], d = m[3] === undefined ? 1 : +m[3], h = +(m[4] ?? 0), mi = +(m[5] ?? 0), s = +(m[6] ?? 0), ms = m[7] === undefined ? 0 : floor(+("0." + m[7]) * 1000);
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 24 || mi > 59 || s > 59 || (h === 24 && (mi || s || ms))) return NaN;
    return clip(makeTime(+m[1], mo - 1, d, h, mi, s, ms) - zone(m[8]));
  }
  // The loose forms: "Tue Mar 01 2022 10:00:00 GMT+0700", "1 March 2022 10:00", "3/1/2022".
  let y, mo, d, h = 0, mi = 0, s = 0, ms = 0, shift = 0, rest = text.replace(/\([^)]*\)/g, " ");
  rest = rest.replace(/(\d{1,2}):(\d\d)(?::(\d\d)(?:\.(\d{1,3}))?)?\s*(am|pm)?/i, (_, a, b, c, e, half) => { h = +a; mi = +b; s = +(c ?? 0); ms = e === undefined ? 0 : +e.padEnd(3, "0"); if (half) { if (h > 12) h = NaN; else h = h % 12 + (/pm/i.test(half) ? 12 : 0); } return " "; });
  rest = rest.replace(/(?:GMT|UTC|Z)?\s*([+-]\d\d:?\d\d)\b|\b(?:GMT|UTC|Z)\b/i, (_, z) => { shift = zone(z); return " "; });
  if ((m = /(\d{1,4})[/-](\d{1,2})[/-](\d{1,4})/.exec(rest))) { if (m[1].length > 2) { y = +m[1]; mo = +m[2] - 1; d = +m[3]; } else { mo = +m[1] - 1; d = +m[2]; y = +m[3]; } }
  else {
    const word = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*/i.exec(rest);
    if (!word) return NaN;
    mo = MONTHS.findIndex((n) => n.toLowerCase() === word[1].toLowerCase());
    const numbers = rest.match(/-?\d+/g) ?? [];
    if (numbers.length < 2) { if (numbers.length === 0) return NaN; numbers.push("2001"); }
    if (+numbers[0] > 31) { y = +numbers[0]; d = +numbers[1]; } else { d = +numbers[0]; y = +numbers[1]; }
  }
  if (y >= 0 && y < 50) y += 2000; else if (y >= 50 && y < 100) y += 1900;
  if (mo < 0 || mo > 11 || d < 1 || d > 31 || h > 24 || mi > 59 || s > 59) return NaN;
  return clip(makeTime(y, mo, d, h, mi, s, ms) - shift);
};
const zone = (z) => { if (z === undefined || z === "Z") return 0; const t = z.replace(":", ""); return (t[0] === "-" ? -1 : 1) * (+t.slice(1, 3) * 60 + +t.slice(3, 5)) * 60000; };

const dateProto = Object.create(Object.prototype);
host.setProto("date", dateProto);
const time = (d) => { const t = host.dateValue(d); if (t === undefined) throw new TypeError("this is not a Date object."); return t; };
const Date = function Date(y, m, d, h, min, s, ms) {
  if (new.target === undefined) return dateProto.toString.call(host.makeDate(host.wallTime()));
  const n = arguments.length;
  let t;
  if (n === 0) t = host.wallTime();
  else if (n === 1) { const known = host.dateValue(y); if (known !== undefined) t = known; else { const v = isObject(y) ? toPrimitive(y) : y; t = typeof v === "string" ? parseDate(v.trim()) : clip(+v); } }
  else { const a = []; for (let i = 0; i < min7(n); i++) a.push(+arguments[i]); t = clip(makeTime(fullYear(a[0]), ...a.slice(1))); }
  return host.makeDate(t, new.target);
};
const min7 = (n) => n > 7 ? 7 : n;
const fullYear = (y) => { const i = toInteger(y); return y === y && i >= 0 && i <= 99 ? 1900 + i : y; };
const toPrimitive = (o) => { const f = o[Symbol.toPrimitive]; if (f !== undefined && f !== null) { const v = call(f, o, "default"); if (isObject(v)) throw new TypeError("Cannot convert object to primitive value"); return v; } for (const name of ["valueOf", "toString"]) { const g = o[name]; if (typeof g === "function") { const v = call(g, o); if (!isObject(v)) return v; } } throw new TypeError("Cannot convert object to primitive value"); };
defineProperty(Date, "prototype", { value: dateProto, writable: false, enumerable: false, configurable: false });
def(Date, { now() { return host.wallTime(); }, parse(text) { return parseDate(String(text).trim()); }, UTC(y) { const a = []; for (let i = 0; i < min7(arguments.length); i++) a.push(+arguments[i]); if (a.length === 0) return NaN; return clip(makeTime(fullYear(a[0]), ...a.slice(1))); } });
defineProperty(Date.UTC, "length", { value: 7, configurable: true });
def(dateProto, { constructor: Date });
["FullYear", "Month", "Date", "Hours", "Minutes", "Seconds", "Milliseconds", "Day"].forEach((name, i) => {
  for (const utc of ["", "UTC"]) {
    def(dateProto, { [`get${utc}${name}`]() { const t = time(this); return t !== t ? NaN : split(t)[i]; } });
    if (name === "Day") continue;
    const f = { [`set${utc}${name}`](...v) {
      const t = time(this), a = v.map((x) => +x);
      if (a.length === 0) return host.setDate(this, NaN);
      if (t !== t && i !== 0) return NaN;
      const now = split(t !== t ? 0 : t), last = i < 3 ? 3 : 7;
      for (let k = 0; k < a.length && i + k < last; k++) now[i + k] = a[k];
      return host.setDate(this, clip(makeTime(...now.slice(0, 7))));
    } };
    defineProperty(f[`set${utc}${name}`], "length", { value: [3, 2, 1, 4, 3, 2, 1][i], configurable: true });
    def(dateProto, f);
  }
});
const valid = (d) => { const t = time(d); return t !== t ? undefined : split(t); };
const dateText = (a) => `${DAYS[a[7]]} ${MONTHS[a[1]]} ${p2(a[2])} ${yearText(a[0])}`, timeText = (a) => `${p2(a[3])}:${p2(a[4])}:${p2(a[5])} GMT+0000 (Coordinated Universal Time)`;
def(dateProto, {
  getTime() { return time(this); }, valueOf() { return time(this); }, setTime(t) { time(this); return host.setDate(this, clip(+t)); }, getTimezoneOffset() { const t = time(this); return t !== t ? NaN : 0; },
  getYear() { const a = valid(this); return a ? a[0] - 1900 : NaN; }, setYear(y) { time(this); y = +y; return y !== y ? host.setDate(this, NaN) : this.setFullYear(fullYear(y)); },
  toISOString() { const a = valid(this); if (!a) throw new RangeError("Invalid time value"); return `${a[0] < 0 || a[0] > 9999 ? (a[0] < 0 ? "-" : "+") + String(Math.abs(a[0])).padStart(6, "0") : yearText(a[0])}-${p2(a[1] + 1)}-${p2(a[2])}T${p2(a[3])}:${p2(a[4])}:${p2(a[5])}.${p3(a[6])}Z`; },
  toJSON(key) { const o = toObject(this), v = toNumberHint(o); return typeof v === "number" && v - v !== 0 ? null : o.toISOString(); },
  toString() { const a = valid(this); return a ? `${dateText(a)} ${timeText(a)}` : "Invalid Date"; },
  toDateString() { const a = valid(this); return a ? dateText(a) : "Invalid Date"; }, toTimeString() { const a = valid(this); return a ? timeText(a) : "Invalid Date"; },
  toUTCString() { const a = valid(this); return a ? `${DAYS[a[7]]}, ${p2(a[2])} ${MONTHS[a[1]]} ${yearText(a[0])} ${p2(a[3])}:${p2(a[4])}:${p2(a[5])} GMT` : "Invalid Date"; },
  toLocaleDateString(locale, options) { return time(this) !== time(this) ? "Invalid Date" : new DateTimeFormat(locale, options, "date").format(this); },
  toLocaleTimeString(locale, options) { return time(this) !== time(this) ? "Invalid Date" : new DateTimeFormat(locale, options, "time").format(this); },
  toLocaleString(locale, options) { return time(this) !== time(this) ? "Invalid Date" : new DateTimeFormat(locale, options, "both").format(this); },
});
const toNumberHint = (o) => { const f = o[Symbol.toPrimitive]; if (f !== undefined && f !== null) return call(f, o, "number"); for (const name of ["valueOf", "toString"]) { const g = o[name]; if (typeof g === "function") { const v = call(g, o); if (!isObject(v)) return v; } } throw new TypeError("Cannot convert object to primitive value"); };
defineProperty(dateProto, Symbol.toPrimitive, { value: { [Symbol.toPrimitive](hint) {
  if (!isObject(this)) throw new TypeError("Date.prototype[Symbol.toPrimitive] called on non-object");
  if (hint !== "string" && hint !== "default" && hint !== "number") throw new TypeError(`Invalid hint: ${String(hint)}`);
  for (const name of hint === "number" ? ["valueOf", "toString"] : ["toString", "valueOf"]) { const f = this[name]; if (typeof f === "function") { const v = call(f, this); if (!isObject(v)) return v; } }
  throw new TypeError("Cannot convert object to primitive value");
} }[Symbol.toPrimitive], writable: false, enumerable: false, configurable: true });
alias(dateProto, "toGMTString", "toUTCString");
expose({ Date });

// Intl: English and Vietnamese patterns, no other languages, and time zones as they are today, also for the past.

const LONG_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"], LONG_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const localeOf = (l) => { const v = Array.isArray(l) ? l[0] : l; if (v === undefined) return "en-US"; const t = String(v); if (!/^[a-zA-Z]{2,8}([-_][a-zA-Z0-9]{1,8})*$/.test(t)) throw new RangeError(`Incorrect locale information provided`); return t; };
/**
 * A time zone by its name in any case, or by a distance such as `+07:00`; `undefined` if there is none.
 * `at(t)` answers how many minutes it is ahead at that moment, and what it calls itself then.
 */
const zones = new Map(), zoneOf = (wanted) => {
  const key = String(wanted).toLowerCase(); if (zones.has(key)) return zones.get(key);
  let name, rule; const far = /^([-+])([01]\d|2[0-3])(?::?([0-5]\d))?$/.exec(key);
  if (far) { const m = (+far[2] * 60 + +(far[3] ?? 0)) * (far[1] === "-" ? -1 : 1); name = `${m < 0 ? "-" : "+"}${far[2]}:${far[3] ?? "00"}`; rule = `<>${-m / 60 | 0}:${p2(Math.abs(m) % 60)}`; if (m !== 0 && Math.abs(m) < 60) rule = `<>${m < 0 ? "" : "-"}0:${p2(Math.abs(m))}`; }
  else if (/^[a-z][\w+/-]*$/.test(key)) for (const line of host.zoneRules.split("\n")) { const all = line.split(" "), at = all.findIndex((n, k) => k > 0 && n.toLowerCase() === key); if (at > 0) { name = /^(UTC|GMT|Etc\/(UTC|GMT|UCT|Zulu|Universal|Greenwich)|UCT|Zulu|Universal|Greenwich)$/.test(all[at]) ? "UTC" : all[at]; rule = all[0]; break; } }
  if (rule === undefined) return undefined;
  const zone = { name, at: clockOf(rule) }; zones.set(key, zone); return zone;
};
/** Reads a rule like `EST5EDT,M3.2.0,M11.1.0`: the names, how far behind, and when summer begins and ends. */
const clockOf = (rule) => {
  const minutes = (t) => { const [, sign, h, m = 0] = /^([-+]?)(\d+)(?::(\d+))?/.exec(t); return (+h * 60 + +m) * (sign === "-" ? -1 : 1); };
  const [zone, ...edges] = rule.split(","), [, usual, behind, summer, less] = /^(<.*?>|[a-z]+)([-+]?[\d:]+)(?:(<.*?>|[a-z]+)([-+]?[\d:]+)?)?$/i.exec(zone);
  const winter = [-minutes(behind), usual]; if (summer === undefined) return () => winter;
  const hot = [less === undefined ? winter[0] + 60 : -minutes(less), summer];
  // The `week`th such weekday of a month; the fifth is the last there is.
  const edge = (text, year, shift) => { const [date, time = "2"] = text.split("/"), [month, week, day] = date.slice(1).split(".").map(Number), first = Date.UTC(year, month - 1, 1), last = new Date(Date.UTC(year, month, 0)).getUTCDate(); let n = 1 + (day - new Date(first).getUTCDay() + 7) % 7 + (week - 1) * 7; if (n > last) n -= 7; return first + (n - 1) * 864e5 + (minutes(time) - shift) * 6e4; };
  return (t) => { const year = split(t + winter[0] * 6e4)[0], from = edge(edges[0], year, winter[0]), to = edge(edges[1], year, hot[0]); return (from < to ? t >= from && t < to : t >= from || t < to) ? hot : winter; };
};
class DateTimeFormat {
  #o; #locale; #zone;
  constructor(locale, options, usual = "date") {
    this.#locale = localeOf(locale); const o = this.#o = { ...options };
    this.#zone = zoneOf(o.timeZone ?? "UTC");
    if (this.#zone === undefined) throw new RangeError(`Invalid time zone specified: ${o.timeZone}`);
    o.timeZone = this.#zone.name;
    const has = ["weekday", "year", "month", "day", "hour", "minute", "second", "dateStyle", "timeStyle", "fractionalSecondDigits", "dayPeriod"].some((k) => o[k] !== undefined);
    if (o.dateStyle !== undefined) { const s = o.dateStyle; o.year = s === "short" ? "2-digit" : "numeric"; o.month = s === "short" ? "numeric" : s === "medium" ? "short" : "long"; o.day = "numeric"; if (s === "full") o.weekday = "long"; }
    if (o.timeStyle !== undefined) { o.hour = "numeric"; o.minute = "2-digit"; if (o.timeStyle !== "short") o.second = "2-digit"; }
    if (!has) { if (usual !== "time") { o.year = o.month = o.day = "numeric"; } if (usual !== "date") { o.hour = "numeric"; o.minute = o.second = "2-digit"; } }
  }
  formatToParts(d) {
    const o = this.#o, t = d === undefined ? host.wallTime() : +d;
    if (t !== t) throw new RangeError("Invalid time value");
    const [shift, title] = this.#zone.at(t), a = split(t + shift * 60000), vi = this.#locale.startsWith("vi"), us = this.#locale.startsWith("en"), out = [];
    const lit = (value) => out.push({ type: "literal", value }), put = (type, value) => out.push({ type, value: String(value) });
    const year = o.year === "2-digit" ? p2(a[0] % 100) : a[0], day = o.day === "2-digit" ? p2(a[2]) : a[2];
    const words = o.month === "long" || o.month === "short";
    if (o.weekday) { put("weekday", vi ? (a[7] === 0 ? "Chủ Nhật" : "Thứ " + ["", "Hai", "Ba", "Tư", "Năm", "Sáu", "Bảy"][a[7]]) : o.weekday === "long" ? LONG_DAYS[a[7]] : DAYS[a[7]]); if (o.day || o.month || o.year) lit(", "); }
    const month = words ? (vi ? "tháng " + (a[1] + 1) : o.month === "long" ? LONG_MONTHS[a[1]] : MONTHS[a[1]]) : o.month === "2-digit" ? p2(a[1] + 1) : a[1] + 1;
    const fields = us ? [["month", o.month, month], ["day", o.day, day], ["year", o.year, year]] : [["day", o.day, day], ["month", o.month, month], ["year", o.year, year]];
    let isFirst = true;
    for (const [name, wanted, value] of fields) { if (!wanted) continue; if (!isFirst) lit(words ? (us && name === "year" && o.day ? ", " : " ") : "/"); put(name, value); isFirst = false; }
    if (o.hour || o.minute || o.second) {
      if (out.length) lit(o.dateStyle === "long" || o.dateStyle === "full" ? " at " : vi ? " " : ", ");
      const half = o.hour12 ?? (o.hourCycle ? /h1/.test(o.hourCycle) : us);
      let isStart = true;
      const h = half ? a[3] % 12 || 12 : a[3];
      if (o.hour) { put("hour", o.hour === "2-digit" || !half ? p2(h) : h); isStart = false; }
      if (o.minute) { if (!isStart) lit(":"); put("minute", p2(a[4])); isStart = false; }
      if (o.second) { if (!isStart) lit(":"); put("second", p2(a[5])); }
      if (o.fractionalSecondDigits) { lit("."); put("fractionalSecond", p3(a[6]).slice(0, o.fractionalSecondDigits)); }
      if (half && o.hour) { lit(" "); put("dayPeriod", a[3] < 12 ? "AM" : "PM"); }
    }
    if (o.timeZoneName) { lit(" "); const m = Math.abs(shift); put("timeZoneName", this.#zone.name === "UTC" ? "UTC" : us && /^(E|C|M|P|AK|H)[SD]?T$/.test(title) && /^(America\/(?!Havana)|US\/|Pacific\/)/.test(this.#zone.name) ? title : m === 0 ? "GMT" : `GMT${shift < 0 ? "-" : "+"}${m / 60 | 0}${m % 60 ? ":" + p2(m % 60) : ""}`); }
    return out;
  }
  get format() { return (d) => this.formatToParts(d).map((p) => p.value).join(""); }
  formatRange(a, b) { return `${this.format(a)} – ${this.format(b)}`; }
  resolvedOptions() { return { locale: this.#locale, calendar: "gregory", numberingSystem: "latn", ...this.#o }; }
}
const SYMBOLS = { USD: "$", EUR: "€", GBP: "£", JPY: "¥", VND: "₫", CNY: "CN¥", KRW: "₩", INR: "₹" };
class NumberFormat {
  #o; #locale;
  constructor(locale, options) { this.#locale = localeOf(locale); this.#o = { style: "decimal", ...options }; if (this.#o.style === "currency" && this.#o.currency === undefined) throw new TypeError("Currency code is required with currency style."); }
  get format() { return (n) => this.formatToParts(n).map((p) => p.value).join(""); }
  formatToParts(n) {
    const o = this.#o, comma = /^(vi|de|es|it|id|pt|nl|tr)/.test(this.#locale), cents = o.style === "currency" ? (/^(VND|JPY|KRW)$/.test(o.currency) ? 0 : 2) : undefined;
    n = +n;
    if (n !== n) return [{ type: "nan", value: "NaN" }];
    let least = o.minimumFractionDigits ?? cents ?? 0, most = o.maximumFractionDigits ?? max(least, cents ?? (o.style === "percent" ? 0 : 3)), suffix = "";
    if (o.style === "percent") n *= 100;
    if (o.notation === "compact") { for (const [size, name] of [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]]) if (Math.abs(n) >= size) { n /= size; suffix = name; break; } if (o.maximumFractionDigits === undefined) most = Math.abs(n) < 100 && suffix ? 1 : 0; }
    let text = Math.abs(n) === Infinity ? "∞" : o.maximumSignificantDigits !== undefined ? String(+Math.abs(n).toPrecision(o.maximumSignificantDigits)) : roundHalf(Math.abs(n), max(most, least));
    let [whole, part = ""] = text.split(".");
    while (part.length > least && part.endsWith("0")) part = part.slice(0, -1);
    whole = whole.padStart(o.minimumIntegerDigits ?? 1, "0");
    const out = [], groups = [];
    if (o.useGrouping !== false && whole !== "∞") while (whole.length > 3) { groups.unshift(whole.slice(-3)); whole = whole.slice(0, -3); }
    groups.unshift(whole);
    const isMinus = n < 0 || Object.is(n, -0);
    if (isMinus) out.push({ type: "minusSign", value: "-" }); else if (o.signDisplay === "always") out.push({ type: "plusSign", value: "+" });
    const currency = o.style === "currency" ? { type: "currency", value: o.currencyDisplay === "code" ? o.currency : SYMBOLS[o.currency] ?? o.currency } : undefined;
    if (currency && !comma) out.push(currency, ...(currency.value.length > 2 ? [{ type: "literal", value: "\u00a0" }] : []));
    groups.forEach((g, i) => { if (i) out.push({ type: "group", value: comma ? "." : "," }); out.push({ type: "integer", value: g }); });
    if (part) out.push({ type: "decimal", value: comma ? "," : "." }, { type: "fraction", value: part });
    if (suffix) out.push({ type: "compact", value: suffix });
    if (currency && comma) out.push({ type: "literal", value: "\u00a0" }, currency);
    if (o.style === "percent") out.push({ type: "percentSign", value: "%" });
    if (o.style === "unit") out.push({ type: "literal", value: " " }, { type: "unit", value: o.unit });
    return out;
  }
  resolvedOptions() { return { locale: this.#locale, numberingSystem: "latn", ...this.#o }; }
}
/** Rounds the decimal digits a person sees, so 1.005 becomes 1.01. */
const roundHalf = (n, places) => {
  const text = String(n);
  if (text.includes("e") || places > 15) return n.toFixed(min(places, 100));
  const at = text.indexOf(".");
  if (at < 0 || text.length - at - 1 <= places) return text;
  const digits = [...(text.slice(0, at) + text.slice(at + 1, at + 1 + places))].map(Number);
  if (text[at + 1 + places] >= "5") { let i = digits.length - 1; for (; i >= 0; i--) { if (digits[i] < 9) { digits[i]++; break; } digits[i] = 0; } if (i < 0) digits.unshift(1); }
  const all = digits.join("");
  return places === 0 ? all : all.slice(0, all.length - places) + "." + all.slice(all.length - places);
};
class Collator { #o; constructor(locale, options) { this.#o = { ...options }; } get compare() { const o = this.#o; return (a, b) => { a = String(a); b = String(b); if (o.sensitivity === "base" || o.sensitivity === "accent") { a = a.toLowerCase(); b = b.toLowerCase(); } if (o.numeric) { const x = a.split(/(\d+)/), y = b.split(/(\d+)/); for (let i = 0; i < min(x.length, y.length); i++) { const r = i % 2 ? Math.sign(x[i] - y[i]) : x[i].localeCompare(y[i]); if (r) return r; } return Math.sign(x.length - y.length); } return a.localeCompare(b); }; } resolvedOptions() { return { locale: "en-US", usage: "sort", sensitivity: "variant", numeric: false, ...this.#o }; } }
class PluralRules { #o; constructor(locale, options) { this.#o = { type: "cardinal", ...options }; } select(n) { if (this.#o.type === "ordinal") { const t = n % 100; return t > 10 && t < 14 ? "other" : ["other", "one", "two", "few"][n % 10] ?? "other"; } return n === 1 ? "one" : "other"; } resolvedOptions() { return { locale: "en-US", ...this.#o }; } }
class RelativeTimeFormat { #o; constructor(locale, options) { this.#o = { numeric: "always", ...options }; } format(n, unit) { unit = String(unit).replace(/s$/, ""); if (this.#o.numeric === "auto") { if (n === 0) return unit === "day" ? "today" : `this ${unit}`; if (unit === "day" && Math.abs(n) === 1) return n < 0 ? "yesterday" : "tomorrow"; if (/^(week|month|quarter|year)$/.test(unit) && Math.abs(n) === 1) return `${n < 0 ? "last" : "next"} ${unit}`; } const m = Math.abs(n), text = `${new NumberFormat().format(m)} ${unit}${m === 1 ? "" : "s"}`; return n < 0 || Object.is(n, -0) ? `${text} ago` : `in ${text}`; } }
class ListFormat { #o; constructor(locale, options) { this.#o = { type: "conjunction", ...options }; } format(items) { const a = [...items], word = this.#o.type === "disjunction" ? "or" : "and"; return a.length < 2 ? a.join("") : a.length === 2 ? `${a[0]} ${word} ${a[1]}` : `${a.slice(0, -1).join(", ")}, ${word} ${a[a.length - 1]}`; } }
class Segmenter { #by; constructor(locale, options) { this.#by = options?.granularity ?? "grapheme"; } segment(text) { text = String(text); const parts = text.match(this.#by === "word" ? /[\p{L}\p{N}\p{M}_']+|\s+|[^]/gu : this.#by === "sentence" ? /[^.!?]+[.!?]*\s*/g : /\P{M}(?:\p{M}|\u200d\P{M}|[\ufe00-\ufe0f]|[\u{1f3fb}-\u{1f3ff}])*/gu) ?? []; let index = 0; const list = parts.map((segment) => { const s = { segment, index, input: text }; if (this.#by === "word") s.isWordLike = /[\p{L}\p{N}]/u.test(segment); index += segment.length; return s; }); return { [Symbol.iterator]: () => list[Symbol.iterator](), containing: (i) => list.findLast((s) => s.index <= i) }; } }
class DisplayNames { constructor() {} of(code) { return code; } }
class Locale { #t; constructor(t) { this.#t = localeOf(t); } toString() { return this.#t; } get baseName() { return this.#t; } get language() { return this.#t.split("-")[0]; } get region() { return this.#t.split("-")[1]; } maximize() { return this; } minimize() { return this; } }
const Intl = {};
tag(Intl, "Intl");
const parts = { DateTimeFormat, NumberFormat, Collator, PluralRules, RelativeTimeFormat, ListFormat, Segmenter, DisplayNames, Locale };
for (const name of Object.keys(parts)) {
  const C = parts[name], callable = name === "DateTimeFormat" || name === "NumberFormat" || name === "Collator";
  if (name !== "Locale") def(C, { supportedLocalesOf(l) { return l === undefined ? [] : [l].flat().map(localeOf); } });
  tag(C.prototype, "Intl." + name);
  const F = callable ? { [name]: function (locale, options) { return new C(locale, options); } }[name] : C;
  if (callable) { F.prototype = C.prototype; def(C.prototype, { constructor: F }); def(F, { supportedLocalesOf: C.supportedLocalesOf }); }
  def(Intl, { [name]: F });
}
def(Intl, { getCanonicalLocales(l) { return l === undefined ? [] : [l].flat().map(localeOf); }, supportedValuesOf() { return []; } });
expose({ Intl });
def(Number.prototype, { toLocaleString(locale, options) { return new NumberFormat(locale, options).format(this); } });
})
