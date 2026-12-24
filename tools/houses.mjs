// Tabs live on threads of their own, behind a kernel (src/cdp/kernel.blood). Together they must
// still look like one browser, and a busy one must not hold up the others.
//
//   BIN=./cyclops node tools/houses.mjs [part of a name]
import { createServer } from "node:http";
import { spawn } from "node:child_process";

const BIN = process.env.BIN ?? "./cyclops", only = process.argv[2] ?? "";
const server = createServer((q, r) => {
  r.setHeader("content-type", "text/html");
  if (q.url === "/set") r.setHeader("set-cookie", "from=server; Path=/");
  r.end(`<!doctype html><title>${q.url}</title><p id=c>${q.headers.cookie ?? "none"}</p>`);
}).listen(0, "127.0.0.1");
await new Promise((d) => server.on("listening", d));
const site = `http://127.0.0.1:${server.address().port}`;
const pause = (ms) => new Promise((d) => setTimeout(d, ms));
const check = (ok, what) => { if (!ok) throw new Error(what); };
const same = (a, b, what) => check(JSON.stringify(a) === JSON.stringify(b), `${what}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);

async function start() {
  const child = spawn(BIN, ["serve", "--port", "0"], { stdio: ["ignore", "ignore", "pipe"] });
  const ended = new Promise((d) => child.on("exit", (code, signal) => d(code ?? signal)));
  const url = await new Promise((d) => child.stderr.on("data", (x) => { const m = /ws:\S+/.exec(x); if (m) d(m[0]); }));
  return { child, ended, url, http: url.replace("ws:", "http:").replace(/\/devtools.*/, "") };
}
async function connect(url) {
  const ws = new WebSocket(url), waits = new Map(), events = [], log = []; let n = 0;
  await new Promise((d, no) => { ws.onopen = d; ws.onerror = no; });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); log.push(m); if (m.id === undefined) return events.push(m); waits.get(m.id)?.(m); waits.delete(m.id); };
  const raw = (method, params = {}, sessionId) => new Promise((d) => { waits.set(++n, d); ws.send(JSON.stringify({ id: n, method, params, ...(sessionId && { sessionId }) })); });
  const send = async (...a) => { const m = await raw(...a); if (m.error) throw new Error(`${a[0]}: ${m.error.message}`); return m.result; };
  const page = async (url = "about:blank", more = {}) => {
    const { targetId } = await send("Target.createTarget", { url: "about:blank", ...more }), { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const p = { targetId, sessionId, send: (m, a) => send(m, a, sessionId), raw: (m, a) => raw(m, a, sessionId), run: async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result.value };
    await p.send("Page.enable"); if (url !== "about:blank") await p.send("Page.navigate", { url }); return p;
  };
  return { ws, events, log, raw, send, page, close: () => ws.close() };
}
const until = async (test, what, ms = 3000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await test(); if (v) return v; await pause(10); } throw new Error(`waited in vain for ${what}`); };
const SPIN = (ms) => `(() => { const e = Date.now() + ${ms}; while (Date.now() < e); return "done"; })()`;

const cases = {
  async "a busy tab holds up no other"(b, c) {
    const quiet = await c.page(), busy = await c.page(), work = busy.run(SPIN(700)); await pause(50);
    let worst = 0, count = 0; const end = Date.now() + 400;
    while (Date.now() < end) { const t = performance.now(); await quiet.run("1+1"); worst = Math.max(worst, performance.now() - t); count++; }
    check(worst < 200, `the quiet tab waited ${worst.toFixed(0)} ms`); check(count > 50, `only ${count} answers`); same(await work, "done", "the busy tab");
  },
  async "a script without end is stopped, and says so"(b, c) {
    const p = await c.page(), m = await p.raw("Runtime.evaluate", { expression: "for(;;);" });
    check(/too long/.test(JSON.stringify(m)), JSON.stringify(m)); same(await p.run("2"), 2, "afterwards");
  },
  async "cookies are shared"(b, c) {
    const one = await c.page(site + "/"), two = await c.page(site + "/");
    await one.run("document.cookie = 'a=1'"); await until(async () => (await two.run("document.cookie")) === "a=1", "the cookie in another tab");
    await two.send("Page.navigate", { url: site + "/set" }); await until(async () => (await one.run("document.cookie")).includes("from=server"), "the server's cookie in another tab");
    same((await c.send("Storage.getCookies")).cookies.map((k) => k.name).sort(), ["a", "from"], "the browser's list");
    await c.send("Storage.clearCookies"); await until(async () => (await one.run("document.cookie")) === "", "no cookies");
  },
  async "contexts are apart"(b, c) {
    const { browserContextId } = await c.send("Target.createBrowserContext"), one = await c.page(site + "/"), two = await c.page(site + "/", { browserContextId });
    await one.run("document.cookie = 'mine=1'; localStorage.x = 'one'"); await pause(50);
    same(await two.run("[document.cookie, localStorage.x ?? null]"), ["", null], "the other context");
    await c.send("Target.setDiscoverTargets", { discover: true }); await c.send("Target.disposeBrowserContext", { browserContextId });
    check(!(await c.send("Target.getTargets")).targetInfos.some((t) => t.targetId === two.targetId), "the tab outlived its context");
    check((await c.raw("Target.createTarget", { url: "about:blank", browserContextId })).error, "a tab in a context that is gone");
    same(await one.run("1"), 1, "the first tab");
  },
  async "storage events cross tabs"(b, c) {
    const one = await c.page(site + "/"), two = await c.page(site + "/");
    await two.run("window.seen = []; addEventListener('storage', e => seen.push([e.key, e.oldValue, e.newValue]))");
    await one.run("localStorage.k = 'v'"); await one.run("localStorage.k = 'w'"); await until(async () => (await two.run("seen.length")) === 2, "two events");
    same(await two.run("seen"), [["k", null, "v"], ["k", "v", "w"]], "events"); same(await two.run("localStorage.k"), "w", "the value");
  },
  async "clients hear of each other's tabs"(b, c) {
    const d = await connect(b.url); await d.send("Target.setDiscoverTargets", { discover: true }); await d.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
    const p = await c.page(site + "/"); await until(() => d.events.find((e) => e.method === "Target.targetCreated" && e.params.targetInfo.targetId === p.targetId), "targetCreated");
    const at = await until(() => d.events.find((e) => e.method === "Target.attachedToTarget" && e.params.targetInfo.url !== undefined && e.sessionId === undefined && e.params.targetInfo.type === "page" && e.params.targetInfo.targetId === p.targetId), "attachedToTarget");
    same((await d.send("Runtime.evaluate", { expression: "document.title" }, at.params.sessionId)).result.value, "/", "through the other client");
    await c.send("Target.closeTarget", { targetId: p.targetId }); await until(() => d.events.find((e) => e.method === "Target.targetDestroyed" && e.params.targetId === p.targetId), "targetDestroyed"); d.close();
  },
  async "existing tabs come before the answer"(b, c) {
    for (let i = 0; i < 5; i++) await c.page();
    const d = await connect(b.url); await d.send("Target.setDiscoverTargets", { discover: true }); const at = d.log.findIndex((m) => m.id === 1);
    same(d.log.slice(0, at).filter((m) => m.method === "Target.targetCreated" && m.params.targetInfo.type === "page").length, 6, "tabs told before the answer"); d.close();
  },
  async "a busy house delays such an answer by a second at most"(b, c) {
    const busy = await c.page(), work = busy.run(SPIN(3000)); await pause(50); const d = await connect(b.url), t = Date.now();
    await d.send("Target.setDiscoverTargets", { discover: true }); check(Date.now() - t < 1500, `it took ${Date.now() - t} ms`); same(await work, "done", "the busy tab"); d.close();
  },
  async "windows that a page opens stay in reach"(b, c) {
    const p = await c.page(site + "/"); await p.run(`window.w = open("${site}/popup"); window.got = []; onmessage = e => got.push(e.data); 0`);
    const t = await until(async () => (await c.send("Target.getTargets")).targetInfos.find((x) => x.url.endsWith("/popup")), "the window"), { sessionId } = await c.send("Target.attachToTarget", { targetId: t.targetId, flatten: true });
    await until(async () => (await c.send("Runtime.evaluate", { expression: "document.title" }, sessionId)).result.value === "/popup", "its page");
    await c.send("Runtime.evaluate", { expression: "opener.postMessage('hi', '*')" }, sessionId); await until(async () => (await p.run("got.length")) === 1, "its message");
  },
  async "tabs over HTTP"(b) {
    const get = (path, method = "GET") => fetch(b.http + path, { method }), t = await (await get(`/json/new?${encodeURIComponent(site + "/new")}`, "PUT")).json(); check(t.webSocketDebuggerUrl, JSON.stringify(t));
    const d = await connect(t.webSocketDebuggerUrl); await until(async () => (await d.send("Runtime.evaluate", { expression: "document.title" })).result.value === "/new", "its page");
    check((await (await get("/json/list")).json()).some((x) => x.id === t.id && x.url.endsWith("/new")), "not in the list");
    await get(`/json/close/${t.id}`); await until(async () => !(await (await get("/json/list")).json()).some((x) => x.id === t.id), "the end of the tab"); d.close();
  },
  async "more tabs than houses"(b, c) {
    const pages = []; for (let i = 0; i < 100; i++) pages.push(await c.page()); same(await Promise.all(pages.map((p, i) => p.run(`${i} * 2`))), pages.map((_, i) => i * 2), "answers");
    for (const p of pages) await c.send("Target.closeTarget", { targetId: p.targetId }); same((await c.send("Target.getTargets")).targetInfos.filter((t) => t.type === "page").length, 1, "tabs left");
  },
  async "tabs come and go"(b, c) { for (let i = 0; i < 300; i++) { const p = await c.page(); await c.send("Target.closeTarget", { targetId: p.targetId }); } same(await (await c.page()).run("7"), 7, "the last one"); },
  async "a client may leave in the middle"(b, c) {
    const d = await connect(b.url), p = await d.page(); p.run(SPIN(500)).catch(() => {}); await pause(20); d.close(); const q = await c.page(); same(await q.run("3"), 3, "another client");
    const { sessionId } = await c.send("Target.attachToTarget", { targetId: p.targetId, flatten: true }); same((await c.send("Runtime.evaluate", { expression: "4" }, sessionId)).result.value, 4, "the tab it left");
  },
  async "what does not exist is refused"(b, c) {
    for (const [method, params, session] of [["Runtime.evaluate", { expression: "1" }, "5E550000000000000000990000000001"], ["Runtime.evaluate", { expression: "1" }, "nonsense"], ["Target.attachToTarget", { targetId: "7AB00000000000000000990000000001", flatten: true }], ["Target.closeTarget", { targetId: "x" }], ["No.such", {}]])
      check((await c.raw(method, params, session)).error, `${method} ${JSON.stringify(params)} was accepted`);
    same((await fetch(b.http + "/json/close/none")).ok, false, "closing no tab");
  },
  async "the browser closes while a script runs"(b, c) {
    const p = await c.page(); p.run(SPIN(1500)).catch(() => {}); await pause(50); const t = Date.now(); await c.send("Browser.close"); check(Date.now() - t < 300, "the answer was late");
    same(await Promise.race([b.ended, pause(4000).then(() => "still there")]), 0, "the process");
  },
};

let bad = 0; const names = Object.keys(cases).filter((n) => n.includes(only));
await Promise.all([0, 1].map(async (lane) => {
  for (const name of names.filter((_, i) => i % 2 === lane)) {
    const b = await start(), t = performance.now(); let c;
    try { c = await connect(b.url); await Promise.race([cases[name](b, c), pause(20000).then(() => { throw new Error("no end"); }), b.ended.then((x) => { if (x !== 0) throw new Error(`the browser died: ${x}`); return pause(1000); })]); console.log(`ok     ${((performance.now() - t) / 1000).toFixed(1).padStart(4)} s  ${name}`); }
    catch (e) { bad++; console.log(`FAILED ${((performance.now() - t) / 1000).toFixed(1).padStart(4)} s  ${name}: ${e.message}`); }
    c?.close(); b.child.kill();
  }
}));
console.log(bad ? `${bad} of ${names.length} failed` : `all ${names.length} passed`); process.exit(bad ? 1 : 0);
