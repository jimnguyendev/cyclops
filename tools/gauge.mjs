// Whether a change was worth it: runs an old and a new build through the same pages, and says for each
// number if it became better, worse, or stayed within what differs from run to run anyway.
//
//   node tools/gauge.mjs OLD NEW [--page URL] [--rounds 3] [--only NAME,…]
//
// Run it before a change is written, with OLD twice, to see how much the numbers move by themselves,
// and before a change is committed. The builds take turns, so both see the same machine. The scenes
// are made up here, except for `page`, which needs the network. Exits with 1 if something got worse.
import { learningReport } from "./tasks/learning.mjs";
import { planFields, semanticJob, planTogether, planPage } from "../packaging/planner.mjs";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect, pause, start, until } from "./client.mjs";

const args = process.argv.slice(2), option = (name, otherwise) => { const i = args.indexOf(name); return i < 0 ? otherwise : args.splice(i, 2)[1]; };
const url = option("--page", "https://nextjs.org/docs"), rounds = Number(option("--rounds", 3)), only = option("--only", "").split(",").filter(Boolean), [old, now] = args;
if (!now) { console.error("node tools/gauge.mjs OLD NEW [--page URL] [--rounds 3] [--only page,photos,compute]"); process.exit(2); }

const sh = (file, ...rest) => { try { return execFileSync(file, rest, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 10_000 }); } catch { return ""; } };
const resident = (pid) => Number(sh("ps", "-o", "rss=", "-p", String(pid))) / 1024;
/** What the system counts against the program. `top` answers at once, `footprint` waits for symbols. */
const footprint = (pid) => { const m = /([\d.]+)([KMG])/.exec(process.platform === "darwin" ? sh("top", "-l", "1", "-pid", String(pid), "-stats", "mem").trim().split("\n").at(-1) : ""); return m ? Number(m[1]) * { K: 1 / 1024, M: 1, G: 1024 }[m[2]] : resident(pid); };
/** Milliseconds of processor that the program has used so far. */
const worked = (pid) => sh("ps", "-o", "time=", "-p", String(pid)).trim().split(":").reduce((all, x) => all * 60 + Number(x), 0) * 1000;
/** Megabytes that the program has written to disks so far. */
function written(pid) {
  if (process.platform === "linux") { try { return Number(/^write_bytes: (\d+)/m.exec(readFileSync(`/proc/${pid}/io`, "utf8"))[1]) / 1e6; } catch { return 0; } }
  // `rusage_info_v2` of libproc: after a name of 16 bytes come numbers of 8, of which this is the eighteenth.
  return Number(sh("python3", "-I", "-c", `import ctypes; b = (ctypes.c_uint64 * 64)(); ctypes.CDLL("/usr/lib/libproc.dylib").proc_pid_rusage(${pid}, 2, b); print(b[19] / 1e6)`));
}
/** The most memory that `work` had at any time. */
async function peak(pid, work) {
  let most = 0, over = false; const watching = (async () => { while (!over) { most = Math.max(most, resident(pid)); await pause(4); } })();
  const from = performance.now(); await work(); const ms = performance.now() - from; over = true; await watching; return [most, ms];
}

// A worker that packs pictures as such programs do: it asks for much memory at once, copies the picture
// in, writes to a part of the rest, and keeps all of it.
const worker = `const memory = new WebAssembly.Memory({ initial: 256 });
onmessage = ({ data: { bytes, id } }) => {
  const need = bytes.length * 6 + 16e6, has = memory.buffer.byteLength; if (need > has) memory.grow(Math.ceil((need - has) / 65536));
  const all = new Uint8Array(memory.buffer), n = bytes.length; all.set(bytes, 1e6); let sum = 0;
  for (let k = 1; k < 3; k++) all.copyWithin(1e6 + k * n, 1e6, 1e6 + n);
  for (let i = 1e6; i < 1e6 + 3 * n; i += 64) sum = sum * 31 + all[i] | 0;
  postMessage({ id, sum, packed: all.slice(1e6, 1e6 + 4e5) });
};`;
const photos = `var heap = Array.from({ length: 3e5 }, (_, i) => ({ id: i, name: "n" + i, next: null }));
var workers = [0, 1].map(() => new Worker(URL.createObjectURL(new Blob([${JSON.stringify(worker)}])))), waits = new Map();
for (const w of workers) w.onmessage = (e) => { waits.get(e.data.id)(e.data); };
async function send(id) {
  const canvas = new OffscreenCanvas(2300, 1700), g = canvas.getContext("2d");
  for (let i = 0; i < 40; i++) { g.fillStyle = "rgb(" + [i * 6, id * 50, 200 - i] + ")"; g.fillRect(i * 50, i * 40, 400, 300); }
  const { data } = g.getImageData(0, 0, 2300, 1700), done = new Promise((d) => waits.set(id, d));
  workers[id % 2].postMessage({ id, bytes: data }); const { sum, packed } = await done;
  // The page looks at the answer in small pieces, and some of those stay.
  const parts = Array.from({ length: 60000 }, (_, i) => ({ at: i, value: packed[i], text: "p" + i })); heap.push(...parts.filter((p) => p.at % 40 === 0)); return sum;
}
async function all(from) { let s = 0; for (let i = 0; i < 4; i++) s = s * 7 + await send(from + i) | 0; return s; } 0`;

// What pages do all the time while nobody touches them. None of it is any business of the workers.
const chatter = `indexedDB.open("notes", 1).onupgradeneeded = (e) => e.target.result.createObjectStore("s");
setInterval(() => { document.cookie = "seen=" + Date.now(); localStorage.setItem("seen", Date.now()); new BroadcastChannel("news").postMessage(1);
  indexedDB.open("notes", 1).onsuccess = (e) => { const db = e.target.result; db.transaction("s", "readwrite").objectStore("s").put(Date.now(), 1); db.close(); }; }, 3000); 0`;
const server = createServer((q, r) => { r.setHeader("content-type", "text/html"); r.end("<!doctype html><title>x</title>"); }).listen(0, "127.0.0.1");
await new Promise((d) => server.on("listening", d)); const site = `http://127.0.0.1:${server.address().port}/`;

const compute = {
  calls: "(() => { const fib = (n) => n < 2 ? n : fib(n - 1) + fib(n - 2); return fib(30); })()",
  objects: "(() => { let s = 0; for (let i = 0; i < 2e6; i++) { const p = { x: i, y: 1 }; s += p.x + p.y; } return s; })()",
  strings: "(() => { let n = 0; for (let i = 0; i < 4e5; i++) { const k = 'k' + i % 1000; if (k === 'k7') n++; n += k.length; } return n; })()",
  lists: "(() => { const a = Array.from({ length: 2e5 }, (_, i) => i * 7919 % 100003); a.sort((x, y) => x - y); return a.map((x) => x * 2).filter((x) => x % 3 === 0).length; })()",
};

const scenes = {
  async dashboard(b, note) {
    const c = await connect(b.url), p = await c.page();
    const data = JSON.parse(readFileSync(new URL("../docs/demo/learning.json", import.meta.url)));
    const { html } = learningReport(data);
    const main = html.match(/<main>[\s\S]*?<\/main>/)[0];
    const report = html.replace(main, () => '<style>main+main{break-before:page}</style>' + main.repeat(3));
    await p.send("Page.setDocumentContent", { frameId:(await p.send("Page.getFrameTree")).frameTree.frame.id, html:report });
    const from = performance.now();
    const { data: file } = await p.send("Page.printToPDF", { printBackground:true, preferCSSPageSize:true });
    note("dashboard: PDF ms", performance.now() - from);
    const pdf = Buffer.from(file, "base64");
    if (!pdf.includes("/Count 3 ")) throw Error("expected three pages");
    note("dashboard: PDF bytes", pdf.length);
    c.close();
  },
  async passages(b, note) {
    const c = await connect(b.url), p = await c.page(site);
    await until(() => p.run("document.title === 'x'"), "the page");
    await p.run(`document.body.innerHTML = "<p>The ordinary service schedule is subject to change.</p>".repeat(300) +
      "<p>Overnight deliveries leave at midnight.</p>"`);
    const { page } = await p.send("Cyclops.act", { do:"read", query:"When do overnight deliveries leave?", maxTokens:20000 });
    if (!page.text.includes("midnight")) throw Error("lost the answer");
    note("passages: input bytes", Buffer.byteLength(page.text));
    c.close();
  },
  async actions(b, note) {
    const c = await connect(b.url), p = await c.page(site);
    await until(() => p.run("document.title === 'x'"), "the page");
    await p.run(`document.body.innerHTML = '<input aria-label="City"><button>Find</button>'`);
    let prompt;
    const goal = "Find the city Oslo";
    await planPage(p.send, {url:site,goal}, async input => { prompt = input; return "?"; });
    if (!prompt) {
      const r = await p.send("Cyclops.act", {do:"read", as:"semantic"});
      await planTogether([semanticJob(site,goal,r.page.text)], async input => {
        prompt = input;
        return '[{"id":1,"commands":[]}]';
      }, {compact:true});
    }
    note("actions: planner input bytes", Buffer.byteLength(prompt));
    note("actions: writes", await p.run("document.querySelector('input').value.length"), true);
    c.close();
  },
  async fields(b, note) {
    const c = await connect(b.url), p = await c.page(site);
    await until(() => p.run("document.title === 'x'"), "the page");
    await p.run(`document.body.innerHTML = '<input aria-label="Name"><input aria-label="Team">'`);
    const record = {name:"Sample account", team:"Documentation"};
    let prompt;
    const ask = async input => { prompt = input; return "[]"; };
    await planFields(p.send, {url:site, record}, ask);
    if (!prompt) {
      const r = await p.send("Cyclops.act", {do:"read", as:"semantic"});
      const goal = "Fill these fields without submitting. " + JSON.stringify(record);
      await planTogether([semanticJob(site, goal, r.page.text)], async input => {
        prompt = input;
        return '[{"id":1,"commands":[]}]';
      }, {compact:true});
    }
    note("fields: model input bytes", Buffer.byteLength(prompt));
    note("fields: writes", await p.run("document.querySelector('input').value.length"), true);
    c.close();
  },
  async bind(b, note) {
    const c = await connect(b.url), p = await c.page(site);
    await until(() => p.run("document.title === 'x'"), "the page");
    await p.run(`document.body.innerHTML = '<input aria-label="Reference"><button>Check</button>'`);
    const r = await p.send("Cyclops.act", {do:"read", as:"binding", at:site, field:"Reference", button:"Check"});
    const matched = r.page.binding?.field && r.page.binding?.button;
    const fallback = matched ? "" : (await p.send("Cyclops.act",{do:"read",as:"semantic"})).page.text;
    note("bind: model input bytes", Buffer.byteLength(fallback));
    note("bind: writes", await p.run("document.querySelector('input').value.length"), true);
    c.close();
  },
  async page(b, note) {
    const dir = mkdtempSync(join(tmpdir(), "cyclops-gauge-"));
    try {
      const c = await connect(b.url), p = await c.page(), before = worked(b.child.pid);
      const [most] = await peak(b.child.pid, async () => { await p.send("Page.navigate", { url }); await pause(5000); });
      // Of all threads: what is faster only because others work more is not.
      note("page: processor, ms", worked(b.child.pid) - before);
      note("page: most memory, MB", most); await p.send("HeapProfiler.collectGarbage"); await pause(300); note("page: at rest, MB", footprint(b.child.pid));
    } finally { rmSync(dir, { recursive: true }); }
  },
  async photos(b, note) {
    const c = await connect(b.url), p = await c.page(site); await until(() => p.run("document.title === 'x'"), "the page"); await p.run(photos); await p.run(chatter);
    let sum; const [most, ms] = await peak(b.child.pid, async () => { sum = await p.run("all(0)"); });
    note("photos: four, ms", ms); note("photos: most memory, MB", most); note("photos: the sum", sum, true);
    // Workers count as asleep after 20 seconds.
    await pause(23_000); note("photos: at rest, MB", footprint(b.child.pid)); note("photos: written, MB", written(b.child.pid));
    const [, again] = await peak(b.child.pid, async () => { sum = await p.run("all(4)"); }); note("photos: four more, ms", again); note("photos: the second sum", sum, true);
  },
  async compute(b, note) {
    const c = await connect(b.url), p = await c.page(); await p.run("1"); // or the first would also count what it takes to make the page
    for (const [name, text] of Object.entries(compute)) { const from = performance.now(); note(`${name}: the answer`, await p.run(text), true); note(`${name}, ms`, performance.now() - from); }
  },
  // An animation on a long page: every frame gives one element another `style`, and something asks where things are.
  async frames(b, note) {
    const c = await connect(b.url), p = await c.page(site); await until(() => p.run("document.title === 'x'"), "the page");
    await p.run(`document.head.insertAdjacentHTML("beforeend", "<style>:root{--gap:4px;--ink:#123} body{counter-reset:line} .row{display:flex;gap:var(--gap);color:var(--ink)} .row::before{counter-increment:line;content:counter(line)} .cell{padding:var(--gap);border:1px solid;font-size:.9em}</style>"); document.body.innerHTML = "<div id=ball style='position:absolute'>o</div>" + "<div class=row><span class=cell>one</span><span class=cell>two</span><b class=cell>three</b></div>".repeat(1500); document.body.offsetHeight`);
    const from = performance.now();
    note("frames: where it is", await p.run("(() => { let sum = 0; for (let i = 0; i < 20; i++) { ball.style.left = i * 1.5 + 'px'; sum += ball.getBoundingClientRect().x + document.body.lastChild.getBoundingClientRect().bottom; } return sum; })()"), true); note("frames: twenty, ms", performance.now() - from);
  },
};

const found = [new Map(), new Map()], wrong = [];
const run = async (scene, which) => {
  process.env.CYCLOPS = [old, now][which]; const b = await start();
  const note = (name, value, isAnswer = false) => { const list = found[which].get(name) ?? { isAnswer, values: [] }; list.values.push(value); found[which].set(name, list); };
  try { await scenes[scene](b, note); } catch (e) { wrong.push(`${scene} with ${which ? "the new" : "the old"} build: ${e.message}`); } finally { b.child.kill("SIGKILL"); }
};
for (const scene of Object.keys(scenes)) {
  if (only.length && !only.includes(scene)) continue;
  // Of `photos` most is waiting for the workers to fall asleep. So the next begins while one waits.
  const going = [];
  for (let k = 0; k < rounds; k++) for (const which of k % 2 ? [1, 0] : [0, 1]) { const one = run(scene, which); going.push(one); await (scene === "photos" ? pause(6000) : one); }
  await Promise.all(going);
}
const middle = (list) => list.toSorted((a, b) => a - b)[list.length >> 1], rows = [];
for (const [name, { isAnswer, values }] of found[0]) {
  const others = found[1].get(name)?.values ?? [];
  if (isAnswer) { if (new Set([...values, ...others]).size > 1) wrong.push(`${name} differs: ${values} and ${others}`); continue; }
  const a = middle(values), b = middle(others), apart = Math.min(...others) > Math.max(...values) || Math.max(...others) < Math.min(...values);
  // Better or worse is only what lies outside of all other runs and is more than one part in twenty.
  const change = (b - a) / Math.max(a, 1), says = !apart || Math.abs(change) < 0.05 ? "" : change < 0 ? "better" : "WORSE";
  rows.push({ "": name, old: Math.round(a), new: Math.round(b), change: `${change > 0 ? "+" : ""}${(change * 100).toFixed(0)}%`, "": name, says, "all runs": `${values.map(Math.round)} | ${others.map(Math.round)}` });
}
for (const r of rows) console.log(`${r[""].padEnd(26)}${String(r.old).padStart(6)} ${String(r.new).padStart(6)}  ${r.change.padStart(5)}  ${r.says.padEnd(7)} ${r["all runs"]}`);
for (const w of wrong) console.log(`WRONG  ${w}`);
if (rows.every((r) => r.says !== "better")) console.log("nothing got better");
process.exit(wrong.length || rows.some((r) => r.says === "WORSE") ? 1 : 0);
