// WebAssembly is a part of V8. What V8 leaves to the browser is to take the bytes from the network.
//
// V8 can also compile on other threads and tell us when it is done. We do not wait for that: at
// first it makes simple code, and only for functions that are called, which takes no time.
(function (host, window) {
"use strict";
const { def } = host;
// V8 puts a new WebAssembly into every page, also into one that is a copy.
host.setHook("wasm", () => {
// These run code on a stack of their own, and V8 already runs on one of ours.
for (const name of ["promising", "Suspending", "SuspendError"]) delete WebAssembly[name];
const { Module, CompileError } = WebAssembly;
host.moduleFrom = (bytes) => new Module(bytes);
// V8 does not count these memories among what may be garbage, and would wait far too long to look.
const SIZES = new WeakMap(), LIVE = new Map(); let gone, last = 0;
const bufferOf = Object.getOwnPropertyDescriptor(WebAssembly.Memory.prototype, "buffer").get;
const count = (memory) => {
  let size = SIZES.get(memory);
  if (size === undefined) { gone ??= new FinalizationRegistry((size) => { host.weigh(-size.bytes); LIVE.delete(size.id); }); SIZES.set(memory, size = { bytes: 0, id: ++last }); LIVE.set(last, new WeakRef(memory)); gone.register(memory, size); }
  const bytes = memory.buffer.byteLength;
  if (bytes !== size.bytes) { host.weigh(bytes - size.bytes); size.bytes = bytes; }
};
// What could go into a file while the page sleeps, see src/v8/attic.c: a number and the bytes, for each.
host.setHook("memories", () => {
  const all = []; let n = 0;
  for (const [id, ref] of LIVE) { const memory = ref.deref(); if (memory !== undefined) { all[n++] = id; all[n++] = Reflect.apply(bufferOf, memory, []); } }
  return all;
});
const counted = (name, look) => {
  const real = WebAssembly[name], mine = new Proxy(real, { construct(f, args, of) { const made = Reflect.construct(f, args, of === mine ? f : of); look(made); return made; } });
  def(real.prototype, { constructor: mine }); def(WebAssembly, { [name]: mine });
  return mine;
};
const Memory = counted("Memory", count), { grow } = Memory.prototype;
const Instance = counted("Instance", (made) => { for (const name of Object.keys(made.exports)) { const e = made.exports[name]; if (typeof e === "object" && e instanceof Memory) count(e); } });
def(Memory.prototype, { grow(pages) { const before = Reflect.apply(grow, this, [pages]); count(this); return before; } });
const bytesOf = async (source, who) => {
  const response = await source;
  if (!(response instanceof window.Response)) throw new TypeError(`WebAssembly.${who}(): Argument 0 must be a Response or a promise for one`);
  if (!response.ok) throw new TypeError(`WebAssembly.${who}(): HTTP status code is not ok`);
  const type = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (type !== "application/wasm") throw new TypeError(`WebAssembly.${who}(): Incorrect response MIME type. Expected 'application/wasm'.`);
  return response.arrayBuffer();
};
const named = (e, who) => { if (e instanceof CompileError) e.message = e.message.replace("WebAssembly.Module()", `WebAssembly.${who}()`); return e; };
const compile = (bytes, who) => { try { return new Module(bytes); } catch (e) { throw named(e, who); } };
const both = (bytes, imports, who) => { const module = compile(bytes, who); return { module, instance: new Instance(module, imports) }; };
def(WebAssembly, {
  async compile(bytes) { return compile(bytes, "compile"); },
  async instantiate(source, imports = undefined) { if (source instanceof Module) { await null; return new Instance(source, imports); } return both(source, imports, "instantiate"); },
  async compileStreaming(source) { return compile(await bytesOf(source, "compileStreaming"), "compileStreaming"); },
  async instantiateStreaming(source, imports = undefined) { return both(await bytesOf(source, "instantiateStreaming"), imports, "instantiateStreaming"); },
});
});
})
