// Modules: finding them and reading them. What they need of each other, and in which order they
// run, is up to V8, which knows each of them by a number.
(function (host, window) {
"use strict";
const { JSON } = host; // not the page's
const { document, TypeError, SyntaxError } = window;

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
  host.loadFile(url, "Script", (error, head, bytes) => { if (error !== null) bad(error); else if (!head.isGood) bad(`status ${head.status}`); else yes({ text: host.decode(bytes), type: head.headers.find((h) => h[0].toLowerCase() === "content-type")?.[1] ?? "", url: head.url }); }, { mode: "cors", credentials: "same-origin" });
});
/** What V8 has read, by its number: where a module comes from, and what its addresses start from. */
const numbered = [];
const parse = (url, text, base) => {
  let number, asked; try { [number, ...asked] = host.readModule(text, url); } catch (e) { throw new Failure(e, false); }
  const asks = []; for (let i = 0; i < asked.length; i += 2) asks.push([asked[i], asked[i + 1]]);
  return numbered[number] = { url, base, number, asks };
};
/** One value under the name `default`: what a JSON file or a style sheet is as a module. */
const single = (url, value) => { const number = host.valueModule(url, value); return numbered[number] = { url, base: url, number, asks: [] }; };
const read = (url, type) => {
  const key = `${type} ${url}`; if (known.has(key)) return known.get(key);
  const p = load(url).then((got) => {
    if (type === "json") { let v; try { v = JSON.parse(got.text); } catch (e) { throw new Failure(e, false); } return single(url, v); }
    if (type === "css") { const sheet = new window.CSSStyleSheet(); sheet.replaceSync(got.text); return single(url, sheet); }
    if (!/javascript|ecmascript/i.test(got.type)) throw new Failure(new TypeError(`Failed to load module script: Expected a JavaScript module script but the server responded with a MIME type of "${got.type}".`), true);
    return parse(url, got.text, got.url ?? url);
  });
  known.set(key, p); return p;
};
/** Reads everything a module needs, and what that needs. */
const readAll = async (m, seen = new Set()) => {
  if (seen.has(m)) return m; seen.add(m);
  if (m.needs === undefined) m.needs = Promise.all(m.asks.map(([name, type]) => { let url; try { url = resolve(name, m.base); } catch (e) { throw new Failure(e, false); } return read(url, type); }));
  m.deps = await m.needs; await Promise.all(m.deps.map((d) => readAll(d, seen))); return m;
};

// Running

const tie = (m) => { if (m.isTied) return; m.isTied = true; for (const d of m.deps) tie(d); host.tieModule(m.number, m.deps.map((d) => d.number)); };
/** `begun` is called when the first part has run: scripts after this one do not wait for its `await`s. */
const start = async (m, begun) => {
  await readAll(m);
  try {
    tie(m); host.linkModule(m.number);
    const done = host.runModule(m.number), [state, reason] = host.promiseState(done);
    if (state === "rejected") { done.catch(() => {}); throw reason; }
    begun?.(); await done;
  } catch (e) { throw new Failure(e, false); }
  return host.moduleSpace(m.number);
};

const early = new WeakMap();
/** Starts to read a module script that has to wait for its turn. */
host.prepareModule = (s) => { if (s.src) { const p = read(s.src, "").then((m) => readAll(m)); p.catch(() => {}); early.set(s, p); } };
/** Runs a module script. `then(error)` comes once it has run up to its first `await`, or has failed; `late(error)` if it fails after that. */
host.runModuleScript = (s, text, then, late) => {
  const base = document.baseURI, first = text === null ? read(s.src, "") : new Promise((yes) => yes(parse(document.URL, text, base)));
  let hasBegun = false;
  first.then((m) => start(m, () => { hasBegun = true; then(undefined); })).catch((e) => (hasBegun ? late : then)(e instanceof Failure ? e : new Failure(e, false)));
};
/** `import("./x.js")` from the script at `from`, and what is in `import.meta`. */
const bring = async (name, from, type) => {
  const base = from === document.URL || !/^[a-z][a-z0-9+.-]*:/i.test(from) ? document.baseURI : from;
  try { return await start(await read(resolve(String(name), base), type)); } catch (e) { throw e instanceof Failure ? e.reason : e; }
};
host.onModules(bring, (meta, number) => { const m = numbered[number]; meta.url = m.url; meta.resolve = (name) => resolve(String(name), m.base); });
})
