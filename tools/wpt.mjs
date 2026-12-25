// Runs the tests that browsers share (https://github.com/web-platform-tests/wpt), those that check
// themselves with testharness.js.
//
//   CYCLOPS=./cyclops node tools/wpt.mjs CHECKOUT [FOLDER or part of a name …]
//        [--jobs 3] [--list]              which tests failed, and why
//        [--why 30]                       the reasons that come up most
//        [--save FILE] [--against FILE]   keep the results; say what is different from kept ones
//        [--from FILE]                    run nothing, tell about kept results
//        [--chrome FILE]                  count only failures in files that Chrome passes: a summary from
//                                         https://wpt.fyi/api/runs?product=chrome&label=stable
//
// The tests want to be at http://web-platform.test:8000 and a few more names, which no machine knows.
// So this program is the server and the proxy in front of it in one, and nothing has to be set up.
// Left out is what needs https, a program on the server (`.py`) or a person, and what is no standard yet.
import { setMaxListeners } from "node:events";
import { createServer } from "node:http";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { connect, pause, start } from "./client.mjs";

const args = process.argv.slice(2), option = (name, otherwise) => { const i = args.indexOf(name); return i < 0 ? otherwise : args.splice(i, 2)[1]; }, flag = (name) => { const i = args.indexOf(name); return i >= 0 && args.splice(i, 1).length > 0; };
const jobs = Number(option("--jobs", process.env.JOBS ?? 3)), why = Number(option("--why", 0)), save = option("--save"), against = option("--against"), from = option("--from"), chrome = option("--chrome"), list = flag("--list"), [root, ...parts] = args;
if (!root) { console.error("usage: node tools/wpt.mjs CHECKOUT [FOLDER …] [--jobs 3] [--list] [--why 30] [--save FILE] [--against FILE]"); process.exit(2); }
const FOLDERS = ["dom", "domparsing", "shadow-dom", "custom-elements", "url", "encoding", "uievents", "html/dom", "html/semantics", "html/webappapis", "css"];
const LIMIT = 4000, LONG = 15000, TABS = 4, HOST = "web-platform.test", PORT = 8000;

// Which tests there are

const isFolder = (path) => existsSync(join(root, path)) && statSync(join(root, path)).isDirectory(), folders = parts.filter(isFolder), names = parts.filter((p) => !isFolder(p));
const metaOf = (text) => [...text.matchAll(/^\/\/ META: (\w+)=(.*)$/gm)].map((m) => [m[1], m[2].trim()]);
const tests = [], slow = new Set(), leftOut = { "a program on the server": 0, "https": 0, "not a standard yet": 0, "a worker only": 0 };
for (const folder of folders.length ? folders : FOLDERS) for (const name of isFolder(folder) ? readdirSync(join(root, folder), { recursive: true }).sort() : []) {
  const path = join(folder, name); if (/(^|\/)(resources|support|tools|reference|references|crashtests|META\.yml)(\/|$)/.test(path) || /-(manual|ref|notref)\.|\.headers$/.test(path) || !names.every((n) => path.includes(n))) continue;
  const isScript = /\.(any|window)\.js$/.test(path); if (!isScript && !/\.(html|htm|xhtml|xht|svg)$/.test(path)) continue;
  const text = readFileSync(join(root, path), "utf8"); if (!isScript && !text.includes("testharness.js")) continue;
  if (/tentative/.test(path)) { leftOut["not a standard yet"]++; continue; } if (/\.(https|h2|serviceworker)\./.test(path)) { leftOut.https++; continue; } if (/\.py\b/.test(text)) { leftOut["a program on the server"]++; continue; }
  const meta = isScript ? metaOf(text) : [], where = meta.find(([k]) => k === "global")?.[1]; if (where !== undefined && !/\bwindow\b/.test(where) && !path.endsWith(".window.js")) { leftOut["a worker only"]++; continue; }
  const variants = isScript ? meta.filter(([k]) => k === "variant").map(([, v]) => v) : [...text.matchAll(/<meta\s+name=["']?variant["']?\s+content=["']([^"']*)["']/g)].map((m) => m[1]);
  const isLong = isScript ? meta.some(([k, v]) => k === "timeout" && v === "long") : /<meta\s+name=["']?timeout["']?\s+content=["']?long/.test(text);
  for (const v of variants.length ? variants : [""]) { if (isLong) slow.add(`/${isScript ? path.replace(/\.js$/, ".html") : path}${v}`); tests.push(`/${isScript ? path.replace(/\.js$/, ".html") : path}${v}`); }
}

// The server

const TYPES = { ".html": "text/html", ".htm": "text/html", ".xhtml": "application/xhtml+xml", ".xht": "application/xhtml+xml", ".xml": "application/xml", ".svg": "image/svg+xml", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".txt": "text/plain", ".png": "image/png", ".jpg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf", ".mp4": "video/mp4", ".webm": "video/webm", ".mp3": "audio/mpeg", ".wasm": "application/wasm", ".vtt": "text/vtt" };
/** Tells what has come out, and presses keys and buttons with the help of whoever leads the browser. */
const REPORT = `(() => { const tell = globalThis.cyclopsTell; let n = 0; const waits = globalThis.cyclopsWaits = new Map(), { stringify } = JSON;
  if (typeof add_completion_callback !== "function") return; setup({ output: false });
  add_completion_callback((tests, status) => tell?.(stringify({ status: status.status, message: status.message, tests: tests.map((t) => [t.name, t.status, t.status ? String(t.message).slice(0, 2000) : ""]) })));
  globalThis.cyclopsDo = (what) => new Promise((yes, no) => { waits.set(++n, [yes, no]); tell(stringify({ do: what, n })); }); })();`;
const DRIVER = `(() => { const d = window.test_driver_internal; if (!d) return; const at = (e) => { const r = e.getClientRects()[0] ?? e.getBoundingClientRect(); return { x: (Math.max(0, r.left) + Math.min(innerWidth, r.right)) / 2, y: (Math.max(0, r.top) + Math.min(innerHeight, r.bottom)) / 2 }; }; d.in_automation = true;
  d.click = (e, p) => cyclopsDo([{ type: "click", ...(p ?? at(e)) }]); d.send_keys = (e, keys) => { e.focus?.(); return cyclopsDo([{ type: "keys", keys }]); };
  d.action_sequence = (sources) => { const steps = []; const last = {}; for (let i = 0; i < Math.max(...sources.map((s) => s.actions.length)); i++) for (const s of sources) { const a = s.actions[i]; if (!a) continue; if (a.type === "pointerMove") { const o = a.origin && typeof a.origin === "object" ? at(a.origin) : a.origin === "pointer" ? last : { x: 0, y: 0 }; last.x = o.x + a.x; last.y = o.y + a.y; steps.push({ type: "move", ...last }); } else if (a.type === "pause") { if (a.duration) steps.push({ type: "pause", ms: a.duration }); } else if (a.type === "scroll") { const o = a.origin && typeof a.origin === "object" ? at(a.origin) : { x: 0, y: 0 }; steps.push({ ...a, x: o.x + a.x, y: o.y + a.y }); } else steps.push({ ...a, ...last, isTouch: s.parameters?.pointerType === "touch" }); } return cyclopsDo(steps); };
})();`;
const wrapped = (path) => {
  const source = path.replace(/\.html$/, ".js"), text = readFileSync(join(root, source), "utf8"), meta = metaOf(text);
  return `<!doctype html><meta charset=utf-8>${meta.filter(([k]) => k === "title").map(([, v]) => `<title>${v}</title>`).join("")}<script>self.GLOBAL = { isWindow: () => true, isWorker: () => false, isShadowRealm: () => false };</script><script src="/resources/testharness.js"></script><script src="/resources/testharnessreport.js"></script>${meta.filter(([k]) => k === "script").map(([, v]) => `<script src="${v}"></script>`).join("")}<div id=log></div><script src="/${source}"></script>`;
};
/** `{{host}}` and its like in files with `.sub.` in their name. */
const filled = (text, url, headers) => text.replace(/\{\{([^{}]+)\}\}/g, (all, what) => {
  const arg = (name) => new RegExp(`^${name}\\[([^\\]]*)\\]`).exec(what)?.[1]; if (what === "host") return HOST; if (/^ports\[/.test(what)) return /https/.test(what) ? "8443" : /\[1\]$/.test(what) ? "8001" : /ws/.test(what) ? "8666" : String(PORT);
  if (/^domains\[/.test(what)) return arg("domains") ? `${arg("domains")}.${HOST}` : HOST; if (/^hosts\[/.test(what)) { const [, a, b] = /^hosts\[(\w*)\]\[([\w-]*)\]/.exec(what) ?? [], h = a === "alt" ? "not-web-platform.test" : HOST; return b ? `${b}.${h}` : h; }
  if (/^GET\[/.test(what)) return url.searchParams.get(arg("GET")) ?? ""; if (/^headers\[/.test(what)) return headers[arg("headers").toLowerCase()] ?? ""; if (/^location\[/.test(what)) return { server: url.origin, scheme: "http", host: url.host, hostname: url.hostname, port: url.port || "80", path: url.pathname, query: url.search }[arg("location")] ?? ""; if (what === "uuid()") return crypto.randomUUID(); return all;
});
const extra = (file) => existsSync(file) ? readFileSync(file, "utf8").split(/\r?\n/).filter((l) => l.includes(":")).map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()]) : [];
const serve = async (q, r) => {
  q.resume(); let url, path; try { url = new URL(q.url, `http://${HOST}`); path = decodeURIComponent(url.pathname).slice(1).replace(/^resources\/WebIDLParser\.js$/, "resources/webidl2/lib/webidl2.js"); } catch { r.statusCode = 400; return void r.end(); }
  const end = (status, type, body, more = []) => { r.statusCode = status; if (type) r.setHeader("content-type", type); for (const [k, v] of more) r.appendHeader(k, v); r.end(body); };
  if (!/(^|\.)(not-)?web-platform\.test$/.test(url.hostname) || path.split("/").includes("..")) return end(404, "text/plain", "no such host");
  if (path === "resources/testharnessreport.js") return end(200, "text/javascript", REPORT); if (path === "resources/testdriver-vendor.js") return end(200, "text/javascript", DRIVER);
  const file = join(root, path), pipes = (url.searchParams.get("pipe") ?? "").split("|");
  if (/\.(any|window)\.html$/.test(path) && !existsSync(file) && existsSync(file.replace(/\.html$/, ".js"))) return end(200, "text/html", wrapped(path));
  if (path.endsWith(".py") || !existsSync(file) || !statSync(file).isFile()) return end(404, "text/html", "not found");
  let body = readFileSync(file), status = 200; const more = [...extra(join(file, "../__dir__.headers")), ...extra(`${file}.headers`)];
  for (const p of pipes) { const m = /^(\w+)\((.*)\)$/.exec(p); if (m?.[1] === "status") status = Number(m[2]); if (m?.[1] === "header") { const [k, ...v] = m[2].split(","); more.push([k, v.join(",").replace(/\\(.)/g, "$1")]); } if (m?.[1] === "trickle") { const wait = [...m[2].matchAll(/d([\d.]+)/g)].reduce((all, x) => all + Number(x[1]), 0); await pause(Math.min(wait, 5) * 1000); } }
  if (/\.sub\./.test(path) || pipes.includes("sub")) body = filled(body.toString("latin1"), url, q.headers), body = Buffer.from(body, "latin1");
  const type = more.findLast(([k]) => /^content-type$/i.test(k))?.[1] ?? TYPES[extname(path)] ?? "application/octet-stream"; end(status, type, body, more.filter(([k]) => !/^content-(type|length)$/i.test(k)));
};
const server = createServer((q, r) => { serve(q, r).catch(() => { if (!r.headersSent) r.writeHead(500); r.end(); }); }).on("clientError", (_, socket) => socket.destroy()).listen(0, "127.0.0.1"); await new Promise((d) => server.once("listening", d));

// A test in a tab

const KEYS = { "\uE003": ["Backspace", 8], "\uE004": ["Tab", 9], "\uE006": ["Enter", 13, "\r"], "\uE007": ["Enter", 13, "\r"], "\uE008": ["Shift", 16], "\uE009": ["Control", 17], "\uE00A": ["Alt", 18], "\uE00C": ["Escape", 27], "\uE00D": [" ", 32, " "], "\uE00E": ["PageUp", 33], "\uE00F": ["PageDown", 34], "\uE010": ["End", 35], "\uE011": ["Home", 36], "\uE012": ["ArrowLeft", 37], "\uE013": ["ArrowUp", 38], "\uE014": ["ArrowRight", 39], "\uE015": ["ArrowDown", 40], "\uE017": ["Delete", 46], "\uE03D": ["Meta", 91] };
const BUTTONS = ["left", "middle", "right"];
/** Presses and types as the test has asked. */
async function act(p, steps) {
  const held = new Set(), modifiers = () => (held.has("Alt") ? 1 : 0) + (held.has("Control") ? 2 : 0) + (held.has("Meta") ? 4 : 0) + (held.has("Shift") ? 8 : 0), mouse = (type, s, button = "none", clickCount = 0) => p.send("Input.dispatchMouseEvent", { type, x: s.x ?? 0, y: s.y ?? 0, button, clickCount, modifiers: modifiers() });
  const key = (type, c) => { const [name, code, text] = KEYS[c] ?? [c, c.toUpperCase().charCodeAt(0), c]; if (type === "keyDown") held.add(name); else held.delete(name); return p.send("Input.dispatchKeyEvent", { type, key: name, code: /^[a-z]$/i.test(name) ? `Key${name.toUpperCase()}` : name === " " ? "Space" : name, windowsVirtualKeyCode: code, ...(type === "keyDown" && text !== undefined && { text }), modifiers: modifiers() }); };
  const touch = (type, s) => p.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: s.x ?? 0, y: s.y ?? 0 }] }); let isDown = false;
  for (const s of steps) {
    if (s.isTouch && s.type === "pointerDown") { await touch("touchStart", s); isDown = true; continue; } if (s.isTouch && s.type === "pointerUp") { await touch("touchEnd", s); isDown = false; continue; } if (isDown && s.type === "move") { await touch("touchMove", s); continue; }
    if (s.type === "scroll") { await p.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: s.x, y: s.y, deltaX: s.deltaX, deltaY: s.deltaY }); continue; }
    if (s.type === "click") { await mouse("mouseMoved", s); await mouse("mousePressed", s, "left", 1); await mouse("mouseReleased", s, "left", 1); } else if (s.type === "move") await mouse("mouseMoved", s); else if (s.type === "pointerDown") await mouse("mousePressed", s, BUTTONS[s.button ?? 0], 1); else if (s.type === "pointerUp") await mouse("mouseReleased", s, BUTTONS[s.button ?? 0], 1);
    else if (s.type === "pause") await pause(Math.min(s.ms, 1000)); else if (s.type === "keys") for (const c of s.keys) { await key("keyDown", c); await key("keyUp", c); } else if (s.type === "keyDown" || s.type === "keyUp") await key(s.type, s.value); else throw new Error(`no ${s.type}`);
  }
}
/** What came out: `status` of the whole file, 0 if it is sound, and each test with 0 for good. */
async function runOne(c, path) {
  const limit = slow.has(path) ? LONG : LIMIT; let p, over; const done = new Promise((d) => { over = d; }), lost = (message) => ({ status: 9, message, tests: [] });
  const hear = (e) => {
    const m = JSON.parse(e.data); if (m.sessionId === undefined || m.sessionId !== p?.sessionId) return; if (m.method === "Inspector.targetCrashed") return over(lost("the tab has crashed")); if (m.method !== "Runtime.bindingCalled") return;
    const said = JSON.parse(m.params.payload); if (said.do === undefined) return over(said);
    act(p, said.do).then(() => p.raw("Runtime.evaluate", { expression: `cyclopsWaits.get(${said.n})?.[0]()` }), (e) => p.raw("Runtime.evaluate", { expression: `cyclopsWaits.get(${said.n})?.[1](new Error(${JSON.stringify(e.message)}))` }));
  };
  c.ws.addEventListener("message", hear); const timers = [];
  try {
    p = await c.page(); await p.send("Runtime.enable"); await p.send("Runtime.addBinding", { name: "cyclopsTell" }); p.raw("Page.navigate", { url: `http://${HOST}:${PORT}${path}` });
    timers.push(setTimeout(() => p.raw("Runtime.evaluate", { expression: "typeof timeout === 'function' && timeout()" }), limit), setTimeout(() => over(lost("nothing was heard")), limit + 1500));
    return await done;
  } finally { for (const t of timers) clearTimeout(t); c.ws.removeEventListener("message", hear); if (p) c.raw("Target.closeTarget", { targetId: p.targetId }); c.events.length = 0; c.log.length = 0; }
}

const results = from ? JSON.parse(readFileSync(from, "utf8")) : {}, queue = from ? [] : [...tests], suspects = [], begun = Date.now(); let fallen = 0, over = 0; process.setMaxListeners(0); for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(1));
const keep = () => { if (save) writeFileSync(save, JSON.stringify(results)); };
/** Works on the tests of `queue` in some tabs of one browser. If it falls, each of them is a suspect. */
async function work(queue, tabs, isSure) {
  let b, c, opening; const open = async () => { b = await start("--proxy", `http://127.0.0.1:${server.address().port}`); b.child.stderr.resume(); const { child } = b; process.on("exit", () => child.kill()); c = await connect(b.url); setMaxListeners(0, c.ws); };
  // A test that only waits needs no processor. After a second, another one begins beside it.
  const lanes = new Set(); let waiting = 0; const lane = () => { const l = run().finally(() => lanes.delete(l)); lanes.add(l); };
  const run = async () => {
    for (let path; (path = queue.shift()) !== undefined;) {
      let isSlow = false; const timer = setTimeout(() => { if (tabs > 1 && waiting < 24 && queue.length) { isSlow = true; waiting++; lane(); } }, 1000);
      const mine = b, r = await Promise.race([runOne(c, path).catch((e) => ({ status: 9, message: String(e), tests: [] })), mine.ended.then((code) => ({ status: 9, message: `the browser has ended with ${code}`, tests: [], isEnd: true }))]).finally(() => { clearTimeout(timer); if (isSlow) waiting--; });
      if (r.isEnd) { if (isSure) { fallen++; console.log(`CRASHED ${path}: ${r.message}`); results[path] = r; } else suspects.push(path); if (b === mine) opening ??= open().finally(() => { opening = undefined; }); await opening; if (isSlow) return; continue; }
      results[path] = r; if (++over % 500 === 0) { console.error(`${over}/${tests.length} in ${((Date.now() - begun) / 1000).toFixed(0)} s`); keep(); }
      if (isSlow) return;
    }
  };
  await open(); for (let i = 0; i < tabs; i++) lane(); while (lanes.size) await Promise.all(lanes);
  c.close(); b.child.kill(); await b.ended;
}
await Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, () => work(queue, TABS, false))); if (suspects.length) await work(suspects, 1, true);
server.closeAllConnections(); server.close();

// What came out

const groups = new Map(), reasons = new Map(), table = (rows) => { for (const [n, text] of rows) console.log(`${String(n).padStart(7)}  ${text}`); }; const theirs = chrome ? JSON.parse(readFileSync(chrome, "utf8")) : undefined, gaps = []; let good = 0, all = 0, sound = 0;
for (const path of tests) {
  const r = results[path]; if (r === undefined) continue; const group = path.split("/").slice(1, 3).filter((x) => !/\./.test(x)).join("/"), g = groups.get(group) ?? groups.set(group, { files: 0, whole: 0, good: 0, all: 0 }).get(group), passed = r.tests.filter((t) => t[1] === 0).length;
  // A file that says nothing at all counts as one test that has failed.
  const count = Math.max(1, r.tests.length), isWhole = r.status === 0 && passed === r.tests.length; g.files++; g.good += passed; g.all += count; good += passed; all += count; if (isWhole) { g.whole++; sound++; }
  const failures = [...(r.status === 0 ? [] : [["(the whole file)", 0, `${["", "error", "too slow", "a precondition"][r.status] ?? "lost"}: ${r.message ?? ""}`]]), ...r.tests.filter((t) => t[1] !== 0)];
  if (theirs) { const [a, b] = theirs[path]?.c ?? [0, 1]; g.gap = (g.gap ?? 0) + Math.max(0, a - passed); if (a > passed) gaps.push([a - passed, `${path}  ${passed}/${a}`]); if (a < b || a === 0) continue; }
  if (list && failures.length) { console.log(`--- ${path}  ${passed}/${r.tests.length}`); for (const [name, , message] of failures.slice(0, 40)) console.log(`    ${name.slice(0, 140)}: ${message.slice(0, 220).replace(/\s+/g, " ")}`); }
  for (const [, , message] of failures) { const kind = message.replace(/\s+/g, " ").replace(/"(?:[^"\\]|\\.)*"/g, '"…"').replace(/-?\d+(\.\d+)?/g, "N").slice(0, 130), k = reasons.get(kind) ?? reasons.set(kind, { n: 0, path }).get(kind); k.n++; }
}
if (why) { console.log("\nwhy, most often"); table([...reasons].sort((a, b) => b[1].n - a[1].n).slice(0, why).map(([kind, k]) => [k.n, `${kind}  ${k.path}`])); }
if (theirs) { console.log("\nChrome is ahead by  in"); table(gaps.sort((a, b) => b[0] - a[0]).slice(0, why || 20)); }
const lack = (g) => g.gap ?? g.all - g.good;
console.log(theirs ? "\nChrome is ahead by  in" : "\n failed  folder"); table([...groups].sort((a, b) => lack(b[1]) - lack(a[1])).map(([name, g]) => [lack(g), `${name.padEnd(36)} ${(100 * g.good / g.all).toFixed(1).padStart(5)}% of ${String(g.all).padStart(6)} tests, ${g.whole} of ${g.files} files whole`]));
if (against) {
  const old = JSON.parse(readFileSync(against, "utf8")), worse = [], better = []; for (const path of tests) { if (!old[path]) continue; const was = new Map(old[path].tests.map((t) => [t[0], t[1]])), is = new Map(results[path].tests.map((t) => [t[0], t[1]])); for (const [n, s] of was) if (s === 0 && is.get(n) !== 0) worse.push(`${path}: ${n}`); for (const [n, s] of is) if (s === 0 && was.get(n) !== 0) better.push(n); }
  console.log(`\nagainst ${relative(".", against)}: ${better.length} better, ${worse.length} worse`); for (const w of worse.slice(0, 40)) console.log(`    worse: ${w.slice(0, 200)}`);
}
keep(); console.log(`\nleft out: ${Object.entries(leftOut).filter(([, n]) => n).map(([what, n]) => `${n} (${what})`).join(", ") || "nothing"}; ${((Date.now() - begun) / 1000).toFixed(0)} s${fallen ? `, CRASHED ${fallen} times` : ""}`);
console.log(`${sound} of ${tests.length} files whole, ${good}/${all} tests passed (${(100 * good / Math.max(1, all)).toFixed(1)}%)`); process.exit(fallen ? 1 : 0);
