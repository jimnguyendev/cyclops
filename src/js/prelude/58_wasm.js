// WebAssembly. Modules, instances and the rest are numbers to the engine (`host.wasm...`, see
// ../native_wasm.blood); this makes the objects scripts see out of them.
(function (host, window) {
"use strict";
const { field, isObject } = host;
const { defineProperty, freeze } = Object;

class CompileError extends Error { constructor(...a) { super(...a); } }
class LinkError extends Error { constructor(...a) { super(...a); } }
class RuntimeError extends Error { constructor(...a) { super(...a); } }
for (const C of [CompileError, LinkError, RuntimeError]) defineProperty(C.prototype, "name", { value: C.name, writable: true, enumerable: false, configurable: true });
host.setHook("wasmError", (text) => new RuntimeError(text));

const MODULE = field(), MEMORY = field(), TABLE = field(), GLOBAL = field();
/** One object for each number, however often a script gets to see it. */
const known = { memory: new Map(), table: new Map(), global: new Map() };
const wrap = (kind, C, store, number) => { let o = known[kind].get(number); if (o === undefined) { o = host.create(C.prototype); store.set(o, number); known[kind].set(number, o); } return o; };
const numberOf = (store, o, C, what) => { if (!store.has(o)) throw new TypeError(`WebAssembly.${C}.${what}: Receiver is not a WebAssembly.${C}`); return store.get(o); };

const bytesOf = (source, who) => {
  if (ArrayBuffer.isView(source)) return source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength);
  if (source instanceof ArrayBuffer) return source;
  throw new TypeError(`${who}: Argument 0 must be a buffer source`);
};
const compile = (source, who) => {
  const bytes = bytesOf(source, who);
  if (bytes.byteLength === 0) throw new CompileError(`${who}: BufferSource argument is empty`);
  const read = host.wasmRead(bytes, true);
  if (typeof read === "string") throw new CompileError(`${who}: ${read}`);
  return read;
};
const makeModule = (number) => { const m = host.create(Module.prototype); MODULE.set(m, number); return m; };
/** Whole numbers the way Web IDL checks them. */
const count = (v, who, name, most = 0xffffffff) => {
  const n = Number(v);
  if (!Number.isFinite(n)) throw new TypeError(`${who}: Property '${name}': value ${String(v)} is ${Number.isNaN(n) ? "not a number" : "not finite"}`);
  const i = Math.trunc(n);
  if (i < 0) throw new TypeError(`${who}: Property '${name}': value ${String(v)} is below the lower bound`);
  if (i > most) throw new TypeError(`${who}: Property '${name}': value ${String(v)} is above the upper bound`);
  return i;
};
const limits = (about, who, most) => {
  let min = about.initial, max = about.maximum;
  if (min === undefined) min = about.minimum;
  if (min === undefined) throw new TypeError(`${who}: Property 'initial' is required`);
  min = count(min, who, "initial", most);
  if (max !== undefined) { max = count(max, who, "maximum"); if (max < min) throw new RangeError(`${who}: Property 'maximum': value ${max} is below the lower bound ${min}`); }
  return [min, max];
};
const needObject = (about, who, what) => { if (!isObject(about)) throw new TypeError(`${who}: Argument 0 must be a ${what} descriptor`); };

class Module {
  constructor(source) { MODULE.set(this, compile(source, "WebAssembly.Module()")); }
  static exports(module) { return host.wasmAbout(numberOf(MODULE, module, "Module", "exports()"), true).map(([name, kind]) => ({ name, kind })); }
  static imports(module) { return host.wasmAbout(numberOf(MODULE, module, "Module", "imports()"), false).map(([module, name, kind]) => ({ module, name, kind })); }
  static customSections(module, name) {
    const number = numberOf(MODULE, module, "Module", "customSections()");
    if (name === undefined) throw new TypeError("WebAssembly.Module.customSections(): Argument 1 is required");
    return host.wasmCustom(number, String(name));
  }
}

/** The number in the store of what is given for an import. */
const given = (value, kind, about, who) => {
  if (kind === "function") { if (typeof value !== "function") throw new LinkError(`${who}: function import requires a callable`); return host.wasmHostFunction(value, about); }
  if (kind === "global") {
    if (GLOBAL.has(value)) return GLOBAL.get(value);
    // A plain value will do for a global that cannot change. `about` is its type then.
    if (about === undefined) throw new LinkError(`${who}: imported mutable global must be a WebAssembly.Global object`);
    if (about === "i64" ? typeof value !== "bigint" : about === "externref" ? false : about === "funcref" ? !(value === null || host.wasmIsFunction(value)) : typeof value !== "number") throw new LinkError(`${who}: global import must be a ${about === "i64" ? "BigInt" : about === "funcref" ? "function" : "number"}, valid Wasm reference, or WebAssembly.Global object`);
    return host.wasmNewGlobal(about, false, value);
  }
  const store = kind === "memory" ? MEMORY : TABLE;
  if (!store.has(value)) throw new LinkError(`${who}: ${kind} import must be a WebAssembly.${kind === "memory" ? "Memory" : "Table"} object`);
  return store.get(value);
};
const link = (instance, module, imports, who) => {
  const number = MODULE.get(module), wanted = host.wasmAbout(number, false);
  if (imports !== undefined && !isObject(imports)) throw new TypeError(`${who}: Argument 1 must be an object`);
  if (wanted.length > 0 && imports === undefined) throw new TypeError(`${who}: Imports argument must be present and must be an object`);
  const numbers = wanted.map(([from, name, kind, about], i) => {
    const holder = imports[from], here = `${who}: Import #${i} "${from}"`;
    if (!isObject(holder)) throw new TypeError(`${here}: module is not an object or function`);
    return given(holder[name], kind, about, `${here} "${name}"`);
  });
  const made = host.wasmLink(number, numbers);
  if (typeof made === "string") throw new LinkError(`${who}: ${made}`);
  const out = host.create(null);
  for (const [name, kind, index] of host.wasmAbout(number, true)) {
    const at = host.wasmExported(made[0], kind, index);
    defineProperty(out, name, { value: kind === "function" ? host.wasmFunction(at) : kind === "memory" ? wrap(kind, Memory, MEMORY, at) : kind === "table" ? wrap(kind, Table, TABLE, at) : wrap(kind, Global, GLOBAL, at), enumerable: true });
  }
  defineProperty(instance, "exports", { value: freeze(out), enumerable: true, configurable: true });
  if (made[1] !== null) made[1]();
  return instance;
};
class Instance {
  constructor(module, imports) {
    if (!MODULE.has(module)) throw new TypeError("WebAssembly.Instance(): Argument 0 must be a WebAssembly.Module");
    link(this, module, imports, "WebAssembly.Instance()");
  }
}

class Memory {
  constructor(about) {
    const who = "WebAssembly.Memory()"; needObject(about, who, "memory");
    const [min, max] = limits(about, who, 65536);
    if (about.shared) throw new TypeError(`${who}: shared memories are not supported`);
    const number = host.wasmNewMemory(min, max); MEMORY.set(this, number); known.memory.set(number, this);
  }
  get buffer() { return host.wasmBuffer(numberOf(MEMORY, this, "Memory", "buffer")); }
  grow(by) {
    const who = "WebAssembly.Memory.grow()", had = host.wasmGrowMemory(numberOf(MEMORY, this, "Memory", "grow()"), count(by, who, "delta"));
    if (had === null) throw new RangeError(`${who}: Maximum memory size exceeded`);
    return had;
  }
}

const EMPTY = Symbol();
/** What fills a table when nothing is said: no function, or `undefined`. */
const filling = (number, v) => v === EMPTY ? (TABLE_KIND.get(number) === "externref" ? undefined : null) : v;
const TABLE_KIND = new Map();
class Table {
  constructor(about, value = EMPTY) {
    const who = "WebAssembly.Table()"; needObject(about, who, "table");
    const kind = String(about.element);
    if (!["anyfunc", "externref"].includes(kind)) throw new TypeError(`${who}: Descriptor property 'element' must be a WebAssembly reference type`);
    const [min, max] = limits(about, who, 10000000);
    const number = host.wasmNewTable(kind, min, max, value === EMPTY || value === undefined ? (kind === "externref" ? undefined : null) : value);
    TABLE_KIND.set(number, kind); TABLE.set(this, number); known.table.set(number, this);
  }
  get length() { return host.wasmTableSize(numberOf(TABLE, this, "Table", "length")); }
  get(index) {
    const who = "WebAssembly.Table.get()", number = numberOf(TABLE, this, "Table", "get()"), i = count(index, who, "index");
    if (i >= host.wasmTableSize(number)) throw new RangeError(`${who}: invalid address ${i} in table of size ${host.wasmTableSize(number)}`);
    return host.wasmTableGet(number, i);
  }
  set(index, value = EMPTY) {
    const who = "WebAssembly.Table.set()", number = numberOf(TABLE, this, "Table", "set()"), i = count(index, who, "index");
    if (i >= host.wasmTableSize(number)) throw new RangeError(`${who}: invalid address ${i} in table of size ${host.wasmTableSize(number)}`);
    host.wasmTableSet(number, i, filling(number, value));
  }
  grow(by, value = EMPTY) {
    const who = "WebAssembly.Table.grow()", number = numberOf(TABLE, this, "Table", "grow()"), had = host.wasmGrowTable(number, count(by, who, "delta"), filling(number, value));
    if (had === null) throw new RangeError(`${who}: failed to grow table by ${by}`);
    return had;
  }
}

class Global {
  constructor(about, value) {
    const who = "WebAssembly.Global()"; needObject(about, who, "global");
    const isMutable = !!about.mutable, kind = String(about.value);
    if (!["i32", "i64", "f32", "f64", "externref", "anyfunc"].includes(kind)) throw new TypeError(`${who}: Descriptor property 'value' must be a WebAssembly type`);
    if (value === undefined && kind !== "externref") value = kind === "i64" ? 0n : kind === "anyfunc" ? null : 0;
    const number = host.wasmNewGlobal(kind, isMutable, value); GLOBAL.set(this, number); known.global.set(number, this);
  }
  get value() { return host.wasmGlobalGet(numberOf(GLOBAL, this, "Global", "value")); }
  set value(v) {
    const number = numberOf(GLOBAL, this, "Global", "value");
    if (!host.wasmGlobalGet(number, true)) throw new TypeError("set WebAssembly.Global.value: Can't set the value of an immutable global.");
    host.wasmGlobalSet(number, v);
  }
  valueOf() { return host.wasmGlobalGet(numberOf(GLOBAL, this, "Global", "valueOf()")); }
}

/** The bytes of a response that says it is WebAssembly. */
const received = async (source, who) => {
  const response = await source;
  if (!(response instanceof window.Response)) throw new TypeError(`${who}: Argument 0 must be a Response or a Promise resolving to a Response`);
  if (!response.ok) throw new TypeError(`${who}: HTTP status code is not ok`);
  const type = (response.headers.get("content-type") ?? "").trim().toLowerCase();
  if (type !== "application/wasm") throw new TypeError(`${who}: Incorrect response MIME type. Expected 'application/wasm'.`);
  return response.arrayBuffer();
};
const both = (bytes, imports, who) => { const module = makeModule(compile(bytes, who)); return { module, instance: link(host.create(Instance.prototype), module, imports, who) }; };
const functions = {
  validate(source) { const bytes = bytesOf(source, "WebAssembly.validate()"); return typeof host.wasmRead(bytes, false) === "number"; },
  async compile(source) { return makeModule(compile(source, "WebAssembly.compile()")); },
  async instantiate(source, imports) {
    const who = "WebAssembly.instantiate()";
    if (!isObject(source)) throw new TypeError(`${who}: Argument 0 must be a buffer source or a WebAssembly object`);
    if (MODULE.has(source)) { await null; return link(host.create(Instance.prototype), source, imports, who); }
    const bytes = bytesOf(source, who).slice(0); await null; return both(bytes, imports, who);
  },
  async compileStreaming(source) { const who = "WebAssembly.compileStreaming()"; return makeModule(compile(await received(source, who), who)); },
  async instantiateStreaming(source, imports) { const who = "WebAssembly.instantiateStreaming()"; return both(await received(source, who), imports, who); },
};

const WebAssembly = {};
for (const [name, f] of Object.entries(functions)) defineProperty(WebAssembly, name, { value: f, writable: true, enumerable: true, configurable: true });
for (const C of [Module, Instance, Memory, Table, Global]) {
  defineProperty(C.prototype, Symbol.toStringTag, { value: `WebAssembly.${C.name}`, configurable: true });
  for (const o of [C, C.prototype]) for (const k of Object.getOwnPropertyNames(o)) if (!["constructor", "prototype", "name", "length"].includes(k) || (o === Table.prototype && k === "length")) defineProperty(o, k, { enumerable: true });
}
for (const C of [Module, Instance, Memory, Table, Global, CompileError, LinkError, RuntimeError]) defineProperty(WebAssembly, C.name, { value: C, writable: true, enumerable: false, configurable: true });
defineProperty(WebAssembly, Symbol.toStringTag, { value: "WebAssembly", configurable: true });
defineProperty(window, "WebAssembly", { value: WebAssembly, writable: true, enumerable: false, configurable: true });
})
