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
  { name: "the items of a flex box are lines of innerText", html: `<div id="a" style="display:flex"><span>one</span><span>two</span></div><div id="b"><span>one</span><span>two</span></div>`, ask: `[a.innerText, b.innerText]`, want: ["one\ntwo", "onetwo"] },
];

const FILES = { "/add.wasm": ["application/wasm", Buffer.from("0061736d0100000001070160027f7f017f030201000707010361646400000a09010700200020016a0b", "hex")] };
const wanted = PAGES.filter((p) => p.name.includes(process.argv[2] ?? ""));
const server = createServer((request, response) => {
  const path = request.url.split("?")[0], n = /^\/page\/(\d+)$/.exec(path)?.[1], file = FILES[path];
  if (n === undefined && file === undefined) { response.statusCode = 404; response.end(); return; }
  response.setHeader("content-type", file?.[0] ?? "text/html");
  response.end(file?.[1] ?? `<!doctype html><title>x</title><body>${wanted[n].html}`);
}).listen(0, "127.0.0.1");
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
