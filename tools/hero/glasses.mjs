// Draws docs/glasses.png for the story: a pair of glasses on a lake at night, in three inks.
//   node tools/hero/glasses.mjs      (needs ffmpeg)
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const W = 380, H = 190, out = Buffer.alloc(W * H * 3), INK = { none: [10, 10, 10], bone: [239, 237, 231], red: [220, 31, 58] };
const bayer = (x, y) => { let s = 0, w = .5; for (let i = 0; i < 3; i++) { const a = x & 1, b = y & 1; s += w * (a === b ? a * .25 : .5 + a * .25); x >>= 1; y >>= 1; w *= .25; } return s * 1.6; };
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g), m = (a, b, t) => a + (b - a) * t; return m(m(hash(i, j), hash(i + 1, j), u), m(hash(i, j + 1), hash(i + 1, j + 1), u), v); };
const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const segment = (x, y, ax, ay, bx, by) => { const h = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2))); return Math.hypot(x - ax - (bx - ax) * h, y - ay - (by - ay) * h); };
const HORIZON = 46, CX = 190, CY = 112, TILT = -.10;
/** A lens, as the distance to a box with round corners that is wider at the top. */
const lens = (x, y, side) => { const u = side * x - 34, w = 25 - y * .16, dx = Math.abs(u) - w + 9, dy = Math.abs(y) - 7; return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - 9; };
/** What there is of the glasses at a point: how much bone, how much red, and whether anything at all. */
const glasses = (px, py) => {
  const x = (px - CX) * Math.cos(TILT) + (py - CY) * Math.sin(TILT), y = -(px - CX) * Math.sin(TILT) + (py - CY) * Math.cos(TILT);
  const d = Math.min(lens(x, y, 1), lens(x, y, -1));
  if (d < -3) return { red: .74 + .3 * step(12, -14, y) - .35 * step(.45, .8, noise(px * .09, py * .2)), bone: Math.abs(x - Math.sign(x) * 34 + y * .8 + 9) < 3 ? 1 : 0 };
  if (d < 1.2) return { bone: 1, red: 0 };
  if (segment(x, y, -10, -8, 10, -8) < 2.2 || segment(x, y, 60, -9, 82, -27) < 1.8 || segment(x, y, -60, -9, -74, -28) < 1.8 || segment(x, y, 82, -27, 90, -24) < 1.8 || segment(x, y, -74, -28, -82, -26) < 1.8) return { bone: .95, red: 0 };
  return d < 3 ? { bone: 0, red: 0 } : null;
};
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  let bone = 0, red = 0;
  const edge = step(0, 90, x) * step(W, W - 90, x) * step(H, H - 40, y);
  if (y < HORIZON) { // hills, and the last light behind them
    const hill = HORIZON - 9 - 17 * noise(x * .022, 3) - 5 * noise(x * .09, 8);
    if (y < hill) { bone = .34 * step(0, HORIZON, y) * step(170, 20, Math.abs(x - CX)); if (hash(x, y) > .9985) bone = 1; }
  } else { // water: ripples that get wider as they come nearer
    const far = (y - HORIZON) / (H - HORIZON), k = 1 / (.06 + far), wave = noise(x * .035 * k + 40, y * .55 * Math.sqrt(k)) * .7 + noise(x * .10 * k, y * 1.1 * Math.sqrt(k) + 9) * .3;
    const ring = Math.hypot((x - CX) / 2.6, y - CY - 14), rings = .5 + .5 * Math.cos(ring * .62);
    bone = step(.50, .82, wave) * (.55 - .25 * far) * step(190, 10, Math.abs(x - CX)) + .30 * rings * step(62, 22, ring) * step(.35, .6, wave);
    // The glasses again, upside down and torn by the ripples.
    const below = glasses(x + (wave - .5) * 22, 2 * CY + 32 - y - (wave - .5) * 8);
    if (below && y > CY + 12) { red = below.red * 1.0 * step(.34, .6, wave); bone = below.bone * .5 * step(.4, .6, wave); }
  }
  bone *= edge; red *= edge;
  const g = glasses(x, y); if (g) { bone = g.bone; red = g.red; }
  const t = bayer(x, y) + .02, ink = bone > t ? INK.bone : red > t ? INK.red : INK.none;
  out.set(ink, (y * W + x) * 3);
}
execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${W}x${H}`, "-i", "-", "-vf", "split[a][b];[a]palettegen=max_colors=4:reserve_transparent=0[p];[b][p]paletteuse=dither=none", fileURLToPath(new URL("../../docs/glasses.png", import.meta.url))], { input: out });
