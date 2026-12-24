// Fonts that a page brings along: which file writes which text, how wide it gets, and what
// `document.fonts` says. Then the files are damaged in thousands of ways, which may give any shapes
// or none but must not bring the browser down.
//
// The fonts in tools/fonts are drawn for this test. Every letter is a block 700 units high, "A" and
// "V" are 700 wide (100 less when they meet), "f" 400, "i" 200, and "fi" together 500. The
// PostScript ones and the heavy end of the variable one are 200 wider.
//
//   CYCLOPS=./cyclops node tools/fonts.mjs [seconds] [seed]
import { readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { brotliCompressSync, brotliDecompressSync } from "node:zlib";
import { check, connect, same, start, until } from "./client.mjs";

const folder = new URL("fonts/", import.meta.url), seconds = +(process.argv[2] ?? 8), first = +(process.argv[3] ?? 1), files = readdirSync(folder).sort(), asked = [];
const face = (family, file, more = "") => `@font-face { font-family: ${family}; src: url(${file}); ${more} }`;
const page = `<!doctype html><style>
  ${face("Plain", "plain.woff2", "unicode-range: U+20, U+41-5A")} ${face("Plain", "plain.woff", "unicode-range: U+61-7a")}
  ${face("Two", "plain.ttf")} ${face("Two", "postscript.otf", "font-weight: bold")} ${face("Heavy", "variable.woff2", "font-weight: 400 800")}
  @font-face { font-family: Late; src: url(gone.woff2) format("woff2"), url(old.eot) format("embedded-opentype"), url(postscript.woff2) format("woff2"); }
  ${face("Broken", "words.txt")} ${face("Unused", "plain.ttf?unused")}
  div { font-size: 100px; position: absolute; white-space: pre } </style>
  <div id=a style="font-family: Plain">AV</div><div id=b style="font-family: Two">fi</div><div id=c style="font-family: Two; font-weight: 700">A</div>
  <div id=d style="font-family: Heavy; font-weight: 600">A</div><div id=e style="font-family: Two; letter-spacing: 10px">fi</div><div id=f style="font-family: Late">A</div><div id=g style="font-family: Two, monospace">Ax</div>
  <div id=h style="font-family: Broken, Two">A</div>`;
const server = createServer((q, r) => {
  const name = q.url.slice(1); asked.push(name);
  if (name === "") { r.setHeader("content-type", "text/html"); r.end("<p>x"); } else if (name === "page") { r.setHeader("content-type", "text/html"); r.setHeader("content-encoding", "br"); r.end(brotliCompressSync(page)); } else if (name === "words.txt") r.end("no font at all");
  else if (files.includes(name.split("?")[0])) r.end(readFileSync(new URL(name.split("?")[0], folder))); else { r.statusCode = 404; r.end("gone"); }
}).listen(0, "127.0.0.1");
await new Promise((d) => server.on("listening", d));
const at = `http://127.0.0.1:${server.address().port}/`, b = await start(), c = await connect(b.url);
let last = "", dead, bad = 0; b.child.stderr.on("data", (x) => (last = (last + x).slice(0, 2000))); b.ended.then((x) => (dead = x));
const open = async (where) => { const p = await c.page(at + where); await until(() => p.run("location.port !== '' && document.readyState === 'complete'"), "the page"); return p; };
const wide = (p, id) => p.run(`+document.getElementById("${id}").getBoundingClientRect().width.toFixed(2)`);
const test = async (name, body) => { try { await body(); console.log(`ok     ${name}`); } catch (e) { bad++; console.log(`FAILED ${name}: ${e.message}`); } };

const p = await open("page");
await test("nothing is fetched to read a page", async () => { same(asked, ["page"], "asked for"); same(await p.run("[document.fonts.size, document.fonts.status, document.fonts.check('10px Two')].join()"), "8,loaded,false", "the set"); });
await test("a script loads what it names", async () => {
  same(await p.run(`document.fonts.load("bold 10px Two", "A").then((l) => l.map((f) => f.family + f.weight + f.status).join())`), "Twoboldloaded", "loaded");
  same(await wide(p, "c"), 90, "the bold one"); same(await p.run("[document.fonts.check('bold 10px Two', 'A'), document.fonts.check('10px Two', 'A')].join()"), "true,false", "check");
  same(await p.run(`document.fonts.load("10px Broken").then(() => "good", (e) => e.name)`), "NetworkError", "a file that is no font");
});
await test("a picture brings what it shows, and no more", async () => {
  await p.send("Page.captureScreenshot"); const names = asked.slice(1).sort();
  same(names, ["gone.woff2", "plain.ttf", "plain.woff2", "postscript.otf", "postscript.woff2", "variable.woff2", "words.txt"], "asked for");
  same([await wide(p, "a"), await wide(p, "b"), await wide(p, "c"), await wide(p, "f")], [130, 50, 90, 90], "widths of AV, fi, a bold A and one from the last source");
});
await test("a variable font has every weight", async () => { same(await wide(p, "d"), 80, "half way"); await p.run(`document.getElementById("d").style.fontVariationSettings = '"wght" 500'`); same(await wide(p, "d"), 75, "by its axis"); });
await test("letters with room between them stay apart", async () => same(await wide(p, "e"), 80, "fi"));
await test("other fonts write what a file does not have", async () => { same(await wide(p, "g"), 130, "A and x"); same(await wide(p, "h"), 70, "after a broken one"); });
await test("a line is as high as the font says", async () => same(await p.run(`document.getElementById("a").getBoundingClientRect().height`), 120, "height"));
await test("FontFace from bytes, and what a canvas makes of it", async () => {
  same(await p.run(`(async () => { const f = new FontFace("Mine", await (await fetch("postscript.otf")).arrayBuffer()), g = document.createElement("canvas").getContext("2d"), say = []; g.font = "100px Mine, monospace"; const before = g.measureText("A").width;
    document.fonts.add(await f.load()); say.push(f.status, document.fonts.has(f), Math.round(g.measureText("AV").width)); g.fillText("V", 0, 100); say.push([...g.getImageData(20, 60, 1, 1).data][3], [...g.getImageData(3, 60, 1, 1).data][3]); document.fonts.delete(f); say.push(g.measureText("A").width === before); return say.join(); })()`), "loaded,true,170,255,0,true", "said");
  same(await p.run(`new FontFace("Bad", new ArrayBuffer(9)).loaded.then(() => "good", (e) => e.name)`), "SyntaxError", "bad bytes");
});
await test("a picture has the shapes of the font", async () => {
  const data = (await p.send("Page.captureScreenshot", { clip: { x: 0, y: 0, width: 300, height: 130, scale: 1 } })).data;
  const seen = await p.run(`(async () => { document.body.innerHTML = '<div style="font-family:Plain;left:0;top:0">A</div>'; return 1; })()`); same(seen, 1, "the page");
  const shot = (await p.send("Page.captureScreenshot", { clip: { x: 0, y: 0, width: 80, height: 120, scale: 1 } })).data; check(data !== shot, "both pictures are the same");
  // A block from 5 to 65 and from 20 to 90, with a hole in the middle.
  same(await p.run(`(async () => { const i = await createImageBitmap(await (await fetch("data:image/png;base64,${shot}")).blob()), g = document.createElement("canvas").getContext("2d"); g.drawImage(i, 0, 0); return [[10, 30], [60, 85], [35, 55], [2, 50], [68, 50], [30, 15], [30, 95]].map(([x, y]) => g.getImageData(x, y, 1, 1).data[0] < 128 ? 1 : 0).join(""); })()`), "1100000", "dark places");
});

// Damage. Files of WOFF2 are damaged once more behind their packing.
const inner = (all) => { const size = all.readUInt32BE(20); for (let s = 48; s < 200; s++) try { return [s, size, brotliDecompressSync(all.subarray(s, s + size))]; } catch { /* Not here. */ } };
let seed = first, total = 0, made = 0; const q = await open(""), end = Date.now() + seconds * 1000;
while (Date.now() < end && dead === undefined) {
  let r = seed, name; const next = (n) => (r = (Math.imul(r, 1103515245) + 12345) >>> 0) % n, batch = [];
  for (let k = 0; k < 20; k++) {
    name = files[next(files.length)]; const whole = readFileSync(new URL(name, folder)), hurt = (d) => { for (let i = 1 + next(5); i--;) d[next(next(3) ? d.length : Math.min(200, d.length))] = next(3) ? next(256) : [0, 255, 127, 128][next(4)]; return d; };
    if (name.endsWith("2") && next(4)) { const [s, , plain] = inner(whole), packed = brotliCompressSync(hurt(plain)), d = Buffer.concat([whole.subarray(0, s), packed]); d.writeUInt32BE(packed.length, 20); batch.push(d); } else batch.push(hurt(next(5) ? whole : whole.subarray(0, 1 + next(whole.length))));
  }
  const n = await Promise.race([b.ended.then(() => null), q.run(`(async () => { const g = document.createElement("canvas").getContext("2d"); let ok = 0; for (const t of ${JSON.stringify(batch.map((d) => d.toString("base64")))}) { const f = new FontFace("X", Uint8Array.from(atob(t), (c) => c.charCodeAt(0)), { weight: "400 800" }); try { await f.loaded; } catch { continue; } ok++; document.fonts.add(f); g.font = "italic 700 20px X"; g.measureText("AVA fi \\u00c5"); g.fillText("AVA fi \\u00c5", 0, 20); document.fonts.delete(f); } return ok; })()`)]);
  if (n === null) { bad++; console.log(`FAILED seed ${seed} brought the browser down: ${last.split("\n").find((l) => /trap|panic/.test(l)) ?? dead}`); break; }
  if (typeof n !== "number") { bad++; console.log(`FAILED seed ${seed}: the page did not say how it went`); }
  made += +n || 0; total += 20; seed++;
}
console.log(`${total} damaged fonts, ${made} of them still a font`);
if (dead === undefined) { c.raw("Browser.close"); await b.ended; }
server.close(); process.exit(bad ? 1 : 0);
