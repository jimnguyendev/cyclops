// Compares pictures of the pages in tools/pictures with those Chrome takes of them.
//
//   CYCLOPS=build/cyclops node tools/pictures.mjs
//   node tools/pictures.mjs --record DIR_WITH_PUPPETEER_CORE CHROME     take Chrome's pictures anew
//
// The pages hold shapes and no text: letters depend on the fonts of the machine.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";

const folder = fileURLToPath(new URL("pictures/", import.meta.url));
const pages = readdirSync(folder).filter((n) => n.endsWith(".html"));
/** Edges are smoothed a little differently, so some pixels may be far off. */
const MOST_FAR_OFF = 0.1;

const read = (d) => {
  let width, height, bytes = 3; const parts = [];
  for (let at = 8; at < d.length;) {
    const size = d.readUInt32BE(at), kind = d.toString("latin1", at + 4, at + 8), body = d.subarray(at + 8, at + 8 + size);
    if (kind === "IHDR") { width = body.readUInt32BE(0); height = body.readUInt32BE(4); bytes = body[9] === 6 ? 4 : 3; }
    if (kind === "IDAT") parts.push(body);
    at += 12 + size;
  }
  const raw = inflateSync(Buffer.concat(parts)), long = width * bytes, out = new Uint8Array(long * height);
  for (let y = 0; y < height; y++) {
    const how = raw[y * (long + 1)];
    for (let i = 0; i < long; i++) {
      const a = i >= bytes ? out[y * long + i - bytes] : 0, b = y ? out[(y - 1) * long + i] : 0, c = y && i >= bytes ? out[(y - 1) * long + i - bytes] : 0;
      const p = a + b - c, da = Math.abs(p - a), db = Math.abs(p - b), dc = Math.abs(p - c);
      out[y * long + i] = raw[y * (long + 1) + 1 + i] + [0, a, b, (a + b) >> 1, da <= db && da <= dc ? a : db <= dc ? b : c][how];
    }
  }
  return { width, height, at: (x, y, k) => out[y * long + x * bytes + k] };
};

if (process.argv[2] === "--record") {
  const puppeteer = createRequire(process.argv[3] + "/node_modules/")("puppeteer-core");
  const browser = await puppeteer.launch({ executablePath: process.argv[4], headless: true, args: ["--force-color-profile=srgb"] });
  const page = await browser.newPage(); await page.setViewport({ width: 600, height: 400 });
  for (const name of pages) { await page.goto("file://" + folder + name); writeFileSync(folder + name.replace(".html", ".png"), await page.screenshot({ clip: { x: 0, y: 0, width: 600, height: 400 } })); }
  await browser.close(); process.exit();
}

const dir = mkdtempSync(join(tmpdir(), "cyclops-pictures-")); let bad = 0;
try {
  for (const name of pages) {
    const file = join(dir, "one.png");
    execFileSync(process.env.CYCLOPS ?? "build/cyclops", ["fetch", "file://" + folder + name, "--screenshot", file], { timeout: 20000 });
    const ours = read(readFileSync(file)), theirs = read(readFileSync(folder + name.replace(".html", ".png")));
    let far = 0;
    for (let y = 0; y < theirs.height; y++) for (let x = 0; x < theirs.width; x++) if ([0, 1, 2].some((k) => Math.abs(ours.at(x, y, k) - theirs.at(x, y, k)) > 64)) far++;
    const share = far / (theirs.width * theirs.height) * 100, ok = share <= MOST_FAR_OFF; if (!ok) bad++;
    console.log(`${ok ? "ok  " : "BAD "} ${name}: ${share.toFixed(3)} % of the pixels are far off`);
  }
  const photo = join(dir, "one.jpg");
  execFileSync(process.env.CYCLOPS ?? "build/cyclops", ["fetch", "file://" + folder + pages[0], "--screenshot", photo], { timeout: 20000 });
  const d = readFileSync(photo), ok = d[0] === 0xff && d[1] === 0xd8 && d.at(-2) === 0xff && d.at(-1) === 0xd9; if (!ok) bad++;
  console.log(`${ok ? "ok  " : "BAD "} a JPEG file`);
} finally { rmSync(dir, { recursive: true }); }
process.exit(bad ? 1 : 0);
