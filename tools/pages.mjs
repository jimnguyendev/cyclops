// Small pages with a known answer: things a page does that a script alone cannot show.
//
//   CYCLOPS=./cyclops node tools/pages.mjs [part of a name]
import { execFile } from "node:child_process";
import { createServer } from "node:http";

/** Each page is loaded, then the script is run in it. `files` are what else the server has. */
const PAGES = [
  { name: "setting the hash stays on the page", html: `<script>window.kept = 1; location.hash = ""; location.hash = "#a"; location.hash = "";</script>`, ask: `[window.kept, location.hash, location.href.endsWith("#"), history.length]`, want: [1, "", true, 3] },
  { name: "WebAssembly over the network", html: `<script>WebAssembly.instantiateStreaming(fetch("/add.wasm")).then((r) => { window.sum = r.instance.exports.add(40, 2); });</script>`, ask: `sum`, want: 42 },
  { name: "measuring text on a canvas", html: `<canvas></canvas>`, ask: `(() => { const c = document.querySelector("canvas").getContext("2d"); c.font = "20px sans-serif"; const one = c.measureText("ab").width; c.font = "40px sans-serif"; return [one > 0, c.measureText("ab").width === 2 * one, c.measureText("").width]; })()`, want: [true, true, 0] },
  { name: "pixels of a canvas", html: `<canvas id="e" width="20" height="10"></canvas><script>const c = e.getContext("2d"); c.fillStyle = "#f00"; c.fillRect(2, 2, 10, 5); const at = (x, y) => [...c.getImageData(x, y, 1, 1).data].join(); window.seen = [at(3, 3), at(0, 0), at(-1, -1)]; const i = new Image(); i.onload = () => { c.clearRect(0, 0, 20, 10); c.drawImage(i, 4, 0); seen.push(at(3, 3), at(7, 3)); e.width = 20; seen.push(at(7, 3), c.fillStyle); }; i.src = e.toDataURL();</script>`, ask: `seen`, want: ["255,0,0,255", "0,0,0,0", "0,0,0,0", "0,0,0,0", "255,0,0,255", "0,0,0,0", "#000000"] },
  { name: "a canvas with a picture of another origin", html: `<script>const load = (src, cors) => new Promise((yes) => { const i = new Image(); if (cors) i.crossOrigin = ""; i.onload = () => yes(i); i.onerror = () => yes(null); i.src = src; }); const read = (i) => { const c = new OffscreenCanvas(4, 4).getContext("2d"); c.drawImage(i, 0, 0); try { return [...c.getImageData(1, 1, 1, 1).data].join(); } catch (e) { return e.name; } }; (async () => { const [own, far, open, closed] = await Promise.all([load("/red.png"), load("http://localhost:PORT/red.png"), load("http://localhost:PORT/open.png", true), load("http://localhost:PORT/red.png", true)]); window.seen = [own.width, read(own), read(far), read(open), closed]; })();</script>`, ask: `seen`, want: [4, "255,0,0,255", "SecurityError", "255,0,0,255", null] },
  { name: "the items of a flex box are lines of innerText", html: `<div id="a" style="display:flex"><span>one</span><span>two</span></div><div id="b"><span>one</span><span>two</span></div>`, ask: `[a.innerText, b.innerText]`, want: ["one\ntwo", "onetwo"] },
  { name: "a picture of three megabytes in its address", html: `<script>const i = new Image(); i.onload = () => { window.size = [i.width, i.src.length]; }; i.src = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAUAAAAHCAYAAAA" + "A".repeat(3e6);</script>`, ask: `size`, want: [5, 3000061] },
  { name: "messages to a frame of another origin", html: `<iframe id="f" src="http://localhost:PORT/echo"></iframe><script>const w = f.contentWindow; window.log = []; onmessage = (e) => { log.push(e.data === "ready" ? [e.data, e.source === w, e.origin === f.src.slice(0, -5)] : e.data); if (e.data === "ready") { w.postMessage({ n: -0, d: new Date(5), m: new Map([[1, new Uint8Array([7])]]), b: 10n }, "http://localhost:PORT"); w.postMessage("lost", "http://example.com"); } }; f.onload = () => log.push("load");</script>`, ask: `[log.length, log.find((x) => x[0] === "ready"), log.find((x) => x.got)?.kinds, log.find((x) => x.got)?.got.m.get(1)[0], Object.is(log.find((x) => x.got)?.got.n, -0), log.find((x) => x.got)?.from, log.find((x) => x.got)?.isParent, log.includes("load"), f.contentDocument]`, want: [3, ["ready", true, true], ["[object Number]", "[object Date]", "[object Map]", "[object BigInt]"], 7, true, true, true, true, null] },
  { name: "a port to a frame of another origin", html: `<script>onmessage = (e) => { const c = new MessageChannel(); c.port1.onmessage = (m) => { window.said = m.data; }; e.source.postMessage({ port: true }, "*", [c.port2]); c.port1.postMessage({ a: [1, 2] }); };</script><iframe src="http://localhost:PORT/echo"></iframe>`, ask: `window.said`, want: ["over the port", { a: [1, 2] }] },
  { name: "what a frame of another origin sees", html: `<script>onmessage = (e) => { window.said = e.data; };</script><iframe name="inside" width="200" src="http://localhost:PORT/around"></iframe>`, ask: `[said, (() => { try { frames[0].document; } catch (e) { return e.name; } })(), frames.inside === frames[0], frames.length]`, want: [["SecurityError", true, true, "inside", 1, 200, ""], "SecurityError", true, 1] },
  { name: "frames in frames", html: `<script>window.all = []; onmessage = (e) => { all.push(e.data); };</script><iframe src="http://localhost:PORT/outer"></iframe>`, ask: `all.sort()`, want: [["deep", "127.0.0.1", false], ["deep", "localhost", false]] },
  { name: "a frame that is taken out", html: `<iframe id="f" src="http://localhost:PORT/echo"></iframe><script>onmessage = () => { const w = f.contentWindow; f.remove(); window.gone = [w.closed, frames.length]; };</script>`, ask: `[gone, document.readyState]`, want: [[true, 0], "complete"] },
  { name: "the scripts of a frame of the same origin", html: `<script>onmessage = (e) => { window.said = [e.data, e.source === frames[0], localStorage.from]; };</script><iframe src="/same"></iframe>`, ask: `said`, want: [["/same", true], true, "frame"] },
  { name: "reaching into a frame of the same origin", html: `<iframe id="f" src="/same"></iframe><script>f.onload = () => { window.seen = [f.contentWindow.location.pathname, f.contentDocument.getElementById("p").textContent, f.contentWindow.document === f.contentDocument]; };</script>`, ask: `seen`, want: ["/same", "still", true] },
  { name: "the browser says who it is", html: ``, ask: `[navigator.userAgent.startsWith("Mozilla/5.0 (compatible; Cyclops/"), "Mozilla/" + navigator.appVersion === navigator.userAgent]`, want: [true, true] },
  { name: "a picture without an address", html: `<script>window.log = []; for (const src of ["", " "]) { const i = document.createElement("img"); i.onload = () => log.push("load"); i.onerror = () => log.push("error"); i.setAttribute("src", src); document.body.append(i); }</script>`, ask: `log`, want: ["error", "error"] },
  { name: "a form that is sent into a frame", html: `<iframe name="to" id="f"></iframe><form action="http://localhost:PORT/around" target="to"><input name="q" value="1"></form><script>onmessage = (e) => { window.said = e.data[3]; }; document.forms[0].submit();</script>`, ask: `said`, want: "to" },
];

// Pages of another origin (the server also answers as "localhost"), for frames.
const INNER = {
  "/echo": `<p>inner</p><script>onmessage = (e) => { const v = e.data; if (v?.port) { e.ports[0].onmessage = (m) => e.ports[0].postMessage(["over the port", m.data]); return; } e.source.postMessage({ got: v, kinds: v instanceof Object && Object.values(v).map((x) => Object.prototype.toString.call(x)), from: e.origin === document.referrer.replace(/\\/[^/]*$/, "").replace(/\\/page$/, ""), isParent: e.source === parent }, e.origin); }; parent.postMessage("ready", "*");</script>`,
  "/same": `<p id="p">still</p><script>p.textContent = "moved"; localStorage.setItem("from", "frame"); parent.postMessage([location.pathname, document.referrer.includes("/page/")], location.origin);</script>`,
  "/around": `<script>let kept; try { parent.document; } catch (e) { kept = e.name; } parent.postMessage([kept, window !== parent, parent === top, window.name, location.ancestorOrigins.length, innerWidth, document.cookie], "*");</script>`,
  "/outer": `<iframe src="/deep"></iframe><iframe src="http://127.0.0.1:PORT/deep"></iframe>`,
  "/deep": `<script>top.postMessage(["deep", location.hostname, parent === top], "*");</script>`,
};
const RED = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGP4z8AARwzEcQCukw/x0F8jngAAAABJRU5ErkJggg==", "base64");
const FILES = { "/red.png": ["image/png", RED], "/open.png": ["image/png", RED], "/add.wasm": ["application/wasm", Buffer.from("0061736d0100000001070160027f7f017f030201000707010361646400000a09010700200020016a0b", "hex")] };
const wanted = PAGES.filter((p) => p.name.includes(process.argv[2] ?? ""));
const server = createServer((request, response) => {
  const path = request.url.split("?")[0], n = /^\/page\/(\d+)$/.exec(path)?.[1], file = FILES[path];
  const port = server.address().port, inner = INNER[path];
  if (inner !== undefined) { response.setHeader("content-type", "text/html"); response.end(`<!doctype html><body>${inner.replaceAll("PORT", port)}`); return; }
  if (n === undefined && file === undefined) { response.statusCode = 404; response.end(); return; }
  if (path === "/open.png") response.setHeader("access-control-allow-origin", "*");
  response.setHeader("content-type", file?.[0] ?? "text/html");
  response.end(file?.[1] ?? `<!doctype html><title>x</title><body>${wanted[n].html.replaceAll("PORT", port)}`);
}).listen(0);
await new Promise((done) => server.on("listening", done));

let bad = 0;
for (const [n, page] of wanted.entries()) {
  const args = ["fetch", `http://127.0.0.1:${server.address().port}/page/${n}`, "--eval", `JSON.stringify(${page.ask})`];
  const said = await new Promise((done) => execFile(process.env.CYCLOPS ?? "./cyclops", args, { encoding: "utf8", timeout: 20_000 }, (error, out, err) => done((out || err || String(error)).trim())));
  if (said !== JSON.stringify(page.want)) { bad++; console.log(`BAD ${page.name}\n    wanted ${JSON.stringify(page.want)}\n    got    ${said.slice(0, 300)}`); }
}
server.close();
console.log(`${wanted.length - bad}/${wanted.length} pages`);
process.exitCode = bad ? 1 : 0;
