// A small client of the DevTools protocol for the tests that need a running browser.
import { spawn } from "node:child_process";

const BIN = process.env.CYCLOPS ?? "./cyclops";
export const pause = (ms) => new Promise((d) => setTimeout(d, ms));
export const check = (ok, what) => { if (!ok) throw new Error(what); };
export const same = (a, b, what) => check(JSON.stringify(a) === JSON.stringify(b), `${what}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);

/** Starts a browser with some more arguments. */
export async function start(...more) {
  const child = spawn(BIN, ["serve", "--port", "0", ...more], { stdio: ["ignore", "ignore", "pipe"] });
  const ended = new Promise((d) => child.on("exit", (code, signal) => d(code ?? signal)));
  const url = await new Promise((d) => child.stderr.on("data", (x) => { const m = /ws:\S+/.exec(x); if (m) d(m[0]); }));
  return { child, ended, url, http: url.replace("ws:", "http:").replace(/\/devtools.*/, "") };
}
/** A client of the protocol. `page()` opens a tab. */
export async function connect(url) {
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
export const until = async (test, what, ms = 3000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await test(); if (v) return v; await pause(10); } throw new Error(`waited in vain for ${what}`); };
