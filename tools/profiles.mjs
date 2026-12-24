// What pages store must still be there after a reload, and with `--profile-dir` after a restart.
//
//   CYCLOPS=./cyclops node tools/profiles.mjs [part of a name]
import { createServer } from "node:http";
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, connect, pause, same, start, until } from "./client.mjs";

const only = process.argv[2] ?? "", BIN = process.env.CYCLOPS ?? "./cyclops";
const server = createServer((q, r) => {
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
