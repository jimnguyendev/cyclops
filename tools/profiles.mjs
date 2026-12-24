// What pages store must still be there after a reload, and with `--profile-dir` after a restart.
//
//   CYCLOPS=./cyclops node tools/profiles.mjs [part of a name]
import { createServer } from "node:http";
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, connect, pause, same, start, until } from "./client.mjs";

const only = process.argv[2] ?? "", BIN = process.env.CYCLOPS ?? "./cyclops";
/** What was asked for, and with which question: `path` or `path?` if it came with `If-None-Match`. */
const asked = [];
/** Scripts and how long they may be kept. Each says how often it was sent. */
const SCRIPTS = { "/fresh.js": "max-age=600", "/stale.js": "max-age=0", "/never.js": "no-store", "/vary.js": "max-age=600", "/moved.js": "max-age=0" };
/** A script that is large enough for notes, with every kind of function in every kind of place. Version 2 is as long as version 1, but its functions lie elsewhere. */
const large = { version: 1, text: () => `${large.version === 1 ? "var word = 'one';    " : "    var word = 'two';"}
  function outer(a, b = () => a + 1, ...c) { let n = 0; const add = (x) => { n += x; return () => n; }; { function inBlock() { return n + a; } add(2); } add(3); return [n, b(), c.length, inBlock(), add(1)(), typeof later, (function () { return arguments.length + n; })(1, 2)]; }
  var later = async x => { const y = await x; return y => y; }, plain = x => x * 2, curried = a => b => c => a + b + c, list = [x => x / 2, (x) => /=>/.test(x), function named(k) { return k ? named(k - 1) + 1 : 0; }];
  class Shape { #side = 2; static made = 0; constructor(n) { this.n = n; Shape.made++; } get area() { return this.#side * this.n; } set area(v) { this.n = v / this.#side; } grow(by) { const more = () => { this.n += by; return super.toString === Object.prototype.toString; }; return more(); } static *count(to) { for (let i = 0; i < to; i++) yield () => i; } }
  class Square extends Shape { constructor() { super(5); this.name = (() => new.target.name)(); } grow(by) { return [super.grow(by), super.area]; } }
  const odd = { get x() { return () => this.y; }, y: 7, async *many() { yield* [1, 2]; }, ["a" + "b"](z) { "use strict"; return (() => this === undefined)() || z; }, set z(v) { this.y = v; } };
  function sloppy() { with ({ hidden: 1 }) { return (() => hidden)(); } } function calls() { var secret = 4; return (() => eval("secret"))(); }
  const template = (x) => \`\${[1, 2].map((y) => \`\${y + x}\`).join(\`\${(() => "-")()}\`)}\`; var chosen = word ? (a) => a : (b) => -b, divided = (() => 8)() / 2;
  function results() { const s = new Shape(3), q = new Square(); s.area = 8; odd.z = 9; return [word, outer(1, undefined, 5, 6), plain(4), curried(1)(2)(3), list[0](8), list[1]("=>"), list[2](3), s.area, s.grow(1), q.name, q.grow(1), Shape.made > 0, [...Shape.count(3)].map((f) => f()), odd.x(), odd.ab(3), sloppy(), calls(), template(1), chosen(6), divided, outer.length, results.toString().length, outer.toString().slice(0, 14)]; }
  ${Array.from({ length: 400 }, (_, i) => `function filler${i}(a) { const f = (b) => a + b + ${i}, g = function () { return f(a) * 2; }; return g() + f(1); }`).join("\n  ")}
  window.results = results;` };
const LARGE_SAID = '["one",[5,2,2,6,6,"function",8],8,6,4,true,3,8,true,"Square",[true,12],true,[0,1,2],9,3,1,4,"2-3",6,4,1,431,"function outer"]';
const server = createServer((q, r) => {
  const rule = SCRIPTS[q.url];
  if (rule) {
    const mark = q.headers["if-none-match"], n = asked.filter((a) => a === q.url).length + 1; asked.push(q.url + (mark ? "?" : ""));
    r.setHeader("cache-control", rule); r.setHeader("content-type", "text/javascript"); r.setHeader("etag", '"1"'); if (q.url === "/vary.js") r.setHeader("vary", "cookie");
    if (mark && q.url === "/moved.js") { r.statusCode = 302; r.setHeader("location", "/fresh.js"); return r.end(); }
    if (mark) { r.statusCode = 304; return r.end(); }
    const body = `(window.got ??= {})["${q.url}"] = ${n};`; r.setHeader("content-encoding", "gzip"); return r.end(gzipSync(body));
  }
  if (q.url === "/large") { r.setHeader("content-type", "text/html"); return r.end("<script src=/large.js></script>"); }
  if (q.url === "/large.js") { const mark = `"${large.version}"`; r.setHeader("content-type", "text/javascript"); r.setHeader("cache-control", "max-age=0"); r.setHeader("etag", mark); if (q.headers["if-none-match"] === mark) r.statusCode = 304; return r.end(r.statusCode === 304 ? "" : large.text()); }
  if (q.url === "/scripts") { r.setHeader("content-type", "text/html"); return r.end(["fresh", "stale", "never", "vary"].map((s) => `<script src=/${s}.js></script>`).join("")); }
  if (q.url === "/moving") { r.setHeader("content-type", "text/html"); return r.end("<script src=/moved.js></script>"); }
  r.setHeader("content-type", "text/html");
  if (q.url === "/set") r.setHeader("set-cookie", ["stays=1; Max-Age=9999; HttpOnly", "goes=2", "old=3; Max-Age=1"]);
  r.end(`<!doctype html><title>${q.url}</title><p id=c>${q.headers.cookie ?? "none"}</p>`);
}).listen(0, "127.0.0.1");
await new Promise((d) => server.on("listening", d));
const site = `http://127.0.0.1:${server.address().port}`;

/** Helpers in the page: `open` makes a database, `all` reads a store, `put` writes. */
const HELP = `
  const done = (r) => new Promise((y, n) => { r.onsuccess = () => y(r.result); r.onerror = () => n(r.error); });
  const over = (t) => new Promise((y, n) => { t.oncomplete = () => y(); t.onabort = () => n(t.error); });
  const open = (name, version, up) => { const r = indexedDB.open(name, version); r.onupgradeneeded = (e) => up?.(r.result, e, r.transaction); return done(r).then((db) => { db.onversionchange = () => db.close(); return db; }); };
  const all = (db, s) => done(db.transaction(s).objectStore(s).getAll());
  const put = (db, s, ...v) => { const t = db.transaction(s, "readwrite"); for (const x of v) t.objectStore(s).put(x); return over(t); };
  const text = (v) => JSON.stringify(v, (k, x) => x instanceof Map ? ["map", ...x] : x instanceof Uint8Array ? ["bytes", ...x] : typeof x === "bigint" ? x + "n" : x === undefined ? "undefined" : x);
`;
const run = (page, body) => page.run(`(async () => { ${HELP} ${body} })()`);
const visit = async (c, path = "/") => { const p = await c.page(site + path); await until(() => p.run(`document.readyState === "complete" && location.pathname === "${path}"`), "the page"); return p; };
const reload = async (p) => { await p.run("window.isOld = 1"); await p.send("Page.reload"); await until(() => p.run("document.readyState === 'complete' && !window.isOld"), "the new page"); };
/** Runs `f` with a browser on the directory and ends the browser. */
const session = async (dir, f, how = "close") => {
  const b = await start("--profile-dir", dir), c = await connect(b.url);
  try { return await f(c, b); } finally { if (how === "kill") b.child.kill("SIGKILL"); else c.raw("Browser.close"); await b.ended; }
};
const FILL = `const db = await open("shop", 3, (db) => {
    const s = db.createObjectStore("things", { keyPath: "id", autoIncrement: true }); s.createIndex("tag", "tags", { multiEntry: true }); s.createIndex("name", "name", { unique: true });
    db.createObjectStore("loose"); });
  await put(db, "things", { name: "a", tags: ["x", "y"] }, { name: "b", tags: ["y"], at: new Date(5), more: new Map([[1, new Uint8Array([1, 2])]]), big: 12n, none: undefined }, { name: "c", tags: [] });
  const t = db.transaction("loose", "readwrite"), s = t.objectStore("loose"); s.put("one", 1); s.put("date", new Date(7)); s.put("bytes", new Uint8Array([9])); s.put("list", [1, "z", [Infinity]]); s.put("gone", "g"); s.delete("g"); await over(t);`;
const LOOK = `const db = await open("shop"), t = db.transaction(["things", "loose"]), s = t.objectStore("things"), l = t.objectStore("loose");
  return [db.version, [...db.objectStoreNames], s.keyPath, s.autoIncrement, [...s.indexNames], text(await done(s.getAll())), await done(s.index("tag").getAllKeys("y")), (await done(s.index("name").get("c"))).id,
    await done(l.getAll()), text((await done(l.getAllKeys())).map((k) => k instanceof ArrayBuffer ? new Uint8Array(k) : k))];`;
const WANT = [3, ["loose", "things"], "id", true, ["name", "tag"],
  '[{"name":"a","tags":["x","y"],"id":1},{"name":"b","tags":["y"],"at":"1970-01-01T00:00:00.005Z","more":["map",[1,["bytes",1,2]]],"big":"12n","none":"undefined","id":2},{"name":"c","tags":[],"id":3}]',
  [1, 2], 3, ["one", "date", "bytes", "list"], '[1,"1970-01-01T00:00:00.007Z",["bytes",9],[1,"z",[null]]]'];

const cases = {
  async "a database is there after a reload"(dir) {
    const b = await start(), c = await connect(b.url), p = await visit(c);
    await run(p, FILL); same(await run(p, LOOK), WANT, "before"); await reload(p); same(await run(p, LOOK), WANT, "after");
    const other = await c.send("Target.createBrowserContext"), q = await c.page(site + "/", { browserContextId: other.browserContextId }); await until(() => q.run("document.readyState === 'complete' && location.pathname === '/'"), "the page");
    same(await run(q, "return indexedDB.databases()"), [], "in another context"); same(await run(p, "return indexedDB.databases()"), [{ name: "shop", version: 3 }], "in this one");
    c.raw("Browser.close"); await b.ended;
  },
  async "everything is there after a restart"(dir) {
    await session(dir, async (c) => { const p = await visit(c, "/set"); await run(p, FILL); await p.run(`localStorage.a = "ă"; localStorage.b = "2"; localStorage.c = "3"; localStorage.removeItem("b"); sessionStorage.s = 1; document.cookie = "script=4; max-age=99"`); await pause(1100); });
    await session(dir, async (c) => {
      const p = await visit(c); same(await run(p, LOOK), WANT, "the database"); same(await p.run("JSON.stringify(localStorage)"), '{"a":"ă","c":"3"}', "localStorage"); same(await p.run("sessionStorage.length"), 0, "sessionStorage");
      const cookies = (await p.run("document.getElementById('c').textContent")).split("; ").sort(); same(cookies, ["script=4", "stays=1"], "the cookies"); same(await p.run("document.cookie"), "script=4", "what the script sees");
      // The key generator goes on where it was.
      same(await run(p, `const db = await open("shop"); await put(db, "things", { name: "d" }); return done(db.transaction("things").objectStore("things").getAllKeys())`), [1, 2, 3, 4], "the next key");
    });
  },
  async "a killed browser has lost nothing that was committed"(dir) {
    await session(dir, async (c) => { const p = await visit(c); await run(p, FILL); await p.run("localStorage.k = 'v'"); }, "kill");
    // Half a write at the end is cut off, and what comes after it is good again.
    for (const f of readdirSync(dir)) if (f.endsWith(".log")) appendFileSync(join(dir, f), Buffer.from([200, 0, 0, 0, 1, 2, 3, 4, 0, 0, 0, 0, 0, 0, 0, 0, 7]));
    await session(dir, async (c) => { const p = await visit(c); same(await run(p, LOOK), WANT, "the database"); same(await p.run("localStorage.k"), "v", "localStorage"); await p.run("localStorage.l = 'w'"); await run(p, `await put(await open("shop"), "things", { name: "e" })`); });
    await session(dir, async (c) => { const p = await visit(c); same(await p.run("localStorage.k + localStorage.l"), "vw", "localStorage at last"); same(await run(p, `return (await all(await open("shop"), "things")).length`), 4, "the things at last"); });
  },
  async "tabs of one origin see each other's writes"(dir) {
    const b = await start(), c = await connect(b.url), p = await visit(c), q = await visit(c);
    await run(p, FILL); same(await run(q, LOOK), WANT, "the other tab");
    await run(p, `window.db = await open("shop"); await put(db, "things", { id: 1, name: "new", tags: ["y"] })`);
    await until(() => run(q, `return (await all(await open("shop"), "things"))[0].name === "new"`), "the change");
    await run(q, `window.db = await open("shop"); db.onversionchange = (e) => { window.told = [e.oldVersion, e.newVersion]; db.close(); }`);
    await run(p, `db.close(); await open("shop", 4, (db) => db.createObjectStore("more"))`);
    await until(async () => (await q.run("window.told"))?.[1] === 4, "the version"); same(await run(q, `return [...(await open("shop")).objectStoreNames]`), ["loose", "more", "things"], "the stores");
    await run(p, `await done(indexedDB.deleteDatabase("gone")); (await open("shop")).close()`); c.raw("Browser.close"); await b.ended;
  },
  async "what is aborted or deleted is not kept"(dir) {
    await session(dir, async (c) => { const p = await visit(c); await run(p, FILL); await run(p, `const db = await open("shop"), t = db.transaction("things", "readwrite"), s = t.objectStore("things"); await done(s.clear()); await done(s.add({ name: "z" })); t.abort(); db.close(); (await open("temp", 1)).close(); await done(indexedDB.deleteDatabase("temp"))`); same(await run(p, LOOK), WANT, "after the abort"); });
    await session(dir, async (c) => { const p = await visit(c); same(await run(p, LOOK), WANT, "after the restart"); same(await run(p, "return indexedDB.databases()"), [{ name: "shop", version: 3 }], "the databases"); await run(p, `const db = await open("shop"); db.close(); await done(indexedDB.deleteDatabase("shop"))`); await p.run("localStorage.clear()"); });
    await session(dir, async (c) => { const p = await visit(c); same(await run(p, "return indexedDB.databases()"), [], "at last"); });
  },
  async "a log does not grow without end"(dir) {
    await session(dir, async (c) => { const p = await visit(c); await run(p, `const db = await open("log", 1, (db) => db.createObjectStore("s")), big = "x".repeat(100000); for (let i = 0; i < 60; i++) { const t = db.transaction("s", "readwrite"); t.objectStore("s").put(big + i, "k"); await over(t); }`); await p.run(`for (let i = 0; i < 60; i++) localStorage.k = "y".repeat(30000) + i`); });
    const sizes = readdirSync(dir).filter((f) => f.endsWith(".log")).map((f) => statSync(join(dir, f)).size); check(Math.max(...sizes) < 2.5e6, `the logs have ${sizes} bytes`);
    await session(dir, async (c) => { const p = await visit(c); same(await run(p, `return (await done((await open("log")).transaction("s").objectStore("s").get("k"))).slice(-3)`), "x59", "the last value"); same(await p.run("localStorage.k.slice(-3)"), "y59", "the last pair"); });
  },
  async "one browser at a time, and nobody else may read it"(dir) {
    await session(dir, async (c) => { const p = await visit(c); await p.run("localStorage.a = 1"); const r = spawnSync(BIN, ["fetch", site, "--profile-dir", dir], { encoding: "utf8" }); check(r.status === 1 && r.stderr.includes("another browser uses"), `the second said ${r.status} ${r.stderr}`); });
    for (const f of readdirSync(dir)) check((statSync(join(dir, f)).mode & 0o77) === 0, `${f} can be read by others`);
  },
  async "a script is loaded again only if it must be"(dir) {
    const files = () => readdirSync(join(dir, "cache"));
    /** Opens the page and answers what was asked for and what the scripts said. */
    const look = async (c, path = "/scripts", prepare) => { asked.length = 0; const p = await c.page("about:blank"); await prepare?.(p); await p.send("Page.navigate", { url: site + path }); await until(() => p.run(`document.readyState === "complete" && location.pathname === "${path}"`), "the page"); return [asked.sort().join(" "), await p.run("JSON.stringify(window.got)")]; };
    const ALL = "/fresh.js /never.js /stale.js /vary.js", SAID = '{"/fresh.js":1,"/stale.js":1,"/never.js":1,"/vary.js":1}';
    await session(dir, async (c) => {
      same(await look(c), [ALL, SAID], "at first"); same(files().length, 2, "the files"); same(await look(c), ["/never.js /stale.js? /vary.js", SAID], "again");
      const q = await c.page(site + "/scripts"); await until(() => q.run("document.readyState === 'complete' && !!window.got"), "the page"); asked.length = 0; await q.run("window.isOld = 1"); await q.send("Page.reload", { ignoreCache: true }); await until(() => q.run("document.readyState === 'complete' && !window.isOld"), "the new page"); same(asked.sort().join(" "), ALL, "a reload without the cache");
      same(await look(c, "/scripts", (p) => p.send("Network.setCacheDisabled", { cacheDisabled: true })), [ALL, SAID], "without the cache");
    });
    for (const f of files()) check((statSync(join(dir, "cache", f)).mode & 0o77) === 0, `${f} can be read by others`);
    await session(dir, async (c) => { same(await look(c), ["/never.js /stale.js? /vary.js", SAID], "after a restart"); });
    for (const f of files()) { const at = join(dir, "cache", f), bytes = readFileSync(at); bytes[bytes.length - 3] ^= 1; writeFileSync(at, bytes); }
    await session(dir, async (c) => {
      same(await look(c), [ALL, SAID], "with damaged files"); const p = await c.page(site + "/"); await p.send("Network.clearBrowserCache"); same(files().length, 0, "the files at last"); same(await look(c), [ALL, SAID], "after all was cleared");
      same((await look(c, "/moving"))[0], "/moved.js", "what moves, at first"); same(await look(c, "/moving"), ["/moved.js?", '{"/fresh.js":1}'], "what has moved");
    });
  },
  async "a script that was read before is not read again"(dir) {
    const files = () => readdirSync(join(dir, "cache")).filter((f) => f.endsWith(".notes")).map((f) => join(dir, "cache", f));
    const look = async (c) => { const p = await c.page(site + "/large"); await until(() => p.run("!!window.results"), "the script"); return p.run("JSON.stringify(results())"); };
    const told = [];
    await session(dir, async (c) => { told.push(await look(c)); await until(() => files().length === 1, "the notes"); });
    await session(dir, async (c) => { told.push(await look(c)); });
    // Notes that were damaged, and good ones about another text of the same length.
    const [file] = files(), good = readFileSync(file), bad = Buffer.from(good); bad[bad.length >> 1] ^= 1; writeFileSync(file, bad);
    await session(dir, async (c) => { told.push(await look(c)); });
    for (const [i, t] of told.entries()) same(t, LARGE_SAID, `time ${i + 1}`);
    writeFileSync(file, good); large.version = 2;
    await session(dir, async (c) => { same(await look(c), LARGE_SAID.replace("one", "two"), "the new text"); });
    await session(dir, async (c) => { same(await look(c), LARGE_SAID.replace("one", "two"), "the new text again"); });
  },
  async "`fetch` keeps a profile too"(dir) {
    const say = (path) => spawnFetch([site + path, "--text", "--wait", "50", "--profile-dir", join(dir, "new")]); await say("/set"); await pause(1100); same((await say("/")).trim(), "stays=1", "the cookie");
  },
};
/** `fetch` in a process of its own, while this one serves. */
const spawnFetch = async (args) => { const { spawn } = await import("node:child_process"), child = spawn(BIN, ["fetch", ...args]); let out = ""; child.stdout.on("data", (x) => (out += x)); child.stderr.on("data", (x) => (out += x)); await new Promise((d) => child.on("exit", d)); return out; };

let bad = 0;
await Promise.all(Object.entries(cases).filter(([name]) => name.includes(only)).map(async ([name, f]) => {
  const dir = mkdtempSync(join(tmpdir(), "cyclops-profile-"));
  try { await Promise.race([f(dir), pause(20000).then(() => { throw new Error("it hangs"); })]); console.log(`ok   ${name}`); } catch (e) { bad++; console.log(`FAIL ${name}: ${e.message}`); } finally { rmSync(dir, { recursive: true }); }
}));
server.close(); process.exit(bad ? 1 : 0);
