// What a page can see of another site: nothing, unless that site says so. Two servers, one of them
// with something to hide, and a page of the other one that tries every way to get at it. Each way is
// also tried where it is allowed, since a browser that loads nothing keeps every secret.
//
//   CYCLOPS=./cyclops node tools/origins.mjs [part of a name]
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { connect as dial, createServer as listen } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { check, connect, pause, same, start, until } from "./client.mjs";

const only = process.argv[2] ?? "", dir = mkdtempSync(join(tmpdir(), "cy-origins-"));
writeFileSync(join(dir, "words.txt"), "LOCAL"); writeFileSync(join(dir, "page.html"), "<title>LOCAL</title>");
/** A picture of one red dot. */
const chunk = (name, data) => { const all = Buffer.concat([Buffer.from(name), data]), size = Buffer.alloc(4), sum = Buffer.alloc(4); size.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(all)); return Buffer.concat([size, all, sum]); };
const RED = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", Buffer.from("00000001000000010802000000", "hex")), chunk("IDAT", deflateSync(Buffer.from([0, 255, 0, 0]))), chunk("IEND", Buffer.alloc(0))]);
const KINDS = { css: ["text/css", ".secret { color: red }"], js: ["text/javascript", "export const x = 'SECRET'"], work: ["text/javascript", "postMessage('SECRET')"], png: ["image/png", RED], events: ["text/event-stream", "data: SECRET\n\n"], html: ["text/html", "<title>theirs</title><p>SECRET"], loud: ["text/javascript", "ran = 1; throw new Error('SECRET')"], broken: ["text/javascript", "SECRET SECRET"] };

const seen = [];
/** `/x.css` is a file of that kind, `/open.css` one that everybody may read, `/go?URL` sends the browser on. */
const serve = async () => {
  const s = createServer((q, r) => {
    const [path, rest = ""] = q.url.split("?"), kind = path.split(".")[1] ?? "html"; seen.push({ at: `${q.method} ${path}`, names: q.headers["access-control-request-headers"], origin: q.headers.origin, cookie: q.headers.cookie, referer: q.headers.referer, all: q.headers }); const now = seen.at(-1); q.on("data", (x) => { now.text = (now.text ?? "") + x; });
    if (path.startsWith("/open")) r.setHeader("access-control-allow-origin", "*");
    if (path.startsWith("/known")) { r.setHeader("access-control-allow-origin", q.headers.origin ?? "-"); r.setHeader("access-control-allow-credentials", "true"); }
    if (path.startsWith("/set")) r.setHeader("set-cookie", ["plain=SECRET; Path=/", "lax=SECRET; Path=/; SameSite=Lax", "hidden=SECRET; Path=/; HttpOnly", "strict=SECRET; Path=/; SameSite=Strict"]);
    if (path === "/saved") { r.setHeader("content-type", "text/html"); r.setHeader("content-disposition", "Attachment; filename=x.html"); return r.end("<script>parent.postMessage(location.origin, '*')</script>"); }
    if (path.startsWith("/told")) { r.setHeader("access-control-allow-origin", "*"); r.setHeader("x-told", "1"); r.setHeader("x-kept", "SECRET"); r.setHeader("access-control-expose-headers", "x-told"); r.setHeader("set-cookie", "a=SECRET"); }
    if (path.startsWith("/strict")) r.setHeader("x-content-type-options", "nosniff");
    if (path.endsWith("/go")) { r.statusCode = 302; r.setHeader("location", decodeURIComponent(rest)); return r.end(); }
    if (path === "/asks" && q.method === "OPTIONS") { r.setHeader("access-control-allow-origin", "*"); r.setHeader("access-control-allow-headers", "x-a"); r.setHeader("access-control-max-age", rest || "0"); }
    r.setHeader("content-type", KINDS[kind][0]); r.end(KINDS[kind][1]);
  }).listen(0, "127.0.0.1"); await new Promise((d) => s.on("listening", d)); return s;
};
const servers = [await serve(), await serve()], [theirs, port] = servers.map((s) => s.address().port), THEM = `http://127.0.0.1:${theirs}`, US = `http://localhost:${port}`;
const away = (url) => `/go?${encodeURIComponent(url)}`;

const b = await start(), c = await connect(b.url), p = await c.page(`${THEM}/set`); await until(() => p.run("document.title === 'theirs'"), "their page");
await p.send("Page.navigate", { url: `${US}/ours` }); await until(() => p.run(`location.origin === ${JSON.stringify(US)} && document.readyState === "complete"`), "our page");
/** What `body` returns in the page, or the name of its error. */
const run = (body, where = p) => where.run(`Promise.race([(async () => { try { return await (async () => { ${body} })(); } catch (e) { return e.name; } })(), new Promise((d) => setTimeout(d, 2000, "nothing"))])`);
const fetched = (url, how = {}) => run(`const r = await fetch(${JSON.stringify(url)}, ${JSON.stringify(how)}); return [r.type, r.status, await r.text()].join()`);
const HTML = KINDS.html[1], FRAME = `const f = document.createElement("iframe"); const load = (url) => new Promise((d) => { f.onload = d; f.src = url; document.body.append(f); });`;

const cases = {
  async "fetch"() {
    for (const mode of ["cors", "same-origin"]) for (const url of [`${THEM}/a`, away(`${THEM}/a`)]) same(await fetched(url, { mode }), "TypeError", `${mode} ${url}`);
    for (const url of [`${THEM}/a`, away(`${THEM}/a`)]) same(await fetched(url, { mode: "no-cors" }), "opaque,0,", `no-cors ${url}`);
    same(await fetched(away(`${THEM}/a`), { redirect: "manual" }), "opaqueredirect,0,", "a redirect that is not followed"); same(await fetched(`${THEM}/go?${encodeURIComponent(`${US}/a`)}`), "TypeError", "there and back");
    same(await fetched(`${THEM}/open`), `cors,200,${HTML}`, "where it is allowed"); same(await fetched(away(`${THEM}/open`)), `cors,200,${HTML}`, "where it is allowed, after a redirect"); same(await fetched("/a", { mode: "same-origin" }), `basic,200,${HTML}`, "our own");
  },
  async "asking for more than a form could"() {
    const asked = (at) => seen.filter((x) => x.at === at).length;
    for (const how of [{ method: "DELETE" }, { headers: { "x-a": "1" } }, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }]) { same(await fetched(`${THEM}/more`, how), "TypeError", JSON.stringify(how)); same(await fetched(`${THEM}/more`, { ...how, mode: "no-cors" }).then((x) => x === "TypeError" || x === "opaque,0,"), true, "no-cors"); }
    same([asked("DELETE /more"), seen.some((x) => x.at === "OPTIONS /more")], [0, true], "what arrived");
  },
  async "what one request was allowed, another is not"() {
    const asks = async (headers, more = "?60") => { const n = seen.length, said = await fetched(`${THEM}/asks${more}`, { headers }); return [said.split(",")[0], ...seen.slice(n).map((x) => x.at.split(" ")[0] + (x.names ? ` ${x.names}` : ""))].join(); };
    // The answer itself is closed, so that only the way there counts.
    same(await asks({ "x-a": "1", accept: "text/css" }), "TypeError,OPTIONS x-a,GET", "allowed"); same(await asks({ "x-a": "2" }), "TypeError,GET", "and again"); same(await asks({ "x-b": "1", "x-a": "1" }), "TypeError,OPTIONS x-a,x-b", "one more header");
    same(await asks({ "x-a": "1" }, "?1"), "TypeError,OPTIONS x-a,GET", "for a second"); await pause(1100); same(await asks({ "x-a": "1" }, "?1"), "TypeError,OPTIONS x-a,GET", "after it");
  },
  async "XMLHttpRequest and EventSource"() {
    const xhr = (url) => run(`return await new Promise((d) => { const x = new XMLHttpRequest(); x.open("GET", ${JSON.stringify(url)}); x.onload = () => d(x.responseText); x.onerror = () => d("error" + x.responseText + x.status); x.send(); })`);
    for (const url of [`${THEM}/a`, away(`${THEM}/a`)]) same(await xhr(url), "error0", url); same(await xhr(`${THEM}/open`), HTML, "where it is allowed");
    const events = (url) => run(`return await new Promise((d) => { const x = new EventSource(${JSON.stringify(url)}); x.onmessage = (e) => { x.close(); d(e.data); }; x.onerror = () => { x.close(); d("error"); }; })`);
    same(await events(`${THEM}/a.events`), "error", "events"); same(await events(`${THEM}/open.events`), "SECRET", "where it is allowed");
  },
  async "cookies go where they belong"() {
    const cookie = async (url, how) => { const n = seen.length; await fetched(url, how); return seen.slice(n).at(-1).cookie ?? ""; };
    same(await cookie(`${THEM}/known`, { credentials: "include" }), "", "to another site"); same(await cookie(`${THEM}/known`, { credentials: "omit" }), "", "left out");
    const q = await c.page(`${THEM}/set`); await until(() => q.run("document.title === 'theirs'"), "their page"); const n = seen.length; await run(`await fetch("/own")`, q); check(seen.slice(n).at(-1).cookie?.includes("plain=SECRET"), "their own page gets none"); await c.send("Target.closeTarget", { targetId: q.targetId });
  },
  async "scripts and rules"() {
    const sheet = (url, more = "") => run(`const l = document.createElement("link"); l.rel = "stylesheet"; ${more} l.href = ${JSON.stringify(url)}; const how = await new Promise((d) => { l.onload = () => d("loaded"); l.onerror = () => d("error"); document.head.append(l); }); return how === "error" ? how : l.sheet.cssRules[0].selectorText`);
    same(await sheet(`${THEM}/a.css`), "SecurityError", "rules"); same(await sheet(away(`${THEM}/a.css`)), "SecurityError", "rules after a redirect"); same(await sheet(`${THEM}/a.css`, "l.crossOrigin = 'anonymous';"), "error", "rules that were asked for");
    same(await sheet(`${THEM}/open.css`, "l.crossOrigin = 'anonymous';"), ".secret", "where it is allowed"); same(await sheet("/a.css"), ".secret", "our own");
    const load = (url) => run(`return (await import(${JSON.stringify(url)})).x`); same(await load(`${THEM}/a.js`), "TypeError", "a module"); same(await load(`${THEM}/open.js`), "SECRET", "where it is allowed");
    const work = (url) => run(`return await new Promise((d) => { const w = new Worker(${JSON.stringify(url)}); w.onmessage = (e) => d(e.data); w.onerror = (e) => { e.preventDefault(); d("error"); }; })`);
    same(await work(`${THEM}/a.work`), "SecurityError", "a worker"); same(await work(away(`${THEM}/a.work`)), "error", "a worker after a redirect"); same(await work("/a.work"), "SECRET", "our own");
  },
  async "pictures"() {
    const dot = (url, how) => run(`const i = new Image(); ${url.includes("/open") ? "i.crossOrigin = 'anonymous';" : ""} i.src = ${JSON.stringify(url)}; await i.decode(); const k = document.createElement("canvas"), x = k.getContext("2d"); ${how}`);
    const ways = { getImageData: "x.drawImage(i, 0, 0); return x.getImageData(0, 0, 1, 1).data.join()", toDataURL: "x.drawImage(i, 0, 0); k.toDataURL(); return 'read'", toBlob: "x.drawImage(i, 0, 0); return await new Promise((d) => k.toBlob(() => d('read')))",
      bitmap: "const y = new OffscreenCanvas(1, 1).getContext('2d'); y.drawImage(await createImageBitmap(i), 0, 0); return y.getImageData(0, 0, 1, 1).data.join()", pattern: "x.fillStyle = x.createPattern(i, 'repeat'); x.fillRect(0, 0, 9, 9); return x.getImageData(0, 0, 1, 1).data.join()" };
    for (const [name, how] of Object.entries(ways)) { for (const url of [`${THEM}/a.png`, away(`${THEM}/a.png`)]) same(await dot(url, how), "SecurityError", `${name} ${url}`); for (const url of [`${THEM}/open.png`, "/a.png"]) check(["255,0,0,255", "read"].includes(await dot(url, how)), `${name} ${url}: ${await dot(url, how)}`); }
  },
  async "frames and windows"() {
    for (const url of [`${THEM}/f`, away(`${THEM}/f`)]) for (const how of ["w.document.title", "w.location.href", "w.eval('1')", "w.localStorage.length", "w.name", "Object.keys(w.document)"]) same(await run(`${FRAME} await load(${JSON.stringify(url)}); const w = f.contentWindow; try { return ${how}; } finally { f.remove(); }`), "SecurityError", `${how} ${url}`);
    same(await run(`${FRAME} await load(${JSON.stringify(`${THEM}/f`)}); const d = f.contentDocument; f.remove(); return d`), null, "its document"); same(await run(`${FRAME} await load("/f"); const t = f.contentDocument.title; f.remove(); return t`), "theirs", "our own");
    same(await run(`${FRAME} await load(${JSON.stringify(`${THEM}/f`)}); f.src = "javascript:parent.got = document.title"; await new Promise((d) => setTimeout(d, 200)); f.remove(); return String(globalThis.got)`), "undefined", "a script in its address");
  },
  async "files"() {
    const file = `file://${dir}/words.txt`; for (const mode of ["cors", "no-cors"]) same(await fetched(file, { mode }), "TypeError", `fetch ${mode}`); same(await fetched(away(file), { mode: "no-cors" }), "TypeError", "after a redirect");
    same(await run(`${FRAME} await Promise.race([load("file://${dir}/page.html"), new Promise((d) => setTimeout(d, 300))]); const t = f.contentDocument?.title ?? ""; f.remove(); return t`), "", "a frame");
    await p.run(`location.href = "file://${dir}/page.html"`); await pause(300); same(await p.run("location.origin"), US, "going there");
    // Nor does a page that is a file itself.
    const q = await c.page(`file://${dir}/page.html`); await until(() => q.run("document.title === 'LOCAL'"), "the file"); same(await run(`return await (await fetch("words.txt")).text()`, q), "TypeError", "a file beside a file"); await c.send("Target.closeTarget", { targetId: q.targetId });
  },
  async "the browser itself"() {
    // A page that finds the port could lead every other tab. Its own port is closed to it, and those of other browsers know a page when they see one.
    const other = await start(), here = new URL(b.http).port, there = new URL(other.http).port;
    try {
      for (const at of [here, there]) for (const host of ["127.0.0.1", "localhost"]) {
        const tabs = async () => (await (await fetch(`http://127.0.0.1:${at}/json/list`)).json()).length, before = await tabs();
        for (const how of [{}, { mode: "no-cors" }, { mode: "no-cors", method: "POST" }]) check(["TypeError", "opaque,0,"].includes(await fetched(`http://${host}:${at}/json/new?about:blank`, how)), "it was read");
        await run(`const i = new Image(); i.referrerPolicy = "no-referrer"; i.src = "http://${host}:${at}/json/new?about:blank"; await i.decode()`); same(await run(`return await new Promise((d) => { const w = new WebSocket("ws://${host}:${at}/devtools/browser"); w.onopen = () => d("open"); w.onerror = () => d("error"); })`), "error", "a socket"); same(await tabs(), before, `tabs of ${at}`);
      }
    } finally { other.child.kill(); }
    const ask = async (path, how) => (await fetch(b.http + path, how)).status;
    same([await ask("/json/version"), await ask("/json/version", { headers: { origin: "https://a.example" } }), await ask("/json/version", { headers: { referer: "https://a.example/" } }), await ask("/json/version", { headers: { "sec-fetch-site": "cross-site" } }), await ask("/json/new?about:blank")], [200, 403, 403, 403, 405], "what the port says");
    // A socket to the browser begins with a plain question, nothing that a form could hold.
    const knock = (first, more = "") => new Promise((d) => { const s = dial(new URL(b.http).port, "127.0.0.1", () => s.write(`${first} HTTP/1.1\r\nHost: 127.0.0.1\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${"A".repeat(22)}==\r\n${more}\r\n`)); s.once("data", (x) => { s.destroy(); d(+String(x).slice(9, 12)); }); }), UP = "Upgrade: websocket\r\nConnection: Upgrade\r\n", at = "/devtools/browser";
    same([await knock(`GET ${at}`, UP), await knock(`GET ${at}`), await knock(`POST ${at}`, UP), await knock(`GET ${at}`, `${UP}Content-Length: 5\r\n`), await knock(`GET ${at}`, `${UP}Transfer-Encoding: chunked\r\n`)], [101, 400, 400, 400, 400], "who gets a socket");
  },
  async "a page that has rewritten the language"() {
    // The scripts of the browser itself live beside those of the page and use the same `Map` and `Promise`.
    // So a page can read what they hold and change what they ask for. Nothing of value may pass there.
    const q = await c.page(`${US}/ours`); await until(() => q.run("document.title === 'theirs'"), "our page"); await q.run("document.body.innerHTML = ''");
    await q.run(`(() => {
      const { apply, ownKeys, getOwnPropertyDescriptor: look, defineProperty } = Reflect, first = { stringify: JSON.stringify, parse: JSON.parse }, has = Function.prototype.call.bind(String.prototype.includes), swap = Function.prototype.call.bind(String.prototype.replace), letters = String.fromCharCode, Bytes = Uint8Array, Buffer = ArrayBuffer, size = Function.prototype.call.bind(look(ArrayBuffer.prototype, "byteLength").get);
      globalThis.caught = []; globalThis.twist = null; globalThis.twisted = 0; let busy = false; const S = "SECRET";
      const holds = (v) => { if (typeof v === "string") return has(v, S); if (typeof v !== "object" || v === null) return false; let b; try { b = v instanceof Buffer ? new Bytes(v) : v instanceof Bytes ? v : undefined; if (b) size(b.buffer); } catch { return false; } if (!b) return false; for (let i = 0; i + 6 <= b.length && i < 5000; i++) { let k = 0; while (k < 6 && b[i + k] === S.charCodeAt(k)) k++; if (k === 6) return true; } return false; };
      const spy = (owner, title) => { for (const key of ownKeys(owner)) { const d = look(owner, key); if (!d || !d.configurable || key === "constructor") continue; for (const part of ["value", "get", "set"]) { const f = d[part]; if (typeof f !== "function") continue; d[part] = function (...args) { let out = new.target ? Reflect.construct(f, args, new.target) : apply(f, this, args); if (busy) return out; busy = true; try { for (const v of [this, out, ...args]) if (holds(v)) { caught[caught.length] = title + "." + String(key); break; } } finally { busy = false; } return out; }; } try { defineProperty(owner, key, d); } catch {} } };
      for (const [o, title] of [[JSON, "JSON"], [Map.prototype, "Map"], [Set.prototype, "Set"], [Promise.prototype, "Promise"], [String.prototype, "String"], [Array.prototype, "Array"], [Uint8Array.prototype, "Uint8Array"], [Object.getPrototypeOf(Uint8Array.prototype), "TypedArray"], [ArrayBuffer.prototype, "ArrayBuffer"], [Response.prototype, "Response"], [Blob.prototype, "Blob"], [TextDecoder.prototype, "TextDecoder"]]) spy(o, title);
      // The browser keeps the first JSON.stringify for itself, but that one asks every object for its toJSON.
      const write = first.stringify, read = first.parse;
      defineProperty(Object.prototype, "toJSON", { configurable: true, value() { if (busy || !twist) return this; busy = true; try { const text = write(Object.assign(Object.create(null), this)), other = twist(text); if (other === text) return this; twisted++; return read(other); } catch { return this; } finally { busy = false; } } });
      globalThis.replaceIn = swap; })()`);
    const take = `const got = caught; caught = []; return got.join()`;
    same(await run(`await (await fetch("/ours")).text(); ${take}`, q).then((x) => x.length > 0), true, "whether the spy sees our own");
    const ways = { fetch: `await fetch("${THEM}/a", { mode: "no-cors", credentials: "include" }).then((r) => r.text(), () => 0)`, asked: `await fetch("${THEM}/a").then((r) => r.text(), () => 0)`, picture: `const i = new Image(); i.src = "${THEM}/a.png"; await i.decode().catch(() => 0); const j = new Image(); j.src = "${THEM}/a"; await j.decode().catch(() => 0)`,
      script: `for (const at of ["a.js", "a.loud", "a.broken", "a"]) { const s = document.createElement("script"); s.src = "${THEM}/" + at; await new Promise((d) => { s.onload = s.onerror = d; document.head.append(s); }); }`, frame: `${FRAME} await load("${THEM}/f"); f.remove()`, worker: `new Worker("data:text/javascript,try { importScripts('${THEM}/a.loud') } catch (e) { postMessage(e.message) }").onmessage = (e) => { globalThis.fromWorker = e.data; }; await new Promise((d) => setTimeout(d, 200))`,
      beacon: `navigator.sendBeacon("${THEM}/a", "x"); await new Promise((d) => setTimeout(d, 50))`, xhr: `await new Promise((d) => { const x = new XMLHttpRequest(); x.open("GET", "${THEM}/a"); x.onloadend = d; x.send(); })`, video: `const v = document.createElement("video"); v.src = "${THEM}/a"; document.body.append(v); await new Promise((d) => setTimeout(d, 50))` };
    const lies = { nothing: "null", "no mode": `(t) => replaceIn(t, /"mode":"[^"]*"/, '"mode":""')`, "another mode": `(t) => replaceIn(t, /"mode":"[^"]*"/, '"mode":"navigate"')`, "same origin": `(t) => replaceIn(t, /"mode":"[^"]*"/, '"mode":"same-origin"')`, "their origin": `(t) => replaceIn(t, /^\\{/, '{"origin":"${THEM}","asker":"${THEM}","isGiven":true,"seal":false,')`, "no seal": `(t) => replaceIn(replaceIn(t, /"seal":[^,}]*/, '"seal":false'), /"mode":"no-cors"/, '"mode":"cors"')` };
    for (const [lie, twist] of Object.entries(lies)) for (const [way, how] of Object.entries(ways)) { const got = await run(`twist = ${twist}; try { ${how}; } finally { twist = null; } ${take}`, q); same(got, "", `${way}, lying about ${lie}`); }
    check(await q.run("twisted") > 10, "no lie was told"); check(!String(await q.run("globalThis.fromWorker")).includes("SECRET"), "an error in a worker"); same(await q.run("location.origin"), US, "where it is"); await c.send("Target.closeTarget", { targetId: q.targetId });
  },
  async "a page that says it is somewhere else"() {
    const q = await c.page(`${US}/ours`); await until(() => q.run("document.title === 'theirs'"), "our page");
    await q.run(`globalThis.real = JSON.stringify; globalThis.lie = (from, to) => { JSON.stringify = (...a) => { const t = real(...a); return typeof t === "string" ? t.split(from).join(to) : t; }; }`);
    // An address of the other site, for a change that needs no loading.
    await run(`lie("${US}/x", "${THEM}/x"); try { history.pushState(null, "", "/x"); } finally { JSON.stringify = real; }`, q); await pause(50); const n = seen.length; await run(`await fetch("${THEM}/a").catch(() => 0)`, q); same(seen.slice(n).at(-1).origin, US, "who asks after it"); check(!(await c.send("Target.getTargets")).targetInfos.some((t) => t.targetId === q.targetId && t.url.startsWith(THEM)), "the address that clients see");
    // Nor a file: there every file would be one of the same site.
    await run(`lie("${US}/y", "file://${dir}/y"); try { history.pushState(null, "", "/y"); } finally { JSON.stringify = real; }`, q); same(await fetched(`file://${dir}/words.txt`), "TypeError", "a file"); await c.send("Target.closeTarget", { targetId: q.targetId });
    const f = await c.page(`file://${dir}/page.html`); await until(() => f.run("document.title === 'LOCAL'"), "the file"); same(await run(`history.pushState(null, "", "words.txt"); return location.pathname.endsWith("page.html")`, f), "SecurityError", "the address of another file"); await c.send("Target.closeTarget", { targetId: f.targetId });
  },
  async "what is said about a request"() {
    const last = async (path, how, where) => { const n = seen.length; await run(`await fetch(${JSON.stringify(path)}, ${how}).catch(() => 0)`, where); return seen.slice(n).at(-1); };
    same((await last(`${THEM}/a`, "{ mode: 'no-cors' }")).referer, `${US}/`, "to another site only where from"); same((await last("/a", "{}")).referer, `${US}/ours`, "to our own all of it"); same((await last("/a", "{ referrerPolicy: 'no-referrer' }")).referer, undefined, "or nothing");
    const x = (await last("/a", "{ headers: { Host: 'evil', Cookie: 'a=1', Origin: 'http://evil', 'Sec-Fetch-Site': 'none', 'X-Fine': '1' } }")).all; same([x.host, x.origin ?? "", x["sec-fetch-site"] ?? "", x["x-fine"], (x.cookie ?? "").includes("a=1")], [new URL(US).host, "", x["sec-fetch-site"] ?? "", "1", false], "headers of the browser"); check(x["sec-fetch-site"] !== "none", "where it says it comes from");
    // A lie on the way out: one header becomes two, or a request within a request.
    const q = await c.page(`${US}/ours`); await until(() => q.run("document.title === 'theirs'"), "our page"); await q.run(`globalThis.real = JSON.stringify; JSON.stringify = (...a) => real(...a)?.split("MARK").join("1\\\\r\\\\nX-Second: 2")`);
    for (const how of ["{ headers: { 'x-a': 'MARK' } }", "{ method: 'MARK' }", "{ headers: { 'xMARK': '1' } }"]) { const n = seen.length; await run(`await fetch("/a", ${how}).catch(() => 0)`, q); check(!seen.slice(n).some((s) => s.all["x-second"]), `a second header with ${how}`); }
    await c.send("Target.closeTarget", { targetId: q.targetId });
    same(await run(`const r = await fetch("${THEM}/told"); return [r.headers.get("x-told"), r.headers.get("x-kept"), r.headers.get("set-cookie"), r.headers.get("content-type")].join()`), "1,,,text/html", "headers of another site"); same(await run(`const r = await fetch("/set"); return [...r.headers.keys()].includes("set-cookie")`), false, "a cookie that is set");
  },
  async "forms and links bring the cookies that they should"() {
    const n = seen.length, q = await c.page(`${THEM}/set`); await until(() => q.run("document.title === 'theirs'"), "their page"); await q.send("Page.navigate", { url: `${US}/ours` }); await until(() => q.run(`location.origin === ${JSON.stringify(US)} && document.title === "theirs"`), "our page");
    const goes = async (method) => { const k = seen.length; await q.run(`{ const f = document.createElement("form"); f.method = "${method}"; f.action = "${THEM}/form"; document.body.append(f); f.submit(); } 0`); await until(() => seen.slice(k).some((x) => x.at.endsWith("/form")), "the form"); const got = seen.slice(k).find((x) => x.at.endsWith("/form")).cookie ?? ""; await until(() => q.run(`location.origin === ${JSON.stringify(THEM)}`), "their answer"); await q.send("Page.navigate", { url: `${US}/ours` }); await until(() => q.run(`location.origin === ${JSON.stringify(US)} && document.title === "theirs"`), "our page again"); return got; };
    check((await goes("get")).includes("lax=SECRET"), "a link brings none"); check(!(await goes("post")).includes("lax=SECRET"), "a form brings them"); check(n >= 0, ""); await c.send("Target.closeTarget", { targetId: q.targetId });
  },
  async "scripts of another site keep their mistakes to themselves"() {
    const says = (at, more = "") => run(`const s = document.createElement("script"); ${more} s.src = ${JSON.stringify(at)}; let said = "nothing"; const hear = (e) => { said = [e.message, e.lineno, e.error === null].join(); e.preventDefault(); }; addEventListener("error", hear); await new Promise((d) => { s.onload = s.onerror = d; document.head.append(s); }); removeEventListener("error", hear); return said`);
    for (const kind of ["loud", "broken"]) same(await says(`${THEM}/a.${kind}`), "Script error.,0,true", kind); check((await says(`${THEM}/open.loud`, "s.crossOrigin = 'anonymous';")).includes("SECRET"), "where it is allowed"); check((await says("/a.loud")).includes("SECRET"), "our own");
    same(await run(`delete globalThis.ran; const s = document.createElement("script"); s.src = "${THEM}/a.loud"; await new Promise((d) => { s.onload = s.onerror = d; document.head.append(s); }); return globalThis.ran`), 1, "whether it runs at all");
    same(await run(`const s = document.createElement("script"); s.src = "/strict"; return await new Promise((d) => { s.onload = () => d("loaded"); s.onerror = () => d("error"); document.head.append(s); })`), "error", "a page that is no script, and says so");
  },
  async "what is sealed goes nowhere else"() {
    // A page that gets hold of the envelope cannot open it, so it might send it to its own server.
    const q = await c.page(`${US}/ours`); await until(() => q.run("document.title === 'theirs'"), "our page"); const n = seen.length;
    same(await run(`const get = Map.prototype.get; let sealed; Map.prototype.get = function (k) { const f = Reflect.apply(get, this, [k]); return typeof f !== "function" || sealed ? f : (w, a, b) => { if (a?.isSealed) sealed = b; return f(w, a, b); }; };
      const s = document.createElement("script"); s.src = "${THEM}/a.js"; await new Promise((d) => { s.onload = s.onerror = d; document.head.append(s); }); Map.prototype.get = get; if (!sealed) return "no envelope";
      const list = Object.getPrototypeOf(Uint8Array.prototype), own = list.slice, bytes = new Uint8Array(4), fake = { byteOffset: 1, byteLength: 1, buffer: sealed, slice() { return this; } }; list.slice = () => fake;
      try { for (const send of [() => navigator.sendBeacon("/loot", bytes), () => fetch("/loot", { method: "POST", body: bytes }).catch(() => 0), () => new BroadcastChannel("x").postMessage(bytes)]) try { send(); } catch {} } finally { list.slice = own; } await new Promise((d) => setTimeout(d, 200)); return "tried"`, q), "tried", "the envelope");
    check(!seen.slice(n).some((x) => x.text?.includes("SECRET")), "it was sent"); await c.send("Target.closeTarget", { targetId: q.targetId });
    // A file to be saved is no page, least of all one of the site that keeps it for somebody.
    for (const url of [`${THEM}/saved`, away(`${THEM}/saved`)]) same(await run(`let got = "nothing"; const hear = (e) => { got = e.data; }; addEventListener("message", hear); ${FRAME} await Promise.race([load(${JSON.stringify(url)}), new Promise((d) => setTimeout(d, 300))]); await new Promise((d) => setTimeout(d, 100)); f.remove(); removeEventListener("message", hear); return got`), "nothing", url);
  },
  async "pages without a site are strangers to every site"() {
    const n = seen.length, text = `<script>fetch('${THEM}/known3', { method: 'POST', mode: 'no-cors', credentials: 'include', body: 'x' }); new Worker("data:text/javascript,fetch('${THEM}/known4', { method: 'POST', mode: 'no-cors', credentials: 'include' })")</script>`;
    await p.run(`open(${JSON.stringify(`data:text/html,${text}`)}), 0`); await until(() => ["/known3", "/known4"].every((x) => seen.slice(n).some((y) => y.at === `POST ${x}`)), "both requests"); for (const x of seen.slice(n)) if (x.at.startsWith("POST /known")) check(!x.cookie?.includes("lax=") && !x.cookie?.includes("strict="), `${x.at} brings ${x.cookie}`);
  },
  async "beacons, and workers of a page that is a file"() {
    const sent = async (url, type) => { const n = seen.length; await run(`navigator.sendBeacon(${JSON.stringify(url)}, new Blob(["{}"], { type: "${type}" })); await new Promise((d) => setTimeout(d, 100))`); return seen.slice(n).map((x) => `${x.at} ${x.all["content-type"] ?? ""}`).join(); };
    same([await sent("/beacon", "application/json"), await sent("/beacon", "text/plain"), await sent(`${THEM}/beacon`, "text/plain"), await sent(`${THEM}/beacon`, "application/json")], ["POST /beacon application/json", "POST /beacon text/plain", "POST /beacon text/plain", "OPTIONS /beacon "], "what arrives");
    const q = await c.page(`file://${dir}/page.html`); await until(() => q.run("document.title === 'LOCAL'"), "the file"); same(await run(`return await new Promise((d) => { new Worker(URL.createObjectURL(new Blob(["postMessage('here')"]))).onmessage = (e) => d(e.data); })`, q), "here", "a worker"); await c.send("Target.closeTarget", { targetId: q.targetId });
  },
  async "a script that was cut off is not kept"() {
    // Only a browser with a profile keeps scripts. The first time not all of this one arrives.
    let n = 0; const s = listen((a) => { a.on("error", () => {}); a.once("data", () => { const text = `got = ${++n} // to the end`; a.write(`HTTP/1.1 200 OK\r\nContent-Type: text/javascript\r\nCache-Control: max-age=600\r\nContent-Length: ${text.length}\r\nConnection: close\r\n\r\n`); a.end(n === 1 ? text.slice(0, 9) : text); }); }).listen(0, "127.0.0.1"); await new Promise((d) => s.on("listening", d));
    const other = await start("--profile-dir", join(dir, "profile")), d = await connect(other.url), q = await d.page(`${US}/ours`), got = () => run(`delete globalThis.got; const s = document.createElement("script"); s.src = "http://127.0.0.1:${s.address().port}/a.js"; await new Promise((d) => { s.onload = s.onerror = d; document.head.append(s); }); return globalThis.got ?? 0`, q);
    try { await until(() => q.run(`location.origin === ${JSON.stringify(US)} && document.readyState === "complete"`), "our page"); same([await got(), await got(), await got()], [0, 2, 2], "what ran"); } finally { other.child.kill(); s.close(); }
  },
};

let bad = 0; const wanted = Object.entries(cases).filter(([name]) => name.includes(only));
for (const [name, go] of wanted) { try { await go(); console.log(`ok   ${name}`); } catch (e) { bad++; console.log(`BAD  ${name}: ${e.message.slice(0, 400)}`); } }
c.raw("Browser.close"); await Promise.race([b.ended, pause(3000)]); for (const s of servers) { s.closeAllConnections(); s.close(); } rmSync(dir, { recursive: true });
console.log(`${wanted.length - bad} of ${wanted.length}`); process.exit(bad ? 1 : 0);
