// What a browser puts into files to save memory must come back as it was: the bodies that a client may
// ask for (src/page/drawer.blood), and large buffers while a page sleeps (src/v8/attic.c). And a page that was tidied must be the same as before.
//
//   CYCLOPS=./cyclops node tools/files.mjs
import { execSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { check, connect, same, start, until } from "./client.mjs";

// A script of some size, in which hardly anything is called at first.
const script = [
  "// Đầu trang: text that is not ASCII, so that places in bytes and in letters differ",
  ...Array.from({ length: 3000 }, (_, i) => `function late${i}(x) { return "số ${i}: " + (x + ${i}); }`),
  "function oh() {\n  return null.x;\n}",
  "function none() { return window.nothing.at.all(); }",
  "function where() { try { oh(); } catch (e) { return e.stack; } }",
  "function what() { try { document.nothing(); } catch (e) { return e.message; } }",
].join("\n");
const picture = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 7) & 255));
const large = (n) => Buffer.alloc(10_000_000, `body ${n} `);
/** 3 MB of script with little to run in it. With one letter that is not Latin, V8 takes two bytes for each. */
const long = (word) => `function first() { return "${word}"; }\n${"// Nothing is said here.\n".repeat(125_000)}function last() { return first() + null.x; }\nif (typeof document === "undefined") postMessage(String(first));`;
const server = createServer((q, r) => {
  const kind = q.url.endsWith(".js") ? "text/javascript" : q.url.startsWith("/bytes") ? "image/x-none" : "text/html";
  r.setHeader("content-type", kind);
  if (q.url === "/a.js") { r.setHeader("content-encoding", "gzip"); r.setHeader("cache-control", "max-age=1000"); return r.end(gzipSync(script)); }
  if (q.url.startsWith("/long")) { r.setHeader("content-type", "text/javascript; charset=utf-8"); return r.end(long(q.url.includes("wide") ? "số" : "no")); }
  if (q.url === "/bytes") return r.end(picture);
  if (q.url.startsWith("/large")) return r.end(large(q.url.slice(6)));
  r.end(`<!doctype html><meta charset=utf-8><title>${q.url}</title><script src=/a.js></script>`);
}).listen(0, "127.0.0.1");
await new Promise((d) => server.on("listening", d));
const site = `http://127.0.0.1:${server.address().port}`;

// In megabytes. What a file holds counts only while somebody looks at it.
const memoryOf = (pid) => +execSync(`ps -o rss= -p ${pid}`) / 1024;

const cases = {
  async "bodies come back"(c) {
    const p = await c.page(); await p.send("Network.enable"); await p.send("Page.navigate", { url: site + "/" }); await until(() => p.run("typeof what === 'function'"), "the script");
    const id = (path) => c.events.findLast((e) => e.method === "Network.responseReceived" && e.params.response.url === site + path).params.requestId;
    const body = async (path) => { const { body, base64Encoded } = await p.send("Network.getResponseBody", { requestId: id(path) }).catch((e) => { throw new Error(`${path}: ${e.message}`); }); return Buffer.from(body, base64Encoded ? "base64" : "utf8"); };
    await p.run("fetch('/bytes').then((r) => r.arrayBuffer()).then((b) => b.byteLength)");
    check((await body("/a.js")).equals(Buffer.from(script)), "the script"); check((await body("/bytes")).equals(picture), "the bytes"); check((await body("/")).includes("<title>/</title>"), "the page");
    // More than there is room for: the oldest go, the others stay as they are.
    for (let i = 0; i < 9; i++) same(await p.run(`fetch("/large${i}").then((r) => r.arrayBuffer()).then((b) => b.byteLength)`), 10_000_000, "the length");
    for (let i = 4; i < 9; i++) check((await body(`/large${i}`)).equals(large(i)), `large body ${i}`);
    check((await p.raw("Network.getResponseBody", { requestId: id("/large0") })).error, "the oldest is still there"); check((await p.raw("Network.getResponseBody", { requestId: "none" })).error, "a body for nobody");
  },
  async "large buffers outlast tidying"(c) {
    const p = await c.page(site + "/"), size = 40_000_000;
    // (module (memory (export "m") 1))
    await p.run(`var a = new Uint8Array(${size}), m = new WebAssembly.Instance(new WebAssembly.Module(new Uint8Array([0,97,115,109,1,0,0,0,5,3,1,0,1,7,5,1,1,109,2,0]))).exports.m;
      m.grow(400); function fill(b, k) { for (let i = 0; i < b.length; i += 97) b[i] = i * k; } function sum(b) { let s = 0; for (let i = 0; i < b.length; i++) s = (s * 31 + b[i]) | 0; return s; } fill(a, 3); fill(new Uint8Array(m.buffer), 5); 0`);
    const sums = () => p.run("[sum(a), sum(new Uint8Array(m.buffer)), a.length, m.buffer.byteLength].join()"), before = await sums();
    for (let round = 0; round < 3; round++) {
      await p.send("HeapProfiler.collectGarbage");
      if (round === 1) await p.send("HeapProfiler.collectGarbage");
      same(await sums(), before, `round ${round}`);
    }
    await p.run("a = null; m.grow(1); 0"); await p.send("HeapProfiler.collectGarbage"); await p.send("HeapProfiler.collectGarbage"); await p.run("a = new Uint8Array(9e6).fill(7); 0");
    await p.send("HeapProfiler.collectGarbage"); same(await p.run("a.every((x) => x === 7) + ',' + m.buffer.byteLength"), `true,${402 * 65536}`, "the next one");
  },
  // In a worker, as programs that pack pictures do it.
  async "large buffers sleep in files"(c, b) {
    const p = await c.page(site + "/"), size = 60_000_000, store = () => p.send("HeapProfiler.collectGarbage"), pause = (ms) => new Promise((d) => setTimeout(d, ms));
    await p.run(`var w = new Worker(URL.createObjectURL(new Blob([\`
      let a = new Uint8Array(${size}), m = new WebAssembly.Memory({ initial: 1 }); m.grow(900);
      for (const b of [a, new Uint8Array(m.buffer)]) for (let i = 0; i < b.length; i += 8) b[i] = i >> 7;
      const sum = (b) => { let s = 0; for (let i = 0; i < b.length; i += 8) s = (s * 31 + b[i]) | 0; return s; };
      onmessage = ({ data }) => { if (data === "touch") a[5] = 1; if (data === "grow") m.grow(10); postMessage([data === "sum" ? sum(a) + "," + sum(new Uint8Array(m.buffer)) : "", m.buffer.byteLength]); };\`]))); 0`);
    const ask = (what) => p.run(`new Promise((d) => { w.onmessage = (e) => d(e.data.join()); w.postMessage("${what}"); })`);
    const before = await ask("sum"), high = memoryOf(b.child.pid);
    // Without being asked, once nothing has run for a while.
    await until(() => memoryOf(b.child.pid) < high - 90, "less memory", 40_000);
    same(await ask("sum"), before, "after the first sleep"); await store();
    // Who changes a byte must not have everything written again. Only Linux says it so simply.
    const written = () => process.platform === "linux" ? +/^write_bytes: (\d+)/m.exec(readFileSync(`/proc/${b.child.pid}/io`, "utf8"))[1] : 0, disk = written();
    for (let i = 0; i < 5; i++) { await ask("touch"); await store(); }
    check(written() - disk < 10_000_000, `${written() - disk} bytes were written for nothing`); await store(); same(await ask("sum"), before, "after the second"); await store(); await store();
    same(await ask("grow"), `,${911 * 65536}`, "larger"); await store(); same((await ask("sum")).split(",")[0], before.split(",")[0], "the buffer"); await store(); await pause(100);
    same((await ask("sum")).split(",")[2], String(911 * 65536), "the memory");
  },
  async "texts of scripts outlast tidying"(c) {
    const p = await c.page(site + "/"); await until(() => p.run("typeof what === 'function'"), "the script");
    const other = await c.page(site + "/"); await until(() => other.run("typeof what === 'function'"), "the other script"); const [where, what] = [await other.run("where()"), await other.run("what()")];
    for (let round = 0; round < 3; round++) {
      await p.send("HeapProfiler.collectGarbage");
      same(await p.run(`late${round}(1)`), `số ${round}: ${1 + round}`, "a function that was never called"); same(await p.run(`String(late${900 + round})`), script.split("\n")[901 + round], "its text");
    }
    await p.send("HeapProfiler.collectGarbage"); same(await p.run("where()"), where, "the place of an error"); await p.send("HeapProfiler.collectGarbage"); same(await p.run("what()"), what, "what an error says");
    await p.send("Page.navigate", { url: site + "/other" }); await until(() => p.run("document.title === '/other' && typeof late7 === 'function' && late7(1)"), "the next page");
  },
  async "long scripts are not in the heap"(c) {
    const open = async (path) => { const p = await c.page(site + "/"); await p.run(`new Promise((d) => { const s = document.createElement("script"); s.src = "${path}"; s.onload = () => d(1); document.head.append(s); })`); return p; };
    const work = (p, path) => p.run(`new Promise((d) => { (window.w ??= []).push(new Worker("${path}")); w.at(-1).onmessage = (e) => d(e.data); })`);
    const say = (p) => p.run(`(() => { try { last(); } catch (e) { return [String(last), /long\\w*:\\d+:\\d+/.exec(e.stack)[0]].join(); } })()`);
    for (const [path, word] of [["/long", "no"], ["/longwide", "số"]]) {
      const first = `function first() { return "${word}"; }`, want = `function last() { return first() + null.x; },${path.slice(1)}:125002:41`, p = await open(path), q = await open(path);
      same([await work(p, path), await work(p, path)], [first, first], "the workers"); await p.send("HeapProfiler.collectGarbage"); await q.send("HeapProfiler.collectGarbage");
      const heaps = (await p.send("Cyclops.getMemory")).pages.map((x) => x.parts.find((y) => y.name === "heap").bytes); same(heaps.length, 3, "the page and its workers");
      check(Math.max(...heaps) < 5e6, `${path}: the heaps have ${heaps} bytes`); same(await say(p), want, "one page");
      // Who leaves must not take the text away from the others.
      await c.send("Target.closeTarget", { targetId: p.targetId }); same(await say(q), want, "the other page"); await q.send("Page.reload"); same(await say(await open(path)), want, "a third page");
    }
  },
};

let bad = 0;
const dir = mkdtempSync(join(tmpdir(), "cyclops-files-"));
// Both sleep for a while, so they do it side by side.
await Promise.all([[], ["--profile-dir", dir]].map(async (more) => {
  const b = await start(...more), c = await connect(b.url);
  for (const [name, run] of Object.entries(cases)) {
    const title = `${name}${more.length ? ", with a profile" : ""}`;
    try { await run(c, b); console.log(`ok   ${title}`); } catch (e) { bad++; console.log(`BAD  ${title}: ${e.message.slice(0, 300)}`); }
  }
  c.raw("Browser.close"); await b.ended;
}));
// Nobody else may find them: they have no name.
const left = [...readdirSync(dir), ...readdirSync(join(dir, "cache"))].filter((x) => x.endsWith(".tmp") || x.startsWith("cyclops-"));
if (left.length) { bad++; console.log(`BAD  files are left: ${left}`); }
rmSync(dir, { recursive: true }); server.close(); process.exit(bad ? 1 : 0);
