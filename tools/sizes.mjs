// How large pictures are, for scripts that ask once after the page has loaded.
//
//   node tools/sizes.mjs [--bin FILE]
//
// Nobody has fetched such a picture yet. The script stands still until it is there, see `host.waitForImage`.
import { execFile, spawn } from "node:child_process";
import { createServer } from "node:http";
import { crc32, deflateSync } from "node:zlib";
import { connect, pause } from "./client.mjs";

const at = process.argv.indexOf("--bin"), bin = at < 0 ? process.env.CYCLOPS : process.argv[at + 1];
const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length); b.write(type, 4, "latin1"); data.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
const png = (w, h) => { const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("IDAT", deflateSync(Buffer.alloc((w + 1) * h))), chunk("IEND", Buffer.alloc(0))]); };

/** Measures everything in one go, and writes down what else ran meanwhile. */
const script = (path) => `
  const log = { }, order = [], all = () => {
    setTimeout(() => order.push("timer"), 0); Promise.resolve().then(() => order.push("promise"));
    ${path === "/hang" ? "const from = performance.now(); log.never = [n.naturalWidth, n.complete]; log.again = n.naturalWidth; const took = performance.now() - from; log.took = took > 2500 && took < 4500;" : ""}
    log.a = [a.naturalWidth, a.naturalHeight, a.complete]; log.b = [b.naturalWidth, b.width, b.offsetWidth]; const r = c.getBoundingClientRect(); log.c = [r.width, r.height];
    log.d = [d.naturalWidth, d.complete]; log.more = [...more.children].reduce((sum, e) => sum + e.naturalWidth, 0); order.push("script"); setTimeout(() => { log.order = order.join(); log.isOver = true; }, 50);
  };
  ${path === "/click" ? "go.onclick = all" : `onload = () => setTimeout(all, ${path === "/" ? 600 : 400})`}`;
const page = (path) => `<!doctype html><body style="margin:0"><img id=a src=/a30x40><img id=b src=/b50x60 width=10 height=10><img id=c src=/c70x80><img id=d src=/gone>
<div id=more>${Array.from({ length: 30 }, (_, i) => `<img src=/m${i}-${i + 1}x5>`).join("")}</div>${path === "/hang" ? "<img id=n src=/never>" : ""}
<button id=go style="position:fixed;left:0;top:300px;width:50px;height:50px"></button><script>${script(path)}</script>`;

/** What may happen while a script stands still. */
const OTHERS = {
  // A timer that is cleared after the wait does not run, and one that repeats does not catch up.
  "/clear": `<img id=a src=/a30x40><script>const log = { ran: 0 }; onload = () => setTimeout(() => { let n = 0; const t = setTimeout(() => log.ran++, 5), f = requestAnimationFrame(() => log.ran++), i = setInterval(() => n++, 5); log.a = a.naturalWidth; clearTimeout(t); cancelAnimationFrame(f); setTimeout(() => { log.few = n < 4; clearInterval(i); log.isOver = true; }, 0); }, 400)</script>`,
  // The size of a box that the page gives needs no picture.
  "/fixed": `<img id=a src=/a30x40 width=10 height=10><img id=b src=/never style="width:5px;height:5px"><script>const log = {}; onload = () => setTimeout(() => { const from = performance.now(); log.boxes = [a.offsetWidth, b.getBoundingClientRect().height]; log.fast = performance.now() - from < 500; log.isOver = true; }, 400)</script>`,
  // Somebody else changes the picture that is waited for.
  "/other": `<img id=a src=/never><script>const log = {}; onload = () => setTimeout(() => { a.naturalWidth; setTimeout(() => { log.goesOn = true; log.isOver = true; }, 0); }, 400)</script>`,
};
const fetched = new Map();
const server = createServer((q, r) => {
  const size = /(\d+)x(\d+)$/.exec(q.url); if (q.url === "/never") return;
  if (size !== null) { const own = `${q.headers.referer} ${q.url}`; fetched.set(own, (fetched.get(own) ?? 0) + 1); setTimeout(() => { r.setHeader("content-type", "image/png"); r.end(png(+size[1], +size[2])); }, 60); return; }
  if (q.url === "/gone") { r.statusCode = 404; r.end(); return; } r.setHeader("content-type", "text/html"); r.end(OTHERS[q.url] ?? page(q.url));
}).listen(0, "127.0.0.1"); await new Promise((done) => server.once("listening", done));
const url = `http://127.0.0.1:${server.address().port}`;

let bad = 0, count = 0; const say = (isGood, name, ...more) => { count++; if (!isGood) { bad++; console.log(`BAD  ${name}`, ...more); } };
const SIZES = { a: [30, 40, true], c: [70, 80], d: [0, true], more: 465, order: "script,promise,timer", isOver: true };
const same = (got, want, name) => { for (const [key, v] of Object.entries(want)) say(JSON.stringify(got?.[key]) === JSON.stringify(v), `${name}: ${key}`, JSON.stringify(got?.[key]), "and not", JSON.stringify(v)); };

const child = spawn(bin, ["serve", "--port", "0"], { stdio: ["ignore", "ignore", "pipe"] });
try {
  const ws = await new Promise((done, fail) => { child.on("exit", () => fail(new Error("the browser ended"))); child.stderr.on("data", (d) => { const m = /ws:\S+/.exec(d); if (m !== null) done(m[0]); }); }), browser = await connect(ws);
  const visit = async (path) => {
    const tab = await browser.page(); tab.raw("Page.navigate", { url: url + path }); await pause(700);
    // The answer to the click comes when its script is over, so this hangs if it gets lost.
    if (path === "/click") for (const type of ["mousePressed", "mouseReleased"]) { const isIn = await Promise.race([tab.send("Input.dispatchMouseEvent", { type, x: 10, y: 310, button: "left", clickCount: 1 }).then(() => true), pause(8000).then(() => false)]); say(isIn, `an answer to ${type}`); }
    if (path === "/other") await tab.send("Runtime.evaluate", { expression: "a.src = '/b9x9'; 1" });
    let log; for (let i = 0; i < 80 && !log?.isOver; i++) { await pause(100); log = JSON.parse((await tab.send("Runtime.evaluate", { expression: "JSON.stringify(log)", returnByValue: true })).result.value); }
    return log;
  };
  const line = new Promise((done) => execFile(bin, ["fetch", `${url}/`, "--wait", "1500", "--eval", "JSON.stringify(log)"], { timeout: 20000 }, (_, out) => { try { done(JSON.parse(out)); } catch { done(undefined); } }));
  const [load, click, hang, clear, fixed, other, fetch] = await Promise.all([...["/", "/click", "/hang", "/clear", "/fixed", "/other"].map(visit), line]);
  for (const [name, log] of [["load", load], ["click", click], ["command line", fetch]]) same(log, { ...SIZES, b: [50, 10, 10] }, name);
  // One that never comes holds the page up once, and the others are there nevertheless.
  same(hang, { ...SIZES, never: [0, false], again: 0, took: true }, "hang");
  same(clear, { a: 30, ran: 0, few: true, isOver: true }, "cleared meanwhile"); same(fixed, { boxes: [10, 5], fast: true }, "fixed boxes"); same(other, { goesOn: true }, "another picture meanwhile");
  say(![...fetched.keys()].some((k) => k.includes("/fixed")), "nothing fetched for fixed boxes");
} finally { child.removeAllListeners("exit"); child.kill(); server.close(); }
console.log(`${count - bad} of ${count}`);
process.exit(bad === 0 ? 0 : 1);
