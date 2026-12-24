// Renders figure.glsl to a PNG with a transparent background, in a real Chrome.
//   node tools/hero/render.mjs OUT.png [HEIGHT] [SAMPLES]      (needs playwright-core and Chrome)
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
const { chromium } = createRequire(process.env.CLIENTS ?? import.meta.url)("playwright-core");
const [out, height = "1100", samples = "2"] = process.argv.slice(2);
const h = +height, w = Math.round(h * 2.4), s = +samples;
const source = readFileSync(new URL("figure.glsl", import.meta.url), "utf8");
const browser = await chromium.launch({ channel: "chrome", args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage(); page.on("console", (m) => console.log(m.text()));
const url = await page.evaluate(async ({ source, w, h, s }) => {
  const c = document.createElement("canvas"); c.width = w * s; c.height = h * s;
  const g = c.getContext("webgl2", { alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true });
  const info = g.getExtension("WEBGL_debug_renderer_info"); if (info) console.log(g.getParameter(info.UNMASKED_RENDERER_WEBGL));
  const p = g.createProgram();
  for (const [kind, text] of [[g.VERTEX_SHADER, "#version 300 es\nvoid main(){vec2 p=vec2(gl_VertexID%2,gl_VertexID/2)*4.-1.;gl_Position=vec4(p,0,1);}"], [g.FRAGMENT_SHADER, source]]) {
    const o = g.createShader(kind); g.shaderSource(o, text); g.compileShader(o);
    if (!g.getShaderParameter(o, g.COMPILE_STATUS)) throw Error(g.getShaderInfoLog(o)); g.attachShader(p, o);
  }
  g.linkProgram(p); if (!g.getProgramParameter(p, g.LINK_STATUS)) throw Error(g.getProgramInfoLog(p)); g.useProgram(p);
  g.viewport(0, 0, c.width, c.height); g.uniform2f(g.getUniformLocation(p, "size"), c.width, c.height);
  g.enable(g.SCISSOR_TEST); const step = 256, px = new Uint8Array(4);
  // Small tiles, so that no single draw blocks the GPU for other programs.
  for (let y = 0; y < c.height; y += step) for (let x = 0; x < c.width; x += step) { g.scissor(x, y, step, step); g.drawArrays(g.TRIANGLES, 0, 3); g.readPixels(x, y, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); }
  const d = document.createElement("canvas"); d.width = w; d.height = h; const q = d.getContext("2d"); q.imageSmoothingQuality = "high"; q.drawImage(c, 0, 0, w, h);
  return d.toDataURL("image/png");
}, { source, w, h, s });
writeFileSync(out, Buffer.from(url.split(",")[1], "base64")); await browser.close();
