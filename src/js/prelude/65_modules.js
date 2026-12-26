// Modules: finding them and reading them. What they need of each other, and in which order they
// run, is up to V8, which knows each of them by a number.
(function (host, window) {
"use strict";
const { JSON } = host; // not the page's
const { document, TypeError } = window;

// Addresses

/** Every window has its own modules and its own names for them. `world` is that of a frame. */
const PLACE = host.field(), placeIn = (d) => {
  const world = d === document ? undefined : host.worldIn(d), key = world ?? window; let at = PLACE.get(key);
  if (at === undefined) PLACE.set(key, at = { document: d, world, map: { imports: [], scopes: [] }, known: new Map(), numbers: [] }); return at;
};
/** The window of a frame is gone, and its modules with it. */
host.dropModules = (world) => { const at = PLACE.get(world); if (at === undefined) return; PLACE.drop(world); at.isGone = true; for (const n of at.numbers) { host.dropModule(n); delete numbered[n]; } };
const entries = (o, base) => Object.entries(o ?? {}).map(([k, v]) => [/^(\/|\.\.?\/)/.test(k) ? address(k, base) ?? k : k, typeof v === "string" ? address(v, base) : null]).sort((a, b) => b[0].length - a[0].length);
const address = (text, base) => { const u = host.parseUrl(text, base === undefined ? undefined : host.parseUrl(base) ?? undefined); return u === null ? null : host.writeUrl(u); };
/** `<script type="importmap">`: names that stand for addresses. */
host.importMap = (text, d = document) => {
  const { map, world } = placeIn(d); let given; try { given = JSON.parse(text); } catch (e) { host.reportIn(world, new TypeError("Failed to parse import map: invalid JSON")); return; }
  const base = d.baseURI;
  map.imports = [...entries(given.imports, base), ...map.imports];
  map.scopes = [...Object.entries(given.scopes ?? {}).map(([k, v]) => [address(k, base), entries(v, base)]), ...map.scopes].sort((a, b) => b[0].length - a[0].length);
};
const lookUp = (list, name) => { for (const [k, v] of list) if (k === name) return v; else if (k.endsWith("/") && name.startsWith(k) && v !== null) return address(name.slice(k.length), v); };
const resolve = (name, base, { map }) => {
  const plain = /^(\/|\.\.?\/)/.test(name) ? address(name, base) : /^[a-z][a-z0-9+.-]*:/i.test(name) ? address(name) : null, asked = plain ?? name;
  for (const [scope, list] of map.scopes) if (base === scope || scope?.endsWith("/") && base.startsWith(scope)) { const found = lookUp(list, asked); if (found) return found; }
  const found = lookUp(map.imports, asked); if (found) return found;
  if (plain === null) throw new TypeError(`Failed to resolve module specifier "${name}". Relative references must start with either "/", "./", or "../".`);
  return plain;
};

// Reading. A module is known by its address and is read once, however many ask for it.

class Failure { constructor(reason, isLoad) { this.reason = reason; this.isLoad = isLoad; } }
const load = (url) => new Promise((yes, no) => {
  const bad = (why) => no(new Failure(new TypeError(`Failed to fetch dynamically imported module: ${url}${why ? ` (${why})` : ""}`), true));
  const here = host.localAnswer(url); if (here !== null) { if (here.error) bad(here.error); else yes({ text: host.decode(here.bytes), type: here.type }); return; }
  host.loadFile(url, "Script", (error, head, bytes) => { if (error !== null) bad(error); else if (!head.isGood) bad(`status ${head.status}`); else yes({ text: host.decode(bytes), type: head.headers.find((h) => h[0].toLowerCase() === "content-type")?.[1] ?? "", url: head.url }); }, { mode: "cors", credentials: "same-origin" });
});
/** What V8 has read, by its number: where a module comes from, and what its addresses start from. */
const numbered = [];
/** A frame that is gone reads and runs nothing more. */
const stay = (at) => { if (at.isGone) throw new Failure(new TypeError("The page of this module is gone"), false); };
const parse = (url, text, base, at) => {
  stay(at);
  let number, asked; try { [number, ...asked] = host.readModule(text, url); } catch (e) { throw new Failure(e, false); }
  const asks = []; for (let i = 0; i < asked.length; i += 2) asks.push([asked[i], asked[i + 1]]);
  at.numbers.push(number); return numbered[number] = { url, base, number, asks, at };
};
/** One value under the name `default`: what a JSON file or a style sheet is as a module. */
const single = (url, value, at) => { stay(at); const number = host.valueModule(url, value); at.numbers.push(number); return numbered[number] = { url, base: url, number, asks: [], at }; };
const read = (url, type, at) => {
  const { known } = at, key = `${type} ${url}`; if (known.has(key)) return known.get(key);
  const p = load(url).then((got) => {
    if (type === "json") { let v; try { v = JSON.parse(got.text); } catch (e) { throw new Failure(e, false); } return single(url, v, at); }
    if (type === "css") { const sheet = new window.CSSStyleSheet(); sheet.replaceSync(got.text); return single(url, sheet, at); }
    if (!/javascript|ecmascript/i.test(got.type)) throw new Failure(new TypeError(`Failed to load module script: Expected a JavaScript module script but the server responded with a MIME type of "${got.type}".`), true);
    return parse(url, got.text, got.url ?? url, at);
  });
  known.set(key, p); return p;
};
/** Reads everything a module needs, and what that needs. */
const readAll = async (m, seen = new Set()) => {
  if (seen.has(m)) return m; seen.add(m);
  if (m.needs === undefined) m.needs = Promise.all(m.asks.map(([name, type]) => { let url; try { url = resolve(name, m.base, m.at); } catch (e) { throw new Failure(e, false); } return read(url, type, m.at); }));
  m.deps = await m.needs; await Promise.all(m.deps.map((d) => readAll(d, seen))); return m;
};

// Running

const tie = (m) => { if (m.isTied) return; m.isTied = true; for (const d of m.deps) tie(d); host.tieModule(m.number, m.deps.map((d) => d.number)); };
/** `begun` is called when the first part has run: scripts after this one do not wait for its `await`s. */
const start = async (m, begun) => {
  await readAll(m); stay(m.at);
  try {
    tie(m); host.linkModule(m.number, m.at.world);
    const done = host.withoutWriting(m.at.document, () => host.runModule(m.number, m.at.world)), [state, reason] = host.promiseState(done);
    if (state === "rejected") { done.catch(() => {}); throw reason; }
    begun?.(); await done;
  } catch (e) { throw new Failure(e, false); }
  return host.moduleSpace(m.number);
};

const early = new WeakMap();
/** Starts to read a module script that has to wait for its turn. */
host.prepareModule = (s) => { if (s.src) { const p = read(s.src, "", placeIn(host.ownerOf(s))).then((m) => readAll(m)); p.catch(() => {}); early.set(s, p); } };
/** Runs a module script. `then(error)` comes once it has run up to its first `await`, or has failed; `late(error)` if it fails after that. */
host.runModuleScript = (s, text, then, late) => {
  const d = s === null ? document : host.ownerOf(s), at = placeIn(d), first = text === null ? read(s.src, "", at) : new Promise((yes) => yes(parse(d.URL, text, d.baseURI, at)));
  let hasBegun = false;
  first.then((m) => start(m, () => { hasBegun = true; then(undefined); })).catch((e) => (hasBegun ? late : then)(e instanceof Failure ? e : new Failure(e, false)));
};
/** `import("./x.js")` from the script at `from`, and what is in `import.meta`. */
const bring = async (name, from, type, world) => {
  const f = host.frameBehind(world); if (f !== undefined && f.world !== world) throw new TypeError("The page of this module is gone");
  const at = placeIn(f?.document ?? document), d = at.document, base = from === d.URL || !/^[a-z][a-z0-9+.-]*:/i.test(from) ? d.baseURI : from;
  try { return await start(await read(resolve(String(name), base, at), type, at)); } catch (e) {
    const why = e instanceof Failure ? e.reason : e; if (at.world !== undefined && why instanceof TypeError) Object.setPrototypeOf(why, at.world.TypeError.prototype); throw why;
  }
};
host.onModules(bring, (meta, number) => { const m = numbered[number]; meta.url = m.url; meta.resolve = (name) => resolve(String(name), m.base, m.at); });
})
