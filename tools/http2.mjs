// HTTP/2: what works over HTTP/1.1 must work here too, one connection must do, and no server may crash, hang or fill the browser.
//
//   CYCLOPS=./cyclops node tools/http2.mjs [part of a name]
//   CYCLOPS=./cyclops node tools/http2.mjs --measure [runs]     a page with 100 small files on a long way, in both versions
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer as plain } from "node:http";
import { createSecureServer } from "node:http2";
import { createServer as older } from "node:https";
import { connect as dial, createServer as listen } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer as secure } from "node:tls";
import { gzipSync } from "node:zlib";
import { check, connect, pause, same, start, until } from "./client.mjs";

const dir = mkdtempSync(join(tmpdir(), "cyclops-h2-")), at = (name) => join(dir, name), openssl = (...args) => execFileSync("openssl", args, { stdio: "pipe" });
writeFileSync(at("ca.cnf"), "[req]\nprompt=no\ndistinguished_name=who\nx509_extensions=ca\n[who]\nCN=test\n[ca]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign\n"); writeFileSync(at("ext"), "subjectAltName=DNS:localhost,DNS:site.invalid\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\n");
const EC = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-pkeyopt", "ec_param_enc:named_curve", "-nodes"];
openssl("req", "-x509", ...EC, "-keyout", at("ca.key"), "-out", at("ca.pem"), "-days", "2", "-config", at("ca.cnf")); openssl("req", "-new", ...EC, "-keyout", at("key"), "-out", at("csr"), "-subj", "/CN=x");
openssl("x509", "-req", "-sha256", "-in", at("csr"), "-CA", at("ca.pem"), "-CAkey", at("ca.key"), "-CAcreateserial", "-days", "2", "-extfile", at("ext"), "-out", at("pem"));
const who = { key: readFileSync(at("key")), cert: readFileSync(at("pem")) };

const open = [], up = (s) => new Promise((d) => { open.push(s); s.listen(0, "127.0.0.1", () => d(s.address().port)); });
const body = Buffer.from(Array.from({ length: 700_000 }, (_, i) => (i * 7) & 255));
const answer = (q, r, seen) => {
  const { pathname, search } = new URL(q.url, "https://x"); if (q.stream) r.on("close", () => seen.closed.push(`${pathname} ${q.stream.rstCode}`)); r.on("error", () => {});
  seen.asked.push(`${q.httpVersion} ${q.method} ${q.url}`); seen.headers.push(q.headers); r.setHeader("content-type", "text/html");
  const got = []; q.on("data", (x) => got.push(x)); q.on("end", () => {
    const sent = Buffer.concat(got);
    switch (pathname) {
      case "/slow": return setTimeout(() => r.end(search), 30);
      case "/bytes": return r.end(body);
      case "/packed": r.setHeader("content-encoding", "gzip"); return r.end(gzipSync("packed ".repeat(5000)));
      case "/echo": return r.end(`${sent.length} ${sent.equals(body)}`);
      case "/away": r.writeHead(302, { location: "/landed", "set-cookie": "way=long" }); return r.end("moved");
      case "/cookies": r.setHeader("set-cookie", ["a=1", "b=2; HttpOnly"]); return r.end("set");
      case "/none": r.writeHead(204); return r.end();
      case "/pieces": { let n = 0; r.setHeader("content-type", "text/plain"); const t = setInterval(() => { r.write(`piece ${n++};`); if (n === 5) { clearInterval(t); r.end(); } }, 25); return; }
      case "/endless": { const t = setInterval(() => r.write("x".repeat(1000)), 5); r.on("close", () => clearInterval(t)); return; }
      case "/never": return;
      case "/tail": r.addTrailers({ "x-sum": "1" }); return r.end("with a tail");
      case "/hints": r.writeEarlyHints?.({ link: "</a.css>; rel=preload; as=style" }); return setTimeout(() => r.end("after hints"), 10);
      case "/kept.js": r.setHeader("content-type", "text/javascript"); r.setHeader("cache-control", "no-cache"); r.setHeader("etag", '"one"'); if (q.headers["if-none-match"] === '"one"') { r.writeHead(304); return r.end(); } return r.end("got = (globalThis.got ?? 0) + 1");
      default: r.setHeader("access-control-allow-origin", "*"); r.setHeader("access-control-allow-headers", "x-odd"); r.end(`<title>${pathname}</title><p>${q.httpVersion}`);
    }
  });
};
/** A server that speaks both versions, and what it has seen. */
const serve = async (options = {}) => {
  const seen = { asked: [], headers: [], closed: [], sockets: 0, sessions: new Set() }, s = createSecureServer({ allowHTTP1: true, ...who, ...options }, (q, r) => answer(q, r, seen));
  s.on("secureConnection", () => seen.sockets++); s.on("session", (x) => { seen.sessions.add(x); x.on("error", () => {}); x.on("close", () => seen.sessions.delete(x)); }); s.on("sessionError", () => {});
  s.on("upgrade", (q, c) => { seen.asked.push(`${q.httpVersion} upgrade`); c.on("error", () => {}); c.write(`HTTP/1.1 101 Go\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash("sha1").update(q.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64")}\r\n\r\n`); c.write(Buffer.from([0x81, 2, 104, 105])); });
  seen.url = `https://localhost:${(seen.port = await up(s))}`; return seen;
};

// Frames by hand
const DATA = 0, HEADERS = 1, PRIORITY = 2, RST = 3, SETTINGS = 4, PUSH = 5, PING = 6, GOAWAY = 7, WINDOW = 8, MORE = 9;
const u32 = (...all) => { const b = Buffer.alloc(all.length * 4); all.forEach((n, i) => b.writeUInt32BE(n >>> 0, i * 4)); return b; }, bytes = (...all) => Buffer.concat(all.map((x) => (typeof x === "number" ? Buffer.from([x]) : Buffer.from(x))));
const frame = (kind, flags, id, body = "") => { const b = Buffer.from(body), h = Buffer.alloc(9); h.writeUIntBE(b.length, 0, 3); h[3] = kind; h[4] = flags; h.writeUInt32BE(id, 5); return Buffer.concat([h, b]); };
const setting = (key, value) => { const b = Buffer.alloc(6); b.writeUInt16BE(key); b.writeUInt32BE(value, 2); return b; };
/** A header line that nobody has to remember. */
const line = (name, value) => bytes(0, name.length, name, 127, ((v) => { const out = []; let n = v - 127; while (n >= 128) { out.push((n & 127) | 128); n >>= 7; } out.push(n); return Buffer.from(out); })(Math.max(127, value.length)), value.padEnd(127));
const OK = Buffer.from([0x88]), page = (id, text = "<title>fine</title>fine") => bytes(frame(HEADERS, 4, id, OK), frame(DATA, 1, id, text));
/**
 * A server that writes frames by hand. `hear(frame, say, connection)` gets each frame that comes, and the number of the
 * connection. `first` is sent before anything else.
 */
const raw = async (hear, first = frame(SETTINGS, 0, 0)) => {
  let count = 0; const seen = { frames: [], sockets: 0, ended: 0 }, s = secure({ ...who, ALPNProtocols: ["h2"] }, (c) => {
    const n = count++; seen.sockets++; let all = Buffer.alloc(0), is_greeted = false; c.on("error", () => {}); c.on("close", () => seen.ended++); if (first) c.write(first);
    c.on("data", (x) => {
      all = Buffer.concat([all, x]); if (!is_greeted) { if (all.length < 24) return; check(String(all.subarray(0, 24)) === "PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n", "the greeting"); all = all.subarray(24); is_greeted = true; }
      while (all.length >= 9 && all.length >= 9 + all.readUIntBE(0, 3)) { const size = all.readUIntBE(0, 3), f = { kind: all[3], flags: all[4], id: all.readUInt32BE(5) & 0x7fffffff, body: Buffer.from(all.subarray(9, 9 + size)), connection: n }; all = all.subarray(9 + size); seen.frames.push(f); hear(f, (...b) => { if (!c.destroyed) c.write(bytes(...b)); }, c); }
    });
  });
  s.on("tlsClientError", () => {}); seen.url = `https://localhost:${await up(s)}/`; return seen;
};
/** Answers each request with the same bytes. */
const odd = (reply, first) => raw((f, say, c) => { if (f.kind === HEADERS) { const b = reply(f.id, say, c); if (Buffer.isBuffer(b)) say(b); } }, first);

const browser = async (args, f) => { const b = await start("--ca-file", at("ca.pem"), ...args), c = await connect(b.url); try { return await f(c, b); } finally { c.close(); b.child.kill(); await b.ended; } };
const go = async (p, url) => { const { errorText } = await p.send("Page.navigate", { url }); if (errorText) return errorText; await until(() => p.run(`location.href === ${JSON.stringify(url)} && document.readyState === "complete"`), url, 8000); return ""; };
const text = (p, path, more = "{}") => p.run(`fetch(${JSON.stringify(path)}, ${more}).then((r) => r.text(), (e) => "failed: " + e.message)`);
const memory = (pid) => Number(execFileSync("ps", ["-o", "rss=", "-p", pid], { encoding: "utf8" })) / 1024;

const cases = {
  async "one connection carries everything"() {
    const s = await serve(); await browser([], async (c) => {
      const p = await c.page(); await p.send("Network.enable"); same(await go(p, s.url + "/"), "", "page"); same(await p.run("document.querySelector('p').textContent"), "2.0", "version");
      same(await p.run(`Promise.all(Array.from({ length: 80 }, (_, i) => fetch("/slow?" + i).then((r) => r.text()))).then((all) => all.every((t, i) => t === "?" + i))`), true, "every answer is with its question");
      same(s.sockets, 1, "connections"); const seen = s.headers.at(-1), names = Object.keys(seen); check(!names.some((n) => ["host", "connection", "keep-alive", "transfer-encoding", "upgrade"].includes(n)), `headers: ${names}`); same([seen[":scheme"], seen[":authority"], seen["accept-encoding"]], ["https", `localhost:${s.port}`, "gzip, deflate, br"], "headers");
      const heard = c.events.filter((e) => e.method === "Network.responseReceived").map((e) => e.params.response.protocol); check(heard.length > 80 && heard.every((x) => x === "h2"), `protocols: ${new Set(heard)}`);
      // The next tab takes over what this one has left.
      const q = await c.page(); same(await go(q, s.url + "/two"), "", "second tab"); same(s.sockets, 1, "connections for both");
    });
  },
  async "many that set out at once end up on one connection"() {
    const s = await serve(), other = await serve(); await browser([], async (c) => {
      const p = await c.page(other.url + "/"); await until(() => p.run("document.title === '/'"), "the page"); same(await p.run(`Promise.all(Array.from({ length: 30 }, (_, i) => fetch("${s.url}/x" + i).then((r) => r.text()))).then((a) => a.filter((t) => t.includes("2.0")).length)`), 30, "answers");
      await until(() => s.sessions.size === 1, "one session"); same(s.asked.length, 30, "asked once each");
    });
  },
  async "servers that know only one of the two"() {
    const only2 = await serve({ allowHTTP1: false }), seen = { asked: [], headers: [], closed: [] }, only1 = `https://localhost:${await up(older(who, (q, r) => answer(q, r, seen)))}`, silent = `https://localhost:${await up(older({ ...who, ALPNProtocols: undefined }, (q, r) => answer(q, r, seen)))}`;
    await browser([], async (c) => { const p = await c.page(); await p.send("Network.enable"); for (const [url, version, name] of [[only2.url, "2.0", "h2"], [only1, "1.1", "http/1.1"], [silent, "1.1", "http/1.1"]]) { same(await go(p, url + "/"), "", url); same(await p.run("document.querySelector('p').textContent"), version, "version"); same(c.events.filter((e) => e.method === "Network.responseReceived").at(-1).params.response.protocol, name, "protocol"); } });
  },
  async "with TLS 1.2, and through a tunnel"() {
    const s = await serve({ minVersion: "TLSv1.2", maxVersion: "TLSv1.2" }), t = await serve(), asked = []; const proxy = plain(); proxy.on("connect", (q, a) => { asked.push(q.url); const b = dial(t.port, "127.0.0.1", () => { a.write("HTTP/1.1 200 Fine\r\n\r\n"); a.pipe(b); b.pipe(a); }); a.on("error", () => b.destroy()); b.on("error", () => a.destroy()); }); const port = await up(proxy);
    const both = async (p, url, what) => { same(await go(p, url + "/"), "", what); same(await p.run("document.querySelector('p').textContent"), "2.0", what); same(await text(p, "/echo", `{ method: "POST", body: Uint8Array.from({ length: 700000 }, (_, i) => i * 7) }`), "700000 true", `${what}, there`); same(await p.run(`fetch("/bytes").then((r) => r.arrayBuffer()).then((b) => new Uint8Array(b).every((x, i) => x === (i * 7 & 255)) && b.byteLength)`), 700000, `${what}, back`); };
    await browser([], async (c) => { await both(await c.page(), s.url, "TLS 1.2"); same(s.sockets, 1, "connections"); });
    await browser(["--proxy", `http://127.0.0.1:${port}`], async (c) => { await both(await c.page(), "https://site.invalid", "tunnel"); same(asked, ["site.invalid:443"], "one tunnel"); });
  },
  async "what HTTP/1.1 can do"() {
    const s = await serve(), far = await serve();
    await browser(["--profile-dir", at("profile")], async (c) => {
      const p = await c.page(s.url + "/away"); await until(() => p.run("document.title === '/landed'"), "the redirect"); same(await p.run("document.cookie"), "way=long", "a cookie on the way");
      same(await text(p, "/cookies"), "set", "cookies"); await text(p, "/seen"); same(s.headers.at(-1).cookie, "way=long; a=1; b=2", "cookies come back"); same(await p.run("document.cookie"), "way=long; a=1", "not all for scripts");
      same(await text(p, "/packed"), "packed ".repeat(5000), "gzip"); same(await text(p, "/none"), "", "nothing"); same(await text(p, "/tail"), "with a tail", "trailers"); same(await text(p, "/hints"), "after hints", "hints"); same(await p.run(`fetch("/bytes", { method: "HEAD" }).then((r) => r.status)`), 200, "HEAD");
      same(await text(p, "/echo", `{ method: "POST", body: "" }`), "0 false", "an empty POST"); same(await text(p, "/echo", `{ method: "PUT", body: Uint8Array.from({ length: 700000 }, (_, i) => i * 7) }`), "700000 true", "an upload");
      const came = await p.run(`(async () => { const r = (await fetch("/pieces")).body.getReader(), out = []; for (;;) { const { done, value } = await r.read(); if (done) return out; out.push(new TextDecoder().decode(value)); } })()`); check(came.length >= 3 && came.join("") === "piece 0;piece 1;piece 2;piece 3;piece 4;", `pieces: ${JSON.stringify(came)}`);
      same(await p.run(`(async () => { const a = new AbortController(), r = await fetch("/endless", { signal: a.signal }), read = r.body.getReader(); await read.read(); a.abort(); return read.read().then(() => "went on", (e) => e.name); })()`), "AbortError", "an abort"); await until(() => s.closed.some((x) => x === "/endless 8"), "the server to hear of it"); same(await text(p, "/after").then((t) => t.includes("/after")), true, "the others go on");
      for (let i = 0; i < 2; i++) await p.run(`new Promise((d) => { const s = document.createElement("script"); s.src = "/kept.js"; s.onload = s.onerror = d; document.head.append(s); }).then(() => 0)`); same([await p.run("got"), s.asked.filter((x) => x.endsWith("/kept.js")).length], [2, 2], "a script that has not changed");
      same(await text(p, far.url + "/x", `{ headers: { "x-odd": "1" } }`).then((t) => t.includes("2.0")), true, "another site that allows it"); same(far.asked, ["2.0 OPTIONS /x", "2.0 GET /x"], "asked first"); check((await text(p, far.url + "/x", `{ headers: { "x-other": "1" } }`)).startsWith("failed"), "what it does not allow");
      same(s.sockets, 1, "connections"); same(await p.run(`new Promise((d) => { const w = new WebSocket("${s.url.replace("https", "wss")}/"); w.onmessage = (e) => d(e.data); w.onerror = () => d("error"); })`), "hi", "a WebSocket"); same([s.sockets, s.asked.at(-1)], [2, "1.1 upgrade"], "has a connection of its own");
    });
  },
  async "a client that looks at every request"() {
    const s = await serve(); await browser([], async (c) => {
      const p = await c.page(); await p.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
      const timer = setInterval(() => { for (const e of c.events.splice(0)) if (e.method === "Fetch.requestPaused") { const { requestId, request } = e.params; if (request.url.endsWith("/made")) p.send("Fetch.fulfillRequest", { requestId, responseCode: 200, body: Buffer.from("made up").toString("base64") }); else if (request.url.endsWith("/stop")) p.send("Fetch.failRequest", { requestId, errorReason: "Failed" }); else p.send("Fetch.continueRequest", { requestId, headers: [{ name: "X-Added", value: "Yes" }] }); } }, 5);
      try { same(await go(p, s.url + "/"), "", "page"); same(s.headers.at(-1)["x-added"], "Yes", "a header"); same(await text(p, "/made"), "made up", "an answer"); check((await text(p, "/stop")).startsWith("failed"), "a refusal"); same(s.asked.length, 1, "asked"); } finally { clearInterval(timer); }
    });
  },
  async "limits of the server"() {
    const s = await serve({ settings: { maxConcurrentStreams: 3, initialWindowSize: 1000, headerTableSize: 0 } }); let now = 0, most = 0; await browser([], async (c) => {
      const p = await c.page(); same(await go(p, s.url + "/"), "", "page"); for (const x of s.sessions) x.on("stream", (t) => { most = Math.max(most, ++now); t.on("close", () => now--); });
      same(await p.run(`Promise.all(Array.from({ length: 30 }, (_, i) => fetch("/slow?" + i).then((r) => r.text()))).then((all) => all.every((t, i) => t === "?" + i))`), true, "answers"); same([most, s.sockets], [3, 1], "at once");
      same(await text(p, "/echo", `{ method: "POST", body: Uint8Array.from({ length: 700000 }, (_, i) => i * 7) }`), "700000 true", "through a small window");
    });
  },
  async "what the server has not looked at is sent again"() {
    // The second connection is as good as any. On the first one the server leaves after one answer.
    const s = await raw((f, say, c) => { if (f.kind !== HEADERS) return; if (f.connection > 0 || f.id === 1) return say(page(f.id)); if (f.id === 7) { say(frame(GOAWAY, 0, 0, u32(1, 0))); setTimeout(() => c.end(), 50); } });
    const lost = await raw((f, say, c) => { if (f.kind !== HEADERS) return; if (f.connection > 0 || f.id === 1) return say(page(f.id)); if (f.id === 7) { say(frame(GOAWAY, 0, 0, u32(3, 0))); setTimeout(() => c.end(), 50); } });
    const refused = await raw((f, say) => { if (f.kind === HEADERS) say(f.id === 3 || f.id === 5 ? frame(RST, 0, f.id, u32(7)) : page(f.id)); }), always = await raw((f, say) => { if (f.kind === HEADERS) say(f.id === 1 ? page(1) : frame(RST, 0, f.id, u32(7))); });
    const three = `Promise.all([1, 2, 3].map((i) => fetch("/" + i, { method: "POST", body: "x" }).then((r) => r.text(), () => "failed")))`;
    await browser([], async (c) => {
      const p = await c.page(); same(await go(p, s.url), "", "page"); same(await p.run(three), ["fine", "fine", "fine"].map((x) => `<title>${x}</title>${x}`), "a server that leaves"); same(s.sockets, 2, "connections");
      same(await go(p, lost.url), "", "page"); same((await p.run(three)).map((x) => x === "failed"), [true, false, false], "what it may have done is not done twice");
      same(await go(p, refused.url), "", "page"); same((await p.run(three)).filter((x) => x !== "failed").length, 3, "a server that refuses"); same(refused.sockets, 1, "connections");
      same(await go(p, always.url), "", "page"); check((await text(p, "/x")).startsWith("failed"), "one that always refuses"); same(always.frames.filter((f) => f.kind === HEADERS).length, 5, "a page, and four times the same");
    });
  },
  async "a server that wants the older version after all"() {
    const seen = { asked: [], headers: [], closed: [] }, s = createSecureServer({ allowHTTP1: true, ...who }, (q, r) => { if (q.httpVersion === "2.0") { q.stream.on("error", () => {}); return q.stream.close(13); } answer(q, r, seen); }), url = `https://localhost:${await up(s)}/`;
    await browser([], async (c) => { const p = await c.page(); same(await go(p, url), "", "page"); same(await p.run("document.querySelector('p').textContent"), "1.1", "version"); });
  },
  async "a fresh HTTP/2 connection closes before the first answer"() {
    const s = await raw((f, say, c) => {
      if (f.kind !== HEADERS) return;
      if (!f.connection) c.destroy();
      else say(page(f.id));
    });
    await browser([], async (c) => {
      const p = await c.page();
      same(await go(p, s.url), "", "recover a read");
      same(await p.run("document.title"), "fine", "second connection answered");
      same(s.sockets, 2, "one replacement connection");
    });
  },
  async "a fresh HTTP/2 connection that always drops stops after one retry"() {
    const s = await raw((f, say, c) => { if (f.kind === HEADERS) c.destroy(); });
    await browser([], async (c) => {
      same(await go(await c.page(), s.url), "net::ERR_CONNECTION_CLOSED", "report failure");
      same(s.sockets, 2, "bounded retries");
    });
  },
  async "an unanswered HTTP/2 POST is never replayed on disconnect"() {
    let requests = 0;
    const s = await raw((f, say, c) => {
      if (f.kind !== HEADERS) return;
      if (++requests === 2) c.destroy();
      else say(page(f.id));
    });
    await browser([], async (c) => {
      const p = await c.page();
      same(await go(p, s.url), "", "page");
      const result = await text(p, "/submit", '{method:"POST"}');
      same(requests, 2, "one navigation and exactly one submission");
      check(result.startsWith("failed"), "an uncertain write must fail");
    });
  },
  async "an unanswered HTTP/1.1 POST is never replayed on disconnect"() {
    let requests = 0;
    const server = older(who, (q, r) => {
      if (++requests === 2) q.socket.destroy();
      else r.end("<title>fine</title>");
    });
    const url = "https://localhost:" + await up(server) + "/";
    await browser([], async (c) => {
      const p = await c.page();
      same(await go(p, url), "", "page");
      const result = await text(p, "/submit", '{method:"POST"}');
      same(requests, 2, "one navigation and exactly one submission");
      check(result.startsWith("failed"), "an uncertain write must fail");
    });
  },
  async "a kept connection that has died"() {
    const s = await raw((f, say, c) => { if (f.kind !== HEADERS) return; if (f.connection === 0 && f.id > 1) return c.destroy(); say(page(f.id)); }); await browser([], async (c) => {
      const p = await c.page(); same(await go(p, s.url), "", "page"); same(await text(p, "/x"), "<title>fine</title>fine", "as over HTTP/1.1"); same(s.sockets, 2, "connections");
      // One that closes while nobody looks.
      const t = await serve(); same(await go(p, t.url + "/"), "", "page"); for (const x of t.sessions) x.close(); await pause(100); check((await text(p, "/y")).includes("/y"), "another one"); same(t.sockets, 2, "connections");
    });
  },
  async "frames that are unusual and allowed"() {
    const all = (id) => bytes(frame(PRIORITY, 0, id, bytes(u32(0), 5)), frame(77, 255, id, "newer than us"), frame(HEADERS, 0x28, id, bytes(3, u32(0), 9, OK.subarray(0, 1), line("x-long", "y".repeat(300)), 0, 0, 0)), frame(MORE, 0, id, ""), frame(MORE, 4, id, line("content-type", "text/html")), frame(PING, 0, 0, "12345678"), frame(DATA, 8, id, bytes(2, "<title>", 0, 0)), frame(DATA, 0, id, ""), frame(WINDOW, 0, id, u32(5)), frame(DATA, 9, id, bytes(0, "odd</title>")));
    const whole = await odd(all), single = await odd((id, say, c) => { c.setNoDelay(true); const b = all(id); for (let i = 0; i < b.length; i++) c.write(b.subarray(i, i + 1)); }); await browser([], async (c) => { const p = await c.page(); for (const s of [whole, single]) { same(await go(p, s.url), "", "page"); same(await p.run("document.title"), "odd", "title"); check(s.frames.some((f) => f.kind === PING && f.flags === 1 && String(f.body) === "12345678"), "an answer to the ping"); } });
  },
  async "hostile servers"() {
    const PROTOCOL = "net::ERR_HTTP2_PROTOCOL_ERROR", SIZE = "net::ERR_HTTP2_FRAME_SIZE_ERROR", FLOW = "net::ERR_HTTP2_FLOW_CONTROL_ERROR", PACKED = "net::ERR_HTTP2_COMPRESSION_ERROR", LONG = "net::ERR_RESPONSE_HEADERS_TOO_BIG", MISMATCH = "net::ERR_CONTENT_LENGTH_MISMATCH";
    const flood = (b, n = 200) => (id, say, c) => { const all = Buffer.concat(Array(n).fill(typeof b === "function" ? b(id) : b)), more = () => { while (!c.destroyed && c.write(all)); }; c.on("drain", more); more(); };
    const list = [
      ["another protocol", () => null, PROTOCOL, "HTTP/1.1 400 What?\r\n\r\n"], ["no settings first", () => null, PROTOCOL, frame(PING, 0, 0, "12345678")], ["a frame that is too large", (id) => frame(DATA, 0, id, Buffer.alloc(16385)), SIZE], ["settings of a wrong size", () => frame(SETTINGS, 0, 0, "12345"), SIZE], ["a yes with something in it", () => frame(SETTINGS, 1, 0, "123456"), SIZE],
      ["settings for one request", (id) => frame(SETTINGS, 0, id), PROTOCOL], ["a window beyond all", () => frame(SETTINGS, 0, 0, setting(4, 0x80000000)), FLOW], ["frames smaller than allowed", () => frame(SETTINGS, 0, 0, setting(5, 100)), PROTOCOL], ["pushes from the server", () => frame(SETTINGS, 0, 0, setting(2, 1)), PROTOCOL],
      ["a promise", (id) => frame(PUSH, 4, id, bytes(u32(2), OK)), PROTOCOL], ["an answer to nothing", () => page(2), PROTOCOL], ["an answer to what comes later", () => page(99), PROTOCOL], ["a body without headers", (id) => frame(DATA, 1, id, "x"), PROTOCOL], ["a body for all", () => frame(DATA, 1, 0, "x"), PROTOCOL],
      ["more filling than frame", (id) => bytes(frame(HEADERS, 4, id, OK), frame(DATA, 9, id, bytes(200, "x"))), PROTOCOL], ["a frame with nothing but its flag", (id) => frame(HEADERS, 0x0c, id, ""), SIZE], ["the next piece of nothing", (id) => frame(MORE, 4, id, OK), PROTOCOL], ["something between two pieces", (id) => bytes(frame(HEADERS, 0, id, OK), frame(PING, 0, 0, "12345678")), PROTOCOL],
      ["headers that make no sense", (id) => frame(HEADERS, 5, id, bytes(0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff)), PACKED], ["a line that nobody has said", (id) => frame(HEADERS, 5, id, bytes(0x88, 0xc0)), PACKED], ["no status", (id) => frame(HEADERS, 5, id, line("a", "b")), PROTOCOL], ["two of them", (id) => frame(HEADERS, 5, id, bytes(OK, OK)), PROTOCOL], ["one that is no number", (id) => frame(HEADERS, 5, id, bytes(0, 7, ":status", 3, "2 0")), PROTOCOL], ["a switch to something else", (id) => frame(HEADERS, 5, id, bytes(0, 7, ":status", 3, "101")), PROTOCOL],
      ["a line break in a header", (id) => frame(HEADERS, 5, id, bytes(OK, 0, 1, "a", 14, "b\r\nset-cookie:")), PROTOCOL], ["a name in capitals", (id) => frame(HEADERS, 5, id, bytes(OK, 0, 1, "A", 1, "b")), PROTOCOL], ["less than was promised", (id) => bytes(frame(HEADERS, 4, id, bytes(OK, 0x0f, 0x0d, 1, "9")), frame(DATA, 1, id, "short")), MISMATCH], ["more than was promised", (id) => bytes(frame(HEADERS, 4, id, bytes(OK, 0x0f, 0x0d, 1, "2")), frame(DATA, 1, id, "longer")), MISMATCH],
      ["too much room for one", (id) => bytes(frame(WINDOW, 0, id, u32(0x7fffffff)), frame(WINDOW, 0, id, u32(0x7fffffff))), PROTOCOL], ["too much room for all", () => bytes(frame(WINDOW, 0, 0, u32(0x7fffffff)), frame(WINDOW, 0, 0, u32(0x7fffffff))), FLOW], ["no more room", () => frame(WINDOW, 0, 0, u32(0)), PROTOCOL], ["a goodbye that is too short", () => frame(GOAWAY, 0, 0, u32(0)), SIZE], ["a reset", (id) => frame(RST, 0, id, u32(2)), PROTOCOL], ["the end of the wire", (id, say, c) => c.end(frame(HEADERS, 4, id, OK)), "net::ERR_CONNECTION_CLOSED"],
      ["pieces without end", flood((id) => frame(MORE, 0, id, "")), LONG, bytes(frame(SETTINGS, 0, 0)), (id) => frame(HEADERS, 0, id, OK)], ["large pieces without end", flood((id) => frame(MORE, 0, id, Buffer.alloc(16384, 0x88)), 8), LONG, bytes(frame(SETTINGS, 0, 0)), (id) => frame(HEADERS, 0, id, OK)], ["a few bytes that mean many", (id) => frame(HEADERS, 5, id, bytes(OK, 0x40, 1, "a", 0x7f, 0xa1, 0x1e, "b".repeat(4000), Buffer.alloc(8000, 0xbe))), LONG],
      ["a flood of pings", flood(frame(PING, 0, 0, "12345678")), PROTOCOL], ["a flood of settings", flood(frame(SETTINGS, 0, 0, setting(4, 70000))), PROTOCOL], ["a flood of nothing", flood((id) => frame(DATA, 0, id, "")), PROTOCOL, undefined, (id) => frame(HEADERS, 4, id, OK)], ["a flood of the unknown", flood(frame(99, 0, 0, "")), PROTOCOL], ["a flood of room", flood((id) => frame(WINDOW, 0, id, u32(1))), PROTOCOL], ["a flood of hints", flood((id) => frame(HEADERS, 4, id, bytes(0, 7, ":status", 3, "103"))), PROTOCOL], ["a flood of goodbyes", flood(frame(GOAWAY, 0, 0, u32(1, 0))), PROTOCOL], ["a flood of resets for nobody", flood((id) => frame(RST, 0, id, u32(8))), PROTOCOL],
    ];
    await browser([], async (c, b) => {
      const s = await serve(), good = await c.page(s.url + "/"); await until(() => good.run("document.title === '/'"), "the page"); const before = memory(b.child.pid), bad = [];
      for (let i = 0; i < list.length; i += 8) await Promise.all(list.slice(i, i + 8).map(async ([name, reply, want, first, head]) => {
        const server = await odd((id, say, wire) => { if (head) say(head(id)); return reply(id, say, wire); }, first), p = await c.page(), from = Date.now(), got = (await p.send("Page.navigate", { url: server.url })).errorText ?? "nothing wrong"; if (got !== want) bad.push(`${name}: got ${got}, want ${want}`); else if (Date.now() - from > 5000) bad.push(`${name}: took ${Date.now() - from} ms`); await c.send("Target.closeTarget", { targetId: p.targetId });
      }));
      same(bad, [], "hostile servers"); check((await text(good, "/still")).includes("/still"), "the browser still works"); const grown = memory(b.child.pid) - before; check(grown < 300, `${grown.toFixed(0)} MB more than before`);
    });
  },
  async "a server that never lets us send, and one that takes nothing"() {
    const shut = await raw((f, say) => { if (f.kind === HEADERS && f.id === 1) say(page(1)); }, frame(SETTINGS, 0, 0, setting(4, 0))), none = await raw((f, say) => { if (f.kind === HEADERS && f.id === 1) say(page(1), frame(SETTINGS, 0, 0, setting(3, 0))); }); await browser([], async (c, b) => {
      const p = await c.page(); same(await go(p, shut.url), "", "page"); await p.run(`(globalThis.a = new AbortController(), globalThis.r = fetch("/x", { method: "POST", body: "x".repeat(100000), signal: a.signal }).then(() => "answered", (e) => e.name), 0)`); await pause(200); check(!shut.frames.some((f) => f.kind === DATA), "nothing may go"); await p.run("a.abort()"); same(await p.run("r"), "AbortError", "it can be given up"); await until(() => shut.frames.some((f) => f.kind === RST), "the server to hear of it");
      same(await go(p, none.url), "", "page"); await pause(50); await p.run(`(globalThis.a = new AbortController(), globalThis.r = fetch("/x", { signal: a.signal }).then(() => "answered", (e) => e.name), 0)`); await pause(300); const cpu = () => execFileSync("ps", ["-o", "time=", "-p", b.child.pid], { encoding: "utf8" }).trim().split(/[:.]/).reduce((n, x) => n * 60 + Number(x), 0), was = cpu(); await pause(700); check(cpu() - was < 30, "waiting costs nothing"); await p.run("a.abort()"); same(await p.run("r"), "AbortError", "it can be given up");
    });
  },
  async "many that are given up"() {
    // Node ends a connection that owes more than 10 MB, and 60 answers of 700 KB are 42, ten times over.
    const s = await serve({ maxSessionMemory: 1000 }); await browser([], async (c) => { const p = await c.page(); same(await go(p, s.url + "/"), "", "page"); same(await p.run(`(async () => { let n = 0; for (let k = 0; k < 10; k++) { const a = new AbortController(), all = Array.from({ length: 60 }, () => fetch("/bytes", { signal: a.signal }).then((r) => r.arrayBuffer()).catch(() => n++)); await new Promise((d) => setTimeout(d, 10)); a.abort(); await Promise.all(all); } return n > 0; })()`), true, "aborts"); same(await p.run(`fetch("/bytes").then((r) => r.arrayBuffer()).then((b) => b.byteLength)`), 700000, "afterwards"); same(s.sockets, 1, "connections"); });
  },
};

/** A page with 100 small files on a way that takes 25 ms in each direction, in both versions. */
const measure = async (runs) => {
  const files = Array.from({ length: 100 }, (_, i) => (i % 2 ? `<script src="/${i}.js"></script>` : `<img src="/${i}.svg">`)).join("");
  const site = (q, r) => { const p = q.url; r.setHeader("content-type", p === "/" ? "text/html" : p.endsWith("js") ? "text/javascript" : "image/svg+xml"); r.end(p === "/" ? `<title>x</title>${files}` : p.endsWith("js") ? `globalThis.n = (globalThis.n ?? 0) + 1; // ${"x".repeat(1500)}` : `<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><!--${"x".repeat(1500)}--></svg>`); };
  const far = async (port) => { let sockets = 0; const late = (a, b) => { const all = []; a.on("data", (x) => { all.push(x); setTimeout(() => b.write(all.shift()), 25); }); a.on("end", () => setTimeout(() => b.end(), 25)); a.on("error", () => b.destroy()); }; const p = await up(listen({ noDelay: true }, (a) => { sockets++; const b = dial({ port, host: "127.0.0.1", noDelay: true }); late(a, b); late(b, a); })); return { url: `https://localhost:${p}/`, count: () => sockets }; };
  // The first page over TLS also pays for reading whom the system trusts, and that is not what this is about.
  const warm = await serve(), h1 = await far(await up(older(who, site))), h2 = await far(await up(createSecureServer({ allowHTTP1: true, ...who }, site))), took = { "HTTP/1.1": [], "HTTP/2": [] };
  for (let i = 0; i < runs; i++) for (const [name, way] of [["HTTP/1.1", h1], ["HTTP/2", h2]]) await browser([], async (c) => { const p = await c.page(); await go(p, warm.url + "/"); const from = performance.now(); await p.send("Page.navigate", { url: way.url }); await until(() => p.run("document.readyState === 'complete' && globalThis.n === 50"), "the page", 20_000); took[name].push(performance.now() - from); });
  for (const [name, all] of Object.entries(took)) { const s = all.sort((a, b) => a - b); console.log(`${name.padEnd(9)} median ${s[s.length >> 1].toFixed(0)} ms, ${s[0].toFixed(0)} to ${s.at(-1).toFixed(0)}, ${((name === "HTTP/2" ? h2 : h1).count() / runs).toFixed(0)} connections`); }
};

let bad = 0; const args = process.argv.slice(2);
if (args[0] === "--measure") await measure(Number(args[1] ?? 5));
else { const names = Object.keys(cases).filter((n) => n.includes(args[0] ?? "")), turn = async () => { for (let n; (n = names.shift()); ) { try { await cases[n](); console.log(`ok   ${n}`); } catch (e) { bad += 1; console.log(`FAIL ${n}: ${e.message.slice(0, 1500)}`); } } }; await Promise.all([turn(), turn(), turn()]); console.log(bad ? `${bad} failed` : "all passed"); }
rmSync(dir, { recursive: true }); process.exit(bad ? 1 : 0);
