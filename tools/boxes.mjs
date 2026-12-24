// Checks where the layout puts things: the boxes of every element in tools/layout/*.html against
// those that Chrome has, which are kept in tools/layout/boxes.json.
//
//   CYCLOPS=./cyclops node tools/boxes.mjs            compare, more than 3 pixels off is a mistake
//   node tools/boxes.mjs --record FOLDER CHROME       write boxes.json anew. FOLDER has puppeteer-core
import { createServer } from "node:http";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
const dir = new URL("layout/", import.meta.url).pathname, pages = readdirSync(dir).filter((f) => f.endsWith(".html"));
const server = createServer((q, r) => { r.setHeader("content-type", "text/html; charset=utf-8"); r.end(pages.includes(q.url.slice(1)) ? readFileSync(dir + q.url) : ""); }).listen(0, "127.0.0.1");
await new Promise((done) => server.on("listening", done));
const at = (page) => `http://127.0.0.1:${server.address().port}/${page}`;
const read = `JSON.stringify([...document.body.querySelectorAll("*")].map((e) => { const r = e.getBoundingClientRect(); return [e.localName, ...[r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10)]; }))`;
if (process.argv[2] === "--record") {
  const puppeteer = createRequire(process.argv[3] + "/x.js")("puppeteer-core"), chrome = await puppeteer.launch({ executablePath: process.argv[4], headless: true }), out = {};
  for (const page of pages) { const p = await chrome.newPage(); await p.setViewport({ width: 1280, height: 720 }); await p.goto(at(page), { waitUntil: "load" }); out[page] = JSON.parse(await p.evaluate(read)); }
  writeFileSync(dir + "boxes.json", "{\n" + Object.entries(out).map(([k, v]) => `${JSON.stringify(k)}: [\n${v.map((b) => JSON.stringify(b)).join(",\n")}\n]`).join(",\n") + "\n}\n");
  await chrome.close(); process.exit(0);
}
const wanted = JSON.parse(readFileSync(dir + "boxes.json", "utf8")); let bad = 0;
for (const page of pages) {
  const said = await new Promise((done) => execFile(process.env.CYCLOPS ?? "./cyclops", ["fetch", at(page), "--eval", read], { timeout: 20000 }, (e, out, err) => done(e ? String(err || e) : out)));
  let got; try { got = JSON.parse(said); } catch { console.log("BAD ", page, said.slice(0, 200)); bad++; continue; }
  // What Chrome draws itself (the options of a list, what a closed `details` holds) has no box here.
  const off = wanted[page].map((b, i) => [b, got[i]]).filter(([b, g]) => g === undefined || g[0] !== b[0] || (g[3] + g[4] > 0 && b.slice(1).some((n, k) => Math.abs(n - g[k + 1]) > 3)));
  console.log(off.length ? "BAD " : "ok  ", page, `${wanted[page].length - off.length} of ${wanted[page].length} boxes`);
  for (const [b, g] of off.slice(0, 5)) console.log("    wanted", b.join(" "), " got", g?.join(" "));
  if (off.length) bad++;
}
process.exit(bad ? 1 : 0);
