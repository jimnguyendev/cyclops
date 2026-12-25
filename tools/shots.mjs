// Pictures of pages with frames, and pages on paper.
//
//   CYCLOPS=./cyclops node tools/shots.mjs
import { createServer } from "node:http";
import { inflateSync } from "node:zlib";
import { connect, start, until } from "./client.mjs";

const pages = {
  // Frames of another origin, one of them with a frame of its own.
  "/around": `<body style="margin:0;background:#fff"><iframe src="http://localhost:PORT/red" style="position:absolute;left:20px;top:10px;width:100px;height:50px;border:5px solid #00f"></iframe><iframe src="http://localhost:PORT/clear" style="position:absolute;left:200px;top:10px;width:100px;height:100px;border:0;background:#ff0"></iframe><iframe src="http://localhost:PORT/deep" style="position:absolute;left:20px;top:200px;width:200px;height:100px;border:0"></iframe>`,
  "/red": `<body style="margin:0;background:#f00"><p style="margin:0;width:20px;height:20px;background:#0f0"></p>`,
  "/clear": `<body style="margin:0"><p style="margin:50px 0 0;width:100px;height:50px;background:#000"></p>`,
  "/deep": `<body style="margin:0;background:#0ff"><iframe src="http://127.0.0.1:PORT/red" style="position:absolute;left:100px;top:0;width:50px;height:50px;border:0"></iframe>`,
  // On paper of 4 by 4 inches without margins, 384 pixels high: a line that would be cut goes to the next sheet.
  // Boxes that may not be cut and lie over each other like tiles on a roof.
  "/roof": `<body style="margin:0">${Array.from({ length: 40 }, (_, i) => `<div style="position:absolute;top:${i * 40}px;height:300px;break-inside:avoid">tile ${i}</div>`).join("")}`,
  "/text": `<body style="margin:0;font:16px/20px Arial"><ul style="margin:100px 0 0;padding-left:40px"><li><p style="margin:0">words <code style="display:inline-block">code</code></ul>
    <div style="position:absolute;top:200px;display:inline-flex;width:100px"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><a style="background:#888">More words than there is room for</a></span></div>`,
  "/paper": `<title>Đơn 😀</title><style>body { margin: 0; font: 20px/50px Arial } div { height: 50px } p { margin: 0 } @media print { .no { display: none } } .new { break-before: page } .keep { page-break-inside: avoid; height: 300px; background: #f00; color: #fff } .exact { print-color-adjust: exact; background: #0f0 }</style><p class=no>only on screen</p>${Array.from({ length: 10 }, (_, i) => `<div>line ${i}</div>`).join("")}<p class=new>Tiếng Việt 😀 <a href="https://example.com/a?b=(1)">away</a></p><p class=exact>&nbsp;</p><div class=keep>kept</div>`,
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
const words = await c.page(`${at}/text`); await until(() => words.run("document.readyState === 'complete'"), "the page"); const seen = (await words.send("Page.captureScreenshot", { format: "png" })).data;
/** Whether there is anything in a part of the picture. */
const isEmpty = async (x, y, width, height) => (await colours(words, seen, Array.from({ length: width * height }, (_, i) => [x + i % width, y + Math.floor(i / width)]))).every((c) => c === "ffffff");
check("the dot of a list stands at its first line", [await isEmpty(0, 0, 100, 95), await isEmpty(20, 100, 15, 20)], [true, false]);
check("a span in a flex box is cut off", [await isEmpty(102, 195, 200, 30), await isEmpty(0, 200, 100, 20)], [true, false]);
await p.run("document.querySelectorAll('iframe')[1].remove(); 1");
const three = await p.send("Page.captureScreenshot", { format: "png" });
check("after a frame is taken out", await colours(p, three.data, [[250, 20], [30, 20]]), ["ffffff", "00ff00"]);

/** What a PDF says: its title, and the text and the links of every sheet. */
const read = (file) => {
  const all = file.toString("latin1"), start = +/startxref\n(\d+)/.exec(all)[1], places = [...all.slice(start).matchAll(/^(\d{10}) 00000 n/gm)].map((m) => +m[1]);
  const object = (n) => { if (!all.startsWith(`${n} 0 obj`, places[n - 1])) throw new Error(`object ${n} is elsewhere`); return all.slice(places[n - 1], all.indexOf("endobj", places[n - 1])); };
  const unpacked = (n) => { const o = object(n), at = o.indexOf("stream\n") + 7; return inflateSync(Buffer.from(o.slice(at, at + +/\/Length (\d+)/.exec(o)[1]), "latin1")); };
  const utf16 = (hex) => Buffer.from(hex, "hex").swap16().toString("utf16le"), rare = new Map([...unpacked(5).toString().matchAll(/^1 beginbfchar <(\w+)> <(\w+)> endbfchar$/gm)].map((m) => [m[1], utf16(m[2])]));
  const letters = (hex) => hex.match(/..../g).map((h) => rare.get(h) ?? utf16(h)).join("");
  const sheets = /\/Kids \[(.*?)\]/.exec(object(2))[1].match(/\d+(?= 0 R)/g).map((n) => { const o = object(+n), image = object(+/\/I (\d+)/.exec(o)[1]);
    return { box: /MediaBox \[(.*?)\]/.exec(o)[1], words: [...unpacked(+/Contents (\d+)/.exec(o)[1]).toString().matchAll(/<(\w+)> Tj/g)].map((m) => letters(m[1]).trim()).filter(Boolean), links: [...o.matchAll(/URI <(\w+)>/g)].map((m) => Buffer.from(m[1], "hex").toString()), rows: unpacked(+/\/I (\d+)/.exec(o)[1]), columns: +/Columns (\d+)/.exec(image)[1] }; });
  return { title: utf16(/Title <feff(\w*)>/.exec(all)[1]), sheets };
};
/** The colour of one pixel of a sheet, whose rows are kept as steps from their neighbours. */
const pixel = ({ rows, columns }, x, y) => { const wide = columns * 3 + 1, line = Buffer.alloc(wide - 1); for (let r = 0; r <= y; r++) { const by = rows[r * wide]; for (let i = 0; i < wide - 1; i++) line[i] = rows[r * wide + 1 + i] + (by === 2 ? line[i] : i > 2 ? line[i - 3] : 0); } return line.subarray(x * 3, x * 3 + 3).toString("hex"); };
const paper = { paperWidth: 4, paperHeight: 4, marginTop: 0, marginLeft: 0, marginRight: 0, marginBottom: 0 }, q = await c.page(`${at}/paper`);
await until(() => q.run("document.readyState === 'complete'"), "the page");
await q.run("window.told = []; onbeforeprint = () => told.push('before'); onafterprint = () => told.push('after', innerWidth); 1");
const first = read(Buffer.from((await q.send("Page.printToPDF", paper)).data, "base64"));
check("the title of a PDF", first.title, "Đơn 😀");
check("what is on which sheet", first.sheets.map((s) => s.words.join("|").replace("Tiếng Việt 😀|away", "Tiếng Việt 😀 away")), ["line 0|line 1|line 2|line 3|line 4|line 5|line 6", "line 7|line 8|line 9", "Tiếng Việt 😀 away", "kept"]);
check("links and the size of a sheet", [first.sheets.flatMap((s) => s.links), first.sheets[0].box], [["https://example.com/a?b=(1)"], "0 0 288.00 288.00"]);
check("no backgrounds unless a page insists", [pixel(first.sheets[2], 600, 150), pixel(first.sheets[3], 600, 300)], ["00ff00", "ffffff"]);
const roof = await c.page(`${at}/roof`); await until(() => roof.run("document.readyState === 'complete'"), "the page");
check("boxes over each other", read(Buffer.from((await roof.send("Page.printToPDF", paper)).data, "base64")).sheets.length, 5);
const { stream } = await q.send("Page.printToPDF", { ...paper, printBackground: true, pageRanges: "2, 4-", transferMode: "ReturnAsStream" }), parts = [];
for (let end = false; !end;) { const r = await q.send("IO.read", { handle: stream, size: 1000, offset: parts.reduce((n, x) => n + x.length, 0) }); parts.push(Buffer.from(r.data, "base64")); end = r.eof; }
await q.send("IO.close", { handle: stream });
const second = read(Buffer.concat(parts));
check("some sheets, with backgrounds, in pieces", [second.sheets.map((s) => s.words[0]), pixel(second.sheets[1], 600, 300)], [["line 7", "kept"], "ff0000"]);
check("the page afterwards", await q.run("[told.join(), innerWidth, matchMedia('print').matches]"), ["before,after,1280,before,after,1280", 1280, false]);
check("wrong wishes", [(await q.raw("Page.printToPDF", { pageRanges: "3-1" })).error?.message, (await q.raw("Page.printToPDF", { marginLeft: 9 })).error?.message, (await q.raw("IO.read", { handle: stream })).error?.message], ["Page range syntax error", "invalid print parameters: content area is empty", "Invalid stream handle"]);

c.raw("Browser.close"); await b.ended; server.close(); process.exit(bad ? 1 : 0);
