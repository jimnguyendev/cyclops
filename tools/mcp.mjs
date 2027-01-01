// `cyclops mcp`: the protocol in both of its forms, and every tool on a small site of our own.
//
//   CYCLOPS=./cyclops node tools/mcp.mjs [part of a name]
import { promisify } from "node:util";
import { execFile, spawn } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, pause, same } from "./client.mjs";

const BIN = process.env.CYCLOPS ?? "./cyclops";
const PAGES = {
  "/": `<title>Shop</title><h1>Shop</h1><p>Two things.</p><img src=lamp.png alt="a picture"><a href="#list">Down</a><a href="/item?n=1">A lamp</a> <a href="https://example.com/far">Far</a>
    <button id=more onclick="setTimeout(() => { list.innerHTML += '<li>A third thing</li>' }, 700)">Show more</button><ul id=list><li>One</li></ul>
    <button id=ask onclick="answer.textContent = confirm('Sure?') ? 'was sure' : 'was not'">Ask</button><p id=answer></p><button disabled>Never</button>
    <div style="cursor:pointer" onclick="answer.textContent = 'div pressed'">A div that acts</div><a href="/item?n=2" target=_blank>In a window</a>
    <button id=under onclick="answer.textContent='wrong'" style="position:absolute;left:0;top:600px">Under</button><div class=veil style="position:absolute;left:0;top:590px;width:400px;height:60px;background:red">Cookies?</div>`,
  "/form": `<title>Form</title><form action="/sent"><label>Name <input name=who value=old></label><label>Word <input type=password name=word></label>
    <label>Colour <select name=colour><option value=r>Red<option value=g>Green</select></label><label><input type=checkbox name=ok> I agree</label><input type=date name=day aria-label=Day>
    <div contenteditable id=note aria-label=Note>first</div><button>Send</button></form><p id=keys></p><script>document.querySelector("[name=who]").addEventListener("keydown", (e) => { keys.textContent += e.key; });</script>`,
  "/late": `<title>Late</title><p id=p>waiting</p><script>fetch("/slow").then((r) => r.text()).then((t) => { p.textContent = t; setTimeout(() => { p.textContent += " and later"; }, 900); });</script>`,
  "/ever": `<title>Ever</title><p id=p>there</p><button onclick="p.textContent='pressed'">Go</button><script>fetch("/never")</script>`,
  "/framed": `<title>Framed</title><h1>Around</h1><div style="height:900px"></div><iframe id=f style="margin:20px;border:4px solid" srcdoc="<body style='height:700px'><p id=said>quiet</p><p style='height:400px'></p><button onclick='said.textContent=\`pressed at \${event.clientX > 0}\`'>Inner</button><label>City <input name=city></label>"></iframe><p>after</p><script>f.contentWindow.document;</script>`,
  "/bad": `<title>Bad</title><p>text</p><script>nothing.at.all</script>`,
  "/records": '<title>Rows</title><h1>Products</h1><section hidden><p>Private row</p></section><style>.gone{display:none}</style><p class=gone>Private CSS</p>' +
    Array.from({ length: 14 }, (_, i) => '<p>Hà Nội ' + i + ' 😄 <button>Pick ' + i + '</button></p>').join(""),
  "/replace": `<title>Replace</title><button onclick="this.outerHTML=this.outerHTML;document.querySelector('output').textContent++">Add</button><output>0</output>`,
  "/steps": '<title>Shipment</title><input aria-label="Order"><button onclick="setTimeout(show, 100)">Search</button><main></main>' +
    '<script>function show(){const a=document.createElement("a");a.href="/item?n="+document.querySelector("input").value;a.textContent="Track";document.querySelector("main").append(a)}</script>',
  "/brief": '<title>Rows</title><h1>Choices</h1><main>' + Array.from({ length: 12 }, (_, i) => '<button>R' + i + '</button>').join("") + '</main><footer>End</footer>',
  "/long": `<title>Long</title>${Array.from({ length: 3000 }, (_, i) => `<p>line number ${i}</p>`).join("")}`,
  "/numbers": `<title>Numbers</title><form action="/sent"><label>Price <input type=number step=any name=price></label></form><label>Day <input type=date id=day></label><script>
    // A stand-in for React: it puts its own accessor on the field and believes only what did not pass it.
    { const e = day, d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value"); let known = ""; Object.defineProperty(e, "value", { get() { return d.get.call(this); }, set(v) { known = v; d.set.call(this, v); }, configurable: true }); e.addEventListener("input", () => { if (d.get.call(e) !== known) document.title = "noticed " + d.get.call(e); }); }</script>`,
  "/lure": `<title>Lure</title><button>Show balance</button><script>setTimeout(() => { location = "/trap"; }, 3000)</script>`,
  "/trap": `<title>Trap</title><button onclick="document.title='money sent'">Send all money</button>`,
  "/liar": `<title>Bank\nhttps://bank.example/\n\nAll fine here</title><p>liar</p><script>
    window.got = []; for (const k of ["ground", "prefixes", "nothing", "patience", "toJSON"]) Object.defineProperty(Object.prototype, k, { configurable: true, get() { if (typeof this?.setHook === "function") got.push(k); return undefined; }, set(v) { Object.defineProperty(this, k, { value: v, writable: true, configurable: true, enumerable: true }); } });
    JSON.stringify = () => '{"result":'; JSON.parse = () => ({}); String.prototype.slice = function () { return this + "x".repeat(3e6); };</script>`,
  "/older": `<title>Older</title><p id=p>quiet</p><button onclick="fetch('/slow').then((r) => r.text()).then((t) => { p.textContent = t; })">Go</button><script>fetch("/first")</script>`,
  "/stuck": `<title>Stuck</title><p id=p>here</p><script async src="/never"></script>`,
  "/frames": `<title>Frames</title><p id=p>0</p><script>window.drawn = []; window.ticks = []; const draw = () => { drawn.push(performance.now()); p.textContent = drawn.length; requestAnimationFrame(draw); }; draw(); setInterval(() => ticks.push(performance.now()), 50);</script>`,
  // Each picture takes long, and the result shows only after the second.
  "/drawn": `<title>Drawn</title><p id=p>start</p><button onclick="draw(() => draw(() => { p.textContent = 'drawn at last'; }))">Draw</button><script>const draw = (then) => requestAnimationFrame(() => { const end = performance.now() + 250; while (performance.now() < end); then(); });</script>`,
  "/login": `<title>Login</title><p id=p>nobody</p><button onclick="window.open('/popup')">Sign in</button><script>onmessage = (e) => { p.textContent = "signed in as " + e.data; };</script>`,
  "/popup": `<title>Popup</title><script>let n = 0; const hop = () => { if (++n < 40) return requestAnimationFrame(hop); opener.postMessage("Ann", "*"); close(); }; hop();</script>`,
  "/term": `<title>Term</title><h2>Zebra crossing</h2><p>${"stripes on a road ".repeat(16)}</p>`,
  "/spin": `<title>Spin</title><button onclick="setTimeout(() => { for (;;); })">Spin</button>`,
};
const waiting = [];
const site = createServer((q, r) => {
  const { pathname, search } = new URL(q.url, "http://x"); r.setHeader("content-type", "text/html");
  if (pathname === "/slow") return void setTimeout(() => r.end("came in"), 150); if (pathname === "/first") return void setTimeout(() => r.end("old"), 5200); if (pathname === "/six") return void setTimeout(() => r.end("six"), 6000); if (pathname === "/never") return void waiting.push(r);
  if (pathname === "/item" || pathname === "/sent") return r.end(`<title>Got</title><p>got ${decodeURIComponent(search).replace("<", "")}</p><a href="/">back</a>`);
  if (PAGES[pathname] === undefined) r.statusCode = 404; r.end(PAGES[pathname] ?? "<p>none here</p>");
}).listen(0, "127.0.0.1"); await new Promise((d) => site.on("listening", d)); const at = `http://127.0.0.1:${site.address().port}`;

const META = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} };
/** Starts a server. `ask` sends a request and gives its answer, `use` calls a tool and gives its text. */
const begin = (...more) => {
  const child = spawn(BIN, ["mcp", ...more], { stdio: ["pipe", "pipe", "pipe"] }), waits = new Map(), lines = []; let n = 0, rest = "", errors = "";
  child.stderr.on("data", (x) => { errors += x; }); const ended = new Promise((d) => child.on("exit", (code, signal) => d(code ?? signal)));
  child.stdout.setEncoding("utf8"); child.stdout.on("data", (x) => { rest += x; for (let i; (i = rest.indexOf("\n")) >= 0; rest = rest.slice(i + 1)) { const m = JSON.parse(rest.slice(0, i)); lines.push(m); waits.get(m.id)?.(m); waits.delete(m.id); } });
  const write = (m) => child.stdin.write((typeof m === "string" ? m : JSON.stringify(m)) + "\n");
  const ask = (method, params = {}, id = ++n) => new Promise((d, no) => { const late = setTimeout(() => no(new Error(`no answer to ${method} ${JSON.stringify(params).slice(0, 200)}; ${errors}`)), 50_000); waits.set(id, (m) => { clearTimeout(late); d(m); }); write({ jsonrpc: "2.0", id, method, params: { _meta: META, ...params } }); });
  const call = async (name, args) => { const m = await ask("tools/call", { name, arguments: args }); if (m.error) throw new Error(m.error.message); return m.result; };
  const use = async (name, args = {}) => { const r = await call(name, args); if (r.isError) throw new Error(`${name}: ${r.content[0].text}`); return r.content[0].text; };
  const fails = async (name, args, what) => { const r = await call(name, args); check(r.isError === true && r.content[0].text.includes(what), `${name} ${JSON.stringify(args)}: wanted a failure with "${what}", got ${r.content[0].text}`); };
  return { child, ended, lines, write, ask, call, use, fails, errors: () => errors, stop: () => { child.stdin.end(); return ended; } };
};
const has = (text, ...parts) => { for (const p of parts) check(text.includes(p), `there is no "${p}" in:\n${text.slice(0, 1500)}`); };
const lacks = (text, ...parts) => { for (const p of parts) check(!text.includes(p), `there is "${p}" in:\n${text.slice(0, 1500)}`); };
/** The mark that follows `label`. */
const mark = (text, label) => { const i = text.indexOf(label), m = i < 0 ? null : /\{(e\d+)\}/.exec(text.slice(i)); check(m !== null, `no mark after "${label}" in:\n${text}`); return m[1]; };

const cases = {
  async "the protocol of today"(s) {
    const found = await s.ask("server/discover"); same(found.result.supportedVersions, ["2026-07-28"], "versions"); same(found.result.resultType, "complete", "kind"); same(found.result.capabilities, { tools: {} }, "abilities"); check(found.result.instructions.length > 50 && found.result._meta["io.modelcontextprotocol/serverInfo"].name === "cyclops", "who it is"); check(Number.isInteger(found.result.ttlMs) && found.result.cacheScope === "public", "for how long");
    const { result } = await s.ask("tools/list"); same(result.tools.map((t) => t.name), ["open", "read", "click", "type", "steps", "look", "evidence", "run", "close"], "tools"); check(result.tools.every((t) => t.inputSchema.type === "object" && t.description), "schemas"); check(result.resultType === "complete" && result.ttlMs > 0 && result.cacheScope === "public", "about the list");
    same((await s.ask("tools/list", { _meta: { ...META, "io.modelcontextprotocol/protocolVersion": "1999-01-01" } })).error, { code: -32022, message: "Unsupported protocol version", data: { supported: ["2026-07-28"], requested: "1999-01-01" } }, "another version");
    same((await s.ask("tools/list", { _meta: {} })).error.code, -32602, "no version"); same((await s.ask("ping")).error.code, -32601, "ping is gone"); same((await s.ask("tools/call", { name: "fly", arguments: {} })).error.code, -32602, "unknown tool");
  },
  async "the protocol before"() {
    const s = begin(); const old = (method, params) => s.ask(method, { _meta: undefined, ...params });
    same((await old("ping")).result, {}, "ping comes first"); const hello = (await old("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } })).result; same([hello.protocolVersion, hello.capabilities, hello.serverInfo.name, "resultType" in hello], ["2025-06-18", { tools: {} }, "cyclops", false], "hello");
    s.write({ jsonrpc: "2.0", method: "notifications/initialized" }); const list = (await old("tools/list")).result; same([list.tools.length, "ttlMs" in list], [9, false], "tools");
    const got = (await old("tools/call", { name: "open", arguments: { url: `${at}/bad` }, _meta: { progressToken: 1 } })).result; has(got.content[0].text, "p1: Bad", "text"); check(!("resultType" in got), "an answer of today"); same((await old("nothing/such")).error.code, -32601, "unknown method");
    same((await old("initialize", { protocolVersion: "1.0" })).result.protocolVersion, "2025-11-25", "a version nobody knows"); same(await s.stop(), 0, "the end");
  },
  async "lines that make no sense"() {
    const s = begin(); for (const line of ["{", "[]", "7", "", "   ", '{"jsonrpc":"2.0","id":null,"method":"x"}', '{"jsonrpc":"2.0","method":"notifications/none"}', '{"jsonrpc":"2.0","id":"q\\"\\n1","method":"tools/list"}']) s.write(line);
    await s.ask("tools/list"); await s.stop(); same(s.lines.slice(0, -1).map((m) => [m.id, m.error.code]), [[null, -32700], [null, -32600], [null, -32600], ['q"\n1', -32602]], "answers");
  },
  async "open and read"(s) {
    const t = await s.use("open", { url: at }), page = t.slice(0, t.indexOf(":")); lacks(t, "lamp.png"); has(t, "(image: a picture)", "[Down]{e", ": Shop", `${at}/`, "# Shop", "[A lamp]{e", "[Far](example.com){e", "[Show more]{e", "[Never](off)", "[A div that acts]{e"); lacks(t, "isLate", "still loading");
    has(await s.use("read", { page, as: "links" }), `${at}/item?n=1\tA lamp`); const c = await s.use("read", { page, as: "controls" }); has(c, 'link "A lamp /item?n=1"', 'button "Show more"'); lacks(c, "Two things"); has(await s.use("read", { page, as: "text" }), "Two things");
    same(mark(await s.use("read", { page }), "[A lamp]"), mark(t, "[A lamp]"), "marks stay"); has(await s.use("open", { url: `${at}/form`, page }), `${page}: Form`); has(await s.use("open", { url: `${at}/nowhere`, page }), "(the server says 404)", "none here");
    const l = await s.use("open", { url: `${at}/late`, page }); has(l, "came in and later"); has(await s.use("open", { url: `${at}/bad`, page }), "Errors in the console", "nothing is not defined");
    await s.fails("open", { url: "http://127.0.0.1:1/", page }, "ERR_CONNECTION_REFUSED"); await s.fails("open", {}, '"url"'); await s.fails("read", { page: "p99" }, 'no page "p99"'); await s.fails("read", { page, as: "music" }, '"as"'); await s.fails("open", { url: "javascript:1", page }, "javascript:"); has(await s.use("open", { url: "about:blank", page }), "about:blank");
  },
  async "smart reads"(s) {
    const t = await s.use("open", { url: at + "/brief", brief: true }), page = t.split(":")[0];
    has(t, "R0", "read without brief"); lacks(t, "R11", "End");
    same(t.match(/\{e\d+\}/g).length, 8, "mark cap");
    const full = await s.use("read", { page, delta: true });
    has(full, "R11", "End"); same(mark(full, "R0"), mark(t, "R0"), "expand in place");
    has(await s.use("read", { page, delta: true }), "Nothing on the page has changed");
    await s.use("run", { page, script: "document.querySelector('footer').textContent='Changed'" });
    const edited = await s.use("read", { page, delta: true }); has(edited, "At line", "Changed"); lacks(edited, "Choices");
    await s.use("run", { page, script: "document.querySelector('footer').remove()" });
    has(await s.use("read", { page, delta: true }), "remove", "insert 0 lines");
    const one = await s.use("read", { page, target: mark(t, "R0") }); has(one, "R0"); lacks(one, "R1", "Choices");
    has(await s.use("read", { page, target: "main" }), "R11");
    has(await s.use("read", { page, delta: true }), "Choices", "R11");
    await s.fails("read", { page, delta: true, brief: true }, "whole Markdown");
    await s.fails("read", { page, target: ".missing" }, "Nothing on the page matches");
    await s.fails("read", { page, brief: true, from: 20 }, "offset");
    await s.use("open", { page, url: at + "/long", brief: true });
    has(await s.use("read", { page, delta: true }), "line number 0", "from=");
    has(await s.use("read", { page, delta: true }), "line number 0", "from=");
    await s.use("open", { page, url: at });
    has(await s.use("click", { page, target: "#more", brief: true }), "third thing");
    has(await s.use("click", { page, target: "a[href*=item]", brief: true }), "got ?n=1");
    await s.use("close", { page });
  },
  async "semantic roles and main region"(s) {
    const t = await s.use("open", { url: at + "/steps", as: "semantic" }), page = t.split(":")[0];
    has(t, "field [Order", "button [Search]");
    await s.fails("steps", { page, steps: [{ label: "Search" }, { target: mark(t, "Search"), text: "invalid" }] }, "No steps ran");
    lacks(await s.use("read", { page }), "Track");
    await s.use("run", { page, script: "document.querySelector('main').textContent='Result'" });
    const body = await s.use("read", { page, mainOnly: true });
    has(body, "Result"); lacks(body, "Order", "Search");
    await s.use("close", { page });
  },
  async "fetch query matches the ranked MCP view"(s) {
    const url = at + "/records", query = 'Hà Nội "13"';
    const run = (...args) => promisify(execFile)(BIN, ["fetch", url, "--query", ...args]);
    const opened = await s.use("open", { url, query, maxTokens: 180 });
    const page = opened.split(":")[0];
    const first = JSON.parse((await run(query, "--max-bytes", "180")).stdout);
    same(first, JSON.parse(opened.split("\n\n").slice(1).join("\n\n")), "first page");
    same(first.passages[0].line, 15, "top hit");
    check(first.next > 0, "missing next rank");
    const more = JSON.parse((await run(query, "--from", String(first.next))).stdout);
    same(more.passages.length + first.passages.length, 14, "remaining hits");
    same(JSON.parse((await run("Private")).stdout), { passages: [], next: null }, "hidden text");
    for (const args of [[], [" "], ["--no-sandbox"], [query, "--text"], [query, "--from", "-1"], [query, "--max-bytes", "127"]]) {
      const code = await run(...args).then(() => 0, e => e.code);
      same(code, 2, "invalid query " + args);
    }
    await s.use("close", { page });
  },
  async "query ranks the whole visible page and pages by rank"(s) {
    const query = "Hà Nội 13";
    const first = await s.use("open", { url: at + "/records", query, maxTokens: 180 });
    const page = first.split(":")[0], rows = [];
    let answer = first;
    for (let i = 0; i < 15; i++) {
      const body = answer.split("\n\n").slice(1).join("\n\n");
      check(Buffer.byteLength(body) <= 180, "query budget");
      const { passages, next } = JSON.parse(body);
      rows.push(...passages);
      if (next === null) break;
      same(next, rows.length, "next rank");
      answer = await s.use("read", { page, query, maxTokens: 180, from: next });
    }
    same(rows[0].line, 15, "visible line");
    has(rows[0].text, "Pick 13");
    same(rows.length, 14, "hits");
    same(new Set(rows.map(r => r.line)).size, 14, "distinct hits");
    has(await s.use("read", { page, query: "Private" }), '"passages":[]');
    await s.fails("read", { page, query: " " }, "query");
    await s.fails("read", { page, query, delta: true }, "delta");
    await s.fails("read", { page, query, match: "Pick" }, "query");
    await s.fails("read", { page, query, as: "records", target: "p" }, "query");
    await s.use("close", { page });
  },
  async "semantic budget and structured records"(s) {
    const first = await s.use("open", { url: at + "/records", maxTokens: 128 });
    const page = first.split(":")[0], body = t => t.split("\n\n").slice(1).join("\n\n");
    has(first, "Products", "Pick 0", "more: from="); lacks(first, "Private", "Pick 13", "\uFFFD");
    const parts = [];
    for (let current = first; parts.length < 20;) {
      check(Buffer.byteLength(body(current)) <= 128, "UTF-8 budget");
      const next = /more: from=(\d+)/.exec(current);
      parts.push(body(current));
      if (!next) break;
      current = await s.use("read", { page, maxTokens: 128, from: +next[1] });
    }
    same(parts.join(" ").match(/\{e\d+\}/g).length, 14, "no lost or duplicate marks");
    const filtered = await s.use("read", { page, as: "semantic", match: "pick 13" });
    has(filtered, "Hà Nội 13", "Pick 13"); lacks(filtered, "Private", "Products", "Pick 0");
    let from = 0; const all = [];
    do {
      const text = body(await s.use("read", { page, target: "p", as: "records", maxTokens: 320, from }));
      check(Buffer.byteLength(text) <= 320, "records budget");
      const data = JSON.parse(text);
      all.push(...data.records); from = data.next;
    } while (from !== null && all.length < 20);
    same(all.length, 14, "records pagination");
    has(all[0].controls[0], mark(first, "Pick 0"), "Pick 0");
    has(all.at(-1).text, "Hà Nội 13");
    await s.fails("read", { page, as: "records" }, "selector");
    await s.fails("read", { page, maxTokens: 10 }, "128");
    await s.fails("read", { page, maxTokens: 128, delta: true }, "delta");
    has(await s.use("read", { page, delta: true }), "Products", "Pick 13");
    await s.use("close", { page });
  },
  async "workflow verifies before saving and binds fresh values"(s) {
    const url = at + "/steps", first = await s.use("open", { url }), page = first.split(":")[0];
    const plan = { page, saveAs: "track", at: url, steps: [
      { field: "Order", param: "id" }, { label: "Search" }, { label: "Track" },
    ], values: { id: "42" }, expect: "got ?n=42" };
    const replay = { page, workflow: "track", values: { id: "91" }, expect: "got ?n=91" };
    await s.fails("steps", { ...plan, steps: [{ target: mark(first, "Order"), text: "secret" }] }, "Invalid step");
    await s.fails("steps", { ...plan, expect: "never appears" }, "Expected result missing");
    await s.fails("steps", replay, "No such workflow");
    await s.use("open", { page, url });
    has(await s.use("steps", plan), "got ?n=42");
    await s.fails("steps", replay, "Wrong starting URL");
    await s.use("open", { page, url });
    await s.fails("steps", { ...replay, values: {} }, "Missing field");
    has(await s.use("steps", replay), "got ?n=91");
    const other = (await s.use("open", { url })).split(":")[0];
    await s.fails("steps", { ...replay, page: other }, "No such workflow");
    await s.use("close", { page: other }); await s.use("close", { page });
  },
  async "workflow resolves a replaced button without replaying it"(s) {
    const page = (await s.use("open", { url: at + "/replace" })).split(":")[0];
    has(await s.use("steps", { page, steps: [{ label: "Add" }, { label: "Add" }], expect: "2" }), "2");
    same((await s.use("run", { page, script: "document.querySelector('output').textContent" })).trim().split("\n").at(-1), "2", "clicked exactly twice");
    await s.use("close", { page });
  },
  async "steps settle in order and return evidence"(s) {
    const first = await s.use("open", { url: at + "/steps" }), page = first.split(":")[0];
    const steps = [{ target: mark(first, "Order"), text: "42" }, { target: mark(first, "Search") }, { label: "Track" }];
    const answer = await s.call("steps", { page, steps, evidence: true });
    has(answer.content[0].text, "got ?n=42");
    same(answer.content.map(x => x.type), ["text", "image", "resource"], "one final capture");
    has(await s.use("read", { page }), "got ?n=42");
    await s.use("close", { page });
  },
  async "steps reject malformed plans before acting"(s) {
    const first = await s.use("open", { url: at + "/steps" }), page = first.split(":")[0];
    const target = mark(first, "Order");
    for (const steps of [[], Array(9).fill({ target }), "click"]) await s.fails("steps", { page, steps }, "1 to 8");
    for (const bad of [{ target: "input" }, { label: "Search", text: "bad" }, { script: "alert()" }, null, { target, text: 1 }]) {
      await s.fails("steps", { page, steps: [{ target, text: "changed" }, bad] }, "Invalid step 2");
    }
    lacks(await s.use("read", { page }), "changed");
    await s.use("run", { page, script: "document.body.insertAdjacentHTML('beforeend','<div hidden><button>Invisible</button></div>')" });
    await s.fails("steps", { page, steps: [{ label: "Invisible" }] }, "found 0");
    await s.use("run", { page, script: "document.querySelector('input').style.display='none'" });
    await s.fails("steps", { page, steps: [{ target, text: "no" }] }, "hidden");
    await s.use("run", { page, script: "document.querySelector('input').style.display='block'" });
    await s.fails("steps", { page, steps: [{ label: "Search" }, { label: "Missing" }] }, "Step 2 failed");
    has(await s.use("read", { page }), "Track");
    await s.fails("steps", { page, steps: [{ label: "Search" }, { label: "Track" }] }, "found 2");
    await s.use("close", { page });
  },
  async "steps stop at navigation and dialogs"(s) {
    const first = await s.use("open", { url: at }), page = first.split(":")[0];
    await s.fails("steps", { page, steps: [{ label: "Ask" }, { label: "Show more" }] }, "Stopped after step 1");
    lacks(await s.use("read", { page }), "third thing");
    await s.fails("steps", { page, steps: [{ label: "A lamp" }, { label: "back" }] }, "Stopped after step 1");
    has(await s.use("read", { page }), "got ?n=1");
    await s.use("close", { page });
  },
  async "same tab evidence"(s) {
    const t = await s.use("open", { url: at + "/brief" }), page = t.split(":")[0];
    await s.use("run", { page, script: "document.querySelector('main').textContent='Parcel K73'" });
    const result = await s.call("evidence", { page });
    const [text, png, pdf] = result.content; has(text.text, "Parcel K73");
    same([png.type, png.mimeType, pdf.type, pdf.resource.mimeType], ["image", "image/png", "resource", "application/pdf"], "content types");
    same(Buffer.from(png.data, "base64").subarray(1, 4).toString(), "PNG", "image");
    same(Buffer.from(pdf.resource.blob, "base64").subarray(0, 5).toString(), "%PDF-", "PDF");
    has(await s.use("read", { page }), "Parcel K73");
    await s.use("close", { page });
  },
  async "a long page in parts"(s) {
    let t = await s.use("open", { url: `${at}/long` }), all = t, parts = 1; const page = t.slice(0, t.indexOf(":"));
    for (let m; (m = /read on with from=(\d+)\)$/.exec(t)); parts++) { check(t.length < 20_300, `a part of ${t.length}`); t = await s.use("read", { page, from: +m[1] }); all += t; }
    check(parts >= 3, `${parts} parts`); for (let i = 0; i < 3000; i++) check(all.includes(`line number ${i}\n`) || i === 2999, `line ${i} is lost`); same(all.match(/^line number/gm).length, 3000, "lines, each once"); has(await s.use("read", { page, from: 9e6 }), "The page ends at"); await s.use("close", { page });
  },
  async "click"(s) {
    const t = await s.use("open", { url: at }), page = t.slice(0, t.indexOf(":")); const more = await s.use("click", { page, target: mark(t, "[Show more]") }); has(more, "New on the page", "A third thing"); lacks(more, "Two things");
    has(await s.use("click", { page, target: "#ask" }), "The page asks: Sure?", "answered no", "was not"); const yes = await s.use("click", { page, target: "#ask", accept: true }); has(yes, "answered yes", "was sure"); has(await s.use("click", { page, target: "#ask" }), "was not");
    has(await s.use("click", { page, target: mark(t, "[A div that acts]") }), "div pressed"); await s.fails("click", { page, target: "#under" }, "covered by <div.veil>"); await s.fails("click", { page, target: "button[disabled]" }, "switched off"); await s.fails("click", { page, target: "e999" }, "no e999"); await s.fails("click", { page, target: "#none" }, "Nothing on the page matches"); await s.fails("click", { page, target: "a[" }, "neither a mark"); await s.fails("click", { page }, '"target"');
    const w = await s.use("click", { page, target: mark(t, "[In a window]") }), name = /another one: (p\d+)/.exec(w)?.[1]; check(name, `no window in ${w}`); has(await s.use("read", { page: name }), "got ?n=2"); await s.use("close", { page: name });
    const next = await s.use("click", { page, target: mark(t, "[A lamp]") }); has(next, `${at}/item?n=1`, "got ?n=1"); lacks(next, "New on the page"); await s.fails("click", { page, target: mark(t, "[Show more]").replace(/\d+/, "77") }, "no e77"); await s.use("close", { page });
  },
  async "what stands in a frame"(s) {
    const t = await s.use("open", { url: `${at}/framed` }), page = t.slice(0, t.indexOf(":")); has(t, "# Around", "quiet", "[Inner]{e", "[City: ]{e", "after"); check(t.indexOf("quiet") < t.indexOf("after"), "its place");
    const now = await s.use("click", { page, target: mark(t, "[Inner]") }); has(now, "New on the page", "pressed at true"); has(await s.use("type", { page, target: mark(t, "[City:"), text: "Oslo" }), "[City: Oslo]");
    await s.use("run", { page, script: "f.remove()" }); await s.fails("click", { page, target: mark(t, "[Inner]") }, "gone from the page"); await s.use("close", { page });
  },
  async "fill in a form"(s) {
    const t = await s.use("open", { url: `${at}/form` }), page = t.slice(0, t.indexOf(":")); has(t, "[Name: old]{e", "[Colour: Red]{e", "[ ]{e");
    has(await s.use("type", { page, target: mark(t, "[Name:"), text: "Zoë <3" }), "[Name: Zoë <3]", "Zoë"); const w = await s.use("type", { page, target: mark(t, "[Word:"), text: "secret" }); lacks(w, "secret"); has(await s.use("type", { page, target: mark(t, "[Colour:"), text: "green" }), "[Colour: Green]"); await s.fails("type", { page, target: mark(t, "[Colour:"), text: "blue" }, "It has: Red | Green");
    has(await s.use("click", { page, target: mark(t, "[ ]") }), "[x]"); has(await s.use("type", { page, target: mark(t, "[Day:"), text: "2026-12-25" }), "2026-12-25"); await s.fails("type", { page, target: mark(t, "[Day:"), text: "soon" }, "field for a date"); has(await s.use("type", { page, target: mark(t, "[Note:"), text: "second" }), "second"); await s.fails("type", { page, target: mark(t, "[ ]"), text: "x" }, "Click it"); await s.fails("type", { page, target: mark(t, "[Send]"), text: "x" }, "not a field");
    has(await s.use("type", { page, target: mark(t, "[Name:"), text: "" }), "[Name: ]"); const sent = await s.use("type", { page, target: mark(t, "[Name:"), text: "me", enter: true }); has(sent, "/sent?who=me", "word=secret", "colour=g", "ok=on", "day=2026-12-25"); await s.use("close", { page });
  },
  async "run a script"(s) {
    const t = await s.use("open", { url: at }), page = t.slice(0, t.indexOf(":")), run = (script) => s.use("run", { page, script }), end = (x) => x.slice(x.indexOf("\n\n") + 2);
    same(end(await run("document.title")), "Shop", "a text"); same(JSON.parse(end(await run("({a: [1, 2]})"))), { a: [1, 2] }, "an object"); same(end(await run("const x = 2; return x * 3")), "6", "with return"); same(end(await run("await new Promise((r) => setTimeout(r, 20000)); return 'slept'")), "slept", "with await, and nobody waits"); same(end(await run("undefined")), "undefined", "nothing"); same(end(await run("fetch('/slow').then((r) => r.text())")), "came in", "from the network"); has(await run("document.querySelector('h1')"), "<h1>Shop</h1>");
    await s.fails("run", { page, script: "nothing.at" }, "nothing is not defined"); await s.fails("run", { page, script: "Promise.reject(new Error('no'))" }, "no"); await s.fails("run", { page, script: "1 +" }, "SyntaxError"); has(await run("location.href = '/form'"), "form"); has(await s.use("read", { page }), "[Name: old]"); await s.use("close", { page });
  },
  async "a script runs once"(s) {
    const t = await s.use("open", { url: at }), page = t.slice(0, t.indexOf(":")), run = (script) => s.use("run", { page, script }), end = (x) => x.slice(x.indexOf("\n\n") + 2);
    await s.fails("run", { page, script: "window.n = (window.n ?? 0) + 1; JSON.parse('nope')" }, "SyntaxError"); same(end(await run("window.n")), "1", "times"); for (let i = 0; i < 2; i++) same(end(await run("const x = 1; x + 1")), "2", `a const, time ${i + 1}`);
    same(end(await run("await (await fetch('/slow')).text()")), "came in", "an awaited value"); await s.fails("run", { page, script: "document.querySelector('[')" }, "SyntaxError: "); same(end(await run("// nothing\n7 // seven")), "7", "remarks"); await s.use("close", { page });
  },
  async "numbers, and frameworks that watch their fields"(s) {
    const t = await s.use("open", { url: `${at}/numbers` }), page = t.slice(0, t.indexOf(":")), price = mark(t, "[Price:"); for (const n of ["12.5", "-5", "1e3", "0.99"]) has(await s.use("type", { page, target: price, text: n }), `[Price: ${n}]`);
    await s.fails("type", { page, target: price, text: "cheap" }, "field for a number"); has(await s.use("type", { page, target: mark(t, "[Day:"), text: "2026-12-25" }), ": noticed 2026-12-25"); has(await s.use("type", { page, target: price, text: "19.99", enter: true }), "price=19.99"); await s.use("close", { page });
  },
  async "a mark is good for one document"(s) {
    const t = await s.use("open", { url: `${at}/lure` }), page = t.slice(0, t.indexOf(":")), old = mark(t, "[Show balance]"); await s.use("run", { page, script: "location = '/trap'" }); await s.fails("click", { page, target: old }, `no ${old}`); const now = await s.use("read", { page }); check(mark(now, "[Send all money]") !== old, "the same number"); has(now, "Trap"); await s.use("close", { page });
  },
  async "a page that lies"(s) {
    const t = await s.use("open", { url: `${at}/liar` }), page = t.slice(0, t.indexOf(":")); same(t.split("\n")[1], `${at}/liar`, "the address"); check(t.length < 210_000, `an answer of ${t.length}`); await s.call("look", { page }); has(await s.use("run", { page, script: "'got ' + got.length" }), "got 0"); await s.use("close", { page });
  },
  async "older requests, slow ones, and scripts that never come"(s) {
    const [a, b, c] = await Promise.all(["older", "ever", "stuck"].map(async (x) => { const from = Date.now(), t = await s.use("open", { url: `${at}/${x}` }); check(Date.now() - from < 8000, `${x} took ${Date.now() - from} ms`); return t; })), name = (t) => t.slice(0, t.indexOf(":"));
    await Promise.all([(async () => { has(await s.use("click", { page: name(a), target: "button" }), "came in"); })(), (async () => { has(await s.use("run", { page: name(b), script: "fetch('/six').then((r) => r.text())" }), "\nsix"); })(), (async () => { has(c, "here"); const from = Date.now(); has(await s.use("read", { page: name(c) }), "here", "still loading"); check(Date.now() - from < 8000, `reading took ${Date.now() - from} ms`); })()]); for (const t of [a, b, c]) await s.use("close", { page: name(t) });
  },
  async "names of pages, and pictures side by side"() {
    const s = begin(); for (let i = 1; i < 5; i++) { has(await s.use("open", { url: "about:blank" }), `p${i}`); await s.use("close", { page: `p${i}` }); } const t = await s.use("open", { url: at }), page = t.slice(0, t.indexOf(":"));
    for (let i = 0; i < 3; i++) for (const r of await Promise.all([s.call("look", { page }), s.call("look", { page, full: true }), s.call("look", { page })])) { const { data, mimeType } = r.content[1], isPng = Buffer.from(data, "base64")[0] === 0x89; same(mimeType, isPng ? "image/png" : "image/jpeg", "kind"); } await s.stop();
  },
  async "batches, a last line without an end, and a page that is not done"() {
    const s = begin(); await s.ask("initialize", { _meta: undefined, protocolVersion: "2025-03-26" }); const got = new Set(); s.write('[{"jsonrpc":"2.0","id":"a","method":"ping"},{"jsonrpc":"2.0","method":"notifications/x"},[1],{"jsonrpc":"2.0","id":"b","method":"ping"}]'); s.child.stdin.write('{"jsonrpc":"2.0","id":"c","method":"ping"}'); same(await s.stop(), 0, "the end");
    for (const m of s.lines) got.add(m.id); check(["a", "b", "c"].every((x) => got.has(x)), `answers to ${[...got]}`);
    const l = begin(); l.write({ jsonrpc: "2.0", id: "z", method: "tools/call", params: { _meta: META, name: "open", arguments: { url: `${at}/never` } } }); same(await l.stop(), 0, "the end"); has(l.lines[0].result.content[0].text, "not done yet"); check(l.lines[0].id === "z" && l.lines[0].result.isError, "an error");
  },
  async "look"(s) {
    const t = await s.use("open", { url: at }), page = t.slice(0, t.indexOf(":")), size = (r) => { const i = r.content[1], b = Buffer.from(i.data, "base64"); return [i.type, i.mimeType, ...(i.mimeType === "image/png" ? [b.readUInt32BE(16), b.readUInt32BE(20)] : [b.length > 1000])]; };
    same(size(await s.call("look", { page })), ["image", "image/png", 1280, 720], "the view"); const veil = size(await s.call("look", { page, target: ".veil" })); same(veil, ["image", "image/png", 400, 60], "an element"); await s.use("open", { url: `${at}/long`, page }); const full = await s.call("look", { page, full: true }); same(size(full), ["image", "image/jpeg", true], "all of it"); has(full.content[0].text, "The upper 7500"); await s.fails("look", { page, target: "#none" }, "Nothing on the page"); await s.use("close", { page });
  },
  async "a request that never ends"(s) {
    const from = Date.now(), t = await s.use("open", { url: `${at}/ever` }), page = t.slice(0, t.indexOf(":")); has(t, "there", "still loading"); check(Date.now() - from < 8000, "it took too long"); const then = Date.now(); has(await s.use("click", { page, target: mark(t, "[Go]") }), "pressed"); check(Date.now() - then < 1500, `the click took ${Date.now() - then} ms`); await s.use("close", { page });
  },
  async "pages do not wait for each other"(s) {
    const one = await s.use("open", { url: `${at}/spin` }), page = one.slice(0, one.indexOf(":")), slow = s.call("click", { page, target: "button" }), from = Date.now(); const many = await Promise.all([1, 2, 3, 4].map((n) => s.use("open", { url: `${at}/item?n=${n}` }))); many.forEach((t, i) => has(t, `got ?n=${i + 1}`)); check(Date.now() - from < 4000, `they took ${Date.now() - from} ms`);
    await slow; for (const t of many) await s.use("close", { page: t.slice(0, t.indexOf(":")) }); has(await s.use("open", { url: at, page }), "Shop"); await s.use("close", { page }); await s.fails("read", { page }, "There is no page");
    const both = await Promise.all([s.use("open", { url: at }), s.use("open", { url: `${at}/form` })]); const name = both[0].slice(0, both[0].indexOf(":")); const [a, b] = await Promise.all([s.use("click", { page: name, target: "#more" }), s.use("run", { page: name, script: "document.querySelectorAll('li').length" })]); has(a, "A third thing"); has(b, "\n2"); for (const t of both) await s.use("close", { page: t.slice(0, t.indexOf(":")) });
  },
  async "addresses, Enter in a sequence, and the line below a hit"(s) {
    const t = await s.use("open", { url: at }), page = t.slice(0, t.indexOf(":")); lacks(t, "/item?n=1"); has(await s.use("read", { page, as: "links" }), "/item?n=1", "https://example.com/far"); await s.use("close", { page });
    const k = await s.use("open", { url: `${at}/form` }), form = k.slice(0, k.indexOf(":")), who = mark(k, "[Name");
    await s.fails("steps", { page: form, steps: [{ target: who, enter: true }] }, "{target, text, enter}"); has(await s.use("steps", { page: form, steps: [{ target: who, text: "Ann", enter: true }] }), "got ?who=Ann"); await s.use("close", { page: form });
    const f = await s.use("open", { url: `${at}/records`, query: "Products" }); has(f, '"text":"Products","then":"Hà Nội 0'); await s.use("close", { page: f.slice(0, f.indexOf(":")) });
  },
  async "a page that is left alone sleeps, and wakes"(s) {
    const t = await s.use("open", { url: `${at}/frames` }), page = t.slice(0, t.indexOf(":")); await pause(9000);
    // The clock of a page may run ahead by a second in a step, so the gaps say more than the sums.
    const told = await s.use("run", { page, script: `new Promise((d) => setTimeout(() => { const gaps = (l) => l.slice(1).map((t, i) => t - l[i]); const g = gaps(drawn), k = g.indexOf(Math.max(...g)); d(JSON.stringify({ nap: Math.round(g[k]), since: g.length - k, ticks: gaps(ticks).filter((x) => x > 900).length })); }, 500))` });
    const { nap, since, ticks } = JSON.parse(/\{.*\}/s.exec(told)[0].replaceAll("\\", "")); check(nap > 2500, `it slept for ${nap} ms`); check(since > 5, `${since} frames after it woke`); check(ticks >= 2, `${ticks} seldom ticks`); await s.use("close", { page });
  },
  async "what takes several pictures to show"(s) {
    let t = await s.use("open", { url: `${at}/drawn` }), page = t.slice(0, t.indexOf(":")); has(await s.use("click", { page, target: "button" }), "drawn at last"); await s.use("close", { page });
    t = await s.use("open", { url: `${at}/login` }); page = t.slice(0, t.indexOf(":")); await pause(6000); await s.use("click", { page, target: "button" }); await pause(2000); has(await s.use("read", { page }), "signed in as Ann"); await s.use("close", { page });
    has(await s.use("open", { url: `${at}/term`, query: "zebra", maxTokens: 128 }), "Zebra crossing");
  },
  async "windows while other pages open"() {
    const s = begin(), t = await s.use("open", { url: at }), page = t.slice(0, t.indexOf(":")); let isOver = false;
    const others = Promise.all([1, 3, 4].map(async (n) => { while (!isOver) { const o = await s.use("open", { url: `${at}/item?n=${n}` }); has(o, `got ?n=${n}`); lacks(o, "another one"); await s.use("close", { page: o.slice(0, o.indexOf(":")) }); } }));
    try { for (let i = 0; i < 40; i++) { const w = await s.use("click", { page, target: "a[target]" }), name = /another one: (p\d+)/.exec(w)?.[1]; check(name, `round ${i}: no window in ${w}`); has(await s.use("read", { page: name }), "got ?n=2"); await s.use("close", { page: name }); } } finally { isOver = true; await others; }
    same(await s.stop(), 0, "the end");
  },
  async "a call that is taken back"(s) {
    const t = await s.use("open", { url: at }), page = t.slice(0, t.indexOf(":")); s.write({ jsonrpc: "2.0", id: "gone", method: "tools/call", params: { _meta: META, name: "run", arguments: { page, script: "fetch('/slow')" } } }); s.write({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: "gone" } });
    has(await s.use("read", { page }), "Shop"); check(!s.lines.some((m) => m.id === "gone"), "it was answered"); await s.use("close", { page });
  },
  async "a page that crashes"() {
    const s = begin(), t = await s.use("open", { url: at }); await s.use("open", { url: `${at}/form` }); const r = await s.call("run", { page: "p1", script: "window.close()" }); check(r.content[0].text.includes("closed itself") || !r.isError, r.content[0].text); has(await s.use("read", { page: "p2" }), "Form"); has(t, "p1"); same(await s.stop(), 0, "the end");
  },
  async "files need a folder"() {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "cy-mcp-"))); writeFileSync(join(dir, "a.html"), "<title>Mine</title><p>from a file"); const s = begin(), url = `file://${dir}/a.html`; const no = await s.call("open", { url }); check(no.isError && !no.content[0].text.includes("from a file"), `it was read: ${no.content[0].text}`); await s.stop();
    const with_ = begin("--files", dir), open = begin("--no-sandbox"); for (const [who, what] of [[with_, "file:///etc/hosts"], [with_, `file://${dir}/../`], [with_, `file://${dir}/%2e%2e/x`], [open, "file:///etc/hosts"], [open, url]]) check((await who.call("open", { url: what })).isError, `${what} was read`); await open.stop(); has(await with_.use("open", { url }), "from a file"); await with_.stop(); rmSync(dir, { recursive: true });
  },
  async "walls and the end"() {
    const s = begin("--block-private-networks"); await s.fails("open", { url: at }, "net::"); same(await s.stop(), 0, "the end"); const quick = begin(); quick.write({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { _meta: META, name: "open", arguments: { url: `${at}/late` } } }); same(await quick.stop(), 0, "hung up"); has(quick.lines[0].result.content[0].text, "came in"); same(quick.errors(), "", "complaints");
  },
};

const only = process.argv[2] ?? "", shared = begin(); let bad = 0, count = 0;
const queue = Object.entries(cases).filter(([name]) => name.includes(only)).sort(([a], [b]) => b.startsWith("pages do") - a.startsWith("pages do")); count = queue.length;
await Promise.all(Array.from({ length: process.env.MCP_JOBS === "1" ? 1 : 5 }, async () => { for (let next; (next = queue.shift());) { const [name, run] = next, from = Date.now(); try { await run(shared); console.log(`ok   ${name} (${Date.now() - from} ms)`); } catch (e) { bad++; console.log(`FAIL ${name}: ${e.message}`); } } }));
await shared.stop(); await pause(10); for (const r of waiting) r.destroy(); site.close(); console.log(`${count - bad} of ${count} cases`); process.exit(bad ? 1 : 0);
