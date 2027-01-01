// Pictures of pages with frames, and pages on paper.
//
//   CYCLOPS=./cyclops node tools/shots.mjs
import { createServer } from "node:http";
import { inflateSync } from "node:zlib";
import { connect, start, until } from "./client.mjs";

const pages = {
  "/chart": `<body style="margin:0"><img width="200" height="70" src="/labels.svg">`,
  "/labels.svg": `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="70">
    <rect width="200" height="70" fill="#fff"/><text x="10" y="46" fill="#0033bb" font-family="Arial" font-size="32">Điểm 85</text></svg>`,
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
const server = createServer((q, r) => { r.setHeader("content-type", q.url.endsWith(".svg") ? "image/svg+xml" : "text/html"); r.end((pages[q.url] ?? "").replaceAll("PORT", server.address().port)); }).listen(0);
await new Promise((d) => server.on("listening", d));
const at = `http://127.0.0.1:${server.address().port}`, b = await start(), c = await connect(b.url);
let bad = 0;
const check = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) bad++; console.log(ok ? `ok   ${name}` : `FAILED ${name}\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`); };

/** The colours of a picture at some places, read by the browser itself. */
const colours = (p, data, places) => p.run(`(async () => { const i = await createImageBitmap(new Blob([Uint8Array.from(atob("${data}"), (x) => x.charCodeAt(0))])), g = document.createElement("canvas").getContext("2d"); g.canvas.width = i.width; g.canvas.height = i.height; g.drawImage(i, 0, 0); return ${JSON.stringify(places)}.map(([x, y]) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3).map((v) => v.toString(16).padStart(2, "0")).join("")); })()`);

const p = await c.page(`${at}/around`);
await until(() => p.run("document.readyState === 'complete'"), "the page");
// Exercise Sub, Up, black rows, repeated rows and per-channel wraparound.
for (const clear of [false, true]) {
  const stripe = ["fa0101", "02ff01", "0201fe", "020102", "ffffff"];
  const black = stripe.map(() => "000000");
  const pixels = [black, stripe, stripe, black, stripe.toReversed(), black].flat();
  const data = await p.run(`(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 5; canvas.height = 6;
    const g = canvas.getContext("2d");
    ${JSON.stringify(pixels)}.forEach((rgb, i) => {
      if (${clear} && i === 0) return;
      g.fillStyle = "#" + rgb; g.fillRect(i%5, Math.floor(i/5), 1, 1);
    });
    return canvas.toDataURL().split(",")[1];
  })()`);
  check("PNG colour type", Buffer.from(data, "base64")[25], clear ? 6 : 2);
  check("PNG filters preserve every pixel", await colours(p, data, pixels.map((_, i) => [i%5, Math.floor(i/5)])), pixels);
}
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
  const sheets = /\/Kids \[(.*?)\]/.exec(object(2))[1].match(/\d+(?= 0 R)/g).map((n) => { const o = object(+n), image = object(+/\/I0? (\d+)/.exec(o)[1]);
    return { box: /MediaBox \[(.*?)\]/.exec(o)[1], words: [...unpacked(+/Contents (\d+)/.exec(o)[1]).toString().matchAll(/<(\w+)> Tj/g)].map((m) => letters(m[1]).trim()).filter(Boolean), links: [...o.matchAll(/URI <(\w+)>/g)].map((m) => Buffer.from(m[1], "hex").toString()), rows: unpacked(+/\/I0? (\d+)/.exec(o)[1]), columns: +/Columns (\d+)/.exec(image)[1] }; });
  return { title: utf16(/Title <feff(\w*)>/.exec(all)[1]), sheets };
};
/** The colour of one pixel of a sheet, whose rows are kept as steps from their neighbours. */
const pixel = ({ rows, columns }, x, y) => { const wide = columns * 3 + 1, line = Buffer.alloc(wide - 1); for (let r = 0; r <= y; r++) { const by = rows[r * wide]; for (let i = 0; i < wide - 1; i++) line[i] = rows[r * wide + 1 + i] + (by === 2 ? line[i] : by === 1 && i > 2 ? line[i - 3] : 0); } return line.subarray(x * 3, x * 3 + 3).toString("hex"); };
// Sheets as pictures here. Those with fonts are looked at in paper.mjs.
const paper = { vector: false, paperWidth: 4, paperHeight: 4, marginTop: 0, marginLeft: 0, marginRight: 0, marginBottom: 0 }, q = await c.page(`${at}/paper`);
const chart = await c.page(`${at}/chart`);
await until(() => chart.run("document.readyState === 'complete'"), "external chart");
const labelPixels = Array.from({length: 40 * 13}, (_, i) => [10 + (i % 40) * 3, 12 + Math.floor(i / 40) * 3]);
const blue = colours => colours.filter(rgb => parseInt(rgb.slice(4), 16) - parseInt(rgb.slice(0, 2), 16) > 60).length > 15;
const png = await chart.send("Page.captureScreenshot", {format: "png", clip: {x: 0, y: 0, width: 200, height: 70, scale: 1}});
check("SVG image labels in a screenshot", blue(await colours(chart, png.data, labelPixels)), true);
const [chartSheet] = read(Buffer.from((await chart.send("Page.printToPDF", paper)).data, "base64")).sheets;
check("SVG image labels on paper", blue(labelPixels.map(([x,y]) => pixel(chartSheet, x*2, y*2))), true);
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
// Paper as Chrome 159 does it. Every sheet as its size and its words.
const printed = async (html, want = {}) => { const d = await c.page(`${at}/paper`); await until(() => d.run("document.readyState === 'complete'"), "the page"); await d.send("Page.setDocumentContent", { frameId: (await d.send("Page.getFrameTree")).frameTree.frame.id, html }); const r = read(Buffer.from((await d.send("Page.printToPDF", { vector: false, ...want })).data, "base64")); await c.send("Target.closeTarget", { targetId: d.targetId }); return r.sheets; };
const axes = `<style>body{margin:0}svg{display:block}</style><div style="height:310px">Report</div>
  <svg width="300" height="150" viewBox="0 0 150 75">
  <g font-family="Arial" font-size="10"><text text-anchor="middle" x="75" y="16">Điểm <tspan>85%</tspan></text>
  <text transform="translate(14 65) rotate(-90)">Kỹ năng</text>
  <text x="35" y="50" fill="none" stroke="blue">Nói</text><text x="110" y="50" fill="red" stroke="blue">Đọc</text>
  <text x="40" y="64" opacity="0">Hidden</text><text x="40" y="61" fill="none">Empty</text>
  <text x="160" y="20">Outside</text></g></svg>`;
check("only painted SVG labels on their own sheet", (await printed(axes, paper)).map(s => s.words), [["Report"], ["Điểm", "85%", "Kỹ năng", "Nói", "Đọc"]]);
const A = "<style>@page{size:A5 landscape;margin:10mm;@bottom-center{content:'Trang ' counter(page) ' / ' counter(pages)}}@page :first{@bottom-center{content:none}}</style><p>one<p style='break-before:page'>two";
check("the size and the margins that a page asks for", (await printed(A, { preferCSSPageSize: true })).map((s) => [s.box, s.words.join("|")]), [["0 0 595.28 419.53", "one"], ["0 0 595.28 419.53", "two|Trang 2 / 2"]]);
check("without asking for it the paper only turns", (await printed(A)).map((s) => s.box), ["0 0 792.00 612.00", "0 0 792.00 612.00"]);
const T = `<title>Hoá đơn</title><style>*{margin:0}td,th{height:40px;padding:0}</style><table><thead><tr><th>Head<tbody>${"<tr><td>row".repeat(20)}<tfoot><tr><td>Foot</table><b style="position:fixed;top:0;right:0">Mark</b>`, no = { paperWidth: 4, paperHeight: 4, marginTop: 0, marginLeft: 0, marginRight: 0, marginBottom: 0 }, count = (s, w) => s.words.filter((x) => x === w).length;
check("a table has its heading and its foot on every sheet, and what is fixed is there too", (await printed(T, no)).map((s) => [count(s, "Head"), count(s, "row"), count(s, "Foot"), count(s, "Mark")]), [[1, 7, 1, 1], [1, 7, 1, 1], [1, 6, 1, 1]]);
const [H] = await printed("<title>Hoá đơn</title><body><i id=x>x</i><script>new MutationObserver(() => document.title = 'seen').observe(document.documentElement, { childList: true })</script>", { displayHeaderFooter: true, headerTemplate: "<b style='font-size:10px'><span class=title></span></b>", footerTemplate: "<b style='font-size:10px'><span class=pageNumber></span> of <span class=totalPages></span></b>" });
check("templates for the margins", H.words.join("|"), "x|Hoá đơn|1|of|1");
check("the page afterwards", await q.run("[told.join(), innerWidth, matchMedia('print').matches]"), ["before,after,1280,before,after,1280", 1280, false]);
check("wrong wishes", [(await q.raw("Page.printToPDF", { pageRanges: "3-1" })).error?.message, (await q.raw("Page.printToPDF", { marginLeft: 9 })).error?.message, (await q.raw("IO.read", { handle: stream })).error?.message], ["Page range syntax error", "invalid print parameters: content area is empty", "Invalid stream handle"]);

for (const rasterDpi of [96, 144, 192]) {
  const compact = read(Buffer.from((await q.send("Page.printToPDF", {...paper, rasterDpi})).data, "base64"));
  check("same paper and selectable text at " + rasterDpi + " dpi", compact.sheets.map(s => [s.columns, s.box, s.words, s.links]),
    first.sheets.map(s => [rasterDpi * 4, s.box, s.words, s.links]));
}
check("reject unsupported resolution", (await q.raw("Page.printToPDF", {rasterDpi: 95})).error?.message, "rasterDpi must be 96, 144 or 192");

c.raw("Browser.close"); await b.ended; server.close(); process.exit(bad ? 1 : 0);
