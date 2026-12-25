// The web through somebody else: proxies that speak HTTP and SOCKS5, with and without a password.
//
//   CYCLOPS=./cyclops node tools/proxies.mjs [part of a name]
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as secure } from "node:https";
import { connect as dial, createServer as listen } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, connect, same, start, until } from "./client.mjs";

const only = process.argv[2] ?? "", dir = mkdtempSync(join(tmpdir(), "cyclops-proxy-")), at = (name) => join(dir, name), openssl = (...args) => execFileSync("openssl", args, { stdio: "pipe" });
writeFileSync(at("ca.cnf"), "[req]\nprompt=no\ndistinguished_name=who\nx509_extensions=ca\n[who]\nCN=test\n[ca]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign\n"); writeFileSync(at("ext"), "subjectAltName=DNS:site.invalid\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\n");
const EC = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-pkeyopt", "ec_param_enc:named_curve", "-nodes"];
openssl("req", "-x509", ...EC, "-keyout", at("ca.key"), "-out", at("ca.pem"), "-days", "2", "-config", at("ca.cnf")); openssl("req", "-new", ...EC, "-keyout", at("key"), "-out", at("csr"), "-subj", "/CN=x");
openssl("x509", "-req", "-sha256", "-in", at("csr"), "-CA", at("ca.pem"), "-CAkey", at("ca.key"), "-CAcreateserial", "-days", "2", "-extfile", at("ext"), "-out", at("pem"));

const up = (s) => new Promise((d) => s.listen(0, "127.0.0.1", () => d(s.address().port))), basic = (login) => `Basic ${Buffer.from(login).toString("base64")}`;
const answer = (q, r) => {
  r.setHeader("content-type", "text/html");
  if (q.url === "/private" && q.headers.authorization !== basic("ann:secret")) { r.writeHead(401, { "www-authenticate": 'Basic realm="the \\"inner\\" room"' }); return r.end("no"); }
  if (q.url === "/away") { r.writeHead(302, { location: "http://other.invalid/landed" }); return r.end(); }
  r.end(`<title>${q.url}</title><p>${q.headers.host} ${q.headers["proxy-authorization"] ?? "clean"} ${q.headers.authorization ?? "nobody"}`);
};
const plain = createServer(answer), tls = secure({ key: readFileSync(at("key")), cert: readFileSync(at("pem")) }, answer), PLAIN = await up(plain), TLS = await up(tls);
plain.on("upgrade", (q, s) => { s.write(`HTTP/1.1 101 Go\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash("sha1").update(q.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64")}\r\n\r\n`); s.write(Buffer.from([0x81, 2, 104, 105])); s.on("error", () => {}); });

/** Joins two sockets. Every name leads to our two servers. */
const join2 = (a, port, first) => { const b = dial(port, "127.0.0.1", () => { first?.(b); a.pipe(b); b.pipe(a); }); a.on("error", () => b.destroy()); b.on("error", () => a.destroy()); a.on("close", () => b.destroy()); b.on("close", () => a.destroy()); };
const where = (port) => (port === 443 ? TLS : PLAIN);
/** An HTTP proxy, and what it was asked. `odd` answers a CONNECT in its own way. */
const http = async (login, odd) => {
  const seen = [], sockets = new Set(), s = createServer((q, r) => {
    seen.push(`${q.method} ${q.url}`); if (login && q.headers["proxy-authorization"] !== basic(login)) { r.writeHead(407, { "proxy-authenticate": 'Basic realm="gate"' }); return r.end("who?"); }
    const u = new URL(q.url); delete q.headers["proxy-authorization"]; q.url = u.pathname; answer(q, r);
  });
  s.on("connection", (c) => { sockets.add(c); c.on("close", () => sockets.delete(c)); });
  s.on("connect", (q, c) => {
    seen.push(`CONNECT ${q.url}`); c.on("error", () => {}); if (odd) return c.end(odd);
    if (login && q.headers["proxy-authorization"] !== basic(login)) return c.end('HTTP/1.1 407 No\r\nProxy-Authenticate: Basic realm="gate"\r\nContent-Length: 4\r\n\r\nwho?');
    c.write("HTTP/1.1 200 Fine\r\n\r\n"); join2(c, where(Number(q.url.split(":").pop())));
  });
  return { seen, sockets, port: await up(s), close: () => { s.close(); s.closeAllConnections(); for (const c of sockets) c.destroy(); } };
};
const socks = async (login) => {
  const seen = [], s = listen((c) => {
    let step = 0, all = Buffer.alloc(0); c.on("error", () => {});
    const hear = (x) => {
      all = Buffer.concat([all, x]);
      for (;;) {
        if (step === 0 && all.length >= 2 && all.length >= 2 + all[1]) { const ways = [...all.subarray(2, 2 + all[1])]; all = all.subarray(2 + all[1]); const way = login ? 2 : 0; if (!ways.includes(way)) return c.end(Buffer.from([5, 255])); c.write(Buffer.from([5])); setTimeout(() => c.write(Buffer.from([way])), 5); step = login ? 1 : 2; }
        else if (step === 1 && all.length > 2 && all.length >= 3 + all[1] + all[2 + all[1]]) { const n = all[1], w = all[2 + n], said = `${all.subarray(2, 2 + n)}:${all.subarray(3 + n, 3 + n + w)}`; all = all.subarray(3 + n + w); if (said !== login) return c.end(Buffer.from([1, 1])); c.write(Buffer.from([1, 0])); step = 2; }
        else if (step === 2 && all.length > 4) { const size = all[3] === 1 ? 4 : all[3] === 4 ? 16 : 1 + all[4]; if (all.length < 6 + size) return; const host = all[3] === 3 ? String(all.subarray(5, 4 + size)) : [...all.subarray(4, 4 + size)].join("."), port = all.readUInt16BE(4 + size); seen.push(`${host}:${port}`); if (host === "gone.invalid") return c.end(Buffer.from([5, 4, 0, 1, 0, 0, 0, 0, 0, 0])); c.off("data", hear); c.pause(); c.write(Buffer.from([5, 0, 0, 3, 1, 120, 0, 80])); return join2(c, where(port)); }
        else return;
      }
    }; c.on("data", hear);
  });
  return { seen, port: await up(s), close: () => s.close() };
};

const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_proxy$/i.test(k)));
/** What `fetch` says, with these arguments and variables. */
const fetched = (url, args, more = {}) => new Promise((d) => { const c = spawn(process.env.CYCLOPS ?? "./cyclops", ["fetch", url, "--text", "--wait", "0", "--ca-file", at("ca.pem"), ...args], { env: { ...clean, ...more } }); let out = ""; c.stdout.on("data", (x) => (out += x)); c.stderr.on("data", (x) => (out += x)); c.on("close", () => d(out.trim())); });
const browser = async (args, f) => { const b = await start("--ca-file", at("ca.pem"), ...args), c = await connect(b.url); try { await f(c, b); } finally { c.close(); b.child.kill(); await b.ended; } };
const text = (p) => p.run("document.body?.innerText.trim()"), go = async (p, url) => (await p.send("Page.navigate", { url })).errorText ?? "";
const shows = (p, want) => until(async () => (await text(p)) === want, `"${want}"`);
/** Answers every question for a password like Puppeteer does: once with a login, then not at all. */
const answering = (c, p, login) => { const asked = new Map(), all = []; const timer = setInterval(() => { for (const e of c.events.splice(0)) { if (e.sessionId !== p.sessionId) continue; if (e.method === "Fetch.requestPaused") p.send("Fetch.continueRequest", { requestId: e.params.requestId }); if (e.method !== "Fetch.authRequired") continue; all.push(e.params.authChallenge); const again = asked.has(e.params.requestId); asked.set(e.params.requestId, 1); const [username, password] = login.split(":"); p.send("Fetch.continueWithAuth", { requestId: e.params.requestId, authChallengeResponse: again ? { response: "CancelAuth" } : { response: "ProvideCredentials", username, password } }); } }, 5); return { all, stop: () => clearInterval(timer) }; };

const cases = {
  async "a plain address goes to the proxy whole, and its name with it"() {
    const p = await http(); same(await fetched("http://site.invalid/a?b=c", ["--proxy", `http://127.0.0.1:${p.port}`]), "site.invalid clean nobody", "page"); same(p.seen, ["GET http://site.invalid/a?b=c"], "asked");
    same(await fetched("http://site.invalid:81/away", ["--proxy", `127.0.0.1:${p.port}`]), "other.invalid clean nobody", "redirect"); same(p.seen.slice(1), ["GET http://site.invalid:81/away", "GET http://other.invalid/landed"], "asked for both"); p.close();
  },
  async "TLS goes through a tunnel, and the server still has to prove who it is"() {
    const p = await http(), use = ["--proxy", `http://127.0.0.1:${p.port}`]; same(await fetched("https://site.invalid/", use), "site.invalid clean nobody", "page"); same(p.seen, ["CONNECT site.invalid:443"], "asked");
    check((await fetched("https://fake.invalid/", use)).includes("ERR_CERT_COMMON_NAME_INVALID"), "a wrong name is refused"); p.close();
  },
  async "SOCKS5 looks names up itself"() {
    for (const login of ["", "me:p@ss"]) { const p = await socks(login), use = ["--proxy", `socks5://${login ? "me:p%40ss@" : ""}127.0.0.1:${p.port}`]; same(await Promise.all([fetched("http://site.invalid/", use), fetched("https://site.invalid/", use)]), ["site.invalid clean nobody", "site.invalid clean nobody"], "pages"); same(p.seen.sort(), ["site.invalid:443", "site.invalid:80"], "asked"); check((await fetched("http://gone.invalid/", use)).includes("ERR_SOCKS_CONNECTION_HOST_UNREACHABLE"), "a host that is not there"); p.close(); }
    const p = await socks("me:right"); for (const login of ["", "me:wrong@"]) check((await fetched("http://site.invalid/", ["--proxy", `socks5://${login}127.0.0.1:${p.port}`])).includes("ERR_SOCKS_CONNECTION_FAILED"), "a wrong login"); same(p.seen, [], "asked"); p.close();
  },
  async "a login in the address"() {
    const p = await http("me:right"), use = (login) => ["--proxy", `http://${login}127.0.0.1:${p.port}`];
    same(await Promise.all([fetched("http://site.invalid/", use("me:right@")), fetched("https://site.invalid/", use("me:right@"))]), ["site.invalid clean nobody", "site.invalid clean nobody"], "the server never sees the login of the proxy");
    same(await fetched("http://site.invalid/", use("me:wrong@")), "who?", "what the proxy says"); check((await fetched("https://site.invalid/", use(""))).includes("ERR_INVALID_AUTH_CREDENTIALS"), "no tunnel"); p.close();
  },
  async "this machine and the hosts of --no-proxy are reached without"() {
    const p = await http(), use = ["--proxy", `http://127.0.0.1:${p.port}`], own = (host) => `http://${host}:${PLAIN}/`;
    for (const host of ["localhost", "127.0.0.1", "127.1"]) check((await fetched(own(host), use)).startsWith(host === "127.1" ? "127." : host), host); same(p.seen, [], "asked");
    check((await fetched("http://a.site.invalid/", [...use, "--no-proxy", "x.org, site.invalid"])).includes("ERR_NAME_NOT_RESOLVED"), "a name below"); same(p.seen, [], "asked"); p.close();
  },
  async "the variables of the environment"() {
    const p = await http(), address = `http://127.0.0.1:${p.port}`; for (const name of ["HTTPS_PROXY", "http_proxy", "ALL_PROXY"]) same(await fetched("http://site.invalid/", [], { [name]: address }), "site.invalid clean nobody", name);
    for (const [args, more] of [[["--proxy", "direct"], { HTTP_PROXY: address }], [[], { HTTP_PROXY: address, NO_PROXY: "*" }]]) check((await fetched("http://site.invalid/", args, more)).includes("ERR_NAME_NOT_RESOLVED"), "none"); same(p.seen.length, 3, "asked"); p.close();
    const bad = await fetched("http://site.invalid/", [], { HTTPS_PROXY: "https://me:hidden@p.invalid" }); check(bad.includes("HTTPS_PROXY") && !bad.includes("hidden"), `a bad address: ${bad}`);
  },
  async "proxies that are not there, refuse, or talk nonsense"() {
    const gone = await http(); gone.close(); for (const kind of ["http", "socks5"]) check((await fetched("https://site.invalid/", ["--proxy", `${kind}://127.0.0.1:${gone.port}`])).includes("ERR_PROXY_CONNECTION_FAILED"), `no ${kind} proxy`);
    for (const odd of ["HTTP/1.1 403 No\r\n\r\n", "hello\r\n\r\n", "HTTP/1.1 200 OK\r\n\r\nmore than that", "", `HTTP/1.1 200 OK\r\n${"a: b\r\n".repeat(20_000)}`]) { const p = await http("", odd || " "); check((await fetched("https://site.invalid/", ["--proxy", `http://127.0.0.1:${p.port}`])).includes("ERR_TUNNEL_CONNECTION_FAILED"), JSON.stringify(odd.slice(0, 40))); p.close(); }
  },
  async "connections are used again, and WebSockets take a tunnel"() {
    const p = await http(); await browser(["--proxy", `http://127.0.0.1:${p.port}`], async (c) => {
      const page = await c.page("http://site.invalid/"); await shows(page, "site.invalid clean nobody"); same(await page.run(`(async () => { for (let i = 0; i < 5; i++) await (await fetch("/" + i)).text(); return 1; })()`), 1, "fetches"); same(p.sockets.size, 1, "sockets");
      same(await page.run(`new Promise((d) => { const w = new WebSocket("ws://site.invalid/"); w.onmessage = (e) => d(e.data); w.onerror = () => d("error"); })`), "hi", "message"); check(p.seen.includes("CONNECT site.invalid:80"), "a tunnel");
    }); p.close();
  },
  async "a client is asked for the password of a proxy"() {
    const p = await http("me:right"); await browser(["--proxy", `http://127.0.0.1:${p.port}`], async (c) => {
      const one = await c.page(); await one.send("Fetch.enable", { handleAuthRequests: true }); let a = answering(c, one, "me:right"); same(await go(one, "https://site.invalid/"), "", "a tunnel"); await shows(one, "site.invalid clean nobody");
      same(a.all, [{ source: "Proxy", origin: `http://127.0.0.1:${p.port}`, scheme: "basic", realm: "gate" }], "asked once"); same(await go(one, "http://site.invalid/"), "", "plain"); await shows(one, "site.invalid clean nobody"); same(a.all.length, 1, "it is known now"); a.stop();
      const { browserContextId } = await c.send("Target.createBrowserContext"), two = await c.page("about:blank", { browserContextId }); await two.send("Fetch.enable", { handleAuthRequests: true }); a = answering(c, two, "me:wrong");
      same(await go(two, "https://site.invalid/"), "net::ERR_INVALID_AUTH_CREDENTIALS", "a wrong one, and another context knows nothing"); same(a.all.length, 2, "asked twice"); await go(two, "http://site.invalid/"); await shows(two, "who?"); a.stop();
    }); p.close();
  },
  async "a client is asked for the password of a server"() {
    const p = await http(); await browser(["--proxy", `http://127.0.0.1:${p.port}`], async (c) => {
      const page = await c.page(); await go(page, "http://site.invalid/private"); await shows(page, "no"); await page.send("Fetch.enable", { handleAuthRequests: true }); const a = answering(c, page, "ann:secret");
      await go(page, "http://site.invalid/private"); await shows(page, `site.invalid clean ${basic("ann:secret")}`); same(a.all.length, 1, "asked"); same([a.all[0].source, a.all[0].origin], ["Server", "http://site.invalid:80"], "who"); a.stop();
      page.raw("Page.navigate", { url: "http://other.invalid/" }); await until(() => c.events.some((e) => e.method === "Fetch.requestPaused"), "a request that waits"); await page.send("Fetch.disable"); await shows(page, "other.invalid clean nobody");
    }); p.close();
  },
  async "nobody is left waiting when the client goes"() {
    const p = await http("me:right"); await browser(["--proxy", `http://127.0.0.1:${p.port}`], async (c, b) => {
      const page = await c.page(); await page.send("Fetch.enable", { handleAuthRequests: true }); page.raw("Page.navigate", { url: "http://site.invalid/" }); await until(async () => { for (const e of c.events.splice(0)) { if (e.method === "Fetch.requestPaused") await page.send("Fetch.continueRequest", { requestId: e.params.requestId }); if (e.method === "Fetch.authRequired") return true; } }, "the question");
      c.close(); const other = await connect(b.url), { sessionId } = await other.send("Target.attachToTarget", { targetId: page.targetId, flatten: true }); await until(async () => (await other.send("Runtime.evaluate", { expression: "document.body?.innerText", returnByValue: true }, sessionId)).result.value === "who?", "the page of the proxy"); other.close();
    }); p.close();
  },
  async "each context its own way"() {
    const [one, two] = [await http(), await socks()]; await browser(["--proxy", `http://127.0.0.1:${one.port}`], async (c) => {
      const make = async (more) => (await c.send("Target.createBrowserContext", more)).browserContextId, a = await make({ proxyServer: `socks5://127.0.0.1:${two.port}`, proxyBypassList: "other.invalid" }), none = await make({ proxyServer: "direct://" });
      const [x, y] = [await c.page("http://site.invalid/"), await c.page("http://site.invalid/", { browserContextId: a })]; await shows(x, "site.invalid clean nobody"); await shows(y, "site.invalid clean nobody"); same([one.seen, two.seen], [["GET http://site.invalid/"], ["site.invalid:80"]], "asked");
      same(await go(y, "http://other.invalid/"), "net::ERR_NAME_NOT_RESOLVED", "past the proxy"); const z = await c.page("about:blank", { browserContextId: none }); same(await go(z, "http://site.invalid/"), "net::ERR_NAME_NOT_RESOLVED", "no proxy");
      check((await c.raw("Target.createBrowserContext", { proxyServer: "ftp://x" })).error?.message.includes("proxyServer"), "a bad address");
    }); one.close(); two.close();
  },
  async "a proxy is no way around the walls"() {
    const p = await http(); check((await fetched("http://10.0.0.1/", ["--proxy", `http://127.0.0.1:${p.port}`, "--block-private-networks"])).includes("ERR_BLOCKED_BY_PRIVATE_NETWORK_ACCESS_CHECKS"), "a private address"); check((await fetched(`http://127.0.0.1:${p.port}/`, ["--proxy", `http://127.0.0.1:${p.port}`, "--block-private-networks"])).includes("ERR_BLOCKED"), "the proxy itself"); same(p.seen, [], "asked");
    same(await fetched("http://1.1.1.1/", ["--proxy", `http://127.0.0.1:${p.port}`, "--block-private-networks"]), "1.1.1.1 clean nobody", "an open one"); same(p.seen, ["CONNECT 1.1.1.1:80"], "it gets the address");
    await browser(["--proxy", `http://127.0.0.1:${p.port}`], async (c, b) => {
      const { browserContextId } = await c.send("Target.createBrowserContext", { proxyServer: `http://127.0.0.1:${p.port}`, proxyBypassList: "<-loopback>" }), page = await c.page("about:blank", { browserContextId }), port = new URL(b.http).port, before = p.seen.length;
      for (const host of ["localhost", "127.0.0.1", "127.1", "[::1]"]) same(await go(page, `http://${host}:${port}/json`), "net::ERR_UNSAFE_PORT", host); same(p.seen.length, before, "asked"); await go(page, "http://localhost/"); await shows(page, "localhost clean nobody"); same(p.seen.length, before + 1, "other ports take the proxy");
    }); p.close();
  },
};
let bad = 0; const names = Object.keys(cases).filter((n) => n.includes(only)), turn = async () => { for (let n; (n = names.shift()); ) { try { await cases[n](); console.log(`ok   ${n}`); } catch (e) { bad += 1; console.log(`FAIL ${n}: ${e.message}`); } } };
await Promise.all([turn(), turn(), turn(), turn()]); rmSync(dir, { recursive: true }); console.log(bad ? `${bad} failed` : "all passed"); process.exit(bad ? 1 : 0);
