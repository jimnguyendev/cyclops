// Makes the film: Cyclops draws every frame of film.html, ffmpeg only puts them one after the other.
//
//   node tools/film/make.mjs --ours BIN --out film.mp4 [--info info.json] [--only FROM-TO] [--still SECONDS]
//
// info.json has what the film shows: { "sites": [[name, picture, how far to scroll it]], "page": [[kind, line]], ... }.
// Pictures are given as paths next to it.
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
const args = process.argv.slice(2), option = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args[i + 1]; };
const root = resolve(import.meta.dirname, "../.."), ours = option("--ours", "./cyclops"), out = option("--out", "film.mp4"), infoFile = option("--info"), FPS = 30;
const info = infoFile ? JSON.parse(readFileSync(infoFile, "utf8")) : {}, extra = infoFile ? dirname(resolve(infoFile)) : root;
const server = createServer((q, r) => {
  const url = decodeURIComponent(new URL(q.url, "http://x").pathname), from = url.startsWith("/given/") ? extra : root, file = resolve(from, "." + (from === root ? url : url.slice(6)));
  if (!file.startsWith(from + sep)) { r.statusCode = 404; return r.end(); }
  try { r.setHeader("content-type", { html: "text/html; charset=utf-8", webp: "image/webp", png: "image/png", woff2: "font/woff2" }[file.split(".").pop()] ?? "text/plain"); r.end(readFileSync(file)); } catch { r.statusCode = 404; r.end(); }
}).listen(0, "127.0.0.1");
await new Promise((done) => server.on("listening", done));
info.sites = (info.sites ?? []).map(([name, file, by]) => [name, "/given/" + file, by]);

const browser = spawn(ours, ["serve", "--port", "0"]), address = await new Promise((done) => { let s = ""; const read = (d) => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) done(m[0]); }; browser.stdout.on("data", read); browser.stderr.on("data", read); });
const line = new WebSocket(address), waiting = new Map(); let last = 0; await new Promise((done) => line.onopen = done);
line.onmessage = (e) => { const m = JSON.parse(e.data); if (waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };
const send = (method, params = {}, sessionId) => new Promise((done, fail) => { waiting.set(++last, (m) => m.error ? fail(new Error(m.error.message)) : done(m.result)); line.send(JSON.stringify({ id: last, method, params, sessionId })); });
const { targetId } = await send("Target.createTarget", { url: "about:blank" }), { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
const tell = (method, params) => send(method, params, sessionId);
const run = async (expression) => { const r = await tell("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
await tell("Emulation.setDeviceMetricsOverride", { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
await tell("Page.enable"); await tell("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/tools/film/film.html` });
while (await run("typeof begin === 'function' && document.readyState") !== "complete") await new Promise((done) => setTimeout(done, 50));
const seconds = await run(`begin(${JSON.stringify(info)})`), count = Math.round(seconds * FPS);
const draw = async (n, spent, end) => { await run(`frame(${n / FPS}, ${n}, ${spent}, ${JSON.stringify(end ?? null)})`); return Buffer.from((await tell("Page.captureScreenshot", { format: "png" })).data, "base64"); };

const began = Date.now(), still = option("--still");
if (still !== undefined) {
  for (const s of still.split(",")) { await draw(Math.round(s * FPS), 30, "1,000 frames in 40 seconds, on a laptop"); writeFileSync(out.replace(/(\.\w+)?$/, `-${s}.png`), await draw(Math.round(s * FPS), 30, "1,000 frames in 40 seconds, on a laptop")); }
} else {
  const [from, to] = (option("--only") ?? `0-${seconds}`).split("-").map((s) => Math.round(s * FPS)); let spent = 0, end;
  const ffmpeg = spawn("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-c:v", "png", "-r", String(FPS), "-i", "-", "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out], { stdio: ["pipe", "inherit", "inherit"] });
  for (let n = from; n < to; n++) {
    const start = performance.now(), picture = await draw(n, spent, end); spent = Math.round(performance.now() - start);
    // The end says how long it took so far, and that is true.
    if (!end && n > to - 4 * FPS) end = `${n.toLocaleString("en")} frames so far, in ${Math.round((Date.now() - began) / 1000)} seconds.`;
    if (!ffmpeg.stdin.write(picture)) await new Promise((done) => ffmpeg.stdin.once("drain", done));
    if (n % 100 === 0) console.log(`frame ${n} of ${to}, ${spent} ms`);
  }
  ffmpeg.stdin.end(); await new Promise((done) => ffmpeg.on("close", done));
  console.log(`${to - from} frames in ${((Date.now() - began) / 1000).toFixed(1)} s: ${out}`);
}
line.close(); browser.kill(); server.close();
