// Tabs live on threads of their own, behind a kernel (src/cdp/kernel.blood). Together they must
// still look like one browser, and a busy one must not hold up the others.
//
//   CYCLOPS=./cyclops node tools/houses.mjs [part of a name]
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { check, connect, pause, same, start, until } from "./client.mjs";

const only = process.argv[2] ?? "";
const server = createServer((q, r) => {
  r.setHeader("content-type", "text/html");
  if (q.url === "/set") r.setHeader("set-cookie", "from=server; Path=/");
  if (q.url === "/away") { r.statusCode = 302; r.setHeader("location", Buffer.from("/tới?q=ở").toString("latin1")); return r.end(); }
  r.end(`<!doctype html><title>${q.url}</title><p id=c>${q.headers.cookie ?? "none"}</p>`);
}).listen(0, "127.0.0.1");
await new Promise((d) => server.on("listening", d));
const site = `http://127.0.0.1:${server.address().port}`;
const SPIN = (ms) => `(() => { const e = Date.now() + ${ms}; while (Date.now() < e); return "done"; })()`;

/** For a page: starts a worker with this text and keeps what it says in `said`. */
const HIRE = (text) => `(() => { globalThis.said ??= []; const w = new Worker(URL.createObjectURL(new Blob([${JSON.stringify(text)}]))); w.onmessage = (e) => said.push(e.data); w.onerror = (e) => { said.push("error: " + e.message); e.preventDefault(); }; (globalThis.workers ??= []).push(w); return workers.length; })()`;
/** The processor time a browser has used, in seconds. */
const used = (b) => execFileSync("ps", ["-o", "time=", "-p", String(b.child.pid)], { encoding: "utf8" }).trim().split(":").reduce((a, x) => a * 60 + Number(x), 0);
/** Makes sure that nothing runs any more. */
const isStill = async (b, what) => { await pause(700); const before = used(b); await pause(1000); check(used(b) - before < 0.2, `${what}: it still works, ${(used(b) - before).toFixed(1)} s in one second`); };

const cases = {
  async "tabs that close while they are profiled"(b, c) {
    const last = await c.page(site + "/");
    for (let i = 0; i < 6; i++) { const p = await c.page(site + "/"); await p.run("1"); await p.send("Profiler.start"); await p.run("for (let i = 0; i < 1e7; i++); 1"); if (i % 2) await p.send("Page.navigate", { url: site + "/next" }); await c.send("Target.closeTarget", { targetId: p.targetId }); }
    await pause(200); same(await last.run("1 + 1"), 2, "the tab that is left");
  },
  async "addresses with letters beyond ASCII"(b, c) {
    // They come from a client, or from a server that sends the browser on. Pages write them down properly themselves.
    const p = await c.page(), other = await c.page(site + "/other"), at = (path) => until(() => p.run(`document.readyState === "complete" && location.href === ${JSON.stringify(site + path)}`), path);
    for (const [from, to] of [["/Trình_duyệt", "/Tr%C3%ACnh_duy%E1%BB%87t"], ["/?q=tiếng việt#mục", "/?q=ti%E1%BA%BFng%20vi%E1%BB%87t#m%E1%BB%A5c"], ["/away", "/t%E1%BB%9Bi?q=%E1%BB%9F"]]) { await p.send("Page.navigate", { url: site + from }); await at(to); }
    // Where a page keeps its place after `#`, that place has to arrive with it.
    for (const [from, to] of [["/app#/inbox", "/app#/inbox"], ["/away#here", "/t%E1%BB%9Bi?q=%E1%BB%9F#here"]]) { await p.send("Page.navigate", { url: site + from }); await at(to); same(await p.run("location.hash"), to.slice(to.indexOf("#")), "the place"); }
    same((await p.send("Page.getFrameTree")).frameTree.frame.urlFragment, "#here", "what the client hears"); same(await p.run(`fetch("/x#y").then((r) => r.url)`), site + "/x", "an answer has no place");
    const { targetId } = await c.send("Target.createTarget", { url: site + "/é" }); check(targetId, "a new tab"); same(await p.run(`fetch("/away").then((r) => r.url)`), site + "/t%E1%BB%9Bi?q=%E1%BB%9F", "fetch");
    await until(() => other.run("document.title === '/other'"), "the other tab lives on");
  },
  async "a blank page is only made when somebody needs it"(b, c) {
    // The first question may be any of these, and each finds a whole page.
    const clock = await (await c.page()).run(`(() => { const a = performance.now(), e = Date.now() + 30; while (Date.now() < e); return performance.now() - a; })()`);
    check(clock >= 29 && clock < 200, `the first script saw the clock move by ${clock} ms`);
    let p = await c.page(); const { root } = await p.send("DOM.getDocument", { depth: -1 }); same(root.children[0].nodeName, "HTML", "the document");
    p = await c.page(); const { frameTree } = await p.send("Page.getFrameTree"), { executionContextId: world } = await p.send("Page.createIsolatedWorld", { frameId: frameTree.frame.id, worldName: "tools" });
    same((await p.send("Runtime.evaluate", { expression: "globalThis.mine = location.href", contextId: world })).result.value, "about:blank", "a world of its own");
    p = await c.page(); await p.send("Page.addScriptToEvaluateOnNewDocument", { source: "globalThis.early = 1", runImmediately: true }); same(await p.run("early"), 1, "a script that runs at once");
    p = await c.page(); await p.send("Page.addScriptToEvaluateOnNewDocument", { source: "globalThis.early = 2" }); await p.send("Page.navigate", { url: site + "/x" });
    await until(() => p.run("document.title === '/x'"), "the page"); same(await p.run("early"), 2, "a script for the next page");
    p = await c.page(); await p.send("Input.dispatchMouseEvent", { type: "mousePressed", x: 5, y: 5, button: "left", clickCount: 1 }); same(await p.run("document.body.children.length"), 0, "a click on nothing");
    p = await c.page(); check((await p.send("Page.captureScreenshot")).data.length > 100, "a picture");
  },
  async "a busy worker holds up nobody"(b, c) {
    const p = await c.page(site + "/"); await p.run(HIRE(`onmessage = (e) => { const t = Date.now() + e.data; let n = 0; while (Date.now() < t) n++; postMessage("done"); }`)); await p.run("workers[0].postMessage(1200)"); await pause(150);
    let worst = 0; const end = Date.now() + 700; while (Date.now() < end) { const t = performance.now(); await p.run("1"); worst = Math.max(worst, performance.now() - t); await pause(5); }
    check(worst < 150, `the page waited ${worst.toFixed(0)} ms`); same(await p.run("said"), [], "too early"); await until(() => p.run("said.length"), "the end of the work"); same(await p.run("said"), ["done"], "the message");
  },
  async "a worker's time is that of its page"(b, c) {
    const p = await c.page(site + "/"); await p.run(HIRE(`onmessage = () => { let n = 0; for (let i = 0; i < 3e7; i++) n += i; postMessage(n); }; postMessage("ready")`)); await until(() => p.run("said.length"), "the worker");
    const [ms, real] = await (async () => { const t = performance.now(); const ms = await p.run(`new Promise((d) => { const t = performance.now(); workers[0].onmessage = () => d(performance.now() - t); workers[0].postMessage(0); })`); return [ms, performance.now() - t]; })();
    check(ms > real * 0.6 && ms <= real + 5, `${ms.toFixed(0)} ms for the page, ${real.toFixed(0)} ms in truth`);
  },
  async "a worker without end goes when it is told to"(b, c) { const p = await c.page(site + "/"); await p.run(HIRE("for (;;);")); await pause(300); await p.run("workers[0].terminate()"); await isStill(b, "after terminate"); same(await p.run("2"), 2, "the page"); },
  async "it goes with its page"(b, c) {
    const p = await c.page(site + "/"); await p.run(HIRE("for (;;) try { for (;;); } catch {}")); await pause(300); await p.send("Page.navigate", { url: site + "/other" }); await isStill(b, "after navigating");
    await p.run(HIRE("for (;;);")); await pause(300); await c.send("Target.closeTarget", { targetId: p.targetId }); await isStill(b, "after closing");
  },
  async "a browser with such a worker closes"(b, c) { const p = await c.page(site + "/"); await p.run(HIRE("for (;;);")); await pause(300); await c.send("Browser.close"); same(await Promise.race([b.ended, pause(3000).then(() => "still there")]), 0, "the process"); },
  async "machine code of WebAssembly stops too"(b, c) {
    const p = await c.page(site + "/"), loop = [0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 7, 5, 1, 1, 102, 0, 0, 10, 9, 1, 7, 0, 3, 64, 12, 0, 11, 11];
    await p.run(HIRE(`new WebAssembly.Instance(new WebAssembly.Module(new Uint8Array([${loop}]))).exports.f()`)); await pause(400); same(await p.run("said"), [], "the loop"); await p.run("workers[0].terminate()"); await isStill(b, "after terminate");
  },
  async "workers talk, load, hire and complain"(b, c) {
    const p = await c.page(site + "/"); await p.send("Runtime.enable");
    await p.run(HIRE(`console.log("from the worker"); importScripts("data:text/javascript,var x = 5"); const w = new Worker(URL.createObjectURL(new Blob(["postMessage([1, 2])"]))); w.onmessage = (e) => { postMessage([x, ...e.data]); const c = new MessageChannel(); c.port1.onmessage = (e) => postMessage("port " + e.data); postMessage(c.port2, [c.port2]); setTimeout(() => { throw new Error("oh"); }, 50); };`));
    await p.run(`workers[0].addEventListener("message", (e) => { if (e.data instanceof MessagePort || e.ports.length) (e.ports[0] ?? e.data).postMessage("back"); }), said = [], workers[0].onmessage = (e) => said.push(Array.isArray(e.data) || typeof e.data === "string" ? e.data : "a port"), 0`);
    await until(async () => (await p.run("said.length")) >= 4, "all it has to say"); const said = await p.run("said");
    same(said.slice(0, 2), [[5, 1, 2], "a port"], "first"); check(said.includes("port back") && said.some((x) => /^error: .*oh/.test(x)), JSON.stringify(said));
    check(c.events.some((e) => e.method === "Runtime.consoleAPICalled" && e.params.args[0].value === "from the worker"), "nothing on the console");
  },
  async "bytes and pictures go to a worker, as a copy or for good"(b, c) {
    const p = await c.page(site + "/");
    await p.run(HIRE(`onmessage = ({ data: d }) => postMessage(d instanceof ImageData ? ["image", d.width, d.height, ...d.data] : d instanceof ImageBitmap ? ["bitmap", d.width, d.height] : d instanceof ArrayBuffer ? ["buffer", ...new Uint8Array(d)] : ArrayBuffer.isView(d) ? [d.constructor.name, d.byteOffset, ...d] : Object.values(d).map((x) => [...x]));`));
    await p.run(`globalThis.ask = (v, gifts) => new Promise((d) => { workers[0].onmessage = (e) => d(e.data); workers[0].postMessage(v, gifts); }); globalThis.bytes = (...x) => new Uint8Array(x); globalThis.why = (f) => { try { f(); return "nothing"; } catch (e) { return e.name; } }; 0`);
    same(await p.run(`(async () => { const u = bytes(7, 8, 9); return [await ask(u), u.length]; })()`), [["Uint8Array", 0, 7, 8, 9], 3], "a copy");
    same(await p.run(`(async () => { const u = bytes(7, 8, 9); return [await ask(u.buffer, [u.buffer]), u.length, u.buffer.byteLength, u.buffer.detached]; })()`), [["buffer", 7, 8, 9], 0, 0, true], "a buffer for good");
    same(await p.run(`(async () => { const u = bytes(6, 7, 8, 9).subarray(1); return [await ask(u, { transfer: [u.buffer] }), u.length]; })()`), [["Uint8Array", 1, 7, 8, 9], 0], "a part of a buffer");
    same(await p.run(`(async () => { const a = bytes(1, 2), b = bytes(3); return [await ask({ a, b, c: a }, [b.buffer]), a.length, b.length]; })()`), [[[1, 2], [3], [1, 2]], 2, 0], "one of two");
    same(await p.run(`ask(new ImageData(new Uint8ClampedArray([1, 2, 3, 4, 5, 6, 7, 8]), 2, 1))`), ["image", 2, 1, 1, 2, 3, 4, 5, 6, 7, 8], "ImageData");
    same(await p.run(`(async () => { const c = new OffscreenCanvas(4, 3); c.getContext("2d").fillRect(0, 0, 4, 3); const i = await createImageBitmap(c); return [await ask(i, [i]), i.width]; })()`), [["bitmap", 4, 3], 0], "ImageBitmap");
    same(await p.run(`(() => { const u = bytes(1, 2), v = structuredClone(u, { transfer: [u.buffer] }); return [u.length, ...v]; })()`), [0, 1, 2], "structuredClone");
    same(await p.run(`(async () => { const { port1, port2 } = new MessageChannel(), u = bytes(1, 2); const r = new Promise((d) => { port2.onmessage = (e) => d([...e.data]); }); port1.postMessage(u, [u.buffer]); return [await r, u.length]; })()`), [[1, 2], 0], "a port");
    same(await p.run(`(async () => { const w = new Worker(URL.createObjectURL(new Blob(["onmessage = (e) => postMessage([...e.data])"]))), u = bytes(1, 2), r = new Promise((d) => { w.onmessage = (e) => d(e.data); }); w.postMessage(u, [u.buffer]); return [u.length, await r]; })()`), [0, [1, 2]], "before the worker listens");
    // Whatever cannot go stays whole.
    same(await p.run(`(() => { const u = bytes(1, 2), m = new WebAssembly.Memory({ initial: 1 }).buffer, gone = bytes(1); structuredClone(gone, { transfer: [gone.buffer] });
      return [why(() => structuredClone([u, () => 0], { transfer: [u.buffer] })), u.length, why(() => workers[0].postMessage(m, [m])), m.byteLength, why(() => workers[0].postMessage(gone.buffer)), why(() => workers[0].postMessage(u, [u.buffer, u.buffer])), why(() => workers[0].postMessage({ f() {} })), why(() => workers[0].postMessage(Symbol("s")))]; })()`),
      ["DataCloneError", 2, "DataCloneError", 65536, "DataCloneError", "DataCloneError", "DataCloneError", "DataCloneError"], "refused");
  },
  async "questions about workers do not wait for a busy one"(b, c) {
    const p = await c.page(site + "/"); await p.run(HIRE("postMessage(0)")); await until(() => p.run("said.length"), "the worker"); same((await p.send("Cyclops.getMemory")).pages.map((x) => x.worker), [false, true], "memory of");
    await p.send("Profiler.start"); await p.run(HIRE("let n = 0; for (let i = 0; i < 3e6; i++) n += i; postMessage(n)")); await until(async () => (await p.run("said.length")) === 2, "the second"); await p.run("workers[1].terminate()"); await pause(50);
    check((await p.send("Profiler.stop")).workers.length >= 1, "no profile of a worker"); await p.run(HIRE("for (;;);")); await pause(100); const t = Date.now(); same((await p.send("Cyclops.getMemory")).pages.length, 2, "answers"); check(Date.now() - t < 1500, "it took too long");
  },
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
  async "a blank window knows who has opened it"(b, c) {
    const p = await c.page(site + "/"), all = async () => (await c.send("Target.getTargets")).targetInfos.filter((t) => t.type === "page").map((t) => t.targetId), before = await all(); await p.run("window.w = open('about:blank'); 0");
    const targetId = await until(async () => (await all()).find((t) => !before.includes(t)), "the window"), { sessionId } = await c.send("Target.attachToTarget", { targetId, flatten: true }), run = async (expression) => (await c.send("Runtime.evaluate", { expression }, sessionId)).result.value;
    same(await run("!!opener && opener !== window"), true, "its opener"); await run("document.open(); document.write('<p>more'); document.close()"); same(await run("!!opener"), true, "its opener after document.open()");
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
  async "fingers are pointers too"(b, c) {
    const p = await c.page(site + "/"), feel = (type, ...touchPoints) => p.send("Input.dispatchTouchEvent", { type, touchPoints }), log = () => p.run("log.splice(0).join(' ')"); await p.send("Emulation.setTouchEmulationEnabled", { enabled: true }); await p.send("Page.navigate", { url: site + "/" }); await until(() => p.run("document.readyState === 'complete' && navigator.maxTouchPoints === 1"), "the page");
    await p.run(`window.log = []; document.body.innerHTML = '<div id=a style="position:fixed;left:0;top:0;width:200px;height:200px;touch-action:none;user-select:none"></div><div id=b style="position:fixed;left:200px;top:0;width:200px;height:200px;touch-action:none"></div>'; const first = {};
      for (const e of [a, b]) for (const t of ["pointerdown", "pointermove", "pointerup", "pointercancel", "touchstart", "touchmove", "touchend", "touchcancel", "mousedown", "mouseup", "click"]) e.addEventListener(t, (v) => { if (v.pointerType !== "mouse") log.push(e.id + ":" + t + (v.touches ? [v.touches.length, v.targetTouches.length, v.changedTouches.length].join("") : v.pointerType && t !== "click" ? (v.isPrimary ? "+" : "-") + v.buttons + "@" + v.clientX : "")); if (window.no === t) v.preventDefault(); }); 0`);
    await feel("touchStart", { x: 20, y: 20 }); same(await log(), "a:pointerdown+1@20 a:touchstart111", "down"); await feel("touchEnd"); await until(async () => (await p.run("log.length")) >= 5, "the click"); same(await log(), "a:pointerup+0@20 a:touchend001 a:mousedown a:mouseup a:click", "a tap");
    await feel("touchStart", { x: 20, y: 20 }); await feel("touchMove", { x: 90, y: 20 }); await feel("touchMove", { x: 250, y: 20 }); await feel("touchEnd"); await pause(50); same(await log(), "a:pointerdown+1@20 a:touchstart111 a:pointermove+1@90 a:touchmove111 a:pointermove+1@250 a:touchmove111 a:pointerup+0@250 a:touchend001", "a drag");
    await feel("touchStart", { x: 20, y: 20, id: 0 }); await feel("touchStart", { x: 20, y: 20, id: 0 }, { x: 250, y: 20, id: 1 }); await feel("touchMove", { x: 30, y: 20, id: 0 }, { x: 260, y: 20, id: 1 }); await feel("touchEnd"); await pause(50);
    same((await log()).replace("b:pointermove-1@260 a:pointermove+1@30", "a:pointermove+1@30 b:pointermove-1@260"), "a:pointerdown+1@20 a:touchstart111 b:pointerdown-1@250 b:touchstart211 a:pointermove+1@30 b:pointermove-1@260 a:touchmove212 b:touchmove212 a:pointerup+0@30 a:touchend101 b:pointerup-0@260 b:touchend001", "two fingers");
    await feel("touchStart", { x: 20, y: 20 }); await feel("touchCancel"); await pause(50); same(await log(), "a:pointerdown+1@20 a:touchstart111 a:pointercancel+0@20 a:touchcancel001", "taken away");
    await p.run("window.no = 'pointerdown'"); await feel("touchStart", { x: 20, y: 20 }); await feel("touchEnd"); await until(async () => (await p.run("log.length")) >= 5, "the click"); same(await log(), "a:pointerdown+1@20 a:touchstart111 a:pointerup+0@20 a:touchend001 a:click", "no mouse");
    await p.run("window.no = 'touchend'"); await feel("touchStart", { x: 20, y: 20 }); await feel("touchEnd"); await pause(50); same(await log(), "a:pointerdown+1@20 a:touchstart111 a:pointerup+0@20 a:touchend001", "no click");
  },
  async "a client may leave in the middle"(b, c) {
    const d = await connect(b.url), p = await d.page(); p.run(SPIN(500)).catch(() => {}); await pause(20); d.close(); const q = await c.page(); same(await q.run("3"), 3, "another client");
    const { sessionId } = await c.send("Target.attachToTarget", { targetId: p.targetId, flatten: true }); same((await c.send("Runtime.evaluate", { expression: "4" }, sessionId)).result.value, 4, "the tab it left");
  },
  async "an empty page says who the browser is, or who a client wants it to be"(b, c) {
    const p = await c.page("about:blank"), who = () => p.run("navigator.userAgent + ' on ' + navigator.platform"), usual = await who();
    check(/^Mozilla\/5\.0 \(X11; .* Cyclops\/[\d.]+ on /.test(usual), usual);
    await p.send("Emulation.setUserAgentOverride", { userAgent: "Mine/1", platform: "Moon" }); same(await who(), "Mine/1 on Moon", "after the wish");
    await p.send("Emulation.setUserAgentOverride", { userAgent: "" }); same(await who(), usual, "after taking it back");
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
  async "pages stay out of private networks if told to"() {
    const b = await start("--block-private-networks"), c = await connect(b.url); let hits = 0;
    const inside = createServer((q, r) => { hits++; r.end("secret"); }).listen(0); await new Promise((d) => inside.on("listening", d));
    try {
      const p = await c.page(), port = inside.address().port, site = `http://127.0.0.1:${port}`, blocked = "net::ERR_BLOCKED_BY_PRIVATE_NETWORK_ACCESS_CHECKS";
      for (const host of ["127.0.0.1", "localhost", "2130706433", "0x7f.1", "0.0.0.0", "[::1]", "[::ffff:127.0.0.1]"]) {
        const { errorText } = await p.send("Page.navigate", { url: `http://${host}:${port}/` }); check(errorText === blocked, `${host}: ${errorText}`);
      }
      // A page that is let in, and an address outside that sends the browser back inside.
      await p.send("Fetch.enable", { patterns: [{ urlPattern: "http://outside.example/*" }] });
      const answer = (async () => { for (let n = 0; n < 2; n++) { const e = await until(() => c.events.filter((e) => e.method === "Fetch.requestPaused")[n], "the request"); await p.send("Fetch.fulfillRequest", n ? { requestId: e.params.requestId, responseCode: 302, responseHeaders: [{ name: "Location", value: `${site}/in` }, { name: "Access-Control-Allow-Origin", value: "*" }] } : { requestId: e.params.requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "text/html" }], body: btoa("<title>out</title>") }); } })();
      await p.send("Page.navigate", { url: "http://outside.example/" }); await until(() => p.run("document.title === 'out'"), "the page");
      same(await p.run(`fetch("${site}/").then(() => "in", () => "out")`), "out", "fetch"); same(await p.run(`fetch("/jump").then(() => "in", () => "out")`), "out", "a redirect"); await answer;
      same(await p.run(`new Promise((d) => { const w = new WebSocket("ws://127.0.0.1:${port}/"); w.onopen = () => d("in"); w.onerror = () => d("out"); })`), "out", "a socket");
      // Images are fetched when there is a canvas to draw them on, frames always.
      await p.run(`new Promise((d) => { document.createElement("canvas").getContext("2d"); const i = new Image(), f = document.createElement("iframe"); let n = 0; i.onload = i.onerror = f.onload = f.onerror = () => { if (++n === 2) d(); }; setTimeout(d, 500); i.src = "${site}/x.png"; f.src = "${site}/frame"; document.body.append(f); })`);
      same(hits, 0, "requests that came through");
    } finally { inside.close(); c.raw("Browser.close"); await b.ended; }
  },
  async "a port with a key lets nobody in without it"() {
    const [b, other] = await Promise.all([start("--with-key"), start("--with-key")]), key = /^ws:\/\/127\.0\.0\.1:\d+\/([0-9a-f]{32})\/devtools\/browser$/.exec(b.url)?.[1]; check(key, b.url); check(!other.url.includes(key), "twice the same key");
    const door = `http://${new URL(b.url).host}`, wrong = key.replace(/.$/, (c) => (c === "0" ? "1" : "0"));
    try {
      for (const path of ["", "/", "/json", "/json/version", `/${wrong}/json/version`, `/${key.slice(1)}/json/version`, `/${key}x/json/version`, `/json/version?${key}`, `//${key}/json/version`]) { const r = await fetch(door + path); same([r.status, await r.text()], [403, "{}"], path); }
      for (const path of ["/devtools/browser", `/${wrong}/devtools/browser`]) check(await connect(door.replace("http", "ws") + path).then(() => false, () => true), `${path} was let in`);
      const about = await (await fetch(`${door}/${key}/json/version`)).json(); same(about.webSocketDebuggerUrl, b.url, "the address it tells");
      const c = await connect(b.url), p = await c.page(site + "/"), tab = (await (await fetch(`${door}/${key}/json/list`)).json()).find((t) => t.id === p.targetId);
      const d = await connect(tab.webSocketDebuggerUrl); same((await d.send("Runtime.evaluate", { expression: "1 + 1" })).result.value, 2, "a client of one tab"); d.close(); c.close();
    } finally { for (const x of [b, other]) x.child.kill(); }
  },
  async "rules reach into shadow trees and out of them"(b, c) {
    const p = await c.page(site + "/"); await p.run(`(() => {
      document.head.innerHTML = '<style>x-a::part(label) { color: rgb(1, 0, 0) } .dark x-a::part(label) { color: rgb(2, 0, 0) } x-a::part(label big) { width: 7px } x-b::part(label) { color: rgb(9, 0, 0) } b { height: 3px } .label { color: rgb(9, 9, 9) }</style>';
      document.body.innerHTML = '<x-a><b>one</b><b slot=side class=c>two</b><i>three</i></x-a><x-b></x-b>'; globalThis.a = document.querySelector("x-a"); globalThis.s = a.attachShadow({ mode: "open" });
      s.innerHTML = '<style>.label { color: rgb(0, 1, 0); margin-top: 1px } :host { padding-top: 1px } :host([open]) { padding-top: 2px } :host([open]) .label { margin-top: 2px } :host([open]) > div p { padding-left: 5px } :host(.q) .label { margin-top: 9px } ::slotted(b) { margin-top: 3px; height: 9px } .way slot[name=side]::slotted(.c) { margin-top: 4px }</style><div class=way><p part="label big" class=label>x</p><p class=label>y</p><slot></slot><slot name=side></slot></div>';
      globalThis.of = (e, n) => getComputedStyle(e)[n]; })()`);
    const now = () => p.run(`(() => { const [m, n] = s.querySelectorAll("p"), [x, y, z] = a.children; return [of(m, "color"), of(m, "width"), of(n, "color"), of(m, "marginTop"), of(m, "paddingLeft"), of(a, "paddingTop"), of(x, "marginTop"), of(x, "height"), of(y, "marginTop"), of(z, "marginTop")].join(); })()`);
    same(await now(), "rgb(1, 0, 0),7px,rgb(0, 1, 0),1px,0px,1px,3px,3px,4px,0px", "at first");
    await p.run("a.setAttribute('open', '')"); same(await now(), "rgb(1, 0, 0),7px,rgb(0, 1, 0),2px,5px,2px,3px,3px,4px,0px", "open");
    await p.run("document.body.className = 'dark'; s.querySelector('p').setAttribute('part', 'label')"); check((await now()).startsWith("rgb(2, 0, 0),") && !(await now()).includes(",7px"), await now());
    await p.run("a.removeAttribute('open'); document.body.className = ''; s.querySelector('div').className = ''"); same((await now()).replace(/,[\d.]+px/, ""), "rgb(1, 0, 0),rgb(0, 1, 0),1px,0px,1px,3px,3px,3px,0px", "and back");
  },
  async "a tab that crashes takes nobody with it"() {
    const b = await start(), c = await connect(b.url), heard = (method, targetId) => c.events.some((e) => e.method === method && (targetId === undefined || e.params.targetId === targetId));
    try {
      await c.send("Target.setDiscoverTargets", { discover: true }); const [p, q] = [await c.page(site + "/set"), await c.page(site + "/other")]; await until(() => q.run("document.title === '/other'"), "a page");
      // The other one has a worker, and both share cookies and a storage.
      await q.run(HIRE("let n = 0; onmessage = () => postMessage(++n)")); await q.run("localStorage.a = 1; workers[0].postMessage(0)"); await until(() => q.run("said.length === 1"), "the worker");
      const { sessionId } = await c.send("Target.attachToTarget", { targetId: p.targetId, flatten: true });
      for (let i = 0; i < 2; i++) { // twice, since the first time might break something for the next
        const x = i === 0 ? p : await c.page(site + "/x"); x.raw("Page.crash"); await until(() => heard("Target.targetDestroyed", x.targetId), "word of its end");
        check(heard("Target.targetCrashed", x.targetId) && c.events.some((e) => e.method === "Inspector.targetCrashed" && e.sessionId === x.sessionId), "nobody said that it crashed"); check(c.events.some((e) => e.method === "Target.detachedFromTarget" && e.params.sessionId === x.sessionId), "its session is open");
        check(!(await c.send("Target.getTargets")).targetInfos.some((t) => t.targetId === x.targetId), "it is still listed"); check((await c.raw("Runtime.evaluate", { expression: "1" }, x.sessionId)).error, "it still answers");
      }
      check(c.events.some((e) => e.method === "Target.detachedFromTarget" && e.params.sessionId === sessionId), "the second session is open");
      await q.run("workers[0].postMessage(0)"); await until(() => q.run("said.length === 2"), "the worker of the other tab"); same(await q.run("[localStorage.a, document.cookie, document.title].join()"), "1,from=server,/other", "the other tab");
      await q.raw("Page.crash", { workers: true }); await until(() => q.run("said.at(-1) === 'error: The worker crashed'"), "word of the worker's end"); await q.run(HIRE("postMessage('new')")); await until(() => q.run("said.at(-1) === 'new'"), "another worker");
      // What waits for every house does not wait for that one, and there is room for new ones.
      const t = Date.now(); await c.send("Target.setDiscoverTargets", { discover: true }); check(Date.now() - t < 500, "a question to all took long"); same(await (await c.page(site + "/new")).run("6 * 7"), 42, "a new tab");
      c.raw("Browser.close"); same(await Promise.race([b.ended, pause(6000)]), 0, "how it ended");
    } finally { b.child.kill("SIGKILL"); }
  },
  async "who brings down worker after worker gets no more"() {
    const b = await start(), c = await connect(b.url); let words = ""; b.child.stderr.on("data", (x) => { words += x; });
    try {
      const [p, q] = [await c.page(site + "/one"), await c.page(site + "/two")]; await until(() => q.run("document.title === '/two'"), "a page"); const again = (x, n) => until(() => x.run(`said.filter((s) => s === 'error: The worker crashed').length === ${n}`), `end ${n}`);
      for (let n = 1; n <= 4; n++) { await p.run(HIRE("postMessage('here')")); await until(() => p.run("said.at(-1) === 'here'"), "a worker"); await p.raw("Page.crash", { workers: true }); await again(p, n); }
      await p.run(HIRE("postMessage('here')")); await again(p, 5); same(words.split("a worker has crashed").length - 1, 4, "how many there were"); same(await p.run("said.at(-1)"), "error: The worker crashed", "the fifth");
      await p.send("Page.navigate", { url: site.replace("127.0.0.1", "localhost") + "/one" }); await until(() => p.run("location.hostname === 'localhost' && document.title === '/one'"), "a page of another site"); await p.run(HIRE("postMessage('here')")); await until(() => p.run("said.at(-1) === 'here'"), "a worker of the page that comes next");
      await q.run(HIRE("postMessage('here')")); await until(() => q.run("said.at(-1) === 'here'"), "the worker of another page");
      // A browser in which everything falls ends by itself.
      // A command that comes just then is answered too, that is what `lost` counts.
      let lost = 0; const ask = async (...a) => { const m = await Promise.race([c.raw(...a), b.ended, pause(3000)]); if (m === undefined) lost++; return m?.result; };
      const fall = async () => { const t = await ask("Target.createTarget", { url: "about:blank" }), s = t && await ask("Target.attachToTarget", { targetId: t.targetId, flatten: true }); if (s) c.raw("Page.crash", {}, s.sessionId); };
      for (let n = 0; n < 8; n++) { await Promise.all([fall(), fall(), fall(), fall(), fall()]); if (await Promise.race([b.ended, pause(30)])) break; }
      same(lost, 0, "commands without an answer");
      same(await Promise.race([b.ended, pause(6000)]), 101, "how it ended"); check(words.includes("so this is the end"), words.slice(-300));
    } finally { b.child.kill("SIGKILL"); }
  },
  async "a page that cannot be had says why"(b, c) {
    const p = await c.page(), go = async (url) => (await p.send("Page.navigate", { url })).errorText;
    same([await go("http://nosuch.invalid/"), await go("http://127.0.0.1:1/"), await go(site + "/")], ["net::ERR_NAME_NOT_RESOLVED", "net::ERR_CONNECTION_REFUSED", undefined], "the errors");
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
