// Pages that try to bring the browser down. Each must end with an answer: an error is fine, a
// crash or no end is not.     CYCLOPS=./cyclops node tools/hostile.mjs [part of a name]
import { spawn } from "node:child_process";
import { createServer } from "node:http";

const DEEP = 200_000;
const js = (code) => `<!doctype html><title>x</title><body><p id=p>text</p><script>${code}</script>`;
/** Functions that recurse, loop and ask for memory until something stops them. */
const EVIL = `const e = new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from(atob("AGFzbQEAAAABDQNgAW8Bb2AAAGAAAX8CBwEBZQFmAAADBgUBAAECAgQEAW8AAQUDAQABBy8HAW0CAAF0AQAEZGVlcAABBGJhY2sAAgdmb3JldmVyAAMEZ3JvdwAEBHdpZGUABQo+BQQAEAELBgAgABAACwcAA0AMAAsLEQADQEHoB0AAQX9HDQALPwALFgADQNBvQcCEPfwPAEF/Rw0AC/wQAAs="), (c) => c.charCodeAt(0))), { e: { f: (x) => e.back(x) } }).exports;`;
const PAGES = {
  "frames in frames without end": js(`const f = document.createElement("iframe"), n = +location.search.slice(1) || 0; f.src = "http://" + (location.hostname === "localhost" ? "127.0.0.1" : "localhost") + ":" + location.port + location.pathname + "?" + (n + 1); document.body.append(f);`),
  "very many frames": js(`for (let i = 0; i < 5000; i++) { const f = document.createElement("iframe"); f.src = "http://localhost:" + location.port + "/none?" + i; document.body.append(f); }`),
  "frames that shout at each other": js(`if (parent === window) { for (let i = 0; i < 3; i++) { const f = document.createElement("iframe"); f.src = "http://localhost:" + location.port + location.pathname + "?" + i; document.body.append(f); } } onmessage = (e) => { for (let i = 0; i < 2; i++) e.source.postMessage("x".repeat(1000), "*"); }; if (parent !== window) parent.postMessage("a", "*");`),
  "prototype through a proxy to itself": js(`const o = {}, p = new Proxy(o, {}); Object.setPrototypeOf(o, p); for (const f of [() => o.x, () => { o.x = 1; }, () => "x" in o, () => { for (const k in o); }]) try { f(); } catch {}`),
  "proxies in proxies": js(`let p = () => 1; for (let i = 0; i < ${DEEP}; i++) p = new Proxy(p, {}); for (const f of [() => typeof p, () => p.x, () => p(), () => new p, () => Array.isArray(p), () => Object.keys(p), () => ({}) instanceof p, () => Object.freeze(p), () => delete p.x]) try { f(); } catch {}`),
  "bound functions in bound functions": js(`let f = function () {}; for (let i = 0; i < ${DEEP}; i++) f = f.bind(null); for (const g of [() => f(), () => new f, () => ({}) instanceof f, () => f.name]) try { g(); } catch {}`),
  "endless recursion": js(`const f = () => f() + 1; try { f(); } catch {} const g = { get x() { return this.x; }, toString() { return "" + this; }, valueOf() { return +this; } }; for (const h of [() => g.x, () => "" + g, () => +g, () => [g].join()]) try { h(); } catch {}`),
  "recursion through natives": js(`const f = () => [1].map(f); try { f(); } catch {} const g = () => "a".replace(/a/, g); try { g(); } catch {} const h = () => Reflect.apply(h, null, []); try { h(); } catch {} const k = () => JSON.stringify({ toJSON: k }); try { k(); } catch {}`),
  "arrays in arrays": js(`let a = []; for (let i = 0; i < ${DEEP}; i++) a = [a]; for (const f of [() => a.join(), () => JSON.stringify(a), () => a.flat(Infinity), () => structuredClone(a), () => console.log(a), () => String(a)]) try { f(); } catch {}`),
  "deep source": js(`for (const [a, b] of [["(", ")"], ["[", "]"], ["{", "}"], ["-", ""], ["a=>", ""], ["if(1)", ""], ["\`\${", "}\`"], ["f(", ")"], ["!", ""], ["x?", ":1"], ["async()=>{", "}"], ["new ", ""], ["class A extends ", ""]]) try { new Function(a.repeat(${DEEP}) + "1" + b.repeat(${DEEP})); } catch {} try { JSON.parse("[".repeat(${DEEP})); } catch {} try { eval("1" + "+1".repeat(${DEEP})); } catch {} try { eval("a" + ".b".repeat(${DEEP})); } catch {}`),
  "deep patterns": js(`for (const s of ["(".repeat(${DEEP}) + ")".repeat(${DEEP}), "(?:".repeat(${DEEP}) + ")".repeat(${DEEP}), "a|".repeat(${DEEP}), "(?=".repeat(5000) + "a" + ")".repeat(5000)]) try { new RegExp(s).exec("aaaa"); } catch {} try { /(a*)*b/.exec("a".repeat(40)); } catch {} try { /^(?:a|a)*$/.exec("a".repeat(300000) + "b"); } catch {}`),
  "deep elements": `<!doctype html><title>x</title><body><script></script>${"<div>".repeat(DEEP)}text`,
  "deep elements by script": js(`let e = document.body; for (let i = 0; i < 20000; i++) e = e.appendChild(document.createElement("i")); e.textContent = "x"; for (const f of [() => document.body.outerHTML.length, () => document.body.cloneNode(true), () => document.body.innerText, () => document.body.textContent, () => e.getBoundingClientRect(), () => getComputedStyle(e).color, () => e.closest("p"), () => document.querySelectorAll("i i i").length, () => document.body.normalize(), () => e.click(), () => document.body.remove()]) try { f(); } catch {}`),
  "shadow trees in shadow trees": `<!doctype html><title>x</title><body>${"<div><template shadowrootmode=open><slot></slot>".repeat(20000)}text<script>document.body.getHTML({ serializableShadowRoots: true }); document.body.cloneNode(true); document.body.innerText; document.elementFromPoint(9, 9)</script>`,
  "deep formatting": `<!doctype html><title>x</title><body>${"<b><a>".repeat(20000)}${"<table>".repeat(5000)}x`,
  "deep styles": `<!doctype html><title>x</title><style>${"a{".repeat(100000)} ${":not(".repeat(20000)} b{color:${"calc(".repeat(50000)}}${"@media all{".repeat(50000)}</style><body><a>x`,
  "too much memory": js(`const l = []; try { while (true) l.push("x".repeat(100) + l.length, {}, []); } catch {}`),
  "a huge string": js(`let s = "ab"; try { while (true) s += s; } catch {} try { "x".repeat(2 ** 30); } catch {} try { new Array(2 ** 32 - 1).fill(1); } catch {} try { new ArrayBuffer(2 ** 40); } catch {} try { new Uint8Array(2 ** 31); } catch {} try { "x".padStart(2 ** 31); } catch {}`),
  "strings joined from the left and right": js(`let s = ""; for (let i = 0; i < 300000; i++) s = i % 2 ? s + "ab" : "ab" + s; s.charCodeAt(5); const t = s + s; t.length; t.indexOf("zz");`),
  "endless promises": js(`(async () => { while (true) await 0; })();`),
  "endless timers": js(`const f = () => setTimeout(f, 0); f(); setInterval(() => {}, 0);`),
  "a loop without end": js(`while (true) {}`),
  "endless recursion in WebAssembly": js(`${EVIL} for (const f of [() => e.deep(), () => e.back(1)]) try { f(); } catch {}`),
  "WebAssembly without end": js(`${EVIL} e.forever();`),
  "WebAssembly that wants all memory": js(`${EVIL} for (const f of [() => e.grow(), () => e.wide(), () => { while (true) new WebAssembly.Memory({ initial: 1000 }); }]) try { f(); } catch {}`),
  "canvases without end": js(`const all = []; for (;;) { const c = new OffscreenCanvas(8000, 8000).getContext("2d"); c.fillRect(0, 0, 1, 1); all.push(c); }`),
  "a canvas with senseless numbers": js(`const e = document.createElement("canvas"); e.width = 1e9; const c = e.getContext("2d"); c.fillRect(0, 0, 9, 9); e.width = 50; for (const n of [1e308, -1e308, 1e-308, NaN, Infinity, 1e15]) { c.fillRect(n, n, n, n); c.lineWidth = n; c.setLineDash([Math.abs(n) || 1, 1e-9]); c.beginPath(); c.moveTo(-n, 3); c.lineTo(n, 5); c.arc(5, 5, Math.abs(n) || 1, 0, n); c.bezierCurveTo(n, 1, 2, n, 9, 9); c.stroke(); c.fill(); c.clip(); c.scale(n, 1 / n); c.shadowBlur = Math.abs(n); c.shadowColor = "red"; c.fillText("x", n, 1); c.getImageData(n, 1, 5, 5); c.drawImage(new OffscreenCanvas(5, 5), n, 1, 5, n); }`),
  "endless mutation": js(`new MutationObserver(() => { document.body.append("x"); }).observe(document.body, { childList: true }); document.body.append("x");`),
  "a frame of itself": `<!doctype html><title>x</title><body><iframe src="/"></iframe><iframe src="/"></iframe>`,
  "a redirect to itself": js(`location.reload();`),
};

/** These never end by themselves. The limit for one script (15 s) is tried with the two loops, here a shorter one for the whole page does. */
const ENDLESS = new Set(["WebAssembly that wants all memory", "deep patterns", "endless mutation", "endless promises"]);

const wanted = Object.entries(PAGES).filter(([name]) => name.includes(process.argv[2] ?? ""));
const server = createServer((request, response) => {
  const n = /^\/(\d+)/.exec(request.url)?.[1] ?? /\/(\d+)/.exec(request.headers.referer ?? "")?.[1] ?? 0;
  response.setHeader("content-type", "text/html");
  response.end(wanted[n]?.[1] ?? "");
}).listen(0);
await new Promise((done) => server.on("listening", done));
let bad = 0, next = 0;
await Promise.all(Array.from({ length: 2 }, async () => {
  while (next < wanted.length) {
    const n = next++, [name] = wanted[n], from = Date.now();
    const child = spawn(process.env.CYCLOPS ?? "./cyclops", ["fetch", `http://127.0.0.1:${server.address().port}/${n}`, "--eval", "document.title", ...ENDLESS.has(name) ? ["--timeout", "5000"] : []], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { out += d; });
    const clock = setTimeout(() => child.kill("SIGKILL"), 30_000);
    const [code, signal] = await new Promise((done) => child.on("exit", (...how) => done(how)));
    clearTimeout(clock);
    const good = !signal && code !== null && code < 128 && !/panic|trap/i.test(out);
    if (!good) bad++;
    console.log(`${good ? "ok  " : "BAD "} ${((Date.now() - from) / 1000).toFixed(1).padStart(5)} s  ${name}${good ? "" : `: ${signal ?? code} ${out.slice(0, 200).replace(/\n/g, " ")}`}`);
  }
}));
server.close();
console.log(bad ? `${bad} of ${wanted.length} brought it down` : `all ${wanted.length} survived`);
process.exitCode = bad ? 1 : 0;
