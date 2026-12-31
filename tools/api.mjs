// Pictures and PDFs over HTTP: what `cyclops api` answers, and what it refuses.
//
//   CYCLOPS=./cyclops node tools/api.mjs
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

let bad = 0, all = 0;
const is = (name, got, want) => { all++; if (JSON.stringify(got) === JSON.stringify(want)) return; bad++; console.log(`BAD ${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); };
const site = createServer((q, a) => {
  if (q.url.startsWith("/never")) return;
  // A script on a slow line: it takes longer than a page may take after it is loaded, but it never stops.
  if (q.url === "/drip.js") { let left = 13; a.setHeader("content-type", "text/javascript"); const t = setInterval(() => { a.write("/* */"); if (!--left) { clearInterval(t); a.end("p.textContent = 'all of it'"); } }, 500); return; }
  if (q.url === "/blocked") { a.setHeader("content-type", "text/html"); return a.end(`<script src="/never"></script><p>above</p><script src="/never?2"></script><p id=p>below</p><script>p.textContent += " and more"</script>`); }
  if (q.url === "/half") { a.setHeader("content-type", "text/html"); a.write("<p>first</p>" + " ".repeat(9000)); setTimeout(() => a.write("<script src='/never'></script><p>second</p>"), 300); return; }
  if (q.url === "/slowly" || q.url === "/stuck") { a.setHeader("content-type", "text/html"); return a.end(`<p id=p>nothing</p><script>onload = () => { const s = document.createElement("script"); s.src = "${q.url === "/stuck" ? "/never" : "/drip.js"}"; document.head.append(s); };</script>`); }
  a.setHeader("content-type", "text/html"); a.end(q.url === "/loop" ? "<script>for (;;);</script>" : `<!doctype html><body style="margin:0;background:#00f"><p id=p></p><div style="height:3000px"></div><script>p.textContent = innerWidth + "x" + innerHeight + "x" + devicePixelRatio; setTimeout(() => { p.textContent += " late"; }, 1500);</script>`);
}).listen(0, "127.0.0.1");
await new Promise((f) => site.on("listening", f));
const page = `http://127.0.0.1:${site.address().port}`, folder = mkdtempSync(join(tmpdir(), "cyclops-api-test-"));
writeFileSync(join(folder, "secret.txt"), "do not tell");
const start = (args, env = {}) => new Promise((done, fail) => {
  const p = spawn(process.env.CYCLOPS ?? "./cyclops", ["api", "--port", "0", ...args], { env: { ...process.env, TMPDIR: folder, ...env }, stdio: ["ignore", "ignore", "pipe"] }); let said = "";
  p.stderr.on("data", (d) => { said += d; const m = /http:\/\/[\d.]+:(\d+)/.exec(said); if (m) done({ p, port: +m[1] }); }); p.on("exit", (code) => fail(Object.assign(new Error(said), { code })));
});
const ask = (port, path, { method = "GET", headers = {}, body } = {}) => new Promise((done, fail) => {
  const q = request({ host: "127.0.0.1", port, path, method, headers: { ...(body ? { "content-length": Buffer.byteLength(body) } : {}), ...headers } }, (a) => { const parts = []; a.on("data", (d) => parts.push(d)); a.on("end", () => { const b = Buffer.concat(parts); done({ status: a.statusCode, type: a.headers["content-type"], body: b, code: /json/.test(a.headers["content-type"]) ? JSON.parse(b).error_code : undefined }); }); });
  q.on("error", fail); q.end(body);
});
const query = (o) => `/take?${new URLSearchParams(o)}`, size = (b) => [b.readUInt32BE(16), b.readUInt32BE(20)], isPng = (b) => b.subarray(1, 4).toString() === "PNG";

const open = await start(["--allow-private-networks", "--jobs", "3"]), walled = await start([]), locked = await start(["--allow-private-networks"], { CYCLOPS_ACCESS_KEY: "k3y" });
const at = (o, more) => ask(open.port, query(o), more), post = (o, more = {}) => ask(open.port, "/take", { method: "POST", body: typeof o === "string" ? o : JSON.stringify(o), ...more });
try {
  await Promise.all([
    (async () => { const r = await at({ url: page, format: "png", viewport_width: 400, viewport_height: 300 }); is("a picture", [r.status, r.type, isPng(r.body), size(r.body)], [200, "image/png", true, [400, 300]]); })(),
    (async () => { const r = await at({ url: page, format: "png", viewport_width: 200, viewport_height: 100, device_scale_factor: 2, full_page: true }); is("all of the page, twice as fine", [size(r.body)[0], size(r.body)[1] > 6000], [400, true]); })(),
    (async () => { const r = await at({ url: page }); is("jpg if nothing is said", [r.type, r.body.subarray(0, 2).toString("hex")], ["image/jpeg", "ffd8"]); })(),
    (async () => { const r = await at({ url: page, format: "pdf" }); is("a PDF", [r.type, r.body.subarray(0, 5).toString()], ["application/pdf", "%PDF-"]); })(),
    (async () => { const r = await post({ html: "<p>x", format: "pdf", pdf_paper_format: "a4", pdf_landscape: true, pdf_margin: "10mm", pdf_margin_top: "2cm", pdf_footer_html: "<p style='font-size:10px'>\"\u201d <span class=pageNumber></span></p>" }); is("a PDF on other paper", [r.status, /MediaBox \[(.*?)\]/.exec(r.body.toString("latin1"))?.[1]], [200, "0 0 841.89 595.28"]); })(),
    (async () => { const r = await post({ html: "<style>@page{size:A6}</style><p>x", format: "pdf" }); is("the page chooses its paper", /MediaBox \[(.*?)\]/.exec(r.body.toString("latin1"))?.[1], "0 0 297.64 419.53"); })(),
    (async () => { const r = await post({ html: "<p>x", format: "pdf", pdf_margin: "10in" }); is("margins that leave no room", [r.status, r.code], [400, "request_not_valid"]); })(),
    ...[["a paper", { format: "pdf", pdf_paper_format: "a9" }], ["a margin", { format: "pdf", pdf_margin: "wide" }], ["paper for a picture", { format: "png", pdf_paper_format: "a4" }]].map(async ([name, o]) => { const r = await at({ url: page, ...o }); is(`refuses ${name}`, [r.status, r.code], [400, "request_not_valid"]); }),
    (async () => { const r = await at({ url: page, format: "markdown", viewport_width: 500, viewport_height: 400, device_scale_factor: 2 }); is("the page knows its window", r.body.toString().trim(), "500x400x2"); })(),
    (async () => { const r = await at({ url: page, format: "markdown", delay: 1 }); is("delay", r.body.toString().trim().endsWith("late"), true); })(),
    (async () => { const r = await post({ html: "<h1>Hoá đơn số 7 – “ổn”</h1>", format: "markdown" }); is("html in the body", [r.status, r.body.toString().trim()], [200, "# Hoá đơn số 7 – “ổn”"]); })(),
    (async () => { const r = await post({ html: "<p>x", format: "png", viewport_width: 64, viewport_height: 32, full_page: false }); is("numbers and booleans in JSON", size(r.body), [64, 32]); })(),
    (async () => { const r = await post({ html: `<iframe src="file://${folder}/secret.txt"></iframe><p id=p>-</p><script>fetch("file://${folder}/secret.txt").then((r) => r.text()).then((t) => { p.textContent = t; }, () => { p.textContent = "no"; }); fetch("file:///etc/hosts").then((r) => r.text()).then((t) => { p.textContent += t; }, () => {});</script>`, format: "html" }); is("html cannot read files", [/do not tell/.test(r.body), /localhost/.test(r.body)], [false, false]); })(),
    (async () => { const r = await at({ url: `${page}/never`, timeout: 1 }); is("a server that never answers", [r.status, r.code], [504, "timeout_error"]); })(),
    (async () => { const r = await at({ url: `${page}/slowly`, format: "markdown" }); is("scripts on a slow line are waited for", r.body.toString().trim(), "all of it"); })(),
    (async () => { const from = Date.now(), r = await at({ url: `${page}/stuck`, format: "markdown" }); is("but not one that never comes", [r.body.toString().trim(), Date.now() - from < 9000], ["nothing", true]); })(),
    (async () => { const r = await at({ url: `${page}/blocked`, format: "markdown", timeout: 2 }); is("what is below a script that never comes", r.body.toString().trim().split(/\s*\n\s*/), ["above", "below and more"]); })(),
    (async () => { const r = await at({ url: `${page}/half`, format: "markdown", timeout: 2 }); is("a page that stops in the middle", r.body.toString().trim().split(/\s*\n\s*/), ["first", "second"]); })(),
    (async () => { const r = await at({ url: "http://127.0.0.1:1/" }); is("nobody there", [r.status, r.code], [502, "host_returned_error"]); })(),
    (async () => { const r = await ask(walled.port, query({ url: page })); is("no private networks", [r.status, r.code], [502, "host_returned_error"]); })(),
    ...[["no url", {}], ["url and html", { url: page, html: "x" }], ["a file", { url: `file://${folder}/secret.txt` }], ["a data: address", { url: "data:text/html,x" }], ["an option for a url", { url: "--no-sandbox" }], ["a format", { url: page, format: "../x" }], ["too wide", { url: page, viewport_width: 99999 }], ["no number", { url: page, delay: "1e9" }], ["what it does not know", { url: page, block_ads: true }]]
      .map(async ([name, o]) => { const r = await at(o); is(`refuses ${name}`, [r.status, r.code], [400, "request_not_valid"]); }),
    ...[["a list", "[1]"], ["half of an object", `{"url":`], ["nothing", " "]].map(async ([name, body]) => { const r = await post(body); is(`refuses ${name} as the body`, r.status, 400); }),
    (async () => is("health, a wrong path and a wrong method", [(await ask(open.port, "/health")).status, (await ask(open.port, "/x")).status, (await ask(open.port, "/take", { method: "DELETE" })).status], [200, 404, 405]))(),
    (async () => is("web pages may not ask without a key", [(await at({ url: page }, { headers: { origin: "http://a.com" } })).status, (await at({ url: page }, { headers: { host: "a.com" } })).status, (await at({ url: page }, { headers: { "sec-fetch-site": "cross-site" } })).status], [403, 403, 403]))(),
    (async () => { const o = { url: page, format: "markdown" }, on = (o, h) => ask(locked.port, query(o), { headers: h }).then((r) => r.status); is("the key", [await on(o), await on({ ...o, access_key: "k3" }), await on({ ...o, access_key: "k3z" }), await on({ ...o, access_key: "k3y" }), await on(o, { "x-access-key": "k3y" })], [401, 401, 401, 200, 200]); })(),
  ]);
  // Clients that go away or say nothing hold up nobody for long.
  for (let i = 0; i < 6; i++) { const s = connect(open.port, "127.0.0.1", () => { s.write("GET /take?url="); setTimeout(() => s.destroy(), 50); }); s.on("error", () => {}); }
  const loop = at({ url: `${page}/loop`, timeout: 1 }); is("after bad clients", (await at({ url: page, format: "markdown" })).status, 200); is("a page without end is given up", (await loop).status < 600, true);
  is("too large a body", (await ask(open.port, "/take", { method: "POST", headers: { "content-length": 99_999_999 } })).status, 413);
  // More of them than there are browsers: some never finish asking, some never read what they asked for.
  const idle = Array.from({ length: 12 }, (_, i) => { const s = connect(open.port, "127.0.0.1"); s.on("error", () => {}); s.pause(); const body = JSON.stringify({ html: "<script>document.write('y'.repeat(8e6))</script>", format: "html" }); s.write(i < 8 ? "GET /health HTTP/1.1\r\n" : `POST /take HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: ${body.length}\r\n\r\n${body}`); return s; });
  await new Promise((r) => setTimeout(r, 1500)); const since = Date.now(); is("silent clients hold no browser", [(await at({ url: page, format: "markdown" })).status, Date.now() - since < 3000], [200, true]); for (const s of idle) s.destroy();
  is("a picture that is too large", (await at({ url: page, viewport_width: 4000, viewport_height: 4000, device_scale_factor: 3 })).status, 400);
  is("a text that is too long", (await post({ html: "<script>document.write('y'.repeat(3e7))</script>", format: "html" })).body.toString().includes("20 MB"), true);
  const slow = ask(locked.port, query({ url: `${page}/never`, timeout: 2 }), { headers: { "x-access-key": "k3y" } }); await new Promise((r) => setTimeout(r, 700));
  const seen = execFileSync("ps", ["axeww", "-o", "command"], { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter((l) => l.includes(" fetch ") && l.includes(`${page}/never`)); is("the browser does not know the key", [seen.length > 0, seen.some((l) => l.includes("CYCLOPS_ACCESS_KEY="))], [true, false]); await slow;
  // Without a limit this page takes gigabytes.
  const small = await start(["--max-memory", "300", "--allow-private-networks"]); const hog = await ask(small.port, "/take", { method: "POST", body: JSON.stringify({ html: "<script>const a=[];for(;;)a.push({x:a.length,s:'abc'+a.length})</script>", timeout: 20 }) }); is("a page that wants all the memory", [hog.status, hog.code], [500, "out_of_memory"]);
  // Whoever ends the server, politely or not, ends its browsers.
  const browsers = () => execFileSync("ps", ["axww", "-o", "command"], { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter((l) => l.includes(" fetch ") && l.includes(`${page}/never`)).length, folders = (s) => readdirSync(folder).filter((n) => n.startsWith(`cyclops-api-${s.p.pid}-`)).length, rest = (ms) => new Promise((r) => setTimeout(r, ms));
  // Who hangs up while the page is made, or while it waits for a browser, gets no browser to himself.
  const leavers = await start(["--allow-private-networks", "--jobs", "1"]), hangUp = Array.from({ length: 3 }, () => { const q = request({ host: "127.0.0.1", port: leavers.port, path: query({ url: `${page}/never`, timeout: 30 }) }); q.on("error", () => {}); q.end(); return q; }); await rest(700);
  const busy = browsers(); for (const q of hangUp) q.destroy(); await rest(600); is("nobody waits, nothing runs", [busy, browsers(), readdirSync(folder, { recursive: true }).filter((n) => n.startsWith(`cyclops-api-${leavers.p.pid}-`)).length], [1, 0, 1]); is("and the next is served", (await ask(leavers.port, query({ url: page, format: "markdown" }))).status, 200); leavers.p.removeAllListeners("exit"); leavers.p.kill();
  const rude = await start(["--allow-private-networks"]); for (const s of [small, rude]) { s.p.removeAllListeners("exit"); ask(s.port, query({ url: `${page}/never`, timeout: 30 })).catch(() => {}); } await rest(700);
  const before = [browsers(), folders(small), folders(rude)]; small.p.kill("SIGTERM"); rude.p.kill("SIGKILL"); await rest(500); is("the browsers end with their server", [before, browsers(), folders(small)], [[2, 1, 1], 0, 0]);
  const next = await start([]); is("what a dead server left is swept", folders(rude), 0); next.p.removeAllListeners("exit");
  // Wait for shutdown to remove its work directory before the recursive
  // scan. Otherwise it can disappear between readdir and scandir.
  const stopped = new Promise((done) => next.p.once("exit", done));
  next.p.kill();
  await stopped;
  const left = readdirSync(folder, { recursive: true }).filter((n) => /out\.|page\.html/.test(n)); is("nothing stays on the disk", left, []);
  for (const words of [["api", "--help"], ["serve", "-h"], ["fetch", "--help"], ["--help"]]) { const said = spawnSync(process.env.CYCLOPS ?? "./cyclops", words, { encoding: "utf8", timeout: 5000 }); is(`${words.join(" ")} tells how to use it`, [said.status, said.stdout.startsWith("cyclops fetch URL")], [0, true]); }
  is("others need a key", await start(["--host", "0.0.0.0"], { CYCLOPS_ACCESS_KEY: "" }).then((s) => (s.p.kill(), "started"), (e) => e.code), 2);
} finally { for (const s of [open, walled, locked]) { s.p.removeAllListeners("exit"); s.p.kill(); } site.closeAllConnections(); site.close(); }
console.log(`${all - bad} of ${all} answers`);
process.exitCode = bad ? 1 : 0;
