// CacheStorage: answers from the network that a page puts aside itself.
//
// They lie in a database of IndexedDB with a name that no page sees, so they last as long as other
// databases do, and pages and workers of the same origin share them. What a cache holds is in one
// store and the bodies are in another, so looking for an address does not copy them.
(function (host, window) {
"use strict";
const { platform, fault, field } = host;
const { defineProperty } = Object;
const build = () => {
const { Request, Response, Headers } = window, { REQUEST, RESPONSE, BODY, take, setBody, headersWith } = host.netParts;
const illegal = () => { throw new TypeError("Illegal constructor"); };
const said = (request) => new Promise((yes, no) => { request.onsuccess = () => yes(request.result); request.onerror = () => no(request.error); });

let opened;
const open = () => opened ??= new Promise((yes, no) => {
  if (window.origin === "null") { no(fault("SecurityError", "Failed to execute 'open' on 'CacheStorage': Cache storage is disabled because the context is sandboxed and lacks the 'allow-same-origin' flag.")); return; }
  const request = host.databases().open(host.HIDDEN + "caches", 1);
  request.onupgradeneeded = () => {
    const db = request.result, inCache = (name, options) => db.createObjectStore(name, options).createIndex("cache", "cache");
    db.createObjectStore("caches", { autoIncrement: true }).createIndex("name", "name", { unique: true });
    inCache("entries", { autoIncrement: true }); inCache("bodies");
  };
  request.onsuccess = () => yes(request.result); request.onerror = () => { opened = undefined; no(request.error); };
});
/** Runs `job` with the three stores. All that it changes is there when the promise is kept, or nothing of it. */
const work = async (mode, job) => {
  const db = await open();
  return new Promise((yes, no) => {
    const tx = db.transaction(["caches", "entries", "bodies"], mode); let out, trouble;
    tx.oncomplete = () => yes(out); tx.onabort = () => no(trouble ?? tx.error);
    const [caches, entries, bodies] = ["caches", "entries", "bodies"].map((n) => tx.objectStore(n));
    job({ caches, entries, bodies }).then((v) => { out = v; }, (e) => { trouble = e; try { tx.abort(); } catch { no(e); } });
  });
};
/** Keys and values, in the order in which they came. */
const listOf = async (source, range = undefined) => { const [keys, values] = await Promise.all([said(source.getAllKeys(range)), said(source.getAll(range))]); return keys.map((k, i) => [k, values[i]]); };
const entriesOf = (s, cache) => listOf(s.entries.index("cache"), cache);

// What belongs to what

const asRequest = (r) => r instanceof Request ? r : new Request(r);
const withoutHash = (url) => url.split("#")[0], withoutSearch = (url) => withoutHash(url).split("?")[0];
/** The headers of a request by which the server chose this answer. */
const varies = (headers) => (new Headers(headers).get("vary") ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
const fits = (entry, request, options) => {
  const { method, url, headers } = REQUEST.get(request), cut = options?.ignoreSearch ? withoutSearch : withoutHash;
  if (method !== "GET" && !options?.ignoreMethod || cut(entry.url) !== cut(url)) return false;
  if (options?.ignoreVary) return true;
  const then = new Headers(entry.asked); return varies(entry.headers).every((k) => then.get(k) === headers.get(k));
};
const answerOf = async (s, [key, entry]) => {
  const r = host.create(Response.prototype), { status, statusText, from, redirected, type } = entry;
  RESPONSE.set(r, { status, statusText, url: from, redirected, type, headers: headersWith(entry.headers, "immutable") });
  setBody(r, entry.hasBody ? (await said(s.bodies.get(key))).bytes : null, null); return r;
};
/** An answer as it is kept. This reads its body, which nobody can do after that. */
const packed = async (request, response, what) => {
  const { method, url, headers } = REQUEST.get(request), refuse = (why) => { throw new TypeError(`Failed to execute '${what}' on 'Cache': ${why}`); };
  if (!/^https?:/.test(url)) refuse(`Request scheme '${url.split(":")[0]}' is unsupported`);
  if (method !== "GET") refuse(`Request method '${method}' is unsupported`);
  const a = RESPONSE.get(response), list = [...a.headers];
  if (a.status === 206) refuse("Partial response (status code 206) is unsupported");
  if (varies(list).includes("*")) refuse("Vary header contains *");
  if (response.bodyUsed || BODY.get(response).stream?.locked) refuse("Response body is already used");
  const hasBody = BODY.get(response).data !== null, bytes = hasBody ? await take(response) : null;
  return { request, bytes, entry: { url, asked: [...headers], headers: list, status: a.status, statusText: a.statusText, from: a.url, redirected: a.redirected, type: a.type, hasBody } };
};
const removeEntries = async (s, list) => { for (const [key] of list) await Promise.all([said(s.entries.delete(key)), said(s.bodies.delete(key))]); };
const putAll = (cache, all) => work("readwrite", async (s) => {
  if (await said(s.caches.getKey(cache)) === undefined) return; // somebody has deleted it
  for (const { request, bytes, entry } of all) {
    await removeEntries(s, (await entriesOf(s, cache)).filter(([, e]) => fits(e, request)));
    const key = await said(s.entries.add({ ...entry, cache })); if (bytes !== null) await said(s.bodies.add({ cache, bytes }, key));
  }
});

const CACHE = field();
class Cache {
  constructor() { illegal(); }
  async match(request, options = undefined) { host.need(1, arguments.length, "match' on 'Cache"); request = asRequest(request); const cache = CACHE.get(this); return work("readonly", async (s) => { const found = (await entriesOf(s, cache)).find(([, e]) => fits(e, request, options)); return found && answerOf(s, found); }); }
  async matchAll(request = undefined, options = undefined) { if (request !== undefined) request = asRequest(request); const cache = CACHE.get(this); return work("readonly", async (s) => { const out = []; for (const e of await entriesOf(s, cache)) if (request === undefined || fits(e[1], request, options)) out.push(await answerOf(s, e)); return out; }); }
  async put(request, response) {
    host.need(2, arguments.length, "put' on 'Cache"); request = asRequest(request); const cache = CACHE.get(this);
    if (!(response instanceof Response)) throw new TypeError("Failed to execute 'put' on 'Cache': parameter 2 is not of type 'Response'.");
    await putAll(cache, [await packed(request, response, "put")]);
  }
  async add(request) { host.need(1, arguments.length, "add' on 'Cache"); await addAll(CACHE.get(this), [request], "add"); }
  async addAll(requests) { host.need(1, arguments.length, "addAll' on 'Cache"); await addAll(CACHE.get(this), [...requests], "addAll"); }
  async delete(request, options = undefined) { host.need(1, arguments.length, "delete' on 'Cache"); request = asRequest(request); const cache = CACHE.get(this); return work("readwrite", async (s) => { const gone = (await entriesOf(s, cache)).filter(([, e]) => fits(e, request, options)); await removeEntries(s, gone); return gone.length > 0; }); }
  async keys(request = undefined, options = undefined) { if (request !== undefined) request = asRequest(request); const cache = CACHE.get(this); return work("readonly", async (s) => (await entriesOf(s, cache)).filter(([, e]) => request === undefined || fits(e, request, options)).map(([, e]) => new Request(e.url, { headers: e.asked }))); }
}
const fetch = window.fetch;
const addAll = async (cache, requests, what) => {
  requests = requests.map(asRequest);
  if (requests.some((r, i) => requests.slice(0, i).some((q) => withoutHash(q.url) === withoutHash(r.url)))) throw fault("InvalidStateError", `Failed to execute '${what}' on 'Cache': duplicate requests`);
  const all = await Promise.all(requests.map(async (r) => { const a = await fetch(r.clone()); if (!a.ok) throw new TypeError(`Failed to execute '${what}' on 'Cache': Request failed`); return packed(r, a, what); }));
  await putAll(cache, all);
};
platform(Cache);

const keyOf = (s, name) => said(s.caches.index("name").getKey(name));
class CacheStorage {
  constructor() { illegal(); }
  async open(name) { host.need(1, arguments.length, "open' on 'CacheStorage"); name = String(name); const key = await work("readwrite", async (s) => await keyOf(s, name) ?? said(s.caches.add({ name }))), cache = host.create(Cache.prototype); CACHE.set(cache, key); return cache; }
  async has(name) { host.need(1, arguments.length, "has' on 'CacheStorage"); name = String(name); return work("readonly", async (s) => await keyOf(s, name) !== undefined); }
  async delete(name) {
    host.need(1, arguments.length, "delete' on 'CacheStorage"); name = String(name);
    return work("readwrite", async (s) => { const key = await keyOf(s, name); if (key === undefined) return false; await removeEntries(s, await entriesOf(s, key)); await said(s.caches.delete(key)); return true; });
  }
  async keys() { return work("readonly", async (s) => (await said(s.caches.getAll())).map((c) => c.name)); }
  async match(request, options = undefined) {
    host.need(1, arguments.length, "match' on 'CacheStorage"); request = asRequest(request); const only = options?.cacheName;
    return work("readonly", async (s) => { for (const [cache, { name }] of await listOf(s.caches)) { if (only !== undefined && name !== String(only)) continue; const found = (await entriesOf(s, cache)).find(([, e]) => fits(e, request, options)); if (found) return answerOf(s, found); } });
  }
}
platform(CacheStorage);
const storage = host.create(CacheStorage.prototype);
defineProperty(window, "caches", { get() { return storage; }, set: undefined, enumerable: true, configurable: true });
};
host.lazy(["caches", "Cache", "CacheStorage"], build);
})
