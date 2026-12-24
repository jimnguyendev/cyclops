// Modules: finding them, tying them together and running them in order. What `import` and
// `export` mean inside one of them is in ../modules.blood.
(function (host, window) {
"use strict";
const { document, TypeError, SyntaxError } = window;
const { defineProperty } = Object;

// Addresses

let map = { imports: [], scopes: [] };
const entries = (o, base) => Object.entries(o ?? {}).map(([k, v]) => [/^(\/|\.\.?\/)/.test(k) ? address(k, base) ?? k : k, typeof v === "string" ? address(v, base) : null]).sort((a, b) => b[0].length - a[0].length);
const address = (text, base) => { const u = host.parseUrl(text, base === undefined ? undefined : host.parseUrl(base) ?? undefined); return u === null ? null : host.writeUrl(u); };
/** `<script type="importmap">`: names that stand for addresses. */
host.importMap = (text) => {
  let given; try { given = JSON.parse(text); } catch (e) { host.report(new TypeError("Failed to parse import map: invalid JSON")); return; }
  const base = document.baseURI;
  map.imports = [...entries(given.imports, base), ...map.imports];
  map.scopes = [...Object.entries(given.scopes ?? {}).map(([k, v]) => [address(k, base), entries(v, base)]), ...map.scopes].sort((a, b) => b[0].length - a[0].length);
};
const lookUp = (list, name) => { for (const [k, v] of list) if (k === name) return v; else if (k.endsWith("/") && name.startsWith(k) && v !== null) return address(name.slice(k.length), v); };
const resolve = (name, base) => {
  const plain = /^(\/|\.\.?\/)/.test(name) ? address(name, base) : /^[a-z][a-z0-9+.-]*:/i.test(name) ? address(name) : null, asked = plain ?? name;
  for (const [scope, list] of map.scopes) if (base === scope || scope?.endsWith("/") && base.startsWith(scope)) { const found = lookUp(list, asked); if (found) return found; }
  const found = lookUp(map.imports, asked); if (found) return found;
  if (plain === null) throw new TypeError(`Failed to resolve module specifier "${name}". Relative references must start with either "/", "./", or "../".`);
  return plain;
};

// Reading. A module is known by its address and is read once, however many ask for it.

const known = new Map();
class Failure { constructor(reason, isLoad) { this.reason = reason; this.isLoad = isLoad; } }
const load = (url) => new Promise((yes, no) => {
  const bad = (why) => no(new Failure(new TypeError(`Failed to fetch dynamically imported module: ${url}${why ? ` (${why})` : ""}`), true));
  const here = host.localAnswer(url); if (here !== null) { if (here.error) bad(here.error); else yes({ text: host.decode(here.bytes), type: here.type }); return; }
  host.loadFile(url, "Script", (error, head, bytes) => { if (error !== null) bad(error); else if (head.status >= 400) bad(`status ${head.status}`); else yes({ text: host.decode(bytes), type: head.headers.find((h) => h[0].toLowerCase() === "content-type")?.[1] ?? "", url: head.url }); });
});
const made = (url) => ({ url, space: Object.create(null), readers: new Map(), asks: [], wanted: [], passed: [], stars: [], state: "new", run: null, waits: false, result: undefined, error: undefined });
const parse = (m, text, base) => {
  let parts; try { parts = host.loadModule(text, m.url); } catch (e) { throw new Failure(e, false); }
  const [body, names, types, wanted, passed, stars, waits] = parts;
  Object.assign(m, { wanted, passed, stars, waits }); m.asks = names.map((n, i) => [n, types[i]]); m.body = body; m.base = base;
  return m;
};
/** One value under the name `default`: what a JSON file or a style sheet is as a module. */
const single = (m, value) => { m.readers.set("default", () => value); m.state = "done"; return m; };
const read = (url, type) => {
  const key = `${type} ${url}`; if (known.has(key)) return known.get(key);
  const m = made(url), p = load(url).then((got) => {
    if (type === "json") { let v; try { v = JSON.parse(got.text); } catch (e) { throw new Failure(e, false); } return single(m, v); }
    if (type === "css") { const sheet = new window.CSSStyleSheet(); sheet.replaceSync(got.text); return single(m, sheet); }
    if (!/javascript|ecmascript/i.test(got.type)) throw new Failure(new TypeError(`Failed to load module script: Expected a JavaScript module script but the server responded with a MIME type of "${got.type}".`), true);
    return parse(m, got.text, got.url ?? url);
  });
  known.set(key, p); return p;
};
/** Reads everything a module needs, and what that needs. */
const readAll = async (m, seen = new Set()) => {
  if (seen.has(m)) return m; seen.add(m);
  if (m.needs === undefined) m.needs = Promise.all(m.asks.map(([name, type]) => { let url; try { url = resolve(name, m.base); } catch (e) { throw new Failure(e, false); } return read(url, type); }));
  m.deps = await m.needs; await Promise.all(m.deps.map((d) => readAll(d, seen))); return m;
};

// Tying together

/** The function that reads export `name`: `null` if two stars disagree, `undefined` if there is none. */
const find = (m, name, seen = []) => {
  if (seen.some(([a, b]) => a === m && b === name)) return undefined; seen.push([m, name]);
  const own = m.readers.get(name); if (own !== undefined) return own;
  for (const [as, i, from] of m.passed) if (as === name) return from === null ? () => m.deps[i].space : find(m.deps[i], from, seen);
  if (name === "default") return undefined;
  let found; for (const i of m.stars) { const f = find(m.deps[i], name, seen); if (f === null) return null; if (f !== undefined) { if (found !== undefined && f !== found) return null; found = f; } }
  return found;
};
const namesOf = (m, seen = new Set()) => { if (seen.has(m)) return []; seen.add(m); const out = new Set([...m.readers.keys(), ...m.passed.map((e) => e[0])]); for (const i of m.stars) for (const n of namesOf(m.deps[i], seen)) if (n !== "default") out.add(n); return [...out]; };
const link = (root) => {
  const fresh = [], visit = (m) => { if (m.isTied) return; m.isTied = true; fresh.push(m); m.deps ??= []; for (const d of m.deps) visit(d); }; visit(root);
  for (const m of fresh) if (m.body !== undefined) {
    const meta = Object.create(null); meta.url = m.url; meta.resolve = (name) => resolve(String(name), m.base);
    const { body } = m; m.run = body(meta, (readers) => { for (const k of Object.keys(readers)) m.readers.set(k, readers[k]); }, ...m.deps.map((d) => d.space)); m.first = m.run.next();
  }
  for (const m of fresh) { for (const name of namesOf(m).sort()) { const get = find(m, name); if (get) defineProperty(m.space, name, { get, enumerable: true, configurable: false }); } defineProperty(m.space, Symbol.toStringTag, { value: "Module" }); Object.preventExtensions(m.space); }
  for (const m of fresh) for (const [i, name] of m.wanted) { const got = find(m.deps[i], name); if (!got) throw new SyntaxError(got === null ? `The requested module '${m.asks[i][0]}' contains conflicting star exports for name '${name}'` : `The requested module '${m.asks[i][0]}' does not provide an export named '${name}'`); }
};

// Running: what a module needs comes first. Answers a promise only if something has to be waited for.

const run = (m) => {
  if (m.state === "failed") throw m.error; if (m.state !== "new") return m.result;
  m.state = "running"; const waits = [];
  const fail = (e) => { m.state = "failed"; m.error = e; throw e; };
  try { for (const d of m.deps) { const w = run(d); if (w !== undefined) waits.push(w); } } catch (e) { fail(e); }
  if (waits.length === 0 && !m.waits) { try { m.run.next(); } catch (e) { fail(e); } m.state = "done"; return undefined; }
  m.result = (async () => { try { for (const w of waits) await w; await m.run.next(); } catch (e) { fail(e); } m.state = "done"; m.result = undefined; })();
  m.result.catch(() => {}); return m.result;
};
/** `begun` is called when the first part has run: scripts after this one do not wait for its `await`s. */
const start = async (m, begun) => { await readAll(m); if (m.broken) throw m.broken; try { link(m); } catch (e) { throw m.broken = new Failure(e, false); } try { const rest = run(m); begun?.(); await rest; } catch (e) { throw new Failure(e, false); } return m.space; };

const early = new WeakMap(); let count = 0;
/** Starts to read a module script that has to wait for its turn. */
host.prepareModule = (s) => { if (s.src) { const p = read(s.src, "").then((m) => readAll(m)); p.catch(() => {}); early.set(s, p); } };
/** Runs a module script. `then(error)` comes once it has run up to its first `await`, or has failed; `late(error)` if it fails after that. */
host.runModuleScript = (s, text, then, late) => {
  const base = document.baseURI, first = text === null ? read(s.src, "") : new Promise((yes) => yes(parse(made(document.URL), text, base)));
  let hasBegun = false;
  first.then((m) => start(m, () => { hasBegun = true; then(undefined); })).catch((e) => (hasBegun ? late : then)(e instanceof Failure ? e : new Failure(e, false)));
};
/** `import("./x.js")` from the script at `base`. */
host.setHook("import", (name, base) => (async () => { const url = resolve(String(name), /^[a-z][a-z0-9+.-]*:/i.test(base) ? base : document.baseURI); try { return await start(await read(url, "")); } catch (e) { throw e instanceof Failure ? e.reason : e; } })());
})
