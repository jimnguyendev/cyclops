// Reads the image files in tools/images, compares them with the pixels that other programs see, and
// then damages them in thousands of ways. A damaged file may give any picture or none, but it must
// not bring the browser down.
//
//   CYCLOPS=./cyclops node tools/images.mjs [seconds] [seed]
//   CYCLOPS=./cyclops node tools/images.mjs --write     after adding a file; look at the pictures first
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { connect, start, until } from "./client.mjs";

const folder = new URL("images/", import.meta.url), list = new URL("list.json", folder), writes = process.argv[2] === "--write";
const seconds = +(process.argv[2] ?? 8) || 0, first = +(process.argv[3] ?? 1), files = readdirSync(folder).filter((f) => f !== "list.json").sort();
const server = createServer((q, r) => { if (q.url === "/") { r.setHeader("content-type", "text/html"); r.end("<p>x"); } else if (q.url === "/slow") { r.setHeader("content-type", "text/html"); r.end("<img id=a src=/never>"); } else if (q.url === "/never") return; else r.end(readFileSync(new URL(q.url.slice(1), folder))); }).listen(0, "127.0.0.1");
await new Promise((d) => server.on("listening", d));
const b = await start(), c = await connect(b.url), p = await c.page(`http://127.0.0.1:${server.address().port}/`);
let last = "", dead; b.child.stderr.on("data", (x) => (last = (last + x).slice(0, 2000))); b.ended.then((x) => (dead = x));
await until(() => p.run("location.port !== '' && document.readyState === 'complete'"), "the page");
await p.run("window.g = document.createElement('canvas').getContext('2d'); 1");

let bad = 0; const want = writes ? {} : JSON.parse(readFileSync(list, "utf8"));
for (const f of files) {
  const got = await p.run(`(async () => { const i = await createImageBitmap(await (await fetch("/${f}")).blob()); g.canvas.width = i.width; g.canvas.height = i.height; g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, i.width, i.height).data; let s = ""; for (let k = 0; k < d.length; k += 30000) s += String.fromCharCode(...d.subarray(k, k + 30000)); return i.width + "x" + i.height + " " + btoa(s); })()`);
  const [size, pixels = ""] = String(got).split(" "), said = `${size} ${createHash("sha256").update(pixels).digest("hex").slice(0, 16)}`;
  if (writes) want[f] = said; else if (said !== want[f]) { bad++; console.log(`FAILED ${f}: ${said}, want ${want[f]}`); }
}
if (writes) writeFileSync(list, JSON.stringify(want, null, 2) + "\n"); else console.log(`${files.length - bad}/${files.length} files as they should be`);

// The same seed damages the same bytes.
let seed = first, total = 0, made = 0; const end = Date.now() + seconds * 1000;
while (!writes && Date.now() < end && dead === undefined) {
  const f = files[seed % files.length];
  const n = await Promise.race([b.ended.then(() => null), p.run(`(async () => { const all = new Uint8Array(await (await fetch("/${f}")).arrayBuffer()); let r = ${seed}, ok = 0; const next = (n) => (r = (Math.imul(r, 1103515245) + 12345) >>> 0) % n;
    for (let k = 0; k < 20; k++) { const b = all.slice(0, next(4) ? all.length : 1 + next(all.length)); for (let i = 1 + next(6); i--;) b[next(next(2) ? Math.min(80, b.length) : b.length)] = next(256); try { await createImageBitmap(new Blob([b])); ok++; } catch {} } return ok; })()`)]);
  if (n === null) { bad++; console.log(`FAILED ${f} with seed ${seed} brought the browser down: ${last.split("\n").find((l) => /trap|panic/.test(l)) ?? dead}`); break; }
  made += n; total += 20; seed++;
}
if (!writes) console.log(`${total} damaged files, ${made} of them still a picture`);

// A picture that never answers is waited for once, and is not there.
if (!writes && dead === undefined) {
  const slow = await c.page(`http://127.0.0.1:${server.address().port}/slow`); await until(() => slow.run("document.readyState === 'complete' && window.a !== undefined"), "the other page");
  const ask = async () => { const from = Date.now(), said = await slow.run("JSON.stringify([a.complete, a.naturalWidth])"); return `${said} ${Date.now() - from < 1000 ? "at once" : "later"}`; }, said = [await ask(), await ask()].join(", ");
  const isGood = said === "[false,0] later, [false,0] at once"; if (!isGood) bad++; console.log(`${isGood ? "ok  " : "FAILED"} a picture that never answers${isGood ? "" : `: ${said}`}`);
}
if (dead === undefined) { c.raw("Browser.close"); await b.ended; }
server.close(); process.exit(bad ? 1 : 0);
