// IndexedDB. The page keeps the databases that it uses in its own memory, and the browser keeps a
// log of every transaction (see `net/profile.blood`), which the next page plays from its start.
//
// Each request is carried out in a timer task of its own. The next task is set before the events
// of the current one, so a transaction stays usable through the handlers and their microtasks and
// is over before any timer that the page sets.
(function (host, window) {
"use strict";
const { JSON } = host; // not the page's
const { platform, fault, isObject, field } = host;
const { Event, EventTarget } = window;
const { defineProperty } = Object;
/** Databases of our own begin with this. */
host.HIDDEN = "\0";
let own;
const build = () => {
const illegal = () => { throw new TypeError("Illegal constructor"); };
const later = (f) => host.setTimer(f, 0, false);
const fail = (name, message, what) => { throw fault(name, what === undefined ? message : `Failed to execute '${what}': ${message}`); };
const need = (n, args, what) => { if (args < n) throw new TypeError(`Failed to execute '${what}': ${n} argument${n > 1 ? "s" : ""} required, but only ${args} present.`); };

// Keys. Inside they are numbers, strings, Dates, byte arrays and arrays of these.

const toKey = (v, seen) => {
  if (typeof v === "number") return v === v ? v : undefined;
  if (typeof v === "string") return v;
  if (!isObject(v)) return undefined;
  if (host.isClass(v, "Date")) { const t = host.dateValue(v); return t === t ? new Date(t) : undefined; }
  if (host.isClass(v, "ArrayBuffer")) return new Uint8Array(v.slice(0));
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice();
  if (!Array.isArray(v)) return undefined;
  seen ??= new Set();
  if (seen.has(v)) return undefined;
  seen.add(v);
  const out = [];
  for (let i = 0; i < v.length; i++) { const k = i in v ? toKey(v[i], seen) : undefined; if (k === undefined) return undefined; out.push(k); }
  seen.delete(v);
  return out;
};
const validKey = (v, what) => { const k = toKey(v); if (k === undefined) fail("DataError", "The parameter is not a valid key.", what); return k; };
const rank = (k) => typeof k === "number" ? 1 : typeof k === "string" ? 3 : k instanceof Date ? 2 : k instanceof Uint8Array ? 4 : 5;
const compare = (a, b) => {
  const r = rank(a), s = rank(b);
  if (r !== s) return r < s ? -1 : 1;
  if (r === 2) { a = +a; b = +b; }
  if (r < 4) return a < b ? -1 : a > b ? 1 : 0;
  for (let i = 0; i < a.length && i < b.length; i++) { const c = r === 4 ? Math.sign(a[i] - b[i]) : compare(a[i], b[i]); if (c) return c; }
  return Math.sign(a.length - b.length);
};
/** What a script gets back for a key. */
const out = (k) => k === undefined || typeof k !== "object" ? k : k instanceof Date ? new Date(+k) : k instanceof Uint8Array ? k.slice().buffer : k.map(out);

const RANGE = field();
class IDBKeyRange {
  constructor() { illegal(); }
  get lower() { return out(RANGE.get(this).lower); } get upper() { return out(RANGE.get(this).upper); }
  get lowerOpen() { return RANGE.get(this).lowerOpen; } get upperOpen() { return RANGE.get(this).upperOpen; }
  includes(key) { need(1, arguments.length, "includes' on 'IDBKeyRange"); return within(validKey(key, "includes' on 'IDBKeyRange"), RANGE.get(this)); }
  static only(v) { const k = validKey(v, "only' on 'IDBKeyRange"); return range(k, k, false, false); }
  static lowerBound(v, open = false) { return range(validKey(v, "lowerBound' on 'IDBKeyRange"), undefined, !!open, true); }
  static upperBound(v, open = false) { return range(undefined, validKey(v, "upperBound' on 'IDBKeyRange"), true, !!open); }
  static bound(a, b, lowerOpen = false, upperOpen = false) {
    const what = "bound' on 'IDBKeyRange", x = validKey(a, what), y = validKey(b, what), c = compare(x, y);
    if (c > 0 || (c === 0 && (lowerOpen || upperOpen))) fail("DataError", c ? "The lower key is greater than the upper key." : "The lower key and upper key are equal and one of the bounds is open.", what);
    return range(x, y, !!lowerOpen, !!upperOpen);
  }
}
platform(IDBKeyRange);
const range = (lower, upper, lowerOpen, upperOpen) => { const r = host.create(IDBKeyRange.prototype); RANGE.set(r, { lower, upper, lowerOpen, upperOpen }); return r; };
const below = (k, r) => r.lower !== undefined && (r.lowerOpen ? compare(k, r.lower) <= 0 : compare(k, r.lower) < 0);
const above = (k, r) => r.upper !== undefined && (r.upperOpen ? compare(k, r.upper) >= 0 : compare(k, r.upper) > 0);
const within = (k, r) => !below(k, r) && !above(k, r);
const ALL = { lower: undefined, upper: undefined };
/** A key or a range given by a script; `required` is for `get` and `delete`. */
const query = (v, what, required) => {
  if (v === undefined || v === null) { if (required) fail("DataError", "No key or key range specified.", what); return ALL; }
  if (RANGE.has(v)) return RANGE.get(v);
  const k = validKey(v, what);
  return { lower: k, upper: k };
};

// Sorted lists. Records are { key, bytes, keys }: the value as bytes, and under which keys it is in
// which index, as [index id, keys]. Index entries are { key, primary }.

const NO_KEYS = [];
/** A record that was read. Its bytes stay in the log, and are only cut out when somebody asks. */
class Read {
  constructor(key, log, at, size, keys) { this.key = key; this.log = log; this.at = at; this.size = size; this.keys = keys; }
  get bytes() { return this.log.subarray(this.at, this.at + this.size); }
}

/** The first place where `test` no longer holds. */
const search = (list, test) => { let a = 0, b = list.length; while (a < b) { const m = (a + b) >> 1; if (test(list[m])) a = m + 1; else b = m; } return a; };
const placeOf = (records, key) => search(records, (r) => compare(r.key, key) < 0);
const span = (list, r) => [r.lower === undefined ? 0 : search(list, (e) => below(e.key, r)), r.upper === undefined ? list.length : search(list, (e) => !above(e.key, r))];
const slice = (list, r, count) => { const [a, b] = span(list, r); count = count === undefined ? 0 : count >>> 0; return list.slice(a, count ? Math.min(b, a + count) : b); };

// Key paths

const validPath = (p) => typeof p === "string" && (p === "" || /^[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*(\.[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*)*$/u.test(p));
const keyPathOf = (p, what) => {
  if (p === undefined || p === null) return null;
  const path = Array.isArray(p) ? p.map(String) : String(p);
  if (Array.isArray(path) ? !path.length || !path.every(validPath) : !validPath(path)) fail("SyntaxError", "The keyPath option is not a valid key path.", what);
  return path;
};
const read = (value, path) => {
  if (Array.isArray(path)) { const all = path.map((p) => read(value, p)); return all.includes(undefined) ? undefined : all; }
  if (path === "") return value;
  for (const part of path.split(".")) {
    if (value === null || value === undefined) return undefined;
    if (!(part === "length" && (typeof value === "string" || Array.isArray(value)) || isObject(value) && Object.prototype.hasOwnProperty.call(value, part) || host.isBlob?.(value))) return undefined;
    value = value[part];
  }
  return value;
};
/** Puts a generated key into the value, making the objects on the way. */
const inject = (value, path, key, what) => {
  const parts = path.split("."), last = parts.pop();
  for (const part of parts) { if (!isObject(value)) break; if (!Object.prototype.hasOwnProperty.call(value, part)) value[part] = {}; value = value[part]; }
  if (!isObject(value)) fail("DataError", "A generated key could not be inserted into the value.", what);
  value[last] = key;
};
/** The keys under which a value appears in an index. */
const indexKeys = (index, value) => {
  const v = read(value, index.keyPath);
  if (index.multiEntry && Array.isArray(v)) { const found = []; for (const item of v) { const k = toKey(item); if (k !== undefined && !found.some((x) => compare(x, k) === 0)) found.push(k); } return found; }
  const k = v === undefined ? undefined : toKey(v);
  return k === undefined ? [] : [k];
};
const keysFor = (store, value) => { const all = []; for (const index of store.indexes.values()) { const keys = indexKeys(index, value); if (keys.length) all.push([index.id, keys]); } return all; };
const byKey = (a, b) => compare(a.key, b.key) || compare(a.primary, b.primary);
/** The list of an index is made when somebody asks for it, and kept up from then on. */
const entriesOf = (store, index) => {
  if (index.list === null) {
    const list = [];
    for (const r of store.records) for (const [id, keys] of r.keys) if (id === index.id) for (const key of keys) list.push({ key, primary: r.key });
    index.list = list.sort(byKey);
  }
  return index.list;
};
const inIndexes = (store, r, isNew) => {
  for (const index of store.indexes.values()) {
    if (index.list === null) continue;
    for (const [id, keys] of r.keys) if (id === index.id) for (const key of keys) {
      const e = { key, primary: r.key }, i = search(index.list, (x) => byKey(x, e) < 0);
      if (isNew) index.list.splice(i, 0, e); else index.list.splice(i, 1);
    }
  }
};
/** Puts a record in its place and answers the one that was there. */
const putIn = (store, r) => {
  const { records } = store, n = records.length;
  if (n === 0 || compare(records[n - 1].key, r.key) < 0) { records.push(r); inIndexes(store, r, true); return undefined; }
  const i = placeOf(records, r.key), old = records[i], there = compare(old.key, r.key) === 0;
  if (there) inIndexes(store, old, false);
  records.splice(i, there ? 1 : 0, r);
  inIndexes(store, r, true);
  return there ? old : undefined;
};
/** Takes all records in a range out and answers them. */
const takeOut = (store, r) => {
  const [a, b] = span(store.records, r);
  if (a >= b) return [];
  const gone = store.records.splice(a, b - a);
  if (gone.length > 100) for (const index of store.indexes.values()) index.list = null;
  else for (const x of gone) inIndexes(store, x, false);
  return gone;
};
const addIndex = (store, index) => {
  store.indexes.set(index.name, index);
  for (const r of store.records) { const keys = indexKeys(index, host.fromBytes(r.bytes)); if (keys.length) r.keys = [...r.keys, [index.id, keys]]; }
};
/** Whether another record already has one of these keys in a unique index. */
const clashes = (store, index, all, primary) => all.some(([id, keys]) => id === index.id && keys.some((k) => { const list = entriesOf(store, index), i = search(list, (e) => compare(e.key, k) < 0); for (let j = i; j < list.length && compare(list[j].key, k) === 0; j++) if (compare(list[j].primary, primary) !== 0) return true; return false; }));

// The log. A transaction becomes one change: a list of steps in JSON, and the values in one piece.
//
//   length of the JSON u32 | JSON | values
//
// Stores and indexes have numbers there, since their names can change.

const toJson = (k) => k === undefined ? null : typeof k === "number" ? (Number.isFinite(k) ? k : { n: String(k) }) : typeof k === "string" ? k : k instanceof Date ? { d: +k } : k instanceof Uint8Array ? { b: [...k] } : k.map(toJson);
const fromJson = (j) => j === null ? undefined : typeof j !== "object" ? j : Array.isArray(j) ? j.map(fromJson) : j.n !== undefined ? Number(j.n) : j.d !== undefined ? new Date(j.d) : new Uint8Array(j.b);
const newDatabase = (name) => ({
  name, version: 0, stores: new Map(), connections: new Set(), running: [], waiting: null, ids: 0,
  // How many changes the browser had when it was asked, how many this page knows, changes by other
  // pages that wait for a transaction to end, and how long the log is and may become.
  first: 0, seen: 0, news: [], logged: 0, most: 1 << 20, room: Infinity, isGone: false,
});
const putStep = (store, r) => ["put", store.id, toJson(r.key), r.bytes.length, r.keys.map(([id, keys]) => [id, keys.map(toJson)])];
const change = (steps, values) => {
  const json = new Uint8Array(host.encodeText(JSON.stringify(steps)));
  let size = 4 + json.length;
  for (const v of values) size += v.length;
  const all = new Uint8Array(size);
  new DataView(all.buffer).setUint32(0, json.length, true); all.set(json, 4);
  size = 4 + json.length;
  for (const v of values) { all.set(v, size); size += v.length; }
  return all;
};
const play = (data, bytes) => {
  const end = 4 + new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true), stores = new Map();
  for (const store of data.stores.values()) stores.set(store.id, store);
  let at = end;
  for (const [what, id, ...more] of JSON.parse(host.decodeText(bytes.buffer, bytes.byteOffset + 4, end - 4, false))) {
    if (what === "version") { data.version = id; continue; }
    const store = stores.get(id);
    if (what === "store") {
      const [name, keyPath, autoIncrement] = more, made = { id, name, keyPath, autoIncrement, next: 1, records: [], indexes: new Map(), deleted: false };
      stores.set(id, made); data.stores.set(name, made); data.ids = Math.max(data.ids, id);
      continue;
    }
    if (store === undefined) { if (what === "put") at += more[1]; continue; }
    switch (what) {
      case "put": { const [key, length, keys] = more; putIn(store, new Read(fromJson(key), bytes, at, length, keys.length ? keys.map(([i, k]) => [i, k.map(fromJson)]) : NO_KEYS)); at += length; break; }
      case "remove": { const [lower, upper, lowerOpen, upperOpen] = more; takeOut(store, { lower: fromJson(lower), upper: fromJson(upper), lowerOpen, upperOpen }); break; }
      case "next": store.next = more[0]; break;
      case "rename": data.stores.delete(store.name); store.name = more[0]; data.stores.set(store.name, store); break;
      case "drop": data.stores.delete(store.name); store.deleted = true; break;
      case "index": { const [i, name, keyPath, unique, multiEntry] = more; addIndex(store, { id: i, name, keyPath, unique, multiEntry, list: null, deleted: false }); data.ids = Math.max(data.ids, i); break; }
      case "dropIndex": for (const index of store.indexes.values()) if (index.id === more[0]) { store.indexes.delete(index.name); index.deleted = true; } break;
    }
  }
};
const storeStep = (s) => ["store", s.id, s.name, s.keyPath, s.autoIncrement], indexStep = (s, i) => ["index", s.id, i.id, i.name, i.keyPath, i.unique, i.multiEntry];
/** Writes a log anew that says much more than there is. */
const shorten = (data) => {
  if (data.logged <= data.most) return;
  let live = 0;
  for (const store of data.stores.values()) for (const r of store.records) live += r.bytes.length + 100;
  data.most = 2 * live + (1 << 20);
  if (data.logged <= data.most || data.news.length || data.running.length) return;
  const steps = [["version", data.version]], values = [];
  for (const store of data.stores.values()) {
    steps.push(storeStep(store), ["next", store.id, store.next]);
    for (const index of store.indexes.values()) steps.push(indexStep(store, index));
    for (const r of store.records) { steps.push(putStep(store, r)); values.push(r.bytes); }
  }
  const all = change(steps, values);
  host.ask("db.renew", { name: data.name, version: data.version, seen: data.seen }, all);
  data.logged = all.length;
};
/** Sends off what a transaction has done. Answers false if there is no room for it. */
const save = (t) => {
  const { data } = t;
  if (!t.steps.length || !host.keeps || data.isGone) return true;
  for (const store of t.counted) t.steps.push(["next", store.id, store.next]);
  const all = change(t.steps, t.values);
  if (all.length > data.room) return false;
  host.ask("db.write", { name: data.name, version: data.version }, all);
  data.room -= all.length; data.logged += all.length; data.seen++;
  return true;
};
/** Takes in what other pages have written, unless a transaction here is in the middle of writing. */
const catchUp = (data) => {
  if (!data.news.length || data.running.some((tx) => { const t = TX.get(tx); return t.started && t.mode !== "readonly"; })) return;
  for (const bytes of data.news.splice(0)) {
    const old = data.version;
    play(data, bytes);
    data.seen++; data.logged += bytes.length; data.room -= bytes.length;
    if (data.version !== old) for (const db of [...data.connections]) if (!DB.get(db).closing) fire(db, "versionchange", { oldVersion: old, newVersion: data.version }, IDBVersionChangeEvent);
  }
};
/** Another page has changed a database. Nobody tells a page that has never opened one. */
const hearOthers = (name, count, buffer) => {
  const data = databases.get(name);
  if (data === undefined) return;
  if (buffer === null) {
    for (const db of [...data.connections]) if (!DB.get(db).closing)
      fire(db, "versionchange", { oldVersion: data.version, newVersion: count || null }, IDBVersionChangeEvent);
    return;
  }
  if (buffer !== undefined && count <= data.first) return;
  if (buffer !== undefined) { data.news.push(new Uint8Array(buffer)); return catchUp(data); }
  data.isGone = true;
  databases.delete(name);
  for (const db of [...data.connections]) if (!DB.get(db).closing) fire(db, "versionchange", { oldVersion: data.version, newVersion: null }, IDBVersionChangeEvent);
};
/** Finds a database, in this page or in the browser: `then(data, error)`, without data if there is none. */
const load = (name, then) => {
  host.setHook("database", hearOthers);
  const found = databases.get(name);
  if (found !== undefined || !host.keeps) return then(found);
  host.ask("db.open", { name }, undefined, (what, about, log) => {
    const data = newDatabase(name);
    // A large log is the file itself, with its name in front. It is not to be written to.
    if (about.from) log = log.subarray(about.from);
    data.first = data.seen = about.count; data.room = about.room; data.logged = log.length;
    try { for (let at = 0; at < log.length;) { const n = new DataView(log.buffer, log.byteOffset + at).getUint32(0, true); play(data, log.subarray(at + 16, at + 16 + n)); at += 16 + n; } }
    catch (e) { return then(undefined, fault("UnknownError", `Internal error opening the database: ${e}`)); }
    if (data.version) { databases.set(name, data); shorten(data); }
    then(data);
  });
};

// Requests

const REQUEST = field(), PARENT = field();
const parentBefore = host.eventParent;
host.eventParent = (node, event) => PARENT.has(node) ? PARENT.get(node) : parentBefore(node, event);
/** Fires an event and says whether a listener threw. */
const fire = (target, type, init, C) => {
  const report = host.report;
  let threw = false;
  host.report = (e) => { threw = true; return report(e); };
  const e = host.trust(new (C ?? Event)(type, init));
  const proceed = host.dispatch(target, e);
  host.report = report;
  return { threw, proceed };
};
class IDBRequest extends EventTarget {
  constructor() { illegal(); }
  get result() { const s = REQUEST.get(this); if (!s.done) fail("InvalidStateError", "The request has not finished.", "result' on 'IDBRequest"); return s.result; }
  get error() { const s = REQUEST.get(this); if (!s.done) fail("InvalidStateError", "The request has not finished.", "error' on 'IDBRequest"); return s.error; }
  get source() { return REQUEST.get(this).source; } get transaction() { return REQUEST.get(this).transaction; }
  get readyState() { return REQUEST.get(this).done ? "done" : "pending"; }
}
host.handlers(IDBRequest.prototype, ["onsuccess", "onerror"]); platform(IDBRequest);
class IDBOpenDBRequest extends IDBRequest {}
host.handlers(IDBOpenDBRequest.prototype, ["onblocked", "onupgradeneeded"]); platform(IDBOpenDBRequest);
const newRequest = (source, transaction, C = IDBRequest) => {
  const r = host.create(C.prototype);
  REQUEST.set(r, { done: false, result: undefined, error: null, source, transaction });
  return r;
};
const answer = (request, result, error = null) => { const s = REQUEST.get(request); s.done = true; s.result = result; s.error = error; };

class IDBVersionChangeEvent extends Event {
  #old; #new;
  constructor(type, init = {}) { super(type, init); this.#old = init?.oldVersion ?? 0; this.#new = init?.newVersion ?? null; }
  get oldVersion() { return this.#old; } get newVersion() { return this.#new; }
}
platform(IDBVersionChangeEvent);

// Transactions

const TX = field();
class IDBTransaction extends EventTarget {
  constructor() { illegal(); }
  get db() { return TX.get(this).db; } get mode() { return TX.get(this).mode; } get durability() { return TX.get(this).durability; }
  get error() { return TX.get(this).error; }
  get objectStoreNames() { const t = TX.get(this); return names(t.mode === "versionchange" ? DB.get(t.db).data.stores.keys() : t.scope); }
  objectStore(name) {
    const what = "objectStore' on 'IDBTransaction", t = TX.get(this);
    need(1, arguments.length, what); name = String(name);
    if (t.finished) fail("InvalidStateError", "The transaction has finished.", what);
    const store = DB.get(t.db).data.stores.get(name);
    if (store === undefined || (t.mode !== "versionchange" && !t.scope.includes(name))) fail("NotFoundError", "The specified object store was not found.", what);
    return storeHandle(this, store);
  }
  abort() { const t = TX.get(this); if (t.finished || t.committing) fail("InvalidStateError", "The transaction has finished.", "abort' on 'IDBTransaction"); abort(this, null); }
  commit() { const t = TX.get(this); if (t.finished || t.committing || !t.active) fail("InvalidStateError", "The transaction is not active.", "commit' on 'IDBTransaction"); t.committing = true; }
}
host.handlers(IDBTransaction.prototype, ["onabort", "oncomplete", "onerror"]); platform(IDBTransaction);
const newTransaction = (db, scope, mode, durability = "default") => {
  const tx = host.create(IDBTransaction.prototype), data = DB.get(db).data;
  TX.set(tx, { db, scope, mode, durability, data, queue: [], undo: [], steps: [], values: [], counted: new Set(), handles: new Map(), active: true, started: false, committing: false, finished: false, error: null });
  PARENT.set(tx, db);
  data.running.push(tx);
  return tx;
};
/** A writer waits for all earlier users of its stores, a reader for earlier writers. */
const blocked = (tx) => {
  const t = TX.get(tx);
  for (const other of t.data.running) {
    if (other === tx) return false;
    const o = TX.get(other);
    if ((t.mode !== "readonly" || o.mode !== "readonly") && (o.mode === "versionchange" || t.scope.some((n) => o.scope.includes(n)))) return true;
  }
  return false;
};
let ticket = 0;
const start = (tx) => {
  const t = TX.get(tx);
  if (t.started || t.ticket || t.finished || blocked(tx)) return;
  const run = () => { t.started = true; later(() => step(tx)); };
  if (!host.keeps) return run();
  t.ticket = ++ticket;
  const acquire = () => {
    if (t.finished) return;
    if (t.data.isGone) return abort(tx, fault("AbortError", "Database deleted"));
    host.ask("db.lock", { name: t.data.name, ticket: t.ticket, reader: +(t.mode==="readonly"), seen: t.data.seen }, undefined, (_, reply) => {
      if (t.finished) return;
      if (reply.ready) return run();
      if (++attempts > 3000) return abort(tx, fault("TimeoutError", "Waiting for another database connection"));
      host.setTimer(acquire, Math.min(attempts, 10), false);
    });
  };
  let attempts = 0;
  acquire();
};
/** Carries out one request, or commits if there is none left. */
const step = (tx) => {
  const t = TX.get(tx);
  if (t.finished) return;
  t.active = false;
  const next = t.queue.shift();
  if (next === undefined) return commit(tx);
  later(() => step(tx));
  const [request, work] = next;
  let result, error = null;
  try { result = work(); } catch (e) { error = e; }
  answer(request, result, error);
  if (!t.committing) t.active = true;
  if (error === null) { if (fire(request, "success").threw) abort(tx, fault("AbortError", "An exception was thrown in a success event handler.")); }
  else { const { threw, proceed } = fire(request, "error", { bubbles: true, cancelable: true }); if (threw || proceed) abort(tx, threw ? fault("AbortError", "An exception was thrown in an error event handler.") : error); }
};
const commit = (tx) => { const t = TX.get(tx); if (!save(t)) return abort(tx, fault("QuotaExceededError", "There is no room for this transaction.")); finish(tx); shorten(t.data); fire(tx, "complete"); t.then?.(true); };
const abort = (tx, error) => {
  const t = TX.get(tx);
  if (t.finished) return;
  t.error = error;
  for (let i = t.undo.length - 1; i >= 0; i--) t.undo[i]();
  const pending = t.queue.splice(0);
  finish(tx);
  later(() => {
    for (const [request] of pending) { answer(request, undefined, fault("AbortError", "The transaction was aborted.")); fire(request, "error", { bubbles: true, cancelable: true }); }
    fire(tx, "abort", { bubbles: true });
    t.then?.(false);
  });
};
const finish = (tx) => {
  const t = TX.get(tx), running = t.data.running;
  t.finished = true; t.active = false;
  running.splice(running.indexOf(tx), 1);
  if (t.ticket) host.ask("db.release", { ticket: t.ticket });
  catchUp(t.data);
  for (const other of running.slice()) start(other);
  DB.get(t.db).open.delete(tx);
  closed(t.db);
};
/** Queues `work` as a request of the transaction. */
const ask = (tx, source, work, request = newRequest(source, tx)) => { PARENT.set(request, tx); TX.get(tx).queue.push([request, work]); return request; };

// Object stores, indexes and cursors

const listProto = { contains(name) { return Array.prototype.includes.call(this, String(name)); }, item(i) { return this[i] ?? null; } };
class DOMStringList { constructor() { illegal(); } get length() { return host.weakGet(this, LENGTH); } }
const LENGTH = host.weakKey();
host.def(DOMStringList.prototype, listProto);
defineProperty(DOMStringList.prototype, Symbol.iterator, { value: Array.prototype.values, writable: true, configurable: true });
platform(DOMStringList);
const names = (from) => { const list = host.create(DOMStringList.prototype), all = [...from].sort(); all.forEach((n, i) => defineProperty(list, i, { value: n, enumerable: true, configurable: true })); host.weakSet(list, LENGTH, all.length); return list; };

/** Throws unless the store (and index) still exist and the transaction takes requests. */
const usable = (s, what, writes) => {
  const t = TX.get(s.tx);
  if (s.store.deleted || s.index?.deleted) fail("InvalidStateError", `The ${s.index ? "index or its object store" : "object store"} has been deleted.`, what);
  if (!t.active) fail("TransactionInactiveError", t.finished ? "The transaction has finished." : "The transaction is not active.", what);
  if (writes && t.mode === "readonly") fail("ReadOnlyError", "The transaction is read-only.", what);
  return t;
};
const copy = (v, what) => { try { return host.clone(v); } catch (e) { if (what === undefined || e?.name !== "DataCloneError") throw e; fail("DataCloneError", e.message, what); } };
const insertRecord = (t, store, r) => {
  const old = putIn(store, r);
  t.steps.push(putStep(store, r)); t.values.push(r.bytes);
  t.undo.push(() => { if (old === undefined) takeOut(store, { lower: r.key, upper: r.key }); else putIn(store, old); });
};
const removeRange = (t, store, r) => {
  const gone = takeOut(store, r);
  if (!gone.length) return;
  t.steps.push(["remove", store.id, toJson(r.lower), toJson(r.upper), !!r.lowerOpen, !!r.upperOpen]);
  t.undo.push(() => { for (const x of gone) putIn(store, x); });
};
/** `add` and `put`: the key is checked now, unique indexes when the request runs. */
const write = (s, value, key, noOverwrite, what, source) => {
  const t = usable(s, what, true), store = s.store, path = store.keyPath;
  if (path !== null && key !== undefined) fail("DataError", "The object store uses in-line keys and the key parameter was provided.", what);
  if (path === null && !store.autoIncrement && key === undefined) fail("DataError", "The object store uses out-of-line keys and has no key generator and the key parameter was not provided.", what);
  if (key !== undefined) key = validKey(key, what);
  t.active = false;
  try { value = copy(value, what); } finally { t.active = true; }
  if (path !== null) {
    const found = read(value, path);
    if (found !== undefined) key = toKey(found);
    if (key === undefined) {
      if (found !== undefined || !store.autoIncrement) fail("DataError", "Evaluating the object store's key path did not yield a valid key.", what);
      inject(host.clone(value), path, 0, what);
    }
  }
  return ask(s.tx, source, () => {
    let k = key;
    const before = store.next;
    if (k === undefined) {
      if (store.next > 2 ** 53) fail("ConstraintError", "The key generator has reached its maximum value.");
      k = store.next++;
      if (path !== null) inject(value, path, k);
    } else if (store.autoIncrement && typeof k === "number" && k >= store.next) store.next = Math.floor(Math.min(k, 2 ** 53)) + 1;
    if (store.next !== before) { t.counted.add(store); t.undo.push(() => { store.next = before; }); }
    if (noOverwrite) { const old = store.records[placeOf(store.records, k)]; if (old !== undefined && compare(old.key, k) === 0) fail("ConstraintError", "Key already exists in the object store."); }
    const keys = keysFor(store, value);
    for (const index of store.indexes.values()) if (index.unique && clashes(store, index, keys, k)) fail("ConstraintError", `Unable to add key to index '${index.name}': at least one key does not satisfy the uniqueness requirements.`);
    insertRecord(t, store, { key: k, bytes: host.toBytes(value), keys });
    return out(k);
  });
};

/** The reading methods, the same for a store and for an index. */
const reading = (kind, of) => {
  const what = (name) => `${name}' on '${kind}`;
  const list = (s) => s.index ? entriesOf(s.store, s.index) : s.store.records;
  const primary = (s, e) => out(s.index ? e.primary : e.key);
  const value = (s, e) => host.fromBytes((s.index ? s.store.records[placeOf(s.store.records, e.primary)] : e).bytes);
  const run = (self, name, v, work, required) => { const s = of(self); usable(s, what(name)); const r = query(v, what(name), required); return ask(s.tx, self, () => work(s, r)); };
  return {
    get(key) { need(1, arguments.length, what("get")); return run(this, "get", key, (s, r) => { const [e] = slice(list(s), r, 1); return e && value(s, e); }, true); },
    getKey(key) { need(1, arguments.length, what("getKey")); return run(this, "getKey", key, (s, r) => { const [e] = slice(list(s), r, 1); return e && primary(s, e); }, true); },
    getAll(key = undefined, count = undefined) { return run(this, "getAll", key, (s, r) => slice(list(s), r, count).map((e) => value(s, e))); },
    getAllKeys(key = undefined, count = undefined) { return run(this, "getAllKeys", key, (s, r) => slice(list(s), r, count).map((e) => primary(s, e))); },
    count(key = undefined) { return run(this, "count", key, (s, r) => { const [a, b] = span(list(s), r); return Math.max(0, b - a); }); },
    openCursor(key = undefined, direction = "next") { return openCursor(of(this), this, key, direction, true, what("openCursor")); },
    openKeyCursor(key = undefined, direction = "next") { return openCursor(of(this), this, key, direction, false, what("openKeyCursor")); },
  };
};

const STORE = field(), INDEX = field();
class IDBObjectStore {
  constructor() { illegal(); }
  get name() { return STORE.get(this).store.name; }
  set name(v) { const s = upgrading(STORE.get(this), "name' on 'IDBObjectStore"), stores = DB.get(TX.get(s.tx).db).data.stores, store = s.store, old = store.name; v = String(v); if (v === old) return; if (stores.has(v)) fail("ConstraintError", "An object store with the specified name already exists."); const move = (a, b) => { stores.delete(a); stores.set(b, store); store.name = b; }, t = TX.get(s.tx); move(old, v); t.steps.push(["rename", store.id, v]); t.undo.push(() => move(v, old)); }
  get keyPath() { const p = STORE.get(this).store.keyPath; return Array.isArray(p) ? [...p] : p; }
  get autoIncrement() { return STORE.get(this).store.autoIncrement; }
  get transaction() { return STORE.get(this).tx; }
  get indexNames() { return names(STORE.get(this).store.indexes.keys()); }
  add(value, key = undefined) { need(1, arguments.length, "add' on 'IDBObjectStore"); return write(STORE.get(this), value, key, true, "add' on 'IDBObjectStore", this); }
  put(value, key = undefined) { need(1, arguments.length, "put' on 'IDBObjectStore"); return write(STORE.get(this), value, key, false, "put' on 'IDBObjectStore", this); }
  delete(key) { const what = "delete' on 'IDBObjectStore"; need(1, arguments.length, what); const s = STORE.get(this), t = usable(s, what, true), r = query(key, what, true); return ask(s.tx, this, () => { removeRange(t, s.store, r); }); }
  clear() { const s = STORE.get(this), t = usable(s, "clear' on 'IDBObjectStore", true); return ask(s.tx, this, () => { removeRange(t, s.store, ALL); }); }
  index(name) {
    const what = "index' on 'IDBObjectStore", s = STORE.get(this);
    need(1, arguments.length, what);
    if (s.store.deleted || TX.get(s.tx).finished) fail("InvalidStateError", "The object store has been deleted or the transaction has finished.", what);
    const index = s.store.indexes.get(String(name));
    if (index === undefined) fail("NotFoundError", "The specified index was not found.", what);
    return indexHandle(this, index);
  }
  createIndex(name, keyPath, options = undefined) {
    const what = "createIndex' on 'IDBObjectStore";
    need(2, arguments.length, what);
    const s = upgrading(STORE.get(this), what), store = s.store, t = TX.get(s.tx);
    name = String(name);
    if (store.indexes.has(name)) fail("ConstraintError", "An index with the specified name already exists.", what);
    const path = keyPathOf(keyPath, what), multiEntry = !!options?.multiEntry;
    if (path === null) fail("SyntaxError", "The keyPath argument contains an invalid key path.", what);
    if (multiEntry && Array.isArray(path)) fail("InvalidAccessError", "The keyPath argument was an array and the multiEntry option is true.", what);
    const index = { id: ++t.data.ids, name, keyPath: path, unique: !!options?.unique, multiEntry, list: null, deleted: false };
    addIndex(store, index);
    t.steps.push(indexStep(store, index));
    t.undo.push(() => { store.indexes.delete(name); index.deleted = true; });
    const handle = indexHandle(this, index);
    // Records that are already there may break uniqueness; that only shows as an abort.
    if (index.unique && store.records.length) t.queue.push([newRequest(handle, s.tx), () => { const list = entriesOf(store, index); if (list.some((e, i) => i && compare(e.key, list[i - 1].key) === 0)) abort(s.tx, fault("ConstraintError", "Unable to create a unique index.")); }]);
    return handle;
  }
  deleteIndex(name) {
    const what = "deleteIndex' on 'IDBObjectStore";
    need(1, arguments.length, what);
    const s = upgrading(STORE.get(this), what), store = s.store, index = store.indexes.get(String(name));
    if (index === undefined) fail("NotFoundError", "The specified index was not found.", what);
    const t = TX.get(s.tx);
    store.indexes.delete(index.name); index.deleted = true; index.list = null;
    t.steps.push(["dropIndex", store.id, index.id]);
    t.undo.push(() => { store.indexes.set(index.name, index); index.deleted = false; });
  }
}
host.def(IDBObjectStore.prototype, reading("IDBObjectStore", (o) => STORE.get(o)));
platform(IDBObjectStore);
const upgrading = (s, what) => {
  const t = TX.get(s.tx);
  if (t.mode !== "versionchange") fail("InvalidStateError", "The database is not running a version change transaction.", what);
  usable(s, what);
  return s;
};
const storeHandle = (tx, store) => { const t = TX.get(tx); let h = t.handles.get(store); if (h === undefined) { h = host.create(IDBObjectStore.prototype); STORE.set(h, { tx, store, indexes: new Map() }); t.handles.set(store, h); } return h; };

class IDBIndex {
  constructor() { illegal(); }
  get name() { return INDEX.get(this).index.name; } get objectStore() { return INDEX.get(this).objectStore; }
  get keyPath() { const p = INDEX.get(this).index.keyPath; return Array.isArray(p) ? [...p] : p; }
  get unique() { return INDEX.get(this).index.unique; } get multiEntry() { return INDEX.get(this).index.multiEntry; }
}
host.def(IDBIndex.prototype, reading("IDBIndex", (o) => INDEX.get(o)));
platform(IDBIndex);
const indexHandle = (objectStore, index) => { const s = STORE.get(objectStore); let h = s.indexes.get(index); if (h === undefined) { h = host.create(IDBIndex.prototype); INDEX.set(h, { tx: s.tx, store: s.store, index, objectStore }); s.indexes.set(index, h); } return h; };

const CURSOR = field();
const DIRECTIONS = ["next", "nextunique", "prev", "prevunique"];
const openCursor = (s, source, key, direction, withValue, what) => {
  usable(s, what);
  direction = String(direction);
  if (!DIRECTIONS.includes(direction)) throw new TypeError(`Failed to execute '${what}': The provided value '${direction}' is not a valid enum value of type IDBCursorDirection.`);
  const r = query(key, what), cursor = host.create((withValue ? IDBCursorWithValue : IDBCursor).prototype);
  const request = newRequest(source, s.tx);
  const c = { s, source, range: r, direction, request, key: undefined, primary: undefined, value: undefined, got: false, withValue };
  CURSOR.set(cursor, c);
  c.cursor = cursor;
  return ask(s.tx, source, () => advance(c, 1), request);
};
/** Moves to the `count`th entry after the current one that is at least (`to`, `toPrimary`). */
const advance = (c, count, to, toPrimary) => {
  const { s, direction } = c, list = s.index ? entriesOf(s.store, s.index) : s.store.records;
  const back = direction.startsWith("prev"), unique = direction.endsWith("unique"), sign = back ? -1 : 1;
  const primaryOf = (e) => s.index ? e.primary : e.key;
  /** Below zero when `e` comes before the point in the direction of travel. */
  const against = (e, key, primary) => sign * (compare(e.key, key) || (primary === undefined ? 0 : compare(primaryOf(e), primary)));
  const passed = (e) => (c.key !== undefined && against(e, c.key, unique ? undefined : c.primary) <= 0) || (to !== undefined && against(e, to, toPrimary) < 0);
  let [a, b] = span(list, c.range), i;
  if (back) { i = a + search(list.slice(a, b), (e) => !passed(e)) - 1; }
  else i = a + search(list.slice(a, b), passed);
  let found;
  for (;;) {
    if (i < a || i >= b) break;
    if (direction === "prevunique") while (i > a && compare(list[i - 1].key, list[i].key) === 0) i--;
    found = list[i];
    if (--count === 0) break;
    const k = found.key;
    found = undefined;
    do i += sign; while (unique && i >= a && i < b && compare(list[i].key, k) === 0);
  }
  if (found === undefined) { c.key = c.primary = c.value = undefined; c.got = false; return null; }
  c.key = found.key;
  c.primary = primaryOf(found);
  if (c.withValue) c.value = host.fromBytes(s.store.records[placeOf(s.store.records, c.primary)].bytes);
  c.got = true;
  return c.cursor;
};
const atEntry = (cursor, what, writes) => {
  const c = CURSOR.get(cursor);
  usable(c.s, what, writes);
  if (!c.got) fail("InvalidStateError", "The cursor is being iterated or has iterated past its end.", what);
  return c;
};
const move = (c, count, to, toPrimary) => {
  c.got = false;
  REQUEST.get(c.request).done = false;
  ask(c.s.tx, c.source, () => advance(c, count, to, toPrimary), c.request);
};
class IDBCursor {
  constructor() { illegal(); }
  get source() { return CURSOR.get(this).source; } get direction() { return CURSOR.get(this).direction; } get request() { return CURSOR.get(this).request; }
  get key() { return out(CURSOR.get(this).key); } get primaryKey() { return out(CURSOR.get(this).primary); }
  advance(count) { const what = "advance' on 'IDBCursor"; need(1, arguments.length, what); count = +count; if (!(count >= 1 && count <= 4294967295)) throw new TypeError(`Failed to execute '${what}': A count argument with value 0 (zero) was supplied, must be greater than 0.`); move(atEntry(this, what), Math.floor(count)); }
  continue(key = undefined) {
    const what = "continue' on 'IDBCursor", c = atEntry(this, what);
    if (key !== undefined) { key = validKey(key, what); if (compare(key, c.key) * (c.direction.startsWith("prev") ? -1 : 1) <= 0) fail("DataError", "The parameter is less than or equal to this cursor's position.", what); }
    move(c, 1, key);
  }
  continuePrimaryKey(key, primaryKey) {
    const what = "continuePrimaryKey' on 'IDBCursor";
    need(2, arguments.length, what);
    const c = atEntry(this, what);
    if (!c.s.index || c.direction.endsWith("unique")) fail("InvalidAccessError", "The cursor's source is not an index or its direction is unique.", what);
    key = validKey(key, what); primaryKey = validKey(primaryKey, what);
    if ((compare(key, c.key) || compare(primaryKey, c.primary)) * (c.direction === "prev" ? -1 : 1) <= 0) fail("DataError", "The parameter is less than or equal to this cursor's position.", what);
    move(c, 1, key, primaryKey);
  }
  update(value) {
    const what = "update' on 'IDBCursor";
    need(1, arguments.length, what);
    const c = atEntry(this, what, true), path = c.s.store.keyPath;
    if (!c.withValue) fail("InvalidStateError", "The cursor is a key cursor.", what);
    if (path !== null) { const k = toKey(read(value, path)); if (k === undefined || compare(k, c.primary) !== 0) fail("DataError", "The effective object store of this cursor uses in-line keys and evaluating the key path of the value parameter results in a different value than the cursor's effective key.", what); }
    return write(c.s, value, path === null ? out(c.primary) : undefined, false, what, this);
  }
  delete() {
    const c = atEntry(this, "delete' on 'IDBCursor", true), t = TX.get(c.s.tx), key = c.primary;
    if (!c.withValue) fail("InvalidStateError", "The cursor is a key cursor.", "delete' on 'IDBCursor");
    return ask(c.s.tx, this, () => { removeRange(t, c.s.store, { lower: key, upper: key }); });
  }
}
platform(IDBCursor);
class IDBCursorWithValue extends IDBCursor { get value() { return CURSOR.get(this).value; } }
platform(IDBCursorWithValue);

// Databases

const DB = field();
const databases = new Map(); // by name, see `newDatabase`
class IDBDatabase extends EventTarget {
  constructor() { illegal(); }
  get name() { return DB.get(this).data.name; } get version() { return DB.get(this).version; }
  get objectStoreNames() { return names(DB.get(this).data.stores.keys()); }
  createObjectStore(name, options = undefined) {
    const what = "createObjectStore' on 'IDBDatabase";
    need(1, arguments.length, what);
    const t = upgradeOf(this, what), { data } = DB.get(this), path = keyPathOf(options?.keyPath, what), autoIncrement = !!options?.autoIncrement;
    name = String(name);
    if (data.stores.has(name)) fail("ConstraintError", "An object store with the specified name already exists.", what);
    if (autoIncrement && (path === "" || Array.isArray(path))) fail("InvalidAccessError", "The autoIncrement option was set but the keyPath option was empty or an array.", what);
    const store = { id: ++data.ids, name, keyPath: path, autoIncrement, next: 1, records: [], indexes: new Map(), deleted: false };
    data.stores.set(name, store);
    t.steps.push(storeStep(store));
    t.undo.push(() => { data.stores.delete(store.name); store.deleted = true; });
    return storeHandle(DB.get(this).upgrade, store);
  }
  deleteObjectStore(name) {
    const what = "deleteObjectStore' on 'IDBDatabase";
    need(1, arguments.length, what);
    const t = upgradeOf(this, what), { data } = DB.get(this), store = data.stores.get(String(name));
    if (store === undefined) fail("NotFoundError", "The specified object store was not found.", what);
    data.stores.delete(store.name); store.deleted = true;
    t.steps.push(["drop", store.id]);
    t.undo.push(() => { data.stores.set(store.name, store); store.deleted = false; });
  }
  transaction(scope, mode = "readonly", options = undefined) {
    const what = "transaction' on 'IDBDatabase", d = DB.get(this);
    need(1, arguments.length, what);
    if (d.upgrade !== null) fail("InvalidStateError", "A version change transaction is running.", what);
    if (d.closing) fail("InvalidStateError", "The database connection is closing.", what);
    scope = [...new Set(isObject(scope) && typeof scope[Symbol.iterator] === "function" ? [...scope].map(String) : [String(scope)])];
    if (scope.some((n) => !d.data.stores.has(n))) fail("NotFoundError", "One of the specified object stores was not found.", what);
    mode = String(mode);
    if (mode !== "readonly" && mode !== "readwrite") throw new TypeError(`Failed to execute '${what}': The provided value '${mode}' is not a valid enum value of type IDBTransactionMode.`);
    if (scope.length === 0) fail("InvalidAccessError", "The storeNames parameter was empty.", what);
    const tx = newTransaction(this, scope, mode, options?.durability);
    d.open.add(tx);
    start(tx);
    return tx;
  }
  close() { DB.get(this).closing = true; closed(this); }
}
host.handlers(IDBDatabase.prototype, ["onabort", "onclose", "onerror", "onversionchange"]); platform(IDBDatabase);
const upgradeOf = (db, what) => {
  const tx = DB.get(db).upgrade;
  if (tx === null) fail("InvalidStateError", "The database is not running a version change transaction.", what);
  const t = TX.get(tx);
  if (!t.active) fail("TransactionInactiveError", "The transaction is not active.", what);
  return t;
};
/** A connection is gone once it was closed and its transactions are done. */
const closed = (db) => {
  const d = DB.get(db), data = d.data;
  if (!d.closing || d.open.size || !data.connections.delete(db)) return;
  if (!data.connections.size && host.keeps) {
    host.ask("db.release", { ticket: data.connectionTicket });
    data.connectionTicket = 0;
  }
  if (!data.connections.size) { const then = data.waiting; data.waiting = null; then?.(); }
};
const connect = (data) => {
  const db = host.create(IDBDatabase.prototype);
  DB.set(db, { data, version: data.version, closing: false, open: new Set(), upgrade: null });
  if (!data.connections.size && host.keeps) {
    data.connectionTicket = ++ticket;
    host.ask("db.connected", { name: data.name, ticket: data.connectionTicket });
  }
  data.connections.add(db);
  return db;
};

// Opening and deleting wait for one another, database by database.

const lines = new Map();
const inLine = (name, job) => {
  const line = lines.get(name);
  if (line !== undefined) return void line.push(job);
  const jobs = [job];
  lines.set(name, jobs);
  const next = () => {
    jobs.shift();
    if (jobs.length) later(begin);
    else lines.delete(name);
  };
  const begin = () => {
    if (!host.keeps) return jobs[0](next);
    const id = ++ticket;
    const acquire = () => host.ask("db.enter", {name, ticket:id}, undefined, (_, reply) => {
      if (!reply.ready) return host.setTimer(acquire, 5, false);
      // Reopen from the committed log after another tab upgraded or deleted.
      if (!databases.get(name)?.connections.size) databases.delete(name);
      jobs[0](() => { host.ask("db.release", {ticket:id}); next(); });
    });
    acquire();
  };
  later(begin);
};
/** Ask all connections to close before changing the committed schema. */
const alone = (data, request, oldVersion, newVersion, then) => {
  const event = {oldVersion, newVersion};
  for (const db of [...data.connections]) if (!DB.get(db).closing)
    fire(db, "versionchange", event, IDBVersionChangeEvent);
  let sent = false, blocked = false;
  const notifyBlocked = () => {
    if (!blocked) fire(request, "blocked", event, IDBVersionChangeEvent);
    blocked = true;
  };
  const check = () => {
    if (!host.keeps) return local();
    const notify = +!sent;
    sent = true;
    host.ask("db.wait", { name:data.name, version:newVersion ?? 0, notify }, undefined, (_, reply) => {
      if (reply.ready) return local();
      if (!notify) notifyBlocked();
      host.setTimer(check, 8, false);
    });
  };
  const local = () => {
    if (!data.connections.size) return then();
    data.waiting = () => later(then);
    if ([...data.connections].some(db => !DB.get(db).closing)) notifyBlocked();
  };
  check();
};
const openNow = (name, wanted, request, done) => load(name, (found, trouble) => {
  const data = found ?? newDatabase(name);
  const version = wanted ?? (data.version || 1), old = data.version;
  const give = (result, error) => { answer(request, result, error); done(); if (error) fire(request, "error", { bubbles: true, cancelable: true }); else fire(request, "success"); };
  if (trouble) return give(undefined, trouble);
  if (version < old) return give(undefined, fault("VersionError", `The requested version (${version}) is less than the existing version (${old}).`));
  databases.set(name, data);
  if (version === old) return give(connect(data), null);
  alone(data, request, old, version, () => {
    const db = connect(data), tx = newTransaction(db, [], "versionchange"), t = TX.get(tx), d = DB.get(db);
    d.upgrade = tx; d.open.add(tx); d.version = data.version = version;
    t.steps.push(["version", version]);
    t.undo.push(() => { data.version = d.version = old; if (old === 0) databases.delete(name); });
    t.started = true;
    t.then = (committed) => {
      d.upgrade = null;
      REQUEST.get(request).transaction = null;
      if (committed && !d.closing) return give(db, null);
      db.close();
      give(undefined, fault("AbortError", committed ? "The connection was closed." : "The transaction was aborted."));
    };
    answer(request, db);
    REQUEST.get(request).transaction = tx;
    PARENT.set(request, tx);
    later(() => step(tx));
    if (fire(request, "upgradeneeded", { oldVersion: old, newVersion: version }, IDBVersionChangeEvent).threw) abort(tx, fault("AbortError", "An exception was thrown in an upgradeneeded event handler."));
    PARENT.drop(request);
  });
});
/** A page without an origin has nowhere to keep anything. */
const mayKeep = (how) => { if (host.isShut()) throw fault("SecurityError", `Failed to execute '${how}' on 'IDBFactory': access to the Indexed Database API is denied in this context.`); };
class IDBFactory {
  constructor() { illegal(); }
  open(name, version = undefined) {
    const what = "open' on 'IDBFactory";
    need(1, arguments.length, what);
    name = String(name);
    if (version !== undefined) { version = Math.trunc(+version); if (!(version >= 1 && version <= Number.MAX_SAFE_INTEGER)) throw new TypeError(`Failed to execute '${what}': The version provided must be greater than 0.`); }
    mayKeep("open"); const request = newRequest(null, null, IDBOpenDBRequest);
    inLine(name, (done) => openNow(name, version, request, done));
    return request;
  }
  deleteDatabase(name) {
    need(1, arguments.length, "deleteDatabase' on 'IDBFactory");
    name = String(name);
    mayKeep("deleteDatabase"); const request = newRequest(null, null, IDBOpenDBRequest);
    inLine(name, (done) => load(name, (data) => {
      const old = data?.version ?? 0;
      const gone = () => { databases.delete(name); if (host.keeps) host.ask("db.drop", { name }); answer(request, undefined); done(); fire(request, "success", { oldVersion: old, newVersion: null }, IDBVersionChangeEvent); };
      if (data === undefined) gone(); else alone(data, request, old, null, gone);
    }));
    return request;
  }
  databases() {
    const seen = (list) => list.filter((d) => !d.name.startsWith(host.HIDDEN));
    if (host.keeps) return new Promise((then) => host.ask("db.list", {}, undefined, (what, list) => then(seen(list))));
    return Promise.resolve(seen([...databases.values()].filter((d) => d.version).map(({ name, version }) => ({ name, version }))));
  }
  cmp(a, b) { const what = "cmp' on 'IDBFactory"; need(2, arguments.length, what); return compare(validKey(a, what), validKey(b, what)); }
}
platform(IDBFactory);
const factory = own = host.create(IDBFactory.prototype);
defineProperty(window, "indexedDB", { get() { return factory; }, set: undefined, enumerable: true, configurable: true });
};
const make = host.lazy("indexedDB IDBFactory IDBKeyRange IDBRequest IDBOpenDBRequest IDBVersionChangeEvent IDBTransaction IDBDatabase IDBObjectStore IDBIndex IDBCursor IDBCursorWithValue DOMStringList".split(" "), build);
host.databases = () => { make(); return own; };
})
