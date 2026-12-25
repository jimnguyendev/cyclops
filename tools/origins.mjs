// What a page can see of another site: nothing, unless that site says so. Two servers, one of them
// with something to hide, and a page of the other one that tries every way to get at it. Each way is
// also tried where it is allowed, since a browser that loads nothing keeps every secret.
//
//   CYCLOPS=./cyclops node tools/origins.mjs [part of a name]
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as listen } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { check, connect, pause, same, start, until } from "./client.mjs";

const only = process.argv[2] ?? "", dir = mkdtempSync(join(tmpdir(), "cy-origins-"));
writeFileSync(join(dir, "words.txt"), "LOCAL"); writeFileSync(join(dir, "page.html"), "<title>LOCAL</title>");
/** A picture of one red dot. */
const chunk = (name, data) => { const all = Buffer.concat([Buffer.from(name), data]), size = Buffer.alloc(4), sum = Buffer.alloc(4); size.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(all)); return Buffer.concat([size, all, sum]); };
const RED = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", Buffer.from("00000001000000010802000000", "hex")), chunk("IDAT", deflateSync(Buffer.from([0, 255, 0, 0]))), chunk("IEND", Buffer.alloc(0))]);
const KINDS = { css: ["text/css", ".secret { color: red }"], js: ["text/javascript", "export const x = 'SECRET'"], work: ["text/javascript", "postMessage('SECRET')"], png: ["image/png", RED], events: ["text/event-stream", "data: SECRET\n\n"], html: ["text/html", "<title>theirs</title><p>SECRET"] };

const seen = [];
/** `/x.css` is a file of that kind, `/open.css` one that everybody may read, `/go?URL` sends the browser on. */
const serve = async () => {
  const s = createServer((q, r) => {
    const [path, rest = ""] = q.url.split("?"), kind = path.split(".")[1] ?? "html"; seen.push({ at: `${q.method} ${path}`, names: q.headers["access-control-request-headers"], origin: q.headers.origin, cookie: q.headers.cookie });
    if (path.startsWith("/open")) r.setHeader("access-control-allow-origin", "*");
    if (path.startsWith("/known")) { r.setHeader("access-control-allow-origin", q.headers.origin ?? "-"); r.setHeader("access-control-allow-credentials", "true"); }
    if (path.startsWith("/set")) r.setHeader("set-cookie", ["plain=SECRET; Path=/", "lax=SECRET; Path=/; SameSite=Lax"]);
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
