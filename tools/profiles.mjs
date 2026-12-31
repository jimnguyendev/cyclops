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
const server = createServer((q, r) => {
  const rule = SCRIPTS[q.url];
  if (rule) {
    const mark = q.headers["if-none-match"], n = asked.filter((a) => a === q.url).length + 1; asked.push(q.url + (mark ? "?" : ""));
    r.setHeader("cache-control", rule); r.setHeader("content-type", "text/javascript"); r.setHeader("etag", '"1"'); if (q.url === "/vary.js") r.setHeader("vary", "cookie");
    if (mark && q.url === "/moved.js") { r.statusCode = 302; r.setHeader("location", "/fresh.js"); return r.end(); }
    if (mark) { r.statusCode = 304; return r.end(); }
    const body = `(window.got ??= {})["${q.url}"] = ${n};`; r.setHeader("content-encoding", "gzip"); return r.end(gzipSync(body));
  }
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
  async "schema operations wait across tabs"(dir) {
    await session(dir, async c => {
      const a=await visit(c), b=await visit(c)
      const create=`let upgraded=0
        const db=await open('race',1,db=>{ upgraded++; db.createObjectStore('rows') })
        db.close()
        return upgraded`
      const results=await Promise.all([run(a,create),run(b,create)])
      same(results.sort(),[0,1],"one creating transaction")
      await run(a,`window.held=await open('race')
        held.onversionchange=e=>window.asked=[e.oldVersion,e.newVersion]`)
      await b.run(`window.trace=[]
        const r=indexedDB.open('race',2)
        r.onblocked=()=>trace.push('blocked')
        r.onupgradeneeded=()=>{trace.push('upgrade'); r.result.createObjectStore('extra')}
        r.onsuccess=()=>{window.fresh=r.result;trace.push('success')}`)
      await until(()=>b.run("trace.length>0"),"blocked while another tab has the database open")
      same(await b.run("trace"),["blocked"],"no early upgrade")
      same(await a.run("asked"),[1,2],"old connection notified")
      await a.run("held.close()")
      await until(()=>b.run("trace.includes('success')"),"upgrade committed")
      same(await b.run("trace"),["blocked","upgrade","success"],"upgrade event order")
      await b.run("fresh.onversionchange=e=>window.deleting=[e.oldVersion,e.newVersion]")
      await a.run(`window.outcome=[]
        const d=indexedDB.deleteDatabase('race')
        d.onblocked=()=>outcome.push('blocked')
        d.onsuccess=()=>outcome.push('success')`)
      await until(()=>a.run("outcome.length>0"),"blocked delete")
      same(await b.run("deleting"),[2,null],"deletion request")
      same(await a.run("outcome"),["blocked"],"delete not committed")
      await b.run("fresh.close()")
      await until(()=>a.run("outcome.includes('success')"),"delete committed")
      same(await run(b,"return indexedDB.databases()"),[],"no stale schema")
    })
  },

  async "a database is there after a reload"(dir) {
    const b = await start(), c = await connect(b.url), p = await visit(c);
    await run(p, FILL); same(await run(p, LOOK), WANT, "before"); await reload(p); same(await run(p, LOOK), WANT, "after");
    const other = await c.send("Target.createBrowserContext"), q = await c.page(site + "/", { browserContextId: other.browserContextId }); await until(() => q.run("document.readyState === 'complete' && location.pathname === '/'"), "the page");
    same(await run(q, "return indexedDB.databases()"), [], "in another context"); same(await run(p, "return indexedDB.databases()"), [{ name: "shop", version: 3 }], "in this one");
    c.raw("Browser.close"); await b.ended;
  },
  async "everything is there after a restart"(dir) {
    await session(dir, async (c) => { const p = await visit(c, "/set"); await run(p, FILL); await p.run(`caches.open("kept").then((k) => k.put("/a", new Response("ă", { headers: { "x-b": "c" } }))).then(() => 0)`); await p.run(`localStorage.a = "ă"; localStorage.b = "2"; localStorage.c = "3"; localStorage.removeItem("b"); sessionStorage.s = 1; document.cookie = "script=4; max-age=99"`); await pause(1100); });
    await session(dir, async (c) => {
      const p = await visit(c); same(await run(p, LOOK), WANT, "the database"); same(await p.run(`caches.match("/a").then(async (r) => [await caches.keys(), await r.text(), r.headers.get("x-b"), (await indexedDB.databases()).length])`), [["kept"], "ă", "c", 1], "the cache"); same(await p.run("JSON.stringify(localStorage)"), '{"a":"ă","c":"3"}', "localStorage"); same(await p.run("sessionStorage.length"), 0, "sessionStorage");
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
  async "a large database stays in its file"(dir) {
    const FILE = `const sum = async (db) => { let n = 0; for (const r of await all(db, "s")) n = (n * 31 + r.id * r.b[7] + r.b.length) | 0; return [n, await done(db.transaction("s").objectStore("s").count()), (await done(db.transaction("s").objectStore("s").index("k").getAllKeys(3))).length].join(); };`;
    const look = (p) => run(p, `${FILE} return sum(window.db ??= await open("large"))`), mapped = async (p) => (await p.send("Cyclops.getMemory")).pages[0].parts.find((x) => x.name === "of them in files").bytes;
    const add = (p, from, to, by) => run(p, `window.db ??= await open("large"); await put(db, "s", ...Array.from({ length: ${to - from} }, (_, i) => ({ id: i + ${from}, k: i % 10, b: new Uint8Array(5000).fill(i + ${by}) })))`);
    const sums = await session(dir, async (c) => {
      const p = await visit(c); await run(p, `(await open("large", 1, (db) => db.createObjectStore("s", { keyPath: "id" }).createIndex("k", "k"))).close()`); await add(p, 0, 200, 1); return look(p);
    });
    await session(dir, async (c) => {
      const p = await visit(c), q = await visit(c); same([await look(p), await look(q)], [sums, sums], "after the restart");
      for (const x of [p, q]) check(await mapped(x) > 1e6, `${await mapped(x)} bytes are in files`);
      // Written so often that the log is made anew, while both still look at the old one.
      for (let i = 0; i < 12; i++) await add(i % 2 ? p : q, 100, 220, i); const now = await look(p); check(now !== sums, "nothing was written"); await until(async () => (await look(q)) === now, "the change");
      const late = await visit(c); same(await look(late), now, "who comes late"); check(await mapped(late) > 1e6, "the new file is not used");
      await run(late, `const t = db.transaction("s", "readwrite"); t.objectStore("s").delete(IDBKeyRange.upperBound(99)); await over(t)`); const less = await look(late); await until(async () => (await look(p)) === less, "what was deleted");
      same(less.split(",")[1], "120", "how many are left");
    }, "kill");
    for (const f of readdirSync(dir)) if (f.endsWith(".log")) appendFileSync(join(dir, f), Buffer.from([200, 0, 0, 0, 1, 2, 3, 4, 0, 0, 0, 0, 0, 0, 0, 0, 7]));
    await session(dir, async (c) => { const p = await visit(c); same((await look(p)).split(",")[1], "120", "with a damaged end"); check(await mapped(p) > 4e5, "it is not mapped"); await add(p, 0, 10, 1); await until(async () => (await look(await visit(c))).split(",")[1] === "130", "all of it"); });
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
  async "what the script of `--eval` writes is kept"(dir) {
    const write = `localStorage.x = "one"; document.cookie = "two=2; max-age=9999"; const r = indexedDB.open("three", 1); r.onupgradeneeded = () => r.result.createObjectStore("s"); r.onsuccess = () => r.result.transaction("s", "readwrite").objectStore("s").put("in three", 1); 0`;
    await spawnFetch([site, "--profile-dir", dir, "--eval", write]);
    await session(dir, async (c) => { const p = await visit(c); same(await run(p, `const db = await open("three"); return [localStorage.x, document.cookie, await all(db, "s")]`), ["one", "two=2", ["in three"]], "the next time"); });
  },
  // Each alone: a timer or a database in the same script would hide that nobody takes the others along.
  async "a lone write of `--eval` is kept"(dir) {
    for (const [what, write, read] of [["storage", `localStorage.x = "one"; 0`, "localStorage.x"], ["cookie", `document.cookie = "x=one; max-age=9999"; 0`, `document.cookie.slice(2)`], ["later", `Promise.resolve().then(() => { localStorage.x = "one"; }); 0`, "localStorage.x"]]) {
      const own = ["--profile-dir", join(dir, what), "--eval"]; await spawnFetch([site, ...own, write]); same((await spawnFetch([site, ...own, read])).trim(), "one", what);
    }
  },
  async "`fetch` keeps a profile too"(dir) {
    const say = (path) => spawnFetch([site + path, "--text", "--wait", "50", "--profile-dir", join(dir, "new")]); await say("/set"); await pause(1100); same((await say("/")).trim(), "stays=1", "the cookie");
  },
};
/** `fetch` in a process of its own, while this one serves. */
const spawnFetch = async (args) => { const { spawn } = await import("node:child_process"), child = spawn(BIN, ["fetch", ...args]); let out = ""; child.stdout.on("data", (x) => (out += x)); child.stderr.on("data", (x) => (out += x)); await new Promise((d) => child.on("close", d)); return out; };

let bad = 0;
await Promise.all(Object.entries(cases).filter(([name]) => name.includes(only)).map(async ([name, f]) => {
  const dir = mkdtempSync(join(tmpdir(), "cyclops-profile-"));
  try { await Promise.race([f(dir), pause(20000).then(() => { throw new Error("it hangs"); })]); console.log(`ok   ${name}`); } catch (e) { bad++; console.log(`FAIL ${name}: ${e.message}`); } finally { rmSync(dir, { recursive: true }); }
}));
server.close(); process.exit(bad ? 1 : 0);
