// Prints the pictures of the landing page from the page itself, in a real Chrome:
//   docs/still.png  the man, for browsers without WebGL and until the shader runs
//   docs/card.png   the card that others show when they link to us
//   node tools/hero/print.mjs      (needs playwright-core, Chrome and ffmpeg)
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(process.env.CLIENTS ?? import.meta.url)("playwright-core");
const docs = fileURLToPath(new URL("../../docs/", import.meta.url)), types = { html: "text/html", webp: "image/webp", png: "image/png" };
const server = createServer((q, r) => {
  const file = docs + (q.url === "/" ? "index.html" : q.url.slice(1));
  if (!existsSync(file)) return r.writeHead(404).end();
  r.writeHead(200, { "content-type": types[file.split(".").pop()] ?? "application/octet-stream" }).end(readFileSync(file));
}).listen(0, "127.0.0.1");
await new Promise((ready) => server.once("listening", ready));
const browser = await chromium.launch({ channel: "chrome", args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
// Without motion the page draws one picture, always the same.
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, reducedMotion: "reduce" });
await page.goto(`http://127.0.0.1:${server.address().port}/`); await page.waitForSelector("#sky:not([hidden])"); await page.evaluate(() => document.fonts.ready);
const save = (name, png) => { // three inks need no more than a small palette
  writeFileSync(docs + "raw.png", png);
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", docs + "raw.png", "-vf", "split[a][b];[a]palettegen=max_colors=32:reserve_transparent=0[p];[b][p]paletteuse=dither=none", docs + name]);
  rmSync(docs + "raw.png");
};
save("still.png", Buffer.from((await page.evaluate(() => document.getElementById("sky").toDataURL("image/png"))).split(",")[1], "base64"));
await page.addStyleTag({ content: ".top, .young, .tabset, .links { display: none !important; } .page { padding: 0 64px; max-width: none; } .hero { min-height: 630px; height: 630px; padding: 176px 0 0; overflow: hidden; } h1 { font-size: 132px; } .words { max-width: 540px; font-size: 21px; } .giant { right: -170px; }" });
save("card.png", await page.screenshot());
await browser.close(); server.close();
