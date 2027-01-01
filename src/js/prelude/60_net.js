// Talking to the network: streams, Blob, FormData, fetch, XMLHttpRequest, WebSocket, EventSource,
// cookies and storage.
//
// Blood does the sending. `host.request(kind, json, body)` starts something and answers its number;
// what comes back arrives at the hook "answer" as (number, what, json, buffer), where `what` is
// "head", "data", "end" or "fail".
(function (host, window) {
"use strict";
const { JSON } = host; // not the page's
const { platform, fault, field, isObject, call, def, expose } = host;
const { Event, EventTarget, document, URLSearchParams } = window;
const { defineProperty } = Object;
const bytesOf = (v) => v instanceof ArrayBuffer ? new Uint8Array(v) : ArrayBuffer.isView(v) ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : null;
const join = (list) => { if (list.length === 1) return list[0]; let n = 0; for (const b of list) n += b.length; const out = new Uint8Array(n); n = 0; for (const b of list) { out.set(b, n); n += b.length; } return out; };
const encode = (t) => new window.TextEncoder().encode(t), decode = (b, label = "utf-8") => new window.TextDecoder(label).decode(b);

// Asking and answering

const waiting = new Map(); // number -> what to do with an answer
const ask = host.ask = (kind, about, body, on) => { let buffer; if (body !== undefined && body !== null) buffer = body.buffer === undefined ? body : body.byteOffset === 0 && body.byteLength === body.buffer.byteLength ? body.buffer : body.slice().buffer; const id = host.request(kind, JSON.stringify(about), buffer); if (on) waiting.set(id, on); return id; };
host.setHook("answer", (id, what, json, buffer) => { const on = waiting.get(id); if (on === undefined) return; if (what === "end" || what === "fail") waiting.delete(id); const about = json === "" ? {} : JSON.parse(json); on(what, about, buffer === undefined || about.isSealed ? buffer : new Uint8Array(buffer)); });
const giveUp = host.giveUp = (id) => { if (waiting.delete(id) && !host.cancel(id)) ask("cancel", { id }); };
/**
 * Loads something for the page itself, like a script. `then(error, response, bytes)`. Whether the page
 * may have it is up to the browser (see `page/asked.blood`). What it may use but not read comes sealed
 * instead of as bytes, and so does everything with `seal`: then `host.load` and `host.readPicture` can
 * take it, and nothing here can.
 */
host.loadFile = (url, type, then, { method = "GET", body, type: bodyType, mode = "no-cors", credentials = "include", seal = false, charset = "" } = {}) => ask("fetch", { url, method, mode, credentials, seal, charset, headers: [["Accept", "*/*"], ...(bodyType ? [["Content-Type", bodyType]] : [])], type, redirect: "follow" }, body, (what, about, body) => { if (what === "head") then.head = about; else if (what === "end") then(null, then.head, body ?? new Uint8Array()); else if (what === "fail") then(about.error ?? "failed"); });

// Streams

const READ = field();
class ReadableStreamDefaultController { constructor() { throw new TypeError("Illegal constructor"); } get desiredSize() { const s = READ.get(this); return s.state === "errored" ? null : s.state === "closed" ? 0 : s.high - s.queue.length; } enqueue(v) { const s = READ.get(this); if (s.state !== "readable" || s.closing) throw new TypeError("Failed to execute 'enqueue' on 'ReadableStreamDefaultController': Cannot enqueue a chunk into a closed readable stream"); if (s.reads.length) s.reads.shift().resolve({ value: v, done: false }); else s.queue.push(v); pull(s); } close() { const s = READ.get(this); if (s.state !== "readable" || s.closing) throw new TypeError("Failed to execute 'close' on 'ReadableStreamDefaultController': Cannot close a closed readable stream"); s.closing = true; if (s.queue.length === 0) shut(s); } error(e) { const s = READ.get(this); if (s.state !== "readable") return; s.state = "errored"; s.error = e; s.queue = []; for (const r of s.reads.splice(0)) r.reject(e); s.closed.reject(e); } }
platform(ReadableStreamDefaultController); expose({ ReadableByteStreamController: ReadableStreamDefaultController });
const shut = (s) => { s.state = "closed"; for (const r of s.reads.splice(0)) r.resolve({ value: undefined, done: true }); s.closed.resolve(undefined); };
/** Asks the source for more, once at a time. Asked again meanwhile, it goes on when the source is done. */
const pull = (s) => { if (s.closing || s.state !== "readable" || !s.source.pull || !s.started || (s.queue.length >= s.high && s.reads.length === 0)) return; if (s.pulling) { s.again = true; return; } s.pulling = true; Promise.resolve().then(() => call(s.source.pull, s.source, s.controller)).then(() => { s.pulling = false; if (s.again) { s.again = false; pull(s); } }, (e) => s.controller.error(e)); };
const readFrom = (s) => { if (s.state === "errored") return Promise.reject(s.error); s.disturbed = true; if (s.queue.length) { const value = s.queue.shift(); if (s.closing && s.queue.length === 0) shut(s); else pull(s); return Promise.resolve({ value, done: false }); } if (s.state === "closed") return Promise.resolve({ value: undefined, done: true }); const p = Promise.withResolvers(); s.reads.push(p); pull(s); return p.promise; };
class ReadableStream {
  constructor(source = {}, strategy = {}) { source ??= {}; const s = { source, state: "readable", queue: [], reads: [], closing: false, high: strategy.highWaterMark ?? 1, closed: Promise.withResolvers(), locked: false, disturbed: false, started: false, controller: host.create(ReadableStreamDefaultController.prototype) }; s.closed.promise.catch(() => {}); READ.set(this, s); READ.set(s.controller, s); const go = () => { s.started = true; pull(s); }; if (source.start) { const r = call(source.start, source, s.controller); Promise.resolve(r).then(go, (e) => s.controller.error(e)); } else go(); }
  get locked() { return READ.get(this).locked; }
  getReader() { const s = READ.get(this); if (s.locked) throw new TypeError("Failed to execute 'getReader' on 'ReadableStream': ReadableStreamDefaultReader constructor can only accept readable streams that are not yet locked to a reader"); s.locked = true; return new ReadableStreamDefaultReader(s); }
  cancel(reason) { const s = READ.get(this); if (s.locked) return Promise.reject(new TypeError("Cannot cancel a locked stream")); return stop(s, reason); }
  tee() { const r = this.getReader(), out = [[], []]; let done = false, going = false; const c = [], next = () => { if (going || done) return; going = true; r.read().then((x) => { going = false; if (x.done) { done = true; for (const k of c) try { k.close(); } catch {} } else for (const k of c) try { k.enqueue(x.value); } catch {} }, (e) => c.forEach((k) => k.error(e))); return undefined; }; return out.map((_, i) => new ReadableStream({ start(k) { c[i] = k; }, pull: next })); }
  async pipeTo(to, options = {}) { const r = this.getReader(), w = to.getWriter(); try { for (;;) { const { value, done } = await r.read(); if (done) break; await w.write(value); } if (!options.preventClose) await w.close(); } catch (e) { if (!options.preventAbort) await w.abort(e).catch(() => {}); throw e; } finally { r.releaseLock(); w.releaseLock(); } }
  pipeThrough(t, options) { this.pipeTo(t.writable, options).catch(() => {}); return t.readable; }
  values() { const r = this.getReader(); return { next: () => r.read(), return: async (v) => { await r.cancel(); r.releaseLock(); return { value: v, done: true }; }, [Symbol.asyncIterator]() { return this; } }; }
  static from(items) { const it = items[Symbol.asyncIterator]?.() ?? items[Symbol.iterator](); return new ReadableStream({ async pull(c) { const { value, done } = await it.next(); if (done) c.close(); else c.enqueue(value); } }); }
}
const stop = (s, reason) => { if (s.state === "errored") return Promise.reject(s.error); if (s.state === "closed") return Promise.resolve(); s.queue = []; shut(s); return Promise.resolve(s.source.cancel ? call(s.source.cancel, s.source, reason) : undefined).then(() => undefined); };
defineProperty(ReadableStream.prototype, Symbol.asyncIterator, { value: ReadableStream.prototype.values, writable: true, configurable: true }); platform(ReadableStream);
class ReadableStreamDefaultReader { #s; constructor(s) { if (s instanceof ReadableStream) return s.getReader(); this.#s = s; } get closed() { return this.#s.closed.promise; } read() { return this.#s === null ? Promise.reject(new TypeError("This readable stream reader has been released and cannot be used to read from its previous owner stream")) : readFrom(this.#s); } cancel(r) { return stop(this.#s, r); } releaseLock() { if (this.#s) this.#s.locked = false; this.#s = null; } } platform(ReadableStreamDefaultReader); expose({ ReadableStreamBYOBReader: ReadableStreamDefaultReader });
class WritableStream {
  #sink; #locked = false; #state = "writable"; #error; #last; #closed = Promise.withResolvers();
  constructor(sink = {}, strategy = {}) { this.#sink = sink; this.#closed.promise.catch(() => {}); const c = { error: (e) => { this.#state = "errored"; this.#error = e; this.#closed.reject(e); }, signal: new window.AbortController().signal }; this.#last = Promise.resolve(sink.start ? call(sink.start, sink, c) : undefined); this.c = c; defineProperty(this, "c", { enumerable: false }); }
  get locked() { return this.#locked; }
  getWriter() { if (this.#locked) throw new TypeError("Failed to execute 'getWriter' on 'WritableStream': Cannot create writer when WritableStream is locked"); this.#locked = true; const me = this, step = (f) => { const p = me.#last.then(() => { if (me.#state === "errored") throw me.#error; return f(); }); me.#last = p.catch((e) => { if (me.#state !== "errored") me.c.error(e); }); return p; }; return { get closed() { return me.#closed.promise; }, get ready() { return me.#last.then(() => undefined); }, get desiredSize() { return me.#state === "writable" ? 1 : 0; }, write: (v) => step(() => me.#sink.write ? call(me.#sink.write, me.#sink, v, me.c) : undefined), close: () => step(() => me.#sink.close ? call(me.#sink.close, me.#sink, me.c) : undefined).then(() => { me.#state = "closed"; me.#closed.resolve(undefined); }), abort: async (r) => { me.#state = "errored"; me.#error = r; if (me.#sink.abort) await call(me.#sink.abort, me.#sink, r); }, releaseLock: () => { me.#locked = false; } }; }
  close() { const w = this.getWriter(), p = w.close(); w.releaseLock(); return p; } abort(r) { const w = this.getWriter(), p = w.abort(r); w.releaseLock(); return p; }
}
platform(WritableStream);
class TransformStream { constructor(t = {}) { let c; this.readable = new ReadableStream({ start(k) { c = k; } }, { highWaterMark: Infinity }); const ctl = { enqueue: (v) => c.enqueue(v), error: (e) => c.error(e), terminate: () => c.close(), get desiredSize() { return c.desiredSize; } }; this.writable = new WritableStream({ start: () => t.start?.(ctl), write: (v) => t.transform ? t.transform(v, ctl) : ctl.enqueue(v), async close() { await t.flush?.(ctl); try { c.close(); } catch {} }, abort: (r) => c.error(r) }); } } platform(TransformStream);
const CODING = field();
class TextDecoderStream {
  constructor(label = "utf-8", options = undefined) { const d = new window.TextDecoder(label, options), t = new TransformStream({ transform(v, c) { const s = d.decode(v, { stream: true }); if (s) c.enqueue(s); }, flush(c) { const s = d.decode(); if (s) c.enqueue(s); } }); CODING.set(this, { d, t }); }
  get encoding() { return CODING.get(this).d.encoding; } get fatal() { return CODING.get(this).d.fatal; } get ignoreBOM() { return CODING.get(this).d.ignoreBOM; } get readable() { return CODING.get(this).t.readable; } get writable() { return CODING.get(this).t.writable; }
}
platform(TextDecoderStream);
class TextEncoderStream {
  // Half of a character may come at the end of one piece, and the other half with the next.
  constructor() { let half = ""; const t = new TransformStream({ transform(v, c) { let s = half + String(v); half = /[\ud800-\udbff]$/.test(s) ? s.slice(-1) : ""; if (half) s = s.slice(0, -1); if (s) c.enqueue(encode(s)); }, flush(c) { if (half) c.enqueue(encode("\ufffd")); } }); CODING.set(this, { t }); }
  get encoding() { return "utf-8"; } get readable() { return CODING.get(this).t.readable; } get writable() { return CODING.get(this).t.writable; }
}
platform(TextEncoderStream);
/** Both ways work on everything at once: the data is there when its stream ends. */
for (const [name, work] of [["CompressionStream", host.pack], ["DecompressionStream", host.unpack]]) {
  const C = { [name]: class { constructor(format) {
    if (!["gzip", "deflate", "deflate-raw"].includes(format)) throw new TypeError(`Failed to construct '${name}': Unsupported compression format: '${format}'`);
    const parts = [], t = new TransformStream({ transform(v) { const b = bytesOf(v); if (b === null) throw new TypeError("The provided value is not of type '(ArrayBuffer or ArrayBufferView)'"); parts.push(b.slice()); }, flush(c) { const out = work(format, join(parts).buffer); if (out === undefined) { const e = new TypeError("The compressed data was not valid."); c.error(e); throw e; } if (out.byteLength) c.enqueue(new Uint8Array(out)); } });
    this.readable = t.readable; this.writable = t.writable;
  } } }[name]; platform(C);
}
for (const [name, size] of [["CountQueuingStrategy", () => 1], ["ByteLengthQueuingStrategy", (c) => c.byteLength]]) { const C = { [name]: class { constructor(o) { this.highWaterMark = o.highWaterMark; } get size() { return size; } } }[name]; platform(C); }
const streamOf = (bytes) => new ReadableStream({ start(c) { if (bytes.length) c.enqueue(bytes); c.close(); } });
const drain = async (stream) => { const r = stream.getReader(), all = []; for (;;) { const { value, done } = await r.read(); if (done) break; const b = bytesOf(value); if (b === null) throw new TypeError("Received a chunk that is not a Uint8Array"); all.push(b); } return all.length ? join(all) : new Uint8Array(); };

// Blob and File

const BLOB = field();
class Blob {
  constructor(parts = [], options = {}) { if (!isObject(parts) || typeof parts[Symbol.iterator] !== "function") throw new TypeError("Failed to construct 'Blob': The provided value cannot be converted to a sequence."); const all = []; for (const p of parts) all.push(BLOB.has(p) ? BLOB.get(p).bytes : bytesOf(p)?.slice() ?? encode(options?.endings === "native" ? String(p).replace(/\r\n?/g, "\n") : String(p))); const type = options?.type === undefined ? "" : String(options.type); BLOB.set(this, { bytes: all.length ? join(all) : new Uint8Array(), type: /[^\x20-\x7e]/.test(type) ? "" : type.toLowerCase() }); }
  get size() { return BLOB.get(this).bytes.length; } get type() { return BLOB.get(this).type; }
  slice(a = 0, b = undefined, type = "") { const r = new Blob([], { type }); BLOB.get(r).bytes = BLOB.get(this).bytes.slice(a, b); return r; }
  arrayBuffer() { return Promise.resolve(BLOB.get(this).bytes.slice().buffer); } bytes() { return Promise.resolve(BLOB.get(this).bytes.slice()); } text() { return Promise.resolve(decode(BLOB.get(this).bytes)); } stream() { return streamOf(BLOB.get(this).bytes.slice()); }
}
platform(Blob); host.isBlob = (v) => isObject(v) && BLOB.has(v); host.blobBytes = (b) => BLOB.get(b).bytes;
class File extends Blob { #name; #at; constructor(parts, name, options = {}) { if (arguments.length < 2) throw new TypeError("Failed to construct 'File': 2 arguments required, but only " + arguments.length + " present."); super(parts, options); this.#name = String(name); this.#at = options?.lastModified ?? Date.now(); } get name() { return this.#name; } get lastModified() { return this.#at; } get lastModifiedDate() { return new Date(this.#at); } get webkitRelativePath() { return ""; } } platform(File);
class FileList { constructor() { throw new TypeError("Illegal constructor"); } item(i) { return this[i] ?? null; } } platform(FileList);
// What is dragged or pasted: texts by their type, and files

const CARGO = field(); // { items: [{ kind, type, text or file }], mayWrite }
const typeName = (t) => { t = String(t).toLowerCase(); return t === "text" ? "text/plain" : t === "url" ? "text/uri-list" : t; };
class DataTransferItem {
  constructor() { throw new TypeError("Illegal constructor"); }
  get kind() { return CARGO.get(this).kind; } get type() { return CARGO.get(this).type; } getAsFile() { return CARGO.get(this).file ?? null; } webkitGetAsEntry() { return null; }
  getAsString(f) { const { text } = CARGO.get(this); if (f !== null && f !== undefined && text !== undefined) host.setTimer(() => { f(text); }, 0, false); }
}
platform(DataTransferItem);
class DataTransferItemList {
  constructor() { throw new TypeError("Illegal constructor"); }
  add(data, type = undefined) {
    const { of } = CARGO.get(this); let item; if (!CARGO.get(of).mayWrite) return null;
    if (data instanceof File) item = { kind: "file", type: data.type, file: data };
    else { if (type === undefined) throw new TypeError("Failed to execute 'add' on 'DataTransferItemList': parameter 1 is not of type 'File'."); item = { kind: "string", type: String(type).toLowerCase(), text: String(data) }; if (CARGO.get(of).items.some((i) => i.kind === "string" && i.type === item.type)) throw fault("NotSupportedError", `Failed to execute 'add' on 'DataTransferItemList': An item already exists for type '${item.type}'.`); }
    CARGO.get(of).items.push(item); shown(of); return this[this.length - 1];
  }
  remove(i) { const { of } = CARGO.get(this), c = CARGO.get(of); if (!c.mayWrite) throw fault("InvalidStateError", "Failed to execute 'remove' on 'DataTransferItemList': The data is read-only."); c.items.splice(i >>> 0, 1); shown(of); }
  clear() { const { of } = CARGO.get(this), c = CARGO.get(of); if (c.mayWrite) { c.items.length = 0; shown(of); } }
  get length() { return CARGO.get(CARGO.get(this).of).items.length; }
}
defineProperty(DataTransferItemList.prototype, Symbol.iterator, { value: Array.prototype.values, writable: true, configurable: true }); platform(DataTransferItemList);
/** Keeps the numbered places of the list in step. */
const shown = (d) => { const c = CARGO.get(d), l = c.list; for (let i = c.items.length; i in l; i++) delete l[i]; c.items.forEach((item, i) => { let v = item.shown; if (v === undefined) { v = item.shown = host.create(DataTransferItem.prototype); CARGO.set(v, item); } defineProperty(l, i, { value: v, enumerable: true, configurable: true }); }); c.files = undefined; };
class DataTransfer {
  #effect = "none"; #allowed = "none";
  constructor() { const list = host.create(DataTransferItemList.prototype); CARGO.set(this, { items: [], list, mayWrite: true }); CARGO.set(list, { of: this }); }
  get dropEffect() { return this.#effect; } set dropEffect(v) { if (/^(none|copy|link|move)$/.test(v)) this.#effect = String(v); }
  get effectAllowed() { return this.#allowed; } set effectAllowed(v) { if (/^(none|copy|copyLink|copyMove|link|linkMove|move|all|uninitialized)$/.test(v)) this.#allowed = String(v); }
  get items() { return CARGO.get(this).list; } get files() { const c = CARGO.get(this); return c.files ??= host.fileList(c.items.filter((i) => i.kind === "file").map((i) => i.file)); }
  get types() { const { items } = CARGO.get(this), t = items.filter((i) => i.kind === "string").map((i) => i.type); if (items.some((i) => i.kind === "file")) t.push("Files"); return Object.freeze(t); }
  getData(type) { type = typeName(type); const isAddress = String(arguments[0]).toLowerCase() === "url", text = CARGO.get(this).items.find((i) => i.kind === "string" && i.type === type)?.text ?? ""; return isAddress ? text.split(/\r?\n/).find((l) => l !== "" && l[0] !== "#") ?? "" : text; }
  setData(type, text) { if (arguments.length < 2) throw new TypeError(`Failed to execute 'setData' on 'DataTransfer': 2 arguments required, but only ${arguments.length} present.`); const c = CARGO.get(this); if (!c.mayWrite) return; type = typeName(type); c.items = c.items.filter((i) => i.kind !== "string" || i.type !== type); c.items.push({ kind: "string", type, text: String(text) }); shown(this); }
  clearData(type = undefined) { const c = CARGO.get(this); if (!c.mayWrite) return; c.items = c.items.filter((i) => i.kind === "file" || type !== undefined && i.type !== typeName(type)); shown(this); }
  setDragImage() {}
}
platform(DataTransfer);
/** From now on nobody changes what is in it. */
host.sealCargo = (d) => { CARGO.get(d).mayWrite = false; };
/** What a file says: in the encoding that is asked for, or else the one its type names. */
host.readAs = (bytes, label, type) => { const name = label === undefined ? undefined : host.encodingName(String(label)); return host.readPart(bytes, name === undefined ? type : "", name ?? "")[0]; };
defineProperty(FileList.prototype, Symbol.iterator, { value: Array.prototype.values, writable: true, configurable: true });
host.fileList = (files) => { const l = host.create(FileList.prototype); files.forEach((f, i) => { l[i] = f; }); defineProperty(l, "length", { value: files.length }); return l; };
/** Files a debugger puts into `<input type=file>`. They come one by one, each as { name, type } and a
 *  buffer, and go in together. */
const brought = [];
host.setHook("file", (json, buffer) => { const { name, type } = JSON.parse(json), f = new File([], name, { type }); BLOB.get(f).bytes = new Uint8Array(buffer); brought.push(f); });
host.setHook("files", (node) => { host.FILES.set(node, host.fileList(brought.splice(0))); host.fire(node, "input", { bubbles: true, composed: true }); host.fire(node, "change", { bubbles: true }); });
class FileReader extends EventTarget {
  #state = 0; #result = null; #error = null; #run = 0; get readyState() { return this.#state; } get result() { return this.#result; } get error() { return this.#error; }
  #read(b, make) { if (!host.isBlob(b)) throw new TypeError("Failed to execute 'readAs' on 'FileReader': parameter 1 is not of type 'Blob'."); if (this.#state === 1) throw fault("InvalidStateError", "The object is already busy reading Blobs."); this.#state = 1; this.#result = null; const run = ++this.#run, n = b.size; host.setTimer(() => { if (run !== this.#run) return; const P = window.ProgressEvent; host.fire(this, "loadstart", { loaded: 0, total: n, lengthComputable: true }, P); this.#result = make(BLOB.get(b).bytes); this.#state = 2; host.fire(this, "progress", { loaded: n, total: n, lengthComputable: true }, P); host.fire(this, "load", { loaded: n, total: n, lengthComputable: true }, P); host.fire(this, "loadend", { loaded: n, total: n, lengthComputable: true }, P); }, 0, false); }
  readAsText(b, label = undefined) { this.#read(b, (x) => host.readAs(x, label, b.type)); } readAsArrayBuffer(b) { this.#read(b, (x) => x.slice().buffer); } readAsDataURL(b) { this.#read(b, (x) => `data:${b.type || "application/octet-stream"};base64,${base64(x)}`); } readAsBinaryString(b) { this.#read(b, binary); } abort() { if (this.#state !== 1) return; this.#run++; this.#state = 2; this.#result = null; host.fire(this, "abort", {}, window.ProgressEvent); host.fire(this, "loadend", {}, window.ProgressEvent); }
}
host.handlers(FileReader.prototype, ["onload", "onloadstart", "onloadend", "onprogress", "onerror", "onabort"]); platform(FileReader, { EMPTY: 0, LOADING: 1, DONE: 2 });
const binary = (b) => host.latinText(b.buffer, b.byteOffset, b.length), base64 = (b) => window.btoa(binary(b));
/** Workers have one that answers at once. */
host.giveReaderSync = () => {
  class FileReaderSync {
    #read(b, how) { if (!host.isBlob(b)) throw new TypeError(`Failed to execute '${how}' on 'FileReaderSync': parameter 1 is not of type 'Blob'.`); return BLOB.get(b).bytes; }
    readAsText(b, label = undefined) { return host.readAs(this.#read(b, "readAsText"), label, b.type); } readAsArrayBuffer(b) { return this.#read(b, "readAsArrayBuffer").slice().buffer; } readAsBinaryString(b) { return binary(this.#read(b, "readAsBinaryString")); } readAsDataURL(b) { return `data:${b.type || "application/octet-stream"};base64,${base64(this.#read(b, "readAsDataURL"))}`; }
  }
  platform(FileReaderSync);
};

// FormData

const PAIRS = field();
class FormData {
  constructor(form = undefined, submitter = null) { const list = []; if (form !== undefined) { if (!host.isHtml(form, "form")) throw new TypeError("Failed to construct 'FormData': parameter 1 is not of type 'HTMLFormElement'."); list.push(...host.entriesOf(form, submitter)); } PAIRS.set(this, list); if (form !== undefined) host.fire(form, "formdata", { bubbles: true, formData: this }, window.FormDataEvent ?? Event); }
  static #value(v, name) { return host.isBlob(v) ? (v instanceof File && name === undefined ? v : (() => { const f = new File([], name ?? "blob", { type: v.type }); BLOB.get(f).bytes = BLOB.get(v).bytes; return f; })()) : String(v); }
  append(k, v, name = undefined) { PAIRS.get(this).push([String(k), FormData.#value(v, name)]); } set(k, v, name = undefined) { k = String(k); v = FormData.#value(v, name); const l = PAIRS.get(this), i = l.findIndex((p) => p[0] === k); if (i < 0) l.push([k, v]); else { l[i] = [k, v]; for (let j = l.length - 1; j > i; j--) if (l[j][0] === k) l.splice(j, 1); } }
  get(k) { return PAIRS.get(this).find((p) => p[0] === String(k))?.[1] ?? null; } getAll(k) { return PAIRS.get(this).filter((p) => p[0] === String(k)).map((p) => p[1]); } has(k) { return PAIRS.get(this).some((p) => p[0] === String(k)); } delete(k) { PAIRS.set(this, PAIRS.get(this).filter((p) => p[0] !== String(k))); }
  forEach(f, self = undefined) { for (const [k, v] of PAIRS.get(this)) call(f, self, v, k, this); } *entries() { for (const p of PAIRS.get(this)) yield [...p]; } *keys() { for (const p of PAIRS.get(this)) yield p[0]; } *values() { for (const p of PAIRS.get(this)) yield p[1]; }
}
defineProperty(FormData.prototype, Symbol.iterator, { value: FormData.prototype.entries, writable: true, configurable: true }); platform(FormData);
const multipart = (list, charset) => { const encode = (t) => host.bytesAs(t, charset); const mark = "----WebKitFormBoundary" + window.crypto.randomUUID().replace(/-/g, "").slice(0, 16), safe = (s) => s.replace(/\r\n?|\n/g, "%0D%0A").replace(/"/g, "%22"), all = []; for (const [k, v] of list) { if (typeof v === "string") all.push(encode(`--${mark}\r\nContent-Disposition: form-data; name="${safe(k)}"\r\n\r\n${v.replace(/\r\n?|\n/g, "\r\n")}\r\n`)); else all.push(encode(`--${mark}\r\nContent-Disposition: form-data; name="${safe(k)}"; filename="${safe(v.name)}"\r\nContent-Type: ${v.type || "application/octet-stream"}\r\n\r\n`), BLOB.get(v).bytes, encode("\r\n")); } all.push(encode(`--${mark}--\r\n`)); return [join(all), "multipart/form-data; boundary=" + mark]; };
/** A body in any of its forms as bytes and a content type. */
const bodyOf = (v) => { if (v === null || v === undefined) return [null, null]; if (typeof v === "string") return [encode(v), "text/plain;charset=UTF-8"]; if (host.isBlob(v)) return [BLOB.get(v).bytes, v.type || null]; const b = bytesOf(v); if (b !== null) return [b.slice(), null]; if (v instanceof FormData) return multipart(PAIRS.get(v)); if (v instanceof URLSearchParams) return [encode(v.toString()), "application/x-www-form-urlencoded;charset=UTF-8"]; if (v instanceof ReadableStream) return [v, null]; if (host.isNode(v)) return [encode(v.documentElement ? new window.XMLSerializer().serializeToString(v) : String(v)), "text/html;charset=UTF-8"]; return [encode(String(v)), "text/plain;charset=UTF-8"]; };
host.bodyOf = bodyOf;
const parseForm = (bytes, type) => { const out = new FormData(), mark = /boundary="?([^";]+)/i.exec(type)?.[1]; if (/x-www-form-urlencoded/i.test(type)) { for (const [k, v] of new URLSearchParams(decode(bytes))) out.append(k, v); return out; } if (mark === undefined) throw new TypeError("Failed to fetch"); const text = binary(bytes); for (const part of text.split("--" + mark).slice(1, -1)) { const cut = part.indexOf("\r\n\r\n"), head = part.slice(2, cut), body = Uint8Array.from(part.slice(cut + 4, -2), (c) => c.charCodeAt(0)), name = / name="([^"]*)"/.exec(head)?.[1] ?? "", file = /filename="([^"]*)"/.exec(head)?.[1]; if (file === undefined) out.append(name, decode(body)); else out.append(name, new File([body], file, { type: /content-type:\s*(.+)/i.exec(head)?.[1].trim() ?? "" })); } return out; };

// Headers, Request, Response

const HEADERS = field(), TOKEN = /^[!#$%&'*+\-.^_`|~\w]+$/, FORBIDDEN = /^(accept-charset|accept-encoding|access-control-request-.*|connection|content-length|cookie|cookie2|date|dnt|expect|host|keep-alive|origin|referer|te|trailer|transfer-encoding|upgrade|via|proxy-.*|sec-.*)$/;
class Headers {
  constructor(init = undefined) { HEADERS.set(this, { map: new Map(), guard: "none" }); if (init === undefined || init === null) return; if (init instanceof Headers) for (const [k, v] of HEADERS.get(init).map) HEADERS.get(this).map.set(k, v); else if (isObject(init) && typeof init[Symbol.iterator] === "function") for (const p of init) { const q = [...p]; if (q.length !== 2) throw new TypeError("Failed to construct 'Headers': Invalid value"); this.append(q[0], q[1]); } else if (isObject(init)) for (const k of Reflect.ownKeys(init)) { if (typeof k === "string" && Object.getOwnPropertyDescriptor(init, k)?.enumerable) this.append(k, init[k]); } else throw new TypeError("Failed to construct 'Headers': The provided value is not of type '(record<ByteString, ByteString> or sequence<sequence<ByteString>>)'."); }
  #name(k, how) { k = String(k); if (!TOKEN.test(k)) throw new TypeError(`Failed to execute '${how}' on 'Headers': Invalid name`); if (how !== "get" && how !== "has" && HEADERS.get(this).guard === "immutable") throw new TypeError(`Failed to execute '${how}' on 'Headers': Headers are immutable`); return k.toLowerCase(); }
  #value(v, how) { v = String(v).replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, ""); if (/[\0\r\n]|[^\x00-\xff]/.test(v)) throw new TypeError(`Failed to execute '${how}' on 'Headers': Invalid value`); return v; }
  #skip(k, v) { const g = HEADERS.get(this).guard; if (g === "request-no-cors" && !isSimple(k, v)) return true; return g.startsWith("request") && (FORBIDDEN.test(k) || /^x-(http-)?method(-override)?$/.test(k) && /(^|,)\s*(connect|trace|track)\s*(,|$)/i.test(v)); }
  append(k, v) { k = this.#name(k, "append"); v = this.#value(v, "append"); if (this.#skip(k, v)) return; const m = HEADERS.get(this).map; m.set(k, m.has(k) ? m.get(k) + ", " + v : v); } set(k, v) { k = this.#name(k, "set"); v = this.#value(v, "set"); if (!this.#skip(k, v)) HEADERS.get(this).map.set(k, v); } get(k) { return HEADERS.get(this).map.get(this.#name(k, "get")) ?? null; } has(k) { return HEADERS.get(this).map.has(this.#name(k, "has")); } delete(k) { HEADERS.get(this).map.delete(this.#name(k, "delete")); } getSetCookie() { return []; }
  forEach(f, self = undefined) { for (const [k, v] of this) call(f, self, v, k, this); } *entries() { for (const k of [...HEADERS.get(this).map.keys()].sort()) yield [k, HEADERS.get(this).map.get(k)]; } *keys() { for (const [k] of this) yield k; } *values() { for (const [, v] of this) yield v; }
}
defineProperty(Headers.prototype, Symbol.iterator, { value: Headers.prototype.entries, writable: true, configurable: true }); platform(Headers);
const headersWith = (init, guard) => { const h = new Headers(), given = HEADERS.get(h); given.guard = guard.startsWith("request") ? guard : "none"; if (init !== undefined && init !== null) for (const [k, v] of new Headers(init)) h.append(k, v); given.guard = guard; return h; };
const BODY = field(); // { data: bytes | stream | null, type, stream, used }
const take = async (o) => { const b = BODY.get(o); if (b.used || b.stream?.locked || (b.stream && READ.get(b.stream).disturbed)) throw new TypeError(`Failed to execute 'text' on '${o instanceof Request ? "Request" : "Response"}': body stream already read`); b.used = b.data !== null; if (b.stream) return drain(b.stream); return b.data ?? new Uint8Array(); };
const Body = {
  get body() { const b = BODY.get(this); if (b.data === null) return null; return b.stream ??= streamOf(b.data); }, get bodyUsed() { const b = BODY.get(this); return b.used || (b.stream ? READ.get(b.stream).disturbed : false); },
  async text() { return decode(await take(this)); }, async json() { return JSON.parse(decode(await take(this))); }, async arrayBuffer() { return (await take(this)).slice().buffer; }, async bytes() { return (await take(this)).slice(); }, async blob() { return new Blob([await take(this)], { type: this.headers.get("content-type") ?? "" }); }, async formData() { return parseForm(await take(this), this.headers.get("content-type") ?? ""); },
};
const setBody = (o, data, type) => BODY.set(o, { data, type, stream: data instanceof ReadableStream ? data : null, used: false });
const copyBody = (from, to) => { const b = BODY.get(from); if (b.used || b.stream?.locked) throw new TypeError("Failed to execute 'clone': body is already used"); if (b.stream) { const [x, y] = b.stream.tee(); b.stream = x; BODY.set(to, { ...b, data: y, stream: y }); } else BODY.set(to, { ...b, used: false }); };
const REQUEST = field();
const CHOICES = { mode: ["cors", "no-cors", "same-origin", "navigate"], credentials: ["omit", "same-origin", "include"], redirect: ["follow", "error", "manual"], cache: ["default", "no-store", "reload", "no-cache", "force-cache", "only-if-cached"] };
/** What a form could send as well. */
const isSimple = (k, v) => v.length <= 128 && (/^(accept|accept-language|content-language)$/.test(k) || k === "content-type" && /^(application\/x-www-form-urlencoded|multipart\/form-data|text\/plain)\s*(;|$)/i.test(v));
/** What a script says about a request, each thing read once: a getter may say something else the next time. */
const once = (init) => { const out = Object.create(null); for (const k of ["method", "mode", "credentials", "cache", "redirect", "referrer", "referrerPolicy", "integrity", "keepalive", "signal", "headers", "body"]) { const v = init[k]; if (v !== undefined) out[k] = v; } return out; };
class Request {
  constructor(input, init = {}) {
    init = once(init ?? {}); const from = input instanceof Request ? REQUEST.get(input) : null, u = from !== null ? null : host.parseUrl(String(input), host.parseUrl(document.baseURI) ?? undefined);
    if (from === null && u === null) throw new TypeError(`Failed to construct 'Request': Failed to parse URL from ${input}`);
    if (u !== null && (u.username || u.password)) throw new TypeError("Request cannot be constructed from a URL that includes credentials: " + input);
    let method = init.method === undefined ? from?.method ?? "GET" : String(init.method); if (!TOKEN.test(method)) throw new TypeError(`Failed to construct 'Request': '${method}' is not a valid HTTP method.`); if (/^(connect|trace|track)$/i.test(method)) throw new TypeError(`Failed to construct 'Request': '${method}' HTTP method is unsupported.`); if (/^(get|post|put|delete|head|options)$/i.test(method)) method = method.toUpperCase();
    const r = { method, url: from?.url ?? host.writeUrl(u), mode: init.mode ?? from?.mode ?? "cors", credentials: init.credentials ?? from?.credentials ?? "same-origin", cache: init.cache ?? from?.cache ?? "default", redirect: init.redirect ?? from?.redirect ?? "follow", referrer: init.referrer ?? from?.referrer ?? "about:client", referrerPolicy: init.referrerPolicy ?? from?.referrerPolicy ?? "", integrity: init.integrity ?? from?.integrity ?? "", keepalive: !!(init.keepalive ?? from?.keepalive), signal: init.signal ?? from?.signal ?? new window.AbortController().signal, duplex: "half", destination: "" };
    for (const [k, all] of Object.entries(CHOICES)) if (init[k] !== undefined && !all.includes(r[k] = String(r[k]))) throw new TypeError(`Failed to construct 'Request': Failed to read the '${k}' property from 'RequestInit': The provided value '${r[k]}' is not a valid enum value of type Request${k[0].toUpperCase() + k.slice(1)}.`);
    if (init.mode === "navigate") throw new TypeError("Failed to construct 'Request': Cannot construct a Request with a RequestInit whose mode member is set as 'navigate'."); if (r.mode === "no-cors" && !/^(GET|HEAD|POST)$/.test(method)) throw new TypeError(`Failed to construct 'Request': '${method}' is unsupported in no-cors mode.`);
    REQUEST.set(this, r); r.headers = headersWith(init.headers ?? from?.headers, r.mode === "no-cors" ? "request-no-cors" : "request");
    let data = null, type = null; if (init.body !== undefined && init.body !== null) { if (method === "GET" || method === "HEAD") throw new TypeError("Failed to construct 'Request': Request with GET/HEAD method cannot have body."); [data, type] = bodyOf(init.body); } else if (from !== null && BODY.get(input).data !== null) { copyBody(input, this); BODY.get(input).used = true; return; }
    if (type !== null && !r.headers.has("content-type")) r.headers.append("content-type", type); setBody(this, data, type);
  }
  clone() { const r = host.create(Request.prototype); copyBody(this, r); const a = REQUEST.get(this); REQUEST.set(r, { ...a, headers: headersWith(a.headers, a.mode === "no-cors" ? "request-no-cors" : "request") }); return r; }
}
for (const k of ["method", "url", "headers", "mode", "credentials", "cache", "redirect", "referrer", "referrerPolicy", "integrity", "keepalive", "signal", "duplex", "destination"]) defineProperty(Request.prototype, k, { get: Object.getOwnPropertyDescriptor({ get [k]() { return REQUEST.get(this)[k]; } }, k).get, enumerable: true, configurable: true });
host.mix(Request, Body); platform(Request);
const RESPONSE = field();
class Response {
  constructor(body = null, init = {}) { const status = init?.status === undefined ? 200 : init.status | 0; if (status < 200 || status > 599) throw new RangeError(`Failed to construct 'Response': The status provided (${status}) is outside the range [200, 599].`); const [data, type] = bodyOf(body); if (data !== null && [204, 205, 304].includes(status)) throw new TypeError("Failed to construct 'Response': Response with null body status cannot have body"); const headers = headersWith(init?.headers, "none"); if (type !== null && !headers.has("content-type")) headers.append("content-type", type); RESPONSE.set(this, { status, statusText: init?.statusText === undefined ? "" : String(init.statusText), headers, url: "", redirected: false, type: "default" }); setBody(this, data, type); }
  get ok() { const s = RESPONSE.get(this).status; return s >= 200 && s < 300; } clone() { const r = host.create(Response.prototype); copyBody(this, r); RESPONSE.set(r, { ...RESPONSE.get(this) }); return r; }
  static json(v, init = {}) { const r = new Response(JSON.stringify(v), init); if (!new Headers(init?.headers).has("content-type")) r.headers.set("content-type", "application/json"); return r; } static error() { const r = new Response(); Object.assign(RESPONSE.get(r), { type: "error", status: 0 }); return r; } static redirect(url, status = 302) { if (![301, 302, 303, 307, 308].includes(status)) throw new RangeError("Failed to execute 'redirect' on 'Response': Invalid status code"); return new Response(null, { status, headers: { location: host.resolve(String(url)) } }); }
}
for (const k of ["status", "statusText", "headers", "url", "redirected", "type"]) defineProperty(Response.prototype, k, { get: Object.getOwnPropertyDescriptor({ get [k]() { return RESPONSE.get(this)[k]; } }, k).get, enumerable: true, configurable: true });
host.mix(Response, Body); platform(Response);
host.netParts = { REQUEST, RESPONSE, BODY, take, setBody, headersWith };

// Sending

const originOf = (url) => host.originOf(host.parseUrl(url)), sameOrigin = (a, b) => originOf(a) === originOf(b);
const NULL_BODY = new Set([101, 204, 205, 304]);
/** A `blob:` or `data:` address holds its own answer. */
const local = host.localAnswer = (url) => {
  if (url.startsWith("blob:")) { const b = host.blobs.get(url.split("#")[0]); return b === undefined ? { error: "ERR_FILE_NOT_FOUND" } : { type: b.type, bytes: BLOB.get(b).bytes }; }
  const m = /^data:([^,]*?)(;base64)?,([\s\S]*)$/i.exec(url.split("#")[0]);
  if (m === null) return url.startsWith("data:") ? { error: "ERR_INVALID_URL" } : null;
  const text = m[3].includes("%") ? m[3].replace(/%([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))) : m[3];
  try { return { type: m[1] || "text/plain;charset=US-ASCII", bytes: new Uint8Array(m[2] ? host.bytesOfBase64(text) : host.latinBytes(text) ?? encode(text).buffer) }; } catch { return { error: "ERR_INVALID_URL" }; }
};
/** What goes over the wire: `on(what, about, bytes)`. Answers a function that stops it. */
const send = (r, on) => {
  const known = local(r.url);
  if (known !== null) { let off = false; host.setTimer(() => { if (off) return; if (known.error || r.method !== "GET" && r.method !== "HEAD") { on("fail", { error: known.error ?? "ERR_METHOD_NOT_SUPPORTED" }); return; } on("head", { status: 200, statusText: "OK", url: r.url, headers: [["content-type", known.type], ["content-length", String(known.bytes.length)]] }); on("end", {}, known.bytes.slice()); }, 0, false); return () => { off = true; }; }
  const headers = [...r.headers]; if (!headers.some((h) => h[0].toLowerCase() === "accept")) headers.push(["Accept", "*/*"]);
  const id = ask("fetch", { url: r.url.split("#")[0], method: r.method, headers, redirect: r.redirect, credentials: r.credentials, mode: r.mode, type: r.kind ?? "Fetch", stream: !!r.stream, noReferrer: r.referrer === "" || r.referrerPolicy === "no-referrer" }, r.data, on);
  const stop = () => giveUp(id); stop.id = id; return stop;
};
host.send = send;
def(window, { fetch(input, init = undefined) {
  return new Promise((yes, no) => {
    const q = new Request(input, init ?? {}), a = REQUEST.get(q), signal = a.signal;
    if (signal.aborted) { no(signal.reason); return; }
    const start = (data) => {
      let c = null, answer = null, off;
      const abort = () => { off?.(); no(signal.reason); c?.error(signal.reason); };
      signal.addEventListener("abort", abort, { once: true });
      off = send({ ...a, data, stream: true }, (what, about, bytes) => {
        if (what === "fail") { signal.removeEventListener("abort", abort); const e = new TypeError("Failed to fetch"); if (answer === null) no(e); else c?.error(e); return; }
        if (what === "head") {
          // What another site says to somebody who did not ask to be let in is nobody's business, nor where a server points that the script wants to follow itself.
          const closed = about.opaque ? "opaque" : a.redirect === "manual" && about.status === 0 ? "opaqueredirect" : null;
          if (closed !== null) { answer = host.create(Response.prototype); RESPONSE.set(answer, { status: 0, statusText: "", url: closed === "opaque" ? "" : a.url, redirected: false, type: closed, headers: headersWith([], "immutable") }); setBody(answer, null, null); yes(answer); return; }
          const empty = NULL_BODY.has(about.status) || a.method === "HEAD";
          answer = host.create(Response.prototype); RESPONSE.set(answer, { status: about.status, statusText: about.statusText ?? "", url: about.url, redirected: !!about.redirected, type: host.isOwn(about.url) ? "basic" : "cors", headers: headersWith(about.headers.filter((h) => !/^set-cookie2?$/i.test(h[0])), "immutable") });
          const s = empty ? null : new ReadableStream({ start(k) { c = k; }, cancel() { off(); } }, { highWaterMark: Infinity }); setBody(answer, s, null); yes(answer); return;
        }
        if (bytes !== undefined && bytes.length) try { c?.enqueue(bytes); } catch {}
        if (what === "end") { signal.removeEventListener("abort", abort); try { c?.close(); } catch {} }
      });
    };
    const b = BODY.get(q); if (b.stream) drain(b.stream).then(start, no); else start(b.data);
  });
} });
class XMLHttpRequestEventTarget extends EventTarget {} host.handlers(XMLHttpRequestEventTarget.prototype, ["onloadstart", "onprogress", "onabort", "onerror", "onload", "ontimeout", "onloadend"]); platform(XMLHttpRequestEventTarget);
class XMLHttpRequestUpload extends XMLHttpRequestEventTarget {} platform(XMLHttpRequestUpload);
class XMLHttpRequest extends XMLHttpRequestEventTarget {
  #state = 0; #r; #headers; #answer = null; #bytes = null; #off = null; #type = ""; #mime = null; #upload = new XMLHttpRequestUpload(); #cached; #timer; #sent = false; #isSync = false;
  constructor() { super(); this.timeout = 0; this.withCredentials = false; }
  get readyState() { return this.#state; } get upload() { return this.#upload; } get status() { return this.#answer?.status ?? 0; } get statusText() { return this.#answer?.statusText ?? ""; } get responseURL() { return this.#answer?.url.split("#")[0] ?? ""; }
  get responseType() { return this.#type; } set responseType(v) { if (this.#state >= 3) throw fault("InvalidStateError", "Failed to set the 'responseType' property on 'XMLHttpRequest': The response type cannot be set if the object's state is LOADING or DONE."); if (["", "text", "json", "blob", "arraybuffer", "document"].includes(v)) this.#type = v; }
  #go(n) { this.#state = n; host.fire(this, "readystatechange", {}); }
  open(method, url, isAsync = true) { method = String(method); if (!TOKEN.test(method)) throw fault("SyntaxError", `Failed to execute 'open' on 'XMLHttpRequest': '${method}' is not a valid HTTP method.`); const u = host.parseUrl(String(url), host.parseUrl(document.baseURI) ?? undefined); if (u === null) throw fault("SyntaxError", "Failed to execute 'open' on 'XMLHttpRequest': Invalid URL"); this.#off?.(); if (/^(get|post|put|delete|head|options)$/i.test(method)) method = method.toUpperCase(); this.#r = { method, url: host.writeUrl(u) }; this.#isSync = !isAsync; this.#headers = headersWith(undefined, "request"); this.#answer = this.#bytes = null; this.#cached = undefined; this.#sent = false; this.#go(1); }
  setRequestHeader(k, v) { if (this.#state !== 1 || this.#sent) throw fault("InvalidStateError", "Failed to execute 'setRequestHeader' on 'XMLHttpRequest': The object's state must be OPENED."); this.#headers.append(k, v); }
  #end(what) { this.#off = null; host.clearTimer(this.#timer); this.#sent = false; if (what !== "load") { this.#answer = null; this.#bytes = null; } this.#go(4); const P = window.ProgressEvent, n = this.#bytes?.length ?? 0, i = { loaded: n, total: n, lengthComputable: n > 0 }; if (what === "load") host.fire(this, "progress", i, P); host.fire(this, what, i, P); host.fire(this, "loadend", i, P); }
  send(body = null) {
    if (this.#state !== 1 || this.#sent) throw fault("InvalidStateError", "Failed to execute 'send' on 'XMLHttpRequest': The object's state must be OPENED.");
    // A page cannot be stopped in the middle of a script here, so there is no answer to wait for.
    if (this.#isSync) { const known = local(this.#r.url); if (known === null || known.error) throw fault("NetworkError", `Failed to execute 'send' on 'XMLHttpRequest': synchronous requests are not supported by this browser ('${this.#r.url}').`); this.#answer = { status: 200, statusText: "OK", url: this.#r.url, headers: [["content-type", known.type]] }; this.#bytes = known.bytes; this.#go(4); return; }
    const [data, type] = this.#r.method === "GET" || this.#r.method === "HEAD" ? [null, null] : bodyOf(body); if (type !== null && !this.#headers.has("content-type")) this.#headers.set("content-type", type);
    this.#sent = true; const P = window.ProgressEvent; host.fire(this, "loadstart", { loaded: 0, total: 0 }, P); if (!this.#sent) return; if (data !== null) host.fire(this.#upload, "loadstart", { loaded: 0, total: data.length, lengthComputable: true }, P);
    if (this.timeout > 0) this.#timer = host.setTimer(() => { this.#off?.(); this.#end("timeout"); }, this.timeout, false);
    this.#off = send({ ...this.#r, headers: this.#headers, data, mode: "cors", credentials: this.withCredentials ? "include" : "same-origin", redirect: "follow", kind: "XHR" }, (what, about, bytes) => {
      if (what === "fail") { this.#end("error"); return; }
      if (what === "head") { if (data !== null) { const i = { loaded: data.length, total: data.length, lengthComputable: true }; for (const n of ["progress", "load", "loadend"]) host.fire(this.#upload, n, i, P); } this.#answer = about; this.#go(2); return; }
      this.#bytes = this.#bytes === null ? bytes ?? new Uint8Array() : bytes === undefined ? this.#bytes : join([this.#bytes, bytes]); this.#cached = undefined; if (this.#state < 3 || what === "data") this.#go(3); if (what === "end") this.#end("load");
    });
  }
  abort() { const was = this.#sent; this.#off?.(); if (was) this.#end("abort"); this.#answer = null; this.#state = 0; }
  overrideMimeType(m) { this.#mime = String(m); } getResponseHeader(k) { k = String(k).toLowerCase(); const l = (this.#answer?.headers ?? []).filter((h) => h[0].toLowerCase() === k && !/^set-cookie/.test(k)).map((h) => h[1]); return l.length ? l.join(", ") : null; } getAllResponseHeaders() { return [...headersWith((this.#answer?.headers ?? []).filter((h) => !/^set-cookie/i.test(h[0])), "none")].map(([k, v]) => `${k}: ${v}\r\n`).join(""); }
  get #kind() { return this.#mime ?? this.getResponseHeader("content-type") ?? "text/xml"; } #text() { return this.#bytes === null ? "" : host.readPart(this.#bytes, this.#kind, "")[0]; }
  get responseText() { if (this.#type !== "" && this.#type !== "text") throw fault("InvalidStateError", `Failed to read the 'responseText' property from 'XMLHttpRequest': The value is only accessible if the object's 'responseType' is '' or 'text' (was '${this.#type}').`); return this.#state < 3 ? "" : (this.#cached ??= this.#text()); }
  get response() { if (this.#type === "" || this.#type === "text") return this.responseText; if (this.#state !== 4 || this.#bytes === null) return null; if (this.#cached === undefined) { const b = this.#bytes; this.#cached = this.#type === "arraybuffer" ? b.slice().buffer : this.#type === "blob" ? new Blob([b], { type: this.#kind }) : this.#type === "document" ? this.#document() : (() => { try { return JSON.parse(this.#text()); } catch { return null; } })(); } return this.#cached; }
  #document() { const k = this.#kind; if (this.#bytes === null || !/html|xml/i.test(k)) return null; return /html/i.test(k) ? host.newDocument(host.readPage(this.#bytes, k, "UTF-8")[0]) : host.parseXml(this.#text(), "application/xml"); }
  get responseXML() { return this.#type === "document" ? this.response : this.#type === "" && this.#state === 4 && /xml/i.test(this.#kind) ? this.#document() : null; }
}
host.handlers(XMLHttpRequest.prototype, ["onreadystatechange"]); platform(XMLHttpRequest, { UNSENT: 0, OPENED: 1, HEADERS_RECEIVED: 2, LOADING: 3, DONE: 4 });
def(window.Navigator?.prototype ?? {}, {});
host.beacon = (url, data) => { const [bytes, type] = bodyOf(data); const h = new Headers(); if (type !== null) h.set("content-type", type); const isPlain = type === null || /^(text\/plain|application\/x-www-form-urlencoded|multipart\/form-data)\s*(;|$)/i.test(type); send({ method: "POST", url: host.resolve(String(url)), headers: h, data: bytes, mode: isPlain ? "no-cors" : "cors", credentials: "include", redirect: "follow", kind: "Ping" }, () => {}); return true; };

// WebSocket and EventSource

class WebSocket extends EventTarget {
  #id; #url; #state = 0; #protocol = ""; #kind = "blob"; #timer;
  constructor(url, protocols = []) {
    super(); const u = host.parseUrl(String(url), host.parseUrl(document.baseURI) ?? undefined); if (u === null) throw fault("SyntaxError", `Failed to construct 'WebSocket': The URL '${url}' is invalid.`);
    let text = host.writeUrl(u).replace(/^http/, "ws"); if (!/^wss?:/.test(text)) throw fault("SyntaxError", `Failed to construct 'WebSocket': The URL's scheme must be either 'http', 'https', 'ws', or 'wss'. '${text.split(":")[0]}' is not allowed.`); if (text.includes("#")) throw fault("SyntaxError", "Failed to construct 'WebSocket': The URL contains a fragment identifier. Fragment identifiers are not allowed in WebSocket URLs.");
    protocols = [].concat(protocols).map(String); if (protocols.some((p) => !TOKEN.test(p)) || new Set(protocols).size !== protocols.length) throw fault("SyntaxError", "Failed to construct 'WebSocket': The subprotocol is invalid."); this.#url = text;
    this.#id = ask("ws", { url: text, protocols }, undefined, (what, about, bytes) => {
      if (what === "head") { this.#state = 1; this.#protocol = about.headers?.find((h) => h[0] === "sec-websocket-protocol")?.[1] ?? ""; host.fire(this, "open", {}); }
      else if (what === "data") { if (this.#state !== 1) return; const data = about.text ? decode(bytes ?? new Uint8Array()) : this.#kind === "arraybuffer" ? (bytes ?? new Uint8Array()).slice().buffer : new Blob([bytes ?? new Uint8Array()]); host.fire(this, "message", { data, origin: originOf(text.replace(/^ws/, "http")).replace(/^http/, "ws") }, window.MessageEvent); }
      else { const was = this.#state; this.#state = 3; host.clearTimer(this.#timer); if (what === "fail") { host.log("error", `WebSocket connection to '${text}' failed: ${about.error ?? ""}`); host.fire(this, "error", {}); } if (was !== 3) host.fire(this, "close", { code: about.code ?? 1006, reason: about.reason ?? "", wasClean: what === "end" && !!about.clean }, window.CloseEvent); }
    });
  }
  get url() { return this.#url; } get readyState() { return this.#state; } get protocol() { return this.#protocol; } get extensions() { return ""; } get bufferedAmount() { return 0; } get binaryType() { return this.#kind; } set binaryType(v) { if (v === "blob" || v === "arraybuffer") this.#kind = v; }
  send(data) { if (this.#state === 0) throw fault("InvalidStateError", "Failed to execute 'send' on 'WebSocket': Still in CONNECTING state."); if (this.#state !== 1) return; const isText = !host.isBlob(data) && bytesOf(data) === null; ask("ws.send", { id: this.#id, text: isText }, isText ? encode(String(data)) : host.isBlob(data) ? BLOB.get(data).bytes : bytesOf(data)); }
  close(code = undefined, reason = "") { if (code !== undefined && code !== 1000 && !(code >= 3000 && code <= 4999)) throw fault("InvalidAccessError", `Failed to execute 'close' on 'WebSocket': The close code must be either 1000, or between 3000 and 4999. ${code} is neither.`); reason = String(reason); if (encode(reason).length > 123) throw fault("SyntaxError", "Failed to execute 'close' on 'WebSocket': The close reason must not be greater than 123 UTF-8 bytes."); if (this.#state >= 2) return; this.#state = 2; ask("ws.close", { id: this.#id, code: code ?? 1005, reason }); }
}
host.handlers(WebSocket.prototype, ["onopen", "onmessage", "onerror", "onclose"]); platform(WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
class EventSource extends EventTarget {
  #url; #state = 0; #off; #last = ""; #wait = 3000; #with;
  constructor(url, init = {}) { super(); const u = host.parseUrl(String(url), host.parseUrl(document.baseURI) ?? undefined); if (u === null) throw fault("SyntaxError", "Failed to construct 'EventSource': Cannot open an EventSource to '" + url + "'. The URL is invalid."); this.#url = host.writeUrl(u); this.#with = !!init.withCredentials; this.#connect(); }
  #connect() { const headers = new Headers({ accept: "text/event-stream", "cache-control": "no-cache" }); if (this.#last) headers.set("last-event-id", this.#last); const d = new window.TextDecoder(); let rest = "", data = [], type = "", origin = originOf(this.#url); const again = () => { if (this.#state === 2) return; this.#state = 0; host.fire(this, "error", {}); if (this.#state !== 2) host.setTimer(() => { if (this.#state !== 2) this.#connect(); }, this.#wait, false); };
    this.#off = send({ method: "GET", url: this.#url, headers, mode: "cors", credentials: this.#with ? "include" : "same-origin", redirect: "follow", stream: true, kind: "EventSource" }, (what, about, bytes) => {
      if (what === "head") { if (about.status !== 200 || !about.headers.some((h) => /^content-type$/i.test(h[0]) && /event-stream/i.test(h[1]))) { this.#state = 2; this.#off?.(); host.fire(this, "error", {}); return; } this.#state = 1; host.fire(this, "open", {}); return; }
      if (bytes) { rest += d.decode(bytes, { stream: true }); let m; while ((m = /\r\n|\n|\r(?!$)/.exec(rest)) !== null) { const line = rest.slice(0, m.index); rest = rest.slice(m.index + m[0].length); if (line === "") { if (data.length) { const e = new window.MessageEvent(type || "message", { data: data.join("\n"), lastEventId: this.#last, origin }); host.dispatch(this, host.trust(e)); } data = []; type = ""; continue; } if (line[0] === ":") continue; const c = line.indexOf(":"), k = c < 0 ? line : line.slice(0, c), v = c < 0 ? "" : line.slice(c + 1).replace(/^ /, ""); if (k === "data") data.push(v); else if (k === "event") type = v; else if (k === "id") this.#last = v; else if (k === "retry" && /^\d+$/.test(v)) this.#wait = +v; } }
      if (what === "end" || what === "fail") again();
    }); }
  get url() { return this.#url; } get readyState() { return this.#state; } get withCredentials() { return this.#with; } close() { this.#state = 2; this.#off?.(); }
}
host.handlers(EventSource.prototype, ["onopen", "onmessage", "onerror"]); platform(EventSource, { CONNECTING: 0, OPEN: 1, CLOSED: 2 });

// Cookies: the jar is in Blood, this is a copy of what the page may see

let cookies = new Map();
const readCookies = (text) => { cookies = new Map(); for (const p of text.split("; ")) { if (p === "") continue; const i = p.indexOf("="); cookies.set(i < 0 ? "" : p.slice(0, i), i < 0 ? p : p.slice(i + 1)); } };
host.setHook("cookies", readCookies);
host.getCookies = () => [...cookies].map(([k, v]) => k === "" ? v : `${k}=${v}`).join("; ");
host.setCookie = (text) => {
  const [pair, ...rest] = text.split(";"), i = pair.indexOf("="), name = i < 0 ? "" : pair.slice(0, i).trim(), value = (i < 0 ? pair : pair.slice(i + 1)).trim(), about = Object.fromEntries(rest.map((r) => { const k = r.indexOf("="); return k < 0 ? [r.trim().toLowerCase(), ""] : [r.slice(0, k).trim().toLowerCase(), r.slice(k + 1).trim()]; }));
  if (!/^https?:/.test(document.URL) || (name === "" && value === "") || "httponly" in about || about.samesite?.toLowerCase() === "none" && !("secure" in about) || /[\0\r\n]/.test(text)) return;
  const site = window.location.hostname, domain = about.domain?.replace(/^\./, "").toLowerCase();
  if (domain && domain !== site && !site.endsWith("." + domain) || (/^__(secure|host)-/i.test(name) || "secure" in about) && !document.URL.startsWith("https:") && site !== "localhost") return;
  const isOver = about["max-age"] !== undefined ? +about["max-age"] <= 0 : about.expires !== undefined && Date.parse(about.expires) <= Date.now(), path = about.path?.[0] === "/" ? about.path : null, isSeen = path === null || window.location.pathname === path || window.location.pathname.startsWith(path.endsWith("/") ? path : path + "/");
  if (isOver) cookies.delete(name); else if (isSeen) cookies.set(name, value);
  ask("cookie", { url: document.URL, text });
};

// Storage

const AREA = field();
class Storage {
  constructor() { throw new TypeError("Illegal constructor"); }
  get length() { return AREA.get(this).map.size; } key(i) { return [...AREA.get(this).map.keys()][i] ?? null; } getItem(k) { return AREA.get(this).map.get(`${k}`) ?? null; }
  setItem(k, v) { const a = AREA.get(this); k = `${k}`; v = `${v}`; const old = a.map.get(k); if (old === v) return; const size = a.size + v.length + k.length - (old === undefined ? 0 : old.length + k.length); if (size > 5242880) throw fault("QuotaExceededError", `Failed to execute 'setItem' on 'Storage': Setting the value of '${k}' exceeded the quota.`); a.size = size; a.map.set(k, v); ask("storage", { area: a.name, key: k, value: v }); }
  removeItem(k) { const a = AREA.get(this); k = `${k}`; const old = a.map.get(k); if (old === undefined) return; a.size -= old.length + k.length; a.map.delete(k); ask("storage", { area: a.name, key: k, value: null }); } clear() { const a = AREA.get(this); if (a.map.size === 0) return; a.map.clear(); a.size = 0; ask("storage", { area: a.name, key: null, value: null }); }
}
platform(Storage);
const storageOf = (name) => { const s = host.create(Storage.prototype), a = { name, map: new Map(), size: 0 }; AREA.set(s, a); const p = new Proxy(s, { get: (t, k) => typeof k === "string" && !(k in t) ? a.map.get(k) : Reflect.get(t, k, t), set: (t, k, v) => { if (typeof k === "symbol") return Reflect.set(t, k, v); s.setItem(k, v); return true; }, has: (t, k) => k in t || a.map.has(k), deleteProperty: (t, k) => { if (typeof k === "string") s.removeItem(k); return true; }, ownKeys: () => [...a.map.keys()], getOwnPropertyDescriptor: (t, k) => a.map.has(k) ? { value: a.map.get(k), writable: true, enumerable: true, configurable: true } : undefined, defineProperty: (t, k, d) => { s.setItem(k, d.value); return true; } }); AREA.set(p, a); return [p, a]; };
const [localStorage, localArea] = storageOf("local"), [sessionStorage, sessionArea] = storageOf("session");
const canStore = () => { if (host.isSealed || /^(data|about):/.test(document.URL)) throw fault("SecurityError", "Failed to read the 'localStorage' property from 'Window': Access is denied for this document."); };
defineProperty(window, "localStorage", { get() { canStore(); return localStorage; }, enumerable: true, configurable: true }); defineProperty(window, "sessionStorage", { get() { canStore(); return sessionStorage; }, enumerable: true, configurable: true });
host.fillStorage = (area, pairs) => { const a = area === "local" ? localArea : sessionArea; a.map = new Map(pairs); a.size = pairs.reduce((n, p) => n + p[0].length + p[1].length, 0); };
/** Another tab of the same origin wrote to localStorage. */
host.setHook("storage", (key, old, value) => { if (key === null) localArea.map.clear(); else if (value === null) localArea.map.delete(key); else localArea.map.set(key, value); host.fire(window, "storage", { key, oldValue: old, newValue: value, url: document.URL, storageArea: localStorage }, window.StorageEvent); });
Object.assign(host, { encode, decode, base64, binary, originOf2: originOf, sameOrigin, PAIRS, multipart });
})
