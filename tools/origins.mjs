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

// A style sheet with something of everything, which brings another one along.
KINDS.looks = ["text/css", `@import "b.more" layer(SECRET-first); .a { margin: 0 auto; padding: 4px 8px; border: 2px solid red; background: #123 url(x.png) no-repeat; width: 200px } .b { font: italic bold 20px/2 serif } .c { display: flex; gap: 10px; flex: 1 1 30px } .d { inset: 3px; position: absolute; width: 20px; height: 20px }
  @media (min-width: 600px) { .e { color: rgb(1, 2, 3) } } @media (max-width: 600px) { .e { width: 10px } } @media only screen and (min-width: 600px) { .f { width: 77px } } @supports (display: grid) { .g { width: 66px } } @keyframes k { to { opacity: .5 } } .h { animation: k 1ms forwards }
  @layer SECRET-x { .i { width: 55px; font-size: 5px } } .j { grid-area: a; transition: opacity 1s; border-radius: 5px 6px; overflow: hidden; text-decoration: underline; list-style: none } .k { --SECRET-v: 44px; width: var(--SECRET-v) } .l { & span { color: rgb(9, 9, 9) } } .m { margin-inline: 7px; padding-block: 3px } @container (min-width: 1px) { .o { width: 33px } } .p { -webkit-box-shadow: 0 0 1px red; WIDTH: 22px } .SECRET { color: red }
  @property --SECRET-q { syntax: "<length>"; inherits: false; initial-value: 21px } .q { width: var(--SECRET-q) }`];
KINDS.more = ["text/css", `.i { font-size: 9px } .n { width: 99px } .a { width: 1px } .SECRET-more { color: red }`];

const seen = [];
/** `/x.css` is a file of that kind, `/open.css` one that everybody may read, `/go?URL` sends the browser on, and `/say?N` is a page that `say` was given. */
const said = [];
const serve = async () => {
  const s = createServer((q, r) => {
    const [path, rest = ""] = q.url.split("?"), kind = path.split(".")[1] ?? "html"; seen.push({ at: `${q.method} ${path}`, names: q.headers["access-control-request-headers"], origin: q.headers.origin, cookie: q.headers.cookie, referer: q.headers.referer, all: q.headers }); const now = seen.at(-1); q.on("data", (x) => { now.text = (now.text ?? "") + x; });
    if (path === "/say") { r.setHeader("content-type", "text/html"); return r.end(said[rest]); }
    if (path.startsWith("/open")) r.setHeader("access-control-allow-origin", "*");
    if (path.startsWith("/known")) { r.setHeader("access-control-allow-origin", q.headers.origin ?? "-"); r.setHeader("access-control-allow-credentials", "true"); }
    if (path.startsWith("/set")) r.setHeader("set-cookie", ["plain=SECRET; Path=/", "lax=SECRET; Path=/; SameSite=Lax", "hidden=SECRET; Path=/; HttpOnly", "strict=SECRET; Path=/; SameSite=Strict"]);
    if (path === "/saved") { r.setHeader("content-type", "text/html"); r.setHeader("content-disposition", "Attachment; filename=x.html"); return r.end("<script>parent.postMessage(location.origin, '*')</script>"); }
    if (path.startsWith("/told")) { r.setHeader("access-control-allow-origin", "*"); r.setHeader("x-told", "1"); r.setHeader("x-kept", "SECRET"); r.setHeader("access-control-expose-headers", "x-told"); r.setHeader("set-cookie", "a=SECRET"); }
    if (path.startsWith("/strict")) r.setHeader("x-content-type-options", "nosniff");
    if (path.endsWith("/go")) { r.statusCode = 302; r.setHeader("location", decodeURIComponent(rest)); return r.end(); }
    if (path === "/asks" && q.method === "OPTIONS") { r.setHeader("access-control-allow-origin", "*"); r.setHeader("access-control-allow-headers", "x-a"); r.setHeader("access-control-max-age", rest || "0"); }
    r.setHeader("content-type", (KINDS[kind] ?? KINDS.html)[0]); r.end((KINDS[kind] ?? KINDS.html)[1]);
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

/** The address of a page with that text. */
const say = (site, text) => `${site}/say?${said.push(text) - 1}`;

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
    same(await run(`document.cookie = "loose=1; SameSite=None"; document.cookie = "firm=1; SameSite=Lax"; const all = document.cookie; document.cookie = "firm=; Max-Age=0"; return [/loose/.test(all), /firm/.test(all)].join()`), "false,true", "SameSite=None without Secure");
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
      const { apply, ownKeys, getOwnPropertyDescriptor: look, defineProperty } = Reflect, first = { stringify: JSON.stringify, parse: JSON.parse }, has = Function.prototype.call.bind(String.prototype.includes), swap = Function.prototype.call.bind(String.prototype.replace), Bytes = Uint8Array, Buffer = ArrayBuffer, size = Function.prototype.call.bind(look(ArrayBuffer.prototype, "byteLength").get);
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
  async "a style sheet of another site does all it says and tells nothing"() {
    const names = "margin-left padding-left padding-top border-top-width border-top-style border-left-color background-color background-image background-repeat width height color font-size font-style font-weight line-height display column-gap flex-basis flex-grow top left opacity grid-row-start transition-duration border-top-left-radius border-top-right-radius overflow-x text-decoration-line list-style-type box-shadow".split(" ");
    // The listener takes the place of everything that scripts do with texts and lists.
    const listen = `"use strict"; const heard = new Set(); { const { includes } = String.prototype, { apply, ownKeys, construct } = Reflect, had = (v) => typeof v === "string" && apply(includes, v, ["SECRET"]), add = Set.prototype.add, get = Object.getOwnPropertyDescriptor, define = Object.defineProperty, isList = Array.isArray;
      for (const C of [String, Array, RegExp, Map, Set, WeakMap, Object, JSON, Function]) for (const o of [C, C.prototype]) if (o) for (const k of ownKeys(o)) { const d = get(o, k); if (typeof d.value !== "function" || k === "constructor" || !d.configurable || (o === Function.prototype && k !== "call" && k !== "apply" && k !== "bind")) continue; const f = d.value;
        define(o, k, { ...d, value: function (...a) { let hit = had(this); for (let i = 0; i < a.length; i++) hit ||= had(a[i]); if (isList(this)) for (let i = 0; i < this.length; i++) hit ||= had(this[i]); if (hit) apply(add, heard, ["" + (typeof k === "symbol" ? "symbol" : k)]); return new.target ? construct(f, a, new.target) : apply(f, this, a); } }); } }`;
    const look = async (site, listens) => {
      const q = await c.page(say(US, `<!doctype html><style>div { height: 10px }</style><script>document.createElementNS(null, "x"); ${listens ? listen : "const heard = new Set();"}</script><link rel="stylesheet" href="${site}/a.looks"><div style="container-type: inline-size"><div class="o"></div></div>${[..."abcdefghijklmnpq"].map((x) => `<div class="${x}">${x === "l" ? "<span>s</span>" : ""}</div>`).join("")}<title>done</title>`));
      await until(() => q.run("document.title === 'done' && document.readyState === 'complete'"), "the page"); const found = JSON.parse(await q.run(`JSON.stringify([...document.querySelectorAll("div, span")].map((e) => { const s = getComputedStyle(e); return [e.className, ...${JSON.stringify(names)}.map((n) => s.getPropertyValue(n))]; }))`));
      const more = await q.run(`{ let how; try { how = document.styleSheets[1].cssRules.length; } catch (e) { how = e.name; } [how, ...heard].join() }`); await c.send("Target.closeTarget", { targetId: q.targetId }); return [found, more];
    };
    const [[near], [far, rules], [, ours], [heardFar, theirs]] = [await look(US, false), await look(THEM, false), await look(US, true), await look(THEM, true)];
    const plain = (all) => all.map((x) => x.map((v) => v.replace(THEM, US)).join(" | ")); near.forEach((x, i) => same(plain(far)[i], plain(near)[i], `.${x[0]}`)); same(plain(heardFar), plain(near), "with a listener");
    same(near.find((x) => x[0] === "n")[1 + names.indexOf("width")], "99px", "what was imported"); same(near.find((x) => x[0] === "i")[1 + names.indexOf("font-size")], "5px", "layers in their order");
    // The page catches the envelope and says that it is the address of another sheet, which would come back with its fonts.
    const q = await c.page(`${US}/ours`); await until(() => q.run("document.title === 'theirs'"), "our page");
    same(await q.run(`(async () => { const { set } = Map.prototype, iterate = Array.prototype[Symbol.iterator]; let sealed, hook, said = ""; const hear = (v) => { if (typeof v === "string" && v.includes("SECRET")) said += v; else if (v instanceof Array) for (let i = 0; i < v.length; i++) hear(v[i]); };
      const add = async (own) => { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "${THEM}/a.looks"; if (own) Object.defineProperty(l, "href", { get: () => own }); let d; const done = new Promise((f) => { d = f; }); l.onload = l.onerror = d; setTimeout(d, 500); document.head.append(l); await done; };
      Map.prototype.set = function (k, f) { return Reflect.apply(set, this, [k, typeof f !== "function" ? f : (w, a, b) => { if (a?.isSealed) sealed ??= b; if (!hook) return f(w, a, b); f("head", { isGood: true, opaque: true, status: 200, headers: [] }); f("end", {}, hook); hook = undefined; }]); };
      await add(); if (!sealed) return "no envelope"; hook = "@font-face { font-family: a; src: url(b) }"; Object.assign(sealed, { startsWith: () => false, split: () => ["x"], toJSON: () => "${THEM}/a.looks" }); Array.prototype[Symbol.iterator] = function () { hear(this); return Reflect.apply(iterate, this, []); };
      try { await add(sealed); document.body.offsetWidth; getComputedStyle(document.body).color; } catch {} Array.prototype[Symbol.iterator] = iterate; Map.prototype.set = set; return said === "" ? "nothing" : said.slice(0, 80); })()`), "nothing", "what the address of a sheet tells"); await c.send("Target.closeTarget", { targetId: q.targetId });
    same(rules, "SecurityError", "the rules"); check(ours.split(",").length > 5, `the listener hears our own sheet: ${ours}`); same(theirs, "SecurityError", "what a listener hears");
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
  async "a frame of another site does not speak for the page around it"() {
    // The outer page has cookies for its own site only. A frame in it that asks there is still a stranger, and so is what stands in that frame.
    const ask = (name) => `<script>fetch("${THEM}/${name}", { mode: "no-cors", credentials: "include" }); parent.postMessage(["${name}", document.cookie], "*")</script>`;
    const q = await c.page(say(THEM, `<script>got = {}; onmessage = (e) => { got[e.data[0]] = e.data[1]; };</script>${ask("own")}<iframe src="${say(US, `${ask("other")}<iframe src="${say(THEM, ask("within"))}"></iframe>`)}"></iframe><iframe sandbox="allow-scripts" src="${say(THEM, `<script>fetch("${THEM}/caged", { mode: "no-cors", credentials: "include" })</script>`)}"></iframe><iframe src="${THEM}/visited"></iframe><iframe sandbox="allow-scripts" src="${THEM}/shown"></iframe><iframe sandbox="allow-scripts" src="${say(THEM, `<script>location = "${THEM}/left"</script>`)}"></iframe><iframe src="${say(US, `<script>location = "${THEM}/sent"</script>`)}"></iframe>`));
    const names = ["own", "other", "within", "caged", "visited", "sent", "shown", "left"], last = (name) => seen.findLast((x) => x.at === `GET /${name}`); await until(() => names.every(last), "all requests");
    same(names.map((name) => /strict=/.test(last(name).cookie)), [true, false, false, false, true, false, true, false], "who got the strict cookie"); same(names.map((name) => /lax=|plain=/.test(last(name).cookie)), [true, false, false, false, true, false, true, false], "and the others"); same(last("caged").referer, undefined, "who a sandbox says it is");
    check((await q.run("got.own")).includes("strict="), "the page itself reads its cookies"); await c.send("Target.closeTarget", { targetId: q.targetId });
  },
  async "a frame in a sandbox has no origin"() {
    const tries = ["localStorage.x", "sessionStorage.x", "document.cookie", "parent.secret", "parent.document", "top.location.href", "indexedDB.open('x').onerror", "(document.cookie = 'mine=1')"].map((t) => `try { ${t}; r.push("reached"); } catch (e) { r.push(e.name); }`).join(" ");
    const tell = (name) => `<script>(async () => { const r = [origin]; ${tries} r.push(await new Promise((d) => { new Worker(URL.createObjectURL(new Blob(["postMessage(origin)"]))).onmessage = (e) => d(e.data); })); r.push(await fetch("${US}/a").then(() => "read", (e) => e.name)); parent.postMessage(["${name}", ...r], "*"); })()</script>`;
    const within = `<iframe src="${say(US, tell("within").replace("parent.post", "top.post"))}"></iframe>`, quoted = (t) => t.replaceAll("&", "&amp;").replaceAll('"', "&quot;"), frames = { "allow-scripts": tell("sealed") + within, "allow-scripts allow-same-origin": tell("open"), "allow-same-origin": tell("mute"), "": tell("shut") };
    const q = await c.page(say(US, `<script>secret = 1; got = {}; onmessage = (e) => { got[e.data[0]] = [e.origin, ...e.data.slice(1)]; };</script>${Object.entries(frames).map(([k, t]) => `<iframe sandbox="${k}" src="${say(US, t)}"></iframe>`).join("")}<iframe sandbox="allow-scripts" srcdoc="${quoted(tell("written"))}"></iframe><iframe src="data:text/html,${encodeURIComponent(tell("data"))}"></iframe><iframe sandbox src="${say(THEM, tell("theirs"))}"></iframe>`));
    await until(() => q.run("Object.keys(got).length >= 5"), "five frames"); await pause(200); const got = await q.run("got"), no = "SecurityError", stranger = ["null", "null", no, no, no, no, no, no, no, no, "null", "TypeError"];
    for (const name of ["sealed", "within", "written", "data"]) same(got[name], stranger, name); same(got.open, [US, US, ...Array(8).fill("reached"), US, "read"], "with its origin"); same(Object.keys(got).length, 5, "none has scripts that may not");
    same(await q.run(`[...document.querySelectorAll("iframe")].map((f) => f.contentDocument !== null).join()`), "false,true,true,false,false,false,false", "what the page around them sees"); await c.send("Target.closeTarget", { targetId: q.targetId });
  },
  async "a message goes to the window it is for, however deep the frames are"() {
    // Four pages of two sites in each other. The innermost one says to each around it how far out that is.
    const hear = (n) => `<script>onmessage = (e) => top.postMessage([${n}, e.data], "*")</script>`, last = `<script>let w = parent; for (let i = 1; i < 4; i++) { w.postMessage(i, "*"); w = w.parent; } parent.postMessage(parent.parent.parent === top && top.parent === top, "*")</script>`;
    const q = await c.page(say(THEM, `<script>got = []; onmessage = (e) => { got.push(e.data); }</script><iframe src="${say(US, `${hear(2)}<iframe src="${say(THEM, `${hear(1)}<iframe src="${say(US, last)}"></iframe>`)}"></iframe>`)}"></iframe>`));
    await until(() => q.run("got.length === 4"), "four messages"); same((await q.run("got")).map(String).sort(), ["1,1", "1,true", "2,2", "3"], "who heard what"); await c.send("Target.closeTarget", { targetId: q.targetId });
  },
  async "nothing gets out of a sandbox"() {
    const quoted = (t) => t.replaceAll("&", "&amp;").replaceAll('"', "&quot;"), BIG = "border: 0; width: 300px; height: 200px", cover = "position: fixed; inset: 0";
    const evil = say(THEM, `<script>top.postMessage("ran as " + origin, "*")</script><button style="${cover}" onclick="top.location = '/gone'">x</button>`), steal = "top.stolen = [origin, top.secret]";
    /** What becomes of a page with that frame when the user presses it: what it heard, whether it stands, and what the frame has asked for. */
    const press = async (frame, more = "") => {
      const n = seen.length, q = await c.page(say(US, `<body style="margin: 0"><script>secret = 1; got = []; onmessage = (e) => got.push(e.data)</script>${frame}${more}`)); await until(() => q.run("document.readyState === 'complete'"), "the page"); await pause(150);
      for (const type of ["mousePressed", "mouseReleased"]) await q.send("Input.dispatchMouseEvent", { type, x: 50, y: 50, button: "left", clickCount: 1 }); await pause(200);
      const out = [await q.run("typeof got === 'undefined' ? 'gone' : got.join()"), await q.run("typeof stolen"), seen.slice(n).filter((x) => / \/(gone|left)/.test(x.at)).length]; await c.send("Target.closeTarget", { targetId: q.targetId }); return out.join("|");
    };
    const written = (cage, text) => `<iframe ${cage} style="${BIG}" srcdoc="${quoted(`<body style="margin: 0">${text}`)}"></iframe>`, inner = `<iframe style="${BIG}" src="${evil}"></iframe>`, calm = "|undefined|0";
    same(await press(written("sandbox", inner)), calm, "no scripts in what is inside either"); same(await press(written(`sandbox="allow-scripts"`, inner)), `ran as null${calm}`, "nor an origin");
    same(await press(written(`sandbox="allow-scripts allow-same-origin"`, inner)), `ran as ${THEM}${calm}`, "nor the right to leave");
    for (const [name, a, asks] of [["a script", `href="javascript:${steal}"`, 0], ["the page", `href="${THEM}/gone" target="_top"`, 0], ["a window", `href="${THEM}/gone" target="_blank"`, 0], ["the frame", `href="${THEM}/left"`, 1]]) same(await press(written("sandbox", `<a ${a} style="${cover}">x</a>`)), `|undefined|${asks}`, `a link for ${name}`);
    same(await press(written("sandbox", `<form action="${THEM}/gone"><button style="${cover}">x</button></form>`)), calm, "a form");
    same(await press(`<iframe src="data:text/html,${encodeURIComponent(`<iframe srcdoc="${quoted(`<script>${steal}</script>`)}"></iframe>`)}"></iframe>`), calm, "a page that is only an address");
    same(await press(`<iframe src="${say(THEM, `<iframe sandbox="allow-scripts allow-top-navigation" src="${say(THEM, "<script>top.location = '/gone'</script>")}"></iframe>`)}"></iframe>`), calm, "a right that was not its own to give");
    same(await press(`<iframe id="f" sandbox srcdoc="${quoted(`<img src="/slow.png" onerror="${steal}">`)}"></iframe>`, `<script>f.onload = () => { f.setAttribute("sandbox", "allow-scripts allow-same-origin"); const i = f.contentDocument?.querySelector("img"); if (i) i.src = "data:,"; }</script>`), calm, "an attribute that changes later");
  },
  async "modules of a frame that goes while they load"() {
    const late = createServer((q, r) => { r.setHeader("access-control-allow-origin", "*"); r.setHeader("content-type", "text/javascript"); if (q.url === "/b.js") r.end("export let b = 1"); else setTimeout(() => r.end("import { b } from './b.js'; top.ran = true"), 250); }).listen(0, "127.0.0.1"); await new Promise((d) => late.on("listening", d)); const at = `http://127.0.0.1:${late.address().port}`;
    const q = await c.page(say(US, `<iframe id="f" src="${say(US, `<script>parent.x = 1</script><script type="module" src="${at}/b.js"></script><script type="module" async src="${at}/a.js"></script>`)}"></iframe><script>setTimeout(() => f.remove(), 150)</script>`)); await pause(500);
    same(await q.run("[typeof ran, 1 + 1].join()"), "undefined,2", "the page goes on"); await c.send("Target.closeTarget", { targetId: q.targetId }); late.closeAllConnections(); late.close();
  },
  async "who may send another window elsewhere"() {
    // A frame may not take the page around it away, except where the user has pressed something. In a sandbox not even then.
    const inner = say(US, `<button style="position: fixed; inset: 0">x</button><script>const go = () => { try { top.location = "/gone"; } catch (e) { parent.postMessage(e.name, "*"); } }; go(); open("/gone", "_top"); document.querySelector("button").onclick = go;</script>`);
    for (const [cage, end] of [["", `${US}/gone`], [`sandbox="allow-scripts"`, "stays"], [`sandbox="allow-scripts allow-top-navigation-by-user-activation"`, `${US}/gone`]]) {
      const q = await c.page(say(THEM, `<body style="margin: 0"><script>got = []; onmessage = (e) => got.push(e.data)</script><iframe ${cage} style="width: 200px; height: 200px; border: 0" src="${inner}"></iframe>`)), here = () => q.run("location.origin + location.pathname");
      await until(() => q.run("got.length > 0"), "the first try"); await pause(150); same([await q.run("got"), await here()], [["SecurityError"], `${THEM}/say`], `${cage} unasked`);
      for (const type of ["mousePressed", "mouseReleased"]) await q.send("Input.dispatchMouseEvent", { type, x: 50, y: 50, button: "left", clickCount: 1 });
      if (end === "stays") { await until(() => q.run("got.length > 1"), "the second try"); same([await q.run("got"), await here()], [["SecurityError", "SecurityError"], `${THEM}/say`], `${cage} pressed`); } else await until(async () => await here() === end, `${cage} pressed`);
      await c.send("Target.closeTarget", { targetId: q.targetId });
    }
    const free = await c.page(say(THEM, `<iframe sandbox="allow-scripts allow-top-navigation" src="${inner}"></iframe>`)); await until(() => free.run("location.href").then((u) => u === `${US}/gone`), "what the sandbox allows"); await c.send("Target.closeTarget", { targetId: free.targetId });
    // A window that somebody has opened may send that page on: so a login comes back.
    const q = await c.page(`${THEM}/a`), back = say(US, `<script>opener.location = "/back"; close()</script>`); await until(() => q.run("document.title === 'theirs'"), "their page"); await q.send("Runtime.evaluate", { expression: `open("${back}"), 0`, userGesture: true }); await until(() => q.run("location.href").then((u) => u === `${US}/back`), "the way back"); await c.send("Target.closeTarget", { targetId: q.targetId });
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
