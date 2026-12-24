// What ends up in a picture of a page that is made of several pages.
//
//   BIN=./cyclops node tools/shots.mjs
import { createServer } from "node:http";
import { connect, start, until } from "./client.mjs";

const pages = {
  // Frames of another origin, one of them with a frame of its own.
  "/around": `<body style="margin:0;background:#fff"><iframe src="http://localhost:PORT/red" style="position:absolute;left:20px;top:10px;width:100px;height:50px;border:5px solid #00f"></iframe><iframe src="http://localhost:PORT/clear" style="position:absolute;left:200px;top:10px;width:100px;height:100px;border:0;background:#ff0"></iframe><iframe src="http://localhost:PORT/deep" style="position:absolute;left:20px;top:200px;width:200px;height:100px;border:0"></iframe>`,
  "/red": `<body style="margin:0;background:#f00"><p style="margin:0;width:20px;height:20px;background:#0f0"></p>`,
  "/clear": `<body style="margin:0"><p style="margin:50px 0 0;width:100px;height:50px;background:#000"></p>`,
  "/deep": `<body style="margin:0;background:#0ff"><iframe src="http://127.0.0.1:PORT/red" style="position:absolute;left:100px;top:0;width:50px;height:50px;border:0"></iframe>`,
};
const server = createServer((q, r) => { r.setHeader("content-type", "text/html"); r.end((pages[q.url] ?? "").replaceAll("PORT", server.address().port)); }).listen(0);
await new Promise((d) => server.on("listening", d));
const at = `http://127.0.0.1:${server.address().port}`, b = await start(), c = await connect(b.url);
let bad = 0;
const check = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) bad++; console.log(ok ? `ok   ${name}` : `FAILED ${name}\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`); };

/** The colours of a picture at some places, read by the browser itself. */
const colours = (p, data, places) => p.run(`(async () => { const i = await createImageBitmap(new Blob([Uint8Array.from(atob("${data}"), (x) => x.charCodeAt(0))])), g = document.createElement("canvas").getContext("2d"); g.canvas.width = i.width; g.canvas.height = i.height; g.drawImage(i, 0, 0); return ${JSON.stringify(places)}.map(([x, y]) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3).map((v) => v.toString(16).padStart(2, "0")).join("")); })()`);

const p = await c.page(`${at}/around`);
await until(() => p.run("document.readyState === 'complete'"), "the page");
const places = [[22, 30], [30, 20], [100, 50], [250, 20], [250, 90], [30, 250], [125, 205], [145, 225], [400, 400]];
const want = ["0000ff", "00ff00", "ff0000", "ffff00", "000000", "00ffff", "ff0000", "ff0000", "ffffff"]; want[6] = "00ff00";
const one = await p.send("Page.captureScreenshot", { format: "png" });
check("frames of another origin", await colours(p, one.data, places), want);
const two = await p.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 420, height: 420, scale: 2 } });
check("twice as large", await colours(p, two.data, places.map(([x, y]) => [x * 2, y * 2])), want);
await p.run("document.querySelectorAll('iframe')[1].remove(); 1");
const three = await p.send("Page.captureScreenshot", { format: "png" });
check("after a frame is taken out", await colours(p, three.data, [[250, 20], [30, 20]]), ["ffffff", "00ff00"]);

c.raw("Browser.close"); await b.ended; server.close(); process.exit(bad ? 1 : 0);
