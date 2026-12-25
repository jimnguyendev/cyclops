// What is no longer needed must be given back: the processor by a page that has nothing to do, and
// the memory that scripts let go of. Each script runs again and again, and the browser
// may not keep growing. An element leaves about 200 bytes behind for good, hence the room.
//
//   CYCLOPS=./cyclops node tools/leaks.mjs
import { execSync } from "node:child_process";
import { createServer } from "node:http";
import { connect, pause, start } from "./client.mjs";

const scripts = {
  "canvases": `for (let i = 0; i < 20; i++) document.createElement("canvas").getContext("2d").fillText("a", 1, 20)`,
  "elements": `for (let i = 0; i < 500; i++) document.createElement("div").className = "a" + i`,
  "elements that were on the page": `for (let i = 0; i < 300; i++) { const e = document.createElement("p"); e.textContent = "a" + i; e.onclick = () => e; document.body.append(e); e.remove(); }`,
  // Chrome does not hold them for an observer that nobody has told to stop either.
  "elements that are still watched": `for (let i = 0; i < 4; i++) { const c = document.createElement("canvas"), see = () => c.width; c.width = c.height = 300; c.getContext("2d").fillRect(0, 0, 300, 300); document.body.append(c); new ResizeObserver(see).observe(c); new IntersectionObserver(see).observe(c); new MutationObserver(see).observe(c, { attributes: true }); c.tabIndex = 0; c.focus(); c.remove(); }`,
  "bytes": `for (let i = 0; i < 20; i++) new Uint8Array(200000).fill(1)`,
  "WebAssembly": `for (let i = 0; i < 4; i++) { const m = new WebAssembly.Instance(new WebAssembly.Module(new Uint8Array([0,97,115,109,1,0,0,0,5,3,1,0,1,7,5,1,1,109,2,0]))).exports.m; m.grow(100); new Uint8Array(m.buffer).fill(1); }`,
  // Machine code knows the functions that it was made for, but must not keep them.
  "functions made anew": `(() => { const make = (k) => { const big = new Array(20000).fill(k); let n = 0; const add = (x) => (n = (n + big[x & 1023]) | 0); return () => { for (let i = 0; i < 3000; i++) add(i); return n; }; }; for (let i = 0; i < 12; i++) make(i)(); })()`,
  "fonts": `(async () => { for (let i = 0; i < 20; i++) try { await new FontFace("X", new ArrayBuffer(200000)).loaded; } catch {} })()`,
};
// A page from a server sleeps, also once its connection has been idle for longer than it is kept.
const server = createServer((q, r) => { r.setHeader("content-type", "text/html"); r.end(q.url === "/" ? "<title>x</title><script src=/a.js></script>" : ""); }).listen(0, "127.0.0.1");
await new Promise((d) => server.on("listening", d));
const seconds = (pid) => execSync(`ps -o time= -p ${pid}`).toString().trim().split(":").reduce((all, x) => all * 60 + +x, 0);
const quiet = await start(), watcher = await connect(quiet.url), began = Date.now(); await watcher.page(`http://127.0.0.1:${server.address().port}/`);

const b = await start(), c = await connect(b.url), megabytes = () => +execSync(`ps -o rss= -p ${b.child.pid}`) / 1024;
let bad = 0;
for (const [name, script] of Object.entries(scripts)) {
  const p = await c.page("data:text/html,x"), rounds = async (n) => { while (n--) await p.run(`${script}; 1`); return megabytes(); };
  // The system may keep what it was given back for a while. That ends somewhere, and a leak does not.
  const sizes = [await rounds(80), await rounds(240)]; while (sizes.length < 5 && sizes.at(-1) - sizes.at(-2) >= 80) sizes.push(await rounds(240));
  const ok = sizes.at(-1) - sizes.at(-2) < 80;
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "BAD "} ${name}: ${sizes.map((n) => n.toFixed(0)).join(", ")} MB, each after three times as much as the first`);
  await c.send("Target.closeTarget", { targetId: p.targetId });
}
// A page that threw away much and now does nothing gives it back to the system.
{
  const p = await c.page("data:text/html,x"), before = megabytes();
  await p.run(`(() => { const a = []; for (let i = 0; i < 3; i++) a.push(new Uint8Array(1e8).fill(1)); return a.length; })()`);
  await pause(4000); const more = megabytes() - before, ok = more < 40;
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "BAD "} at rest: ${more.toFixed(0)} MB are left of 300 MB that were let go of`);
}
c.raw("Browser.close"); await b.ended;

await pause(Math.max(0, 33_000 - (Date.now() - began)));
const used = seconds(quiet.child.pid); await pause(3000); const more = seconds(quiet.child.pid) - used;
if (more > 0.1) bad++;
console.log(`${more > 0.1 ? "BAD " : "ok  "} a quiet page takes ${more.toFixed(2)} s of the processor in 3 s`);
watcher.raw("Browser.close"); await quiet.ended; server.close(); process.exit(bad ? 1 : 0);
