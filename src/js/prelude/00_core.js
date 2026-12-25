// Before anything of the web: small helpers for the other parts, and the few things of the language
// that a browser has to see to itself. The rest of the language is V8.
//
// Pages can change every object they get hold of. So what the prelude needs of the language later
// on it takes now, while nobody else has been here.
(function (host, window) {
"use strict";
const { defineProperty, getOwnPropertyDescriptor, setPrototypeOf, create, freeze } = Object;
const { ownKeys, construct } = Reflect;
// A name that `host` lacks must not be looked up in `Object.prototype`, where a page can wait for it.
setPrototypeOf(host, null);
/** For the browser's own messages, whatever a page puts in the place of `JSON.parse`. */
host.JSON = freeze({ __proto__: null, parse: JSON.parse, stringify: JSON.stringify });
const getter = (o, name) => getOwnPropertyDescriptor(o, name).get;

/** `call(f, self, ...args)`, whatever a page has done to `f.call`. */
const call = host.call = Function.prototype.call.bind(Function.prototype.call);
host.create = create;

// Defining things

/** Puts the methods of `source` on `target` the way built-in ones are: not enumerable. */
const def = host.def = (target, source) => {
  for (const key of ownKeys(source)) {
    const d = getOwnPropertyDescriptor(source, key);
    d.enumerable = false;
    defineProperty(target, key, d);
  }
  return target;
};
host.constant = (target, values) => {
  for (const key of ownKeys(values)) defineProperty(target, key, { value: values[key], writable: false, enumerable: false, configurable: false });
};
const tag = host.tag = (proto, name) => defineProperty(proto, Symbol.toStringTag, { value: name, writable: false, enumerable: false, configurable: true });
/** Makes `name` a global the way classes of the platform are. */
const expose = host.expose = (values) => {
  for (const name of ownKeys(values)) defineProperty(window, name, { value: values[name], writable: true, enumerable: false, configurable: true });
};
host.alias = (target, to, from) => defineProperty(target, to, { value: target[from], writable: true, enumerable: false, configurable: true });
/** The members of a class of the web are enumerable, those of the language are not. */
host.show = (proto) => {
  for (const key of ownKeys(proto)) if (key !== "constructor") { const d = getOwnPropertyDescriptor(proto, key); if (d.configurable) { d.enumerable = true; defineProperty(proto, key, d); } }
  return proto;
};
host.pair = (o, key, get, set) => defineProperty(o, key, { get, set, enumerable: true, configurable: true });

// Asking about values

host.isObject = (v) => (typeof v === "object" && v !== null) || typeof v === "function";
const show = (v) => typeof v === "string" ? JSON.stringify(v) : Array.isArray(v) ? "[object Array]" : typeof v === "object" && v !== null ? "#<Object>" : String(v);
host.needFunction = (f) => { if (typeof f !== "function") throw new TypeError(`${show(f)} is not a function`); return f; };
host.toObject = (v) => { if (v === undefined || v === null) throw new TypeError("Cannot convert undefined or null to object"); return Object(v); };
host.toInteger = (v) => { v = Math.trunc(+v); return v !== v ? 0 : v + 0; };

const { isClass } = host, { isView } = ArrayBuffer, typedProto = Object.getPrototypeOf(Uint8Array.prototype);
const kindOf = getter(typedProto, Symbol.toStringTag), lengthOf = getter(typedProto, "length"), bufferOf = getter(typedProto, "buffer"), startOf = getter(typedProto, "byteOffset");
/** The buffer of a typed array, where in it, how many elements, how large they are, and its class. */
host.typedInfo = (v) => {
  const kind = isView(v) ? call(kindOf, v) : undefined;
  return kind === undefined ? undefined : [call(bufferOf, v), call(startOf, v), call(lengthOf, v), v.BYTES_PER_ELEMENT, kind];
};
const { prototype: viewProto } = DataView;
/** The same for a `DataView` as well. */
host.viewInfo = (v) => host.typedInfo(v) ?? (isView(v) ? [call(getter(viewProto, "buffer"), v), call(getter(viewProto, "byteOffset"), v), call(getter(viewProto, "byteLength"), v), 1, "DataView"] : undefined);

const NativeDate = Date, timeOf = Date.prototype.getTime, sourceOf = getter(RegExp.prototype, "source"), flagsOf = getter(RegExp.prototype, "flags");
/** The time in a `Date`, or `undefined` for anything else. */
host.dateValue = (v) => isClass(v, "Date") ? call(timeOf, v) : undefined;
host.regexSource = (v) => call(sourceOf, v);
host.regexFlags = (v) => call(flagsOf, v);

const isDetached = getter(ArrayBuffer.prototype, "detached"), { transfer } = ArrayBuffer.prototype;
/** Whether the bytes of a buffer went to somebody else. */
host.isGone = (v) => isClass(v, "ArrayBuffer") && call(isDetached, v);
/** Moves the bytes of a buffer, into another of the same size or a new one. The old one is empty from then on. */
host.moveBuffer = (b, to = undefined) => {
  if (to === undefined) return call(transfer, b);
  new Uint8Array(to).set(new Uint8Array(b));
  call(transfer, b, 0);
  return to;
};

/** Makes the prototype of a kind of iterator out of a class with a `next` method. */
host.iteratorClass = (C, name) => {
  delete C.prototype.constructor;
  setPrototypeOf(C.prototype, Iterator.prototype);
  tag(C.prototype, name);
  return C;
};

// Notes on objects that only the browser can read. It is what a `WeakMap` is for, but one lookup
// there takes as long as five of these, and they are asked for with nearly everything a page does.
//
// A class can put a private field on any object: on what the constructor of its base class returns.

const NOTHING = freeze({}), given = function (o) { return o; };
host.weakKey = () => class Note extends given {
  #note = NOTHING;
  static has(o) { return #note in o && o.#note !== NOTHING; }
  static get(o) { if (!(#note in o)) return undefined; const v = o.#note; return v === NOTHING ? undefined : v; }
  static set(o, v) { if (!(#note in o)) new Note(o); o.#note = v; }
};
const canHold = host.isObject;
host.weakHas = (o, key) => canHold(o) && key.has(o);
host.weakGet = (o, key) => canHold(o) ? key.get(o) : undefined;
host.weakSet = (o, key, v) => { key.set(o, v); };
host.weakDelete = (o, key) => { if (canHold(o) && key.has(o)) key.set(o, NOTHING); };

// The language as a page sees it

const toText = Function.prototype.toString, { sourceName } = host;
const isOurs = (f) => { const name = sourceName(f); return name !== undefined && name.startsWith("cyclops:"); };
/** Functions of the browser do not show how they are made. */
def(Function.prototype, { toString() { return typeof this === "function" && isOurs(this) ? `function ${this.name}() { [native code] }` : call(toText, this); } });
host.isClassItself = (f) => /^class\b/.test(call(toText, f));

// Without somebody who uses the page its time stands still while scripts run, see `Vm.clock`.
const { now, parse, UTC } = NativeDate;
const StillDate = function Date(...args) {
  if (new.target === undefined) return new NativeDate(host.wallTime()).toString();
  return construct(NativeDate, args.length === 0 ? [host.wallTime()] : args, new.target === StillDate ? NativeDate : new.target);
};
defineProperty(StillDate, "length", { value: 7, configurable: true });
defineProperty(StillDate, "prototype", { value: NativeDate.prototype, writable: false });
def(StillDate, { now() { return host.wallTime(); }, parse, UTC });
const useDate = (C) => { expose({ Date: C }); def(NativeDate.prototype, { constructor: C }); };
useDate(StillDate);
host.setHook("realTime", () => useDate(NativeDate));

// Memory that threads share is only for pages that nobody else has a part in, and we have none of those.
delete window.SharedArrayBuffer;
})
