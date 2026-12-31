// The canvas: `getContext("2d")` and what belongs to it.
//
// The state of a context is kept here: its transform, colours and the path so far, whose points are
// on the canvas already. What is painted on is a surface of `native_canvas.blood`. It is made when
// it is needed, and again when a page sets the size.
(function (host, window) {
"use strict";
const { platform, fault, isObject, call, field, expose, mix, need } = host;
const { defineProperty } = Object;
/** Which surface a canvas has; filled in when a canvas is used first. */
host.surfaceOf = () => undefined;
let resized = () => {};
const build = () => {
const illegal = () => { throw new TypeError("Illegal constructor"); };
const { flatOf, matrixOf } = host.geometry();

// Pixels

const IMAGE = field();
class ImageData {
  constructor(a, b, c = undefined, d = undefined) {
    const what = "Failed to construct 'ImageData': ";
    need(2, arguments.length, "ImageData");
    let data, width, height, settings;
    if (ArrayBuffer.isView(a)) {
      data = a; width = b >>> 0; settings = d;
      if (!(a instanceof Uint8ClampedArray)) throw new TypeError(what + "parameter 1 is not of type 'Uint8ClampedArray'.");
      if (!a.length || a.length % 4) throw fault("InvalidStateError", what + "The input data length is not a multiple of 4.");
      if (!width || a.length / 4 % width) throw fault("IndexSizeError", what + "The input data length is not a multiple of (4 * width).");
      height = a.length / 4 / width;
      if (c !== undefined && c >>> 0 !== height) throw fault("IndexSizeError", what + "The input data length is not equal to (4 * width * height).");
    } else {
      width = a >>> 0; height = b >>> 0; settings = c;
      if (!width || !height) throw fault("IndexSizeError", what + `The source ${width ? "height" : "width"} is zero or not a number.`);
      if (width * height > 2 ** 26) throw new RangeError(what + "Out of memory at ImageData creation.");
      data = new Uint8ClampedArray(width * height * 4);
    }
    defineProperty(this, "data", { value: data, enumerable: true });
    IMAGE.set(this, { width, height, colorSpace: settings?.colorSpace ?? "srgb" });
  }
  get width() { return IMAGE.get(this).width; } get height() { return IMAGE.get(this).height; } get colorSpace() { return IMAGE.get(this).colorSpace; }
}
platform(ImageData);
const blank = (w, h) => new ImageData(Math.max(1, Math.abs(w | 0)), Math.max(1, Math.abs(h | 0)));

/** What a bitmap or a canvas shows: { surface, w, h, tainted }. Tainted are pixels of other sites that the page must not read. */
const BITMAP = field(), HOLD = field();
class ImageBitmap {
  constructor() { illegal(); }
  get width() { return BITMAP.get(this).w; } get height() { return BITMAP.get(this).h; }
  close() { BITMAP.set(this, { surface: undefined, w: 0, h: 0 }); }
}
platform(ImageBitmap);
const bitmap = (hold) => { const b = host.create(ImageBitmap.prototype); BITMAP.set(b, hold); return b; };
const cloneBefore = host.cloneKnown;
host.cloneKnown = (v) => IMAGE.has(v) ? new ImageData(v.data.slice(), v.width, v.height, { colorSpace: v.colorSpace }) : BITMAP.has(v) ? bitmap(BITMAP.get(v)) : cloneBefore(v);
host.isBitmap = (v) => BITMAP.has(v);
/** What makes the same picture in another machine: its pixels, how wide and high it is, and the space of its colors if a script made them. */
host.imageParts = (v) => {
  if (IMAGE.has(v)) return [v.data, v.width, v.height, v.colorSpace];
  if (!BITMAP.has(v)) return undefined;
  const { surface, w, h, tainted } = BITMAP.get(v); if (!w || tainted) throw fault("DataCloneError", w ? "An ImageBitmap with pixels of another origin could not be cloned." : "An ImageBitmap is detached and could not be cloned.");
  return [new Uint8ClampedArray(host.readPixels(surface, 0, 0, w, h)), w, h, null];
};
host.makeImage = (data, w, h, colorSpace) => {
  if (colorSpace !== null) return new ImageData(data, w, h, { colorSpace });
  const surface = host.newSurface(w, h); host.putPixels(surface, data, [w, h, 0, 0, 0, 0, w, h]); return bitmap({ surface, w, h, tainted: false });
};

/** The picture of an `img` whose file is here. */
const pictureOf = (e) => {
  const own = host.images.get(e);
  if (!own?.done) return null;
  if (own.bytes !== undefined) { const read = host.readPicture(own.bytes); own.bytes = undefined; own.picture = read === undefined ? null : { surface: read[0], w: read[1], h: read[2], tainted: own.tainted }; }
  return own.picture ?? null;
};
/** Anything that can be drawn as { surface, w, h, tainted }; `null` if there is nothing to see yet. */
const sourceOf = (v, what) => {
  const broken = (why) => { throw fault("InvalidStateError", `${what}: ${why}`); };
  const frame = host.frameSource?.(v); if (frame) return frame;
  if (BITMAP.has(v)) { const b = BITMAP.get(v); return b.w ? b : broken("The image source is detached."); }
  const kind = host.isNode(v) && host.space(v) === 0 ? host.name(v) : "";
  if (kind === "canvas" || OFF.has(v)) { const hold = holdOf(v); if (!hold.w || !hold.h) broken(`The image argument is a canvas element with a width or height of 0.`); return surfaceOf(hold) === undefined ? null : hold; }
  if (kind === "img") { const own = host.images.get(v); if (own?.done && !own.width) broken("The HTMLImageElement provided is in the 'broken' state."); return pictureOf(v); }
  if (kind === "video" && host.videoSource(v)) return sourceOf(host.videoSource(v), what);
  if (kind === "video" || host.isNode(v) && host.name(v) === "image") return null;
  throw new TypeError(`${what}: The provided value is not of type '(CSSImageValue or HTMLCanvasElement or HTMLImageElement or HTMLVideoElement or ImageBitmap or OffscreenCanvas or SVGImageElement or VideoFrame)'.`);
};
host.textureSource = v => {
  if (IMAGE.has(v)) {
    const {data,width:w,height:h}=v;
    return {w,h,bitmap:false,bytes:data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength)};
  }
  const source=sourceOf(v,"texImage2D");
  if (!source?.surface) throw fault("InvalidStateError","Missing texture source");
  secret(source,"texImage2D");
  const {w,h,surface}=source;
  if (w*h>16777216) throw new RangeError("Texture too large");
  return {w,h,bitmap:BITMAP.has(v),bytes:host.readPixels(surface,0,0,w,h)};
};
const STILL = [1, 0, 0, 1, 0, 0], PLAIN = [1, "source-over", 0, 0, 0, "transparent", true];
/** A new surface with a part of a picture on it. */
const copied = (from, w, h, sx = 0, sy = 0, sw = from.w, sh = from.h) => { const surface = host.newSurface(w, h); if (surface !== undefined) host.drawPicture(surface, from.surface, [from.w, from.h, sx, sy, sw, sh, 0, 0, w, h], STILL, PLAIN); return { surface, w, h, tainted: from.tainted }; };
expose({
  async createImageBitmap(source, sx = undefined, sy = undefined, sw = undefined, sh = undefined, options = undefined) {
    const what = "Failed to execute 'createImageBitmap' on 'Window'";
    if (arguments.length === 0) throw new TypeError(what + ": 1 argument required, but only 0 present.");
    let from;
    if (host.isBlob?.(source)) { const read = host.readPicture(host.blobBytes(source)); if (read === undefined) throw fault("InvalidStateError", "The source image could not be decoded."); from = { surface: read[0], w: read[1], h: read[2] }; }
    else if (IMAGE.has(source)) { from = { surface: host.newSurface(source.width, source.height), w: source.width, h: source.height }; host.putPixels(from.surface, source.data, [from.w, from.h, 0, 0, 0, 0, from.w, from.h]); }
    else {
      if (!isObject(source)) throw new TypeError(what + ": The provided value is not of type '(Blob or HTMLCanvasElement or HTMLImageElement or HTMLVideoElement or ImageBitmap or ImageData or OffscreenCanvas or SVGImageElement or VideoFrame)'.");
      from = sourceOf(source, what);
      // A picture that was not loaded is clear.
      if (from === null) { const w = source.naturalWidth || source.videoWidth || 0, h = source.naturalHeight || source.videoHeight || 0; if (!w || !h) throw fault("InvalidStateError", what + ": The source image width or height is 0."); from = { surface: host.newSurface(w, h), w, h }; }
    }
    if (typeof sx !== "number") { options = sx; sx = sy = 0; sw = from.w; sh = from.h; }
    if (!sw || !sh) throw new RangeError(`${what}: The crop rect ${sw ? "height" : "width"} is 0.`);
    if (sw < 0) { sx += sw; sw = -sw; } if (sh < 0) { sy += sh; sh = -sh; }
    let { resizeWidth: w, resizeHeight: h } = options ?? {};
    w ??= h === undefined ? sw : Math.ceil(sw * h / sh); h ??= w === sw ? sh : Math.ceil(sh * w / sw);
    // The part may reach beyond the picture.
    const to = host.newSurface(w, h); if (to === undefined) throw fault("InvalidStateError", what + ": The ImageBitmap could not be allocated.");
    host.drawPicture(to, from.surface, [from.w, from.h, sx, sy, sw, sh, 0, 0, w, h], STILL, PLAIN);
    return bitmap({ surface: to, w: Math.trunc(w), h: Math.trunc(h), tainted: from.tainted });
  },
});

// Paths: a list of numbers as `native_canvas.blood` reads them, `at` the last point, `from` where
// the outline began. `m` leads from the numbers of the page to those of the list.

const newPath = (m) => ({ n: [], m, at: undefined, from: undefined });
const onCanvas = (p, x, y) => { const m = p.m; return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; };
const inverse = ([a, b, c, d, e, f]) => { const k = a * d - b * c; return k === 0 || !Number.isFinite(k) ? null : [d / k, -b / k, -c / k, a / k, (c * f - d * e) / k, (b * e - a * f) / k]; };
const move = (p, x, y) => { const to = p.at = p.from = onCanvas(p, x, y); p.n.push(0, to[0], to[1]); };
const line = (p, x, y) => { if (p.at === undefined) { move(p, x, y); return; } const to = p.at = onCanvas(p, x, y); p.n.push(1, to[0], to[1]); };
const cubic = (p, ax, ay, bx, by, x, y) => { if (p.at === undefined) move(p, ax, ay); const a = onCanvas(p, ax, ay), b = onCanvas(p, bx, by), to = p.at = onCanvas(p, x, y); p.n.push(3, a[0], a[1], b[0], b[1], to[0], to[1]); };
const close = (p) => { if (p.at === undefined) return; p.n.push(4); p.at = p.from; };
const radiusOk = (r, what) => { if (r < 0) throw fault("IndexSizeError", `Failed to execute '${what}': The radius provided (${r}) is negative.`); };
const finite = (list) => { for (let i = 0; i < list.length; i++) if (!Number.isFinite(list[i])) return false; return true; };
/** A part of an ellipse, in curves of at most a quarter. */
const round = (p, x, y, rx, ry, turn, start, end, isBack) => {
  const whole = 2 * Math.PI, cos = Math.cos(turn), sin = Math.sin(turn);
  let sweep = end - start;
  if (isBack ? -sweep >= whole : sweep >= whole) sweep = isBack ? -whole : whole;
  else { sweep %= whole; if (isBack ? sweep > 0 : sweep < 0) sweep += isBack ? -whole : whole; }
  const at = (a, k) => { const c = Math.cos(a), s = Math.sin(a), px = rx * (c - k * s), py = ry * (s + k * c); return [x + px * cos - py * sin, y + px * sin + py * cos]; };
  const first = at(start, 0); if (p.at === undefined) move(p, first[0], first[1]); else line(p, first[0], first[1]);
  const count = Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9), step = sweep / count, k = 4 / 3 * Math.tan(step / 4);
  for (let i = 0; i < count; i++) { const a = start + step * i, b = a + step, one = at(a, k), two = at(b, -k), to = at(b, 0); cubic(p, one[0], one[1], two[0], two[1], to[0], to[1]); }
};
const box = (p, x, y, w, h) => { move(p, x, y); line(p, x + w, y); line(p, x + w, y + h); line(p, x, y + h); close(p); };

const PATH = field(), CONTEXT = field();
/** The path that a method of a context or a `Path2D` adds to. */
const pathOf = (self) => { const c = CONTEXT.get(self); if (c === undefined) return PATH.get(self); c.path.m = c.state.m; return c.path; };
const Path = {
  closePath() { close(pathOf(this)); },
  moveTo(x, y) { need(2, arguments.length, "moveTo"); x = +x; y = +y; if (finite([x, y])) move(pathOf(this), x, y); },
  lineTo(x, y) { need(2, arguments.length, "lineTo"); x = +x; y = +y; if (finite([x, y])) line(pathOf(this), x, y); },
  quadraticCurveTo(cx, cy, x, y) { need(4, arguments.length, "quadraticCurveTo"); const v = [+cx, +cy, +x, +y]; if (!finite(v)) return; const p = pathOf(this); if (p.at === undefined) move(p, v[0], v[1]); const a = onCanvas(p, v[0], v[1]), to = p.at = onCanvas(p, v[2], v[3]); p.n.push(2, a[0], a[1], to[0], to[1]); },
  bezierCurveTo(a, b, c, d, x, y) { need(6, arguments.length, "bezierCurveTo"); const v = [+a, +b, +c, +d, +x, +y]; if (finite(v)) cubic(pathOf(this), ...v); },
  arcTo(x1, y1, x2, y2, radius) {
    need(5, arguments.length, "arcTo"); x1 = +x1; y1 = +y1; x2 = +x2; y2 = +y2; const r = +radius; if (!finite([x1, y1, x2, y2, r])) return; radiusOk(r, "arcTo");
    const p = pathOf(this); if (p.at === undefined) move(p, x1, y1);
    const back = inverse(p.m); if (back === null) return;
    const [x0, y0] = onCanvas({ m: back }, p.at[0], p.at[1]), ax = x0 - x1, ay = y0 - y1, bx = x2 - x1, by = y2 - y1, la = Math.hypot(ax, ay), lb = Math.hypot(bx, by), cross = ax * by - ay * bx;
    if (la === 0 || lb === 0 || r === 0 || Math.abs(cross) < 1e-9 * la * lb) { line(p, x1, y1); return; }
    const half = Math.acos(Math.min(1, Math.max(-1, (ax * bx + ay * by) / (la * lb)))) / 2, far = r / Math.tan(half), mid = r / Math.sin(half), ux = ax / la + bx / lb, uy = ay / la + by / lb, lu = Math.hypot(ux, uy), cx = x1 + ux / lu * mid, cy = y1 + uy / lu * mid;
    const from = Math.atan2(y1 + ay / la * far - cy, x1 + ax / la * far - cx), to = Math.atan2(y1 + by / lb * far - cy, x1 + bx / lb * far - cx);
    round(p, cx, cy, r, r, 0, from, to, cross > 0);
  },
  rect(x, y, w, h) { need(4, arguments.length, "rect"); const v = [+x, +y, +w, +h]; if (finite(v)) box(pathOf(this), ...v); },
  roundRect(x, y, w, h, radii = 0) {
    need(4, arguments.length, "roundRect"); x = +x; y = +y; w = +w; h = +h;
    const list = (isObject(radii) && typeof radii[Symbol.iterator] === "function" ? [...radii] : [radii]).map((r) => isObject(r) ? [+(r.x ?? 0), +(r.y ?? 0)] : [+r, +r]);
    if (!list.length || list.length > 4) throw new RangeError(`Failed to execute 'roundRect': ${list.length} radii provided. Between one and four radii are necessary.`);
    if (!finite([x, y, w, h, ...list.flat()])) return;
    for (const r of list) if (r[0] < 0 || r[1] < 0) throw new RangeError(`Failed to execute 'roundRect': Radius value ${Math.min(...r)} is negative.`);
    let [a, b = a, c = a, d = b] = list;
    if (w < 0) { x += w; w = -w; [a, b, c, d] = [b, a, d, c]; } if (h < 0) { y += h; h = -h; [a, b, c, d] = [d, c, b, a]; }
    const k = Math.min(1, w / (a[0] + b[0] || 1), w / (c[0] + d[0] || 1), h / (a[1] + d[1] || 1), h / (b[1] + c[1] || 1)); [a, b, c, d] = [a, b, c, d].map((r) => [r[0] * k, r[1] * k]);
    const p = pathOf(this), q = 1 - 0.5522847498, right = x + w, low = y + h;
    move(p, x + a[0], y); line(p, right - b[0], y); cubic(p, right - b[0] * q, y, right, y + b[1] * q, right, y + b[1]); line(p, right, low - c[1]); cubic(p, right, low - c[1] * q, right - c[0] * q, low, right - c[0], low);
    line(p, x + d[0], low); cubic(p, x + d[0] * q, low, x, low - d[1] * q, x, low - d[1]); line(p, x, y + a[1]); cubic(p, x, y + a[1] * q, x + a[0] * q, y, x + a[0], y); close(p); move(p, x, y);
  },
  arc(x, y, radius, start, end, counterclockwise = false) { need(5, arguments.length, "arc"); const v = [+x, +y, +radius, +radius, 0, +start, +end]; if (!finite(v)) return; radiusOk(v[2], "arc"); round(pathOf(this), ...v, !!counterclockwise); },
  ellipse(x, y, rx, ry, rotation, start, end, counterclockwise = false) { need(7, arguments.length, "ellipse"); const v = [+x, +y, +rx, +ry, +rotation, +start, +end]; if (!finite(v)) return; radiusOk(v[2], "ellipse"); radiusOk(v[3], "ellipse"); round(pathOf(this), ...v, !!counterclockwise); },
};
class Path2D {
  constructor(path = undefined) { PATH.set(this, newPath(STILL)); if (path === undefined) return; if (PATH.has(path)) this.addPath(path); else drawText(PATH.get(this), String(path)); }
  addPath(path, transform = undefined) {
    need(1, arguments.length, "addPath"); if (!PATH.has(path)) throw new TypeError("Failed to execute 'addPath' on 'Path2D': parameter 1 is not of type 'Path2D'.");
    const from = PATH.get(path), m = transform === undefined ? STILL : flatOf(transform), p = PATH.get(this); if (!finite(m)) return;
    for (let i = 0; i < from.n.length;) { const op = from.n[i++]; p.n.push(op); for (let k = SIZES[op]; k > 0; k--) p.n.push(...onCanvas({ m }, from.n[i++], from.n[i++])); }
    if (from.at !== undefined) { p.at = onCanvas({ m }, ...from.at); p.from = onCanvas({ m }, ...from.from); }
  }
}
const SIZES = [1, 1, 2, 3, 0];
mix(Path2D, Path); platform(Path2D);
/** The path language of SVG, up to the first mistake. */
const drawText = (p, text) => {
  let i = 0, x = 0, y = 0, sx = 0, sy = 0, hx, hy, last = "", op = "";
  const gap = () => { while (i < text.length && /[\s,]/.test(text[i])) i++; };
  const num = () => { gap(); const m = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(text.slice(i, i + 40)); if (m === null) return NaN; i += m[0].length; return +m[0]; };
  const flag = () => { gap(); return text[i] === "0" || text[i] === "1" ? +text[i++] : NaN; };
  for (;;) {
    gap(); if (i >= text.length) return;
    if (/[a-z]/i.test(text[i])) op = text[i++]; else if (op === "" || /z/i.test(op)) return; else if (op === "M") op = "L"; else if (op === "m") op = "l";
    const up = op.toUpperCase(), isBy = op !== up, ox = isBy ? x : 0, oy = isBy ? y : 0;
    if (last === "" && up !== "M") return;
    const take = (n) => { const v = []; for (let k = 0; k < n; k++) v.push(num() + (k % 2 ? oy : ox)); return finite(v) ? v : null; };
    let v;
    switch (up) {
      case "Z": close(p); x = sx; y = sy; break;
      case "M": if ((v = take(2)) === null) return; [x, y] = v; sx = x; sy = y; move(p, x, y); break;
      case "L": if ((v = take(2)) === null) return; [x, y] = v; line(p, x, y); break;
      case "H": v = num() + ox; if (Number.isNaN(v)) return; x = v; line(p, x, y); break;
      case "V": v = num() + oy; if (Number.isNaN(v)) return; y = v; line(p, x, y); break;
      case "C": if ((v = take(6)) === null) return; cubic(p, ...v); [, , hx, hy, x, y] = v; break;
      case "S": if ((v = take(4)) === null) return; v = [/[CS]/.test(last) ? 2 * x - hx : x, /[CS]/.test(last) ? 2 * y - hy : y, ...v]; cubic(p, ...v); [, , hx, hy, x, y] = v; break;
      case "Q": case "T": {
        if (up === "Q") { if ((v = take(4)) === null) return; } else { if ((v = take(2)) === null) return; v = [/[QT]/.test(last) ? 2 * x - hx : x, /[QT]/.test(last) ? 2 * y - hy : y, ...v]; }
        [hx, hy] = v; cubic(p, x + (hx - x) * 2 / 3, y + (hy - y) * 2 / 3, v[2] + (hx - v[2]) * 2 / 3, v[3] + (hy - v[3]) * 2 / 3, v[2], v[3]); x = v[2]; y = v[3]; break;
      }
      case "A": {
        let rx = Math.abs(num()), ry = Math.abs(num()); const turn = num() * Math.PI / 180, large = flag(), sweep = flag(), tx = num() + ox, ty = num() + oy;
        if (!finite([rx, ry, turn, large, sweep, tx, ty])) return;
        if (tx === x && ty === y) break;
        if (rx === 0 || ry === 0) { line(p, tx, ty); x = tx; y = ty; break; }
        // From end points to a centre, as in the notes on implementation of SVG.
        const cos = Math.cos(turn), sin = Math.sin(turn), dx = (x - tx) / 2, dy = (y - ty) / 2, a = cos * dx + sin * dy, b = cos * dy - sin * dx, grow = Math.sqrt(a * a / (rx * rx) + b * b / (ry * ry));
        if (grow > 1) { rx *= grow; ry *= grow; }
        const k = Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * b * b - ry * ry * a * a) / (rx * rx * b * b + ry * ry * a * a))) * (large === sweep ? -1 : 1), ca = k * rx * b / ry, cb = -k * ry * a / rx;
        round(p, cos * ca - sin * cb + (x + tx) / 2, sin * ca + cos * cb + (y + ty) / 2, rx, ry, turn, Math.atan2((b - cb) / ry, (a - ca) / rx), Math.atan2((-b - cb) / ry, (-a - ca) / rx), !sweep);
        x = tx; y = ty; break;
      }
      default: return;
    }
    last = up;
  }
};

// Colours, as a context hands them back: `#rrggbb`, or `rgba(...)` when see-through.

const colorOf = (text) => {
  // There is no element here that could have a colour of its own.
  if (/^\s*currentcolor\s*$/i.test(text)) return "#000000";
  const c = host.colorOf(text.trim());
  if (c === null) return null;
  const m = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(c);
  return m ? "#" + m.slice(1).map((v) => (+v).toString(16).padStart(2, "0")).join("") : c;
};

// Gradients and patterns: lists as `Vm.ink` reads them.

const INK = field();
class CanvasGradient {
  constructor() { illegal(); }
  addColorStop(offset, color) {
    need(2, arguments.length, "addColorStop"); offset = +offset;
    if (!Number.isFinite(offset)) throw new TypeError("Failed to execute 'addColorStop' on 'CanvasGradient': The provided double value is non-finite.");
    if (!(offset >= 0 && offset <= 1)) throw fault("IndexSizeError", `Failed to execute 'addColorStop' on 'CanvasGradient': The provided value (${offset}) is outside the range (0.0, 1.0).`);
    const c = colorOf(String(color)); if (c === null) throw fault("SyntaxError", `Failed to execute 'addColorStop' on 'CanvasGradient': The value provided ('${color}') could not be parsed as a color.`);
    const ink = INK.get(this); if (ink.isFlat) return;
    let i = 7; while (i < ink.list.length && ink.list[i] <= offset) i += 2;
    ink.list.splice(i, 0, offset, c);
  }
}
class CanvasPattern { constructor() { illegal(); } setTransform(transform = undefined) { const m = transform === undefined ? STILL : flatOf(transform); if (finite(m)) INK.get(this).list.splice(4, 6, ...m); } }
platform(CanvasGradient); platform(CanvasPattern);
class TextMetrics { constructor() { illegal(); } }
platform(TextMetrics);
/** Between two equal points or circles a gradient paints nothing. */
const gradient = (kind, numbers, isFlat) => { for (const n of numbers) if (!Number.isFinite(n)) throw new TypeError("Failed to create a gradient on 'CanvasRenderingContext2D': The provided double value is non-finite."); const g = host.create(CanvasGradient.prototype); INK.set(g, { list: [kind, ...numbers], isFlat }); return g; };

// Contexts

const oneOf = (...list) => (v) => list.includes(v = String(v)) ? v : undefined;
const number = (test) => (v) => { v = +v; return Number.isFinite(v) && test(v) ? v : undefined; };
const positive = number((v) => v > 0), from0 = number((v) => v >= 0), any = number(() => true);
const paint = (v) => v instanceof CanvasGradient || v instanceof CanvasPattern ? v : colorOf(String(v)) ?? undefined;
const text = (v) => String(v), font = (v) => /(^|\s)([\d.]+(px|pt|pc|em|rem|ex|ch|%|vw|vh|cm|mm|in|q)|(xx?-)?(small|large)|medium|smaller|larger)(\/\S+)?\s+\S/i.test(v = String(v)) ? v : undefined;
/** The settable state: name -> [at first, what a new value becomes (`undefined`: ignored)]. */
const STATE_OF = {
  fillStyle: ["#000000", paint], strokeStyle: ["#000000", paint], shadowColor: ["rgba(0, 0, 0, 0)", (v) => colorOf(String(v)) ?? undefined],
  lineWidth: [1, positive], miterLimit: [10, positive], lineDashOffset: [0, any], globalAlpha: [1, number((v) => v >= 0 && v <= 1)],
  shadowBlur: [0, from0], shadowOffsetX: [0, any], shadowOffsetY: [0, any],
  lineCap: ["butt", oneOf("butt", "round", "square")], lineJoin: ["miter", oneOf("round", "bevel", "miter")],
  globalCompositeOperation: ["source-over", oneOf("source-over", "source-in", "source-out", "source-atop", "destination-over", "destination-in", "destination-out", "destination-atop", "lighter", "copy", "xor", "multiply", "screen", "overlay", "darken", "lighten", "color-dodge", "color-burn", "hard-light", "soft-light", "difference", "exclusion", "hue", "saturation", "color", "luminosity")],
  font: ["10px sans-serif", font], textAlign: ["start", oneOf("start", "end", "left", "right", "center")], textBaseline: ["alphabetic", oneOf("top", "hanging", "middle", "alphabetic", "ideographic", "bottom")],
  direction: ["inherit", oneOf("ltr", "rtl", "inherit")], filter: ["none", (v) => host.declares("filter", v = String(v)) && !/^\s*(inherit|initial|unset|revert(-layer)?)?\s*$/i.test(v) ? v : undefined], letterSpacing: ["0px", text], wordSpacing: ["0px", text], fontKerning: ["auto", oneOf("auto", "normal", "none")],
  imageSmoothingEnabled: [true, (v) => !!v], imageSmoothingQuality: ["low", oneOf("low", "medium", "high")],
};
const FIRST = {}; for (const k in STATE_OF) FIRST[k] = STATE_OF[k][0];
/** `look` and `pencil` are what the natives take, worked out again after a change. `clips` counts the clips of the surface. */
const fresh = () => ({ values: { ...FIRST }, m: STILL, dash: [], clips: 1, look: undefined, pencil: undefined });
const lookOf = (s) => { const v = s.values; return s.look ??= [v.globalAlpha, v.globalCompositeOperation, v.shadowBlur, v.shadowOffsetX, v.shadowOffsetY, v.shadowColor, v.imageSmoothingEnabled, v.filter, v.filter === "none" ? 0 : sizeOf(v.font)]; };
const pencilOf = (s) => { const v = s.values; return s.pencil ??= [v.lineWidth, ["miter", "round", "bevel"].indexOf(v.lineJoin), ["butt", "round", "square"].indexOf(v.lineCap), v.miterLimit, v.lineDashOffset, ...(s.dash.some((n) => n > 0) ? s.dash : [])]; };
/** A colour or a list for the natives. A pattern of pixels that may not be read taints the canvas. */
const inkOf = (c, v) => { if (typeof v === "string") return v; const ink = INK.get(v); if (ink.tainted) c.hold.tainted = true; return ink.list; };
const surfaceOf = (hold) => hold.surface ??= hold.w && hold.h ? host.newSurface(hold.w, hold.h) : undefined;
/** Changes the current transform by the 2D matrix (a, b, c, d, e, f), if all are finite. */
const by = (context, a, b, c, d, e, f) => {
  if (!finite([a, b, c, d, e, f])) return;
  const s = CONTEXT.get(context).state, [p, q, r, t, x, y] = s.m;
  s.m = [p * a + r * b, q * a + t * b, p * c + r * d, q * c + t * d, p * e + r * f + x, q * e + t * f + y];
};
/** What `fill`, `clip` and the like are given: [numbers, matrix or nothing, whether even-odd]. */
const chosen = (c, path, rule, what) => {
  if (!isObject(path)) { rule = path; path = undefined; } else if (!PATH.has(path)) throw new TypeError(`Failed to execute '${what}' on 'CanvasRenderingContext2D': parameter 1 is not of type 'Path2D'.`);
  if (rule !== undefined && rule !== "nonzero" && rule !== "evenodd") throw new TypeError(`Failed to execute '${what}' on 'CanvasRenderingContext2D': The provided value '${rule}' is not a valid enum value of type CanvasFillRule.`);
  return path === undefined ? [c.path.n, undefined, rule === "evenodd"] : [PATH.get(path).n, c.state.m, rule === "evenodd"];
};
const UNITS = { px: 1, pt: 4 / 3, pc: 16, em: 16, rem: 16, "%": 0.16, ex: 8, ch: 8, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6 };
const sizeOf = (font) => { const m = /(?:^|\s)([\d.]+)(px|pt|pc|em|rem|%|ex|ch|in|cm|mm|q)(?=[\s/])/i.exec(font); return m === null ? /x-large/i.test(font) ? 24 : /large/i.test(font) ? 18 : /small/i.test(font) ? 13 : 16 : +m[1] * UNITS[m[2].toLowerCase()]; };
/** A line of text: [text, size, width, how far it starts to the left, how far below `y` the letters stand]. */
const typeset = (s, t) => {
  const v = s.values, size = sizeOf(v.font); t = String(t).replace(/[\t\n\f\r\v]/g, " "); host.wantFont(v.font, t);
  const width = host.textWidth(t, size, v.font) + (parseFloat(v.letterSpacing) || 0) * t.length + (parseFloat(v.wordSpacing) || 0) * (t.split(" ").length - 1);
  const isBack = v.direction === "rtl", align = v.textAlign === "start" ? isBack ? "right" : "left" : v.textAlign === "end" ? isBack ? "left" : "right" : v.textAlign;
  const down = { top: 0.776, hanging: 0.62, middle: 0.276, alphabetic: 0, ideographic: -0.224, bottom: -0.224 }[v.textBaseline] * size;
  return [t, size, width, align === "right" ? width : align === "center" ? width / 2 : 0, down];
};
const write = (self, t, x, y, most, args, isStroke, what) => {
  need(3, args, what); x = +x; y = +y; const c = CONTEXT.get(self), s = c.state, surface = surfaceOf(c.hold);
  if (!finite([x, y]) || surface === undefined || most !== undefined && !(+most > 0)) return;
  const [line, size, width, back, down] = typeset(s, t), k = most !== undefined && width > +most ? +most / width : 1, m = s.m;
  if (line !== "") host.writeText(surface, line, [size, k === 1 ? x - back : -back, y + down, width], s.values.font, k === 1 ? m : [m[0] * k, m[1] * k, m[2], m[3], m[0] * x + m[4], m[1] * x + m[5]], lookOf(s), inkOf(c, isStroke ? s.values.strokeStyle : s.values.fillStyle), isStroke ? pencilOf(s) : undefined);
};
const secret = (hold, what) => { if (hold.tainted) throw fault("SecurityError", `Failed to execute '${what}': The canvas has been tainted by cross-origin data.`); };
const Context = {
  save() { const c = CONTEXT.get(this), s = c.state; c.stack.push({ ...s, values: { ...s.values } }); },
  restore() { const c = CONTEXT.get(this), s = c.stack.pop(); if (s === undefined) return; if (s.clips !== c.state.clips && c.hold.surface !== undefined) host.unclip(c.hold.surface, s.clips); c.state = s; },
  reset() { const c = CONTEXT.get(this); clear(c); if (c.hold.surface !== undefined) host.wipeSurface(c.hold.surface); },
  isContextLost() { return false; },
  scale(x, y) { need(2, arguments.length, "scale"); by(this, +x, 0, 0, +y, 0, 0); },
  rotate(angle) { need(1, arguments.length, "rotate"); const c = Math.cos(angle), s = Math.sin(angle); by(this, c, s, -s, c, 0, 0); },
  translate(x, y) { need(2, arguments.length, "translate"); by(this, 1, 0, 0, 1, +x, +y); },
  transform(a, b, c, d, e, f) { need(6, arguments.length, "transform"); by(this, +a, +b, +c, +d, +e, +f); },
  setTransform(a = undefined, b, c, d, e, f) { let v = STILL; if (arguments.length > 1) { need(6, arguments.length, "setTransform"); v = [+a, +b, +c, +d, +e, +f]; } else if (a !== undefined) v = flatOf(a); if (finite(v)) CONTEXT.get(this).state.m = v; },
  resetTransform() { CONTEXT.get(this).state.m = STILL; },
  getTransform() { return matrixOf(CONTEXT.get(this).state.m); },
  setLineDash(segments) { need(1, arguments.length, "setLineDash"); const v = [...segments].map(Number); if (v.every((n) => Number.isFinite(n) && n >= 0)) { const s = CONTEXT.get(this).state; s.dash = v.length % 2 ? [...v, ...v] : v; s.pencil = undefined; } },
  getLineDash() { return CONTEXT.get(this).state.dash.slice(); },
  beginPath() { CONTEXT.get(this).path = newPath(STILL); },
  clearRect(x, y, w, h) { need(4, arguments.length, "clearRect"); const v = upright(+x, +y, +w, +h), c = CONTEXT.get(this); if (v !== null && c.hold.surface !== undefined) host.paintRect(c.hold.surface, v, c.state.m); },
  fillRect(x, y, w, h) { need(4, arguments.length, "fillRect"); const v = upright(+x, +y, +w, +h), c = CONTEXT.get(this), s = c.state, surface = surfaceOf(c.hold); if (v !== null && surface !== undefined) host.paintRect(surface, v, s.m, inkOf(c, s.values.fillStyle), lookOf(s)); },
  strokeRect(x, y, w, h) { need(4, arguments.length, "strokeRect"); x = +x; y = +y; w = +w; h = +h; const c = CONTEXT.get(this), s = c.state, surface = surfaceOf(c.hold); if (!finite([x, y, w, h]) || surface === undefined || !w && !h) return; host.strokePath(surface, w && h ? [0, x, y, 1, x + w, y, 1, x + w, y + h, 1, x, y + h, 4] : [0, x, y, 1, x + w, y + h], false, inkOf(c, s.values.strokeStyle), s.m, lookOf(s), pencilOf(s)); },
  fill(path = undefined, rule = undefined) { const c = CONTEXT.get(this), s = c.state, [n, m, isEvenOdd] = chosen(c, path, rule, "fill"), surface = surfaceOf(c.hold); if (surface !== undefined) host.fillPath(surface, n, m, inkOf(c, s.values.fillStyle), s.m, lookOf(s), isEvenOdd); },
  stroke(path = undefined) { const c = CONTEXT.get(this), s = c.state, [n, m] = chosen(c, path, undefined, "stroke"), surface = surfaceOf(c.hold); if (surface !== undefined) host.strokePath(surface, n, m === undefined, inkOf(c, s.values.strokeStyle), s.m, lookOf(s), pencilOf(s)); },
  clip(path = undefined, rule = undefined) { const c = CONTEXT.get(this), [n, m, isEvenOdd] = chosen(c, path, rule, "clip"), surface = surfaceOf(c.hold); if (surface !== undefined) c.state.clips = host.clipPath(surface, n, m, isEvenOdd); },
  isPointInPath(path, x, y, rule = undefined) { need(2, arguments.length, "isPointInPath"); const c = CONTEXT.get(this); if (!isObject(path)) [path, x, y, rule] = [undefined, path, x, y]; const [n, m, isEvenOdd] = chosen(c, path ?? rule, rule, "isPointInPath"); return finite([+x, +y]) && host.pathHolds(n, m, +x, +y, isEvenOdd); },
  isPointInStroke(path, x, y) { need(2, arguments.length, "isPointInStroke"); const c = CONTEXT.get(this), s = c.state; if (!isObject(path)) [path, x, y] = [undefined, path, x]; const [n, m] = chosen(c, path, undefined, "isPointInStroke"); return finite([+x, +y]) && host.pathHolds(n, m, +x, +y, false, pencilOf(s), s.m); },
  drawFocusIfNeeded(element) {}, scrollPathIntoView() {},
  fillText(text, x, y, max = undefined) { write(this, text, x, y, max, arguments.length, false, "fillText"); },
  strokeText(text, x, y, max = undefined) { write(this, text, x, y, max, arguments.length, true, "strokeText"); },
  measureText(t) {
    need(1, arguments.length, "measureText");
    const s = CONTEXT.get(this).state, [line, size, width, back, down] = typeset(s, t), [left, top, right, low, up, under] = host.textBounds(line, [size, -back, down, width], s.values.font), out = host.create(TextMetrics.prototype);
    const values = { width, actualBoundingBoxLeft: -left, actualBoundingBoxRight: right, fontBoundingBoxAscent: up - down, fontBoundingBoxDescent: under + down, actualBoundingBoxAscent: -top, actualBoundingBoxDescent: low, emHeightAscent: size * 0.776 - down, emHeightDescent: size * 0.224 + down, hangingBaseline: size * 0.62 - down, alphabeticBaseline: -down, ideographicBaseline: -size * 0.224 - down };
    for (const k in values) defineProperty(out, k, { value: values[k] || 0, enumerable: true });
    return out;
  },
  drawImage(image, ...n) {
    const what = "Failed to execute 'drawImage' on 'CanvasRenderingContext2D'";
    need(3, arguments.length, "drawImage"); if (n.length !== 2 && n.length !== 4 && n.length < 8) throw new TypeError(`${what}: Valid arities are: [3, 5, 9], but ${arguments.length} arguments provided.`);
    if (!isObject(image)) throw new TypeError(`${what}: The provided value is not of type '(CSSImageValue or HTMLCanvasElement or HTMLImageElement or HTMLVideoElement or ImageBitmap or OffscreenCanvas or SVGImageElement or VideoFrame)'.`);
    n = n.map(Number); if (!finite(n)) return;
    const from = sourceOf(image, what), c = CONTEXT.get(this), surface = surfaceOf(c.hold); if (from === null || surface === undefined) return;
    const [w, h] = [from.w, from.h], part = n.length === 2 ? [0, 0, w, h, n[0], n[1], w, h] : n.length === 4 ? [0, 0, w, h, ...n] : n.slice(0, 8), one = upright(...part.slice(0, 4)), two = upright(...part.slice(4));
    if (one === null || two === null) return;
    if (from.tainted) c.hold.tainted = true;
    host.drawPicture(surface, from.surface, [w, h, ...one, ...two], c.state.m, lookOf(c.state));
  },
  getImageData(x, y, w, h) {
    need(4, arguments.length, "getImageData"); x |= 0; y |= 0; w |= 0; h |= 0; if (!w || !h) throw fault("IndexSizeError", `Failed to execute 'getImageData' on 'CanvasRenderingContext2D': The source ${w ? "height" : "width"} is 0.`);
    const { hold } = CONTEXT.get(this); secret(hold, "getImageData' on 'CanvasRenderingContext2D"); if (w < 0) { x += w; w = -w; } if (h < 0) { y += h; h = -h; }
    if (w * h > 2 ** 26) throw new RangeError("Failed to execute 'getImageData' on 'CanvasRenderingContext2D': Out of memory at ImageData creation.");
    return hold.surface === undefined ? blank(w, h) : new ImageData(new Uint8ClampedArray(host.readPixels(hold.surface, x, y, w, h)), w, h);
  },
  createImageData(w, h) { need(1, arguments.length, "createImageData"); if (isObject(w)) return blank(w.width, w.height); need(2, arguments.length, "createImageData"); if (!(w | 0) || !(h | 0)) throw fault("IndexSizeError", "Failed to execute 'createImageData' on 'CanvasRenderingContext2D': The source width or height is 0."); return blank(w, h); },
  putImageData(data, x, y, left = 0, top = 0, w = undefined, h = undefined) {
    need(3, arguments.length, "putImageData"); if (!IMAGE.has(data)) throw new TypeError("Failed to execute 'putImageData' on 'CanvasRenderingContext2D': parameter 1 is not of type 'ImageData'.");
    const surface = surfaceOf(CONTEXT.get(this).hold), part = upright(left | 0, top | 0, (w ?? data.width) | 0, (h ?? data.height) | 0); if (surface === undefined || part === null) return;
    const x0 = Math.max(0, part[0]), y0 = Math.max(0, part[1]), x1 = Math.min(data.width, part[0] + part[2]), y1 = Math.min(data.height, part[1] + part[3]);
    if (x1 > x0 && y1 > y0) host.putPixels(surface, data.data, [data.width, data.height, x | 0, y | 0, x0, y0, x1, y1]);
  },
  createLinearGradient(x0, y0, x1, y1) { need(4, arguments.length, "createLinearGradient"); return gradient("line", [+x0, +y0, +x1, +y1, 0, 0], +x0 === +x1 && +y0 === +y1); },
  createRadialGradient(x0, y0, r0, x1, y1, r1) { need(6, arguments.length, "createRadialGradient"); radiusOk(r0, "createRadialGradient"); radiusOk(r1, "createRadialGradient"); return gradient("round", [+x0, +y0, +r0, +x1, +y1, +r1], +x0 === +x1 && +y0 === +y1 && +r0 === +r1); },
  createConicGradient(angle, x, y) { need(3, arguments.length, "createConicGradient"); return gradient("turn", [+angle, +x, +y, 0, 0, 0], false); },
  createPattern(image, repetition) {
    const what = "Failed to execute 'createPattern' on 'CanvasRenderingContext2D'";
    need(2, arguments.length, "createPattern"); const how = repetition === null || repetition === "" ? "repeat" : String(repetition); if (!["repeat", "repeat-x", "repeat-y", "no-repeat"].includes(how)) throw fault("SyntaxError", `${what}: The provided type ('${repetition}') is not one of 'repeat', 'no-repeat', 'repeat-x', or 'repeat-y'.`);
    if (!isObject(image)) throw new TypeError(`${what}: The provided value is not of type '(CSSImageValue or HTMLCanvasElement or HTMLImageElement or HTMLVideoElement or ImageBitmap or OffscreenCanvas or SVGImageElement or VideoFrame)'.`);
    const from = sourceOf(image, what); if (from === null) return null;
    // A canvas may be painted on later; the pattern stays as it is now.
    const own = copied(from, Math.ceil(from.w), Math.ceil(from.h)), p = host.create(CanvasPattern.prototype);
    INK.set(p, { list: ["picture", own.surface, how === "repeat" || how === "repeat-x", how === "repeat" || how === "repeat-y", ...STILL], tainted: from.tainted }); return p;
  },
};
/** Four numbers with sides that are not negative; `null` if there is nothing between them. */
const upright = (x, y, w, h) => !finite([x, y, w, h]) || !w || !h ? null : [w < 0 ? x + w : x, h < 0 ? y + h : y, Math.abs(w), Math.abs(h)];
const clear = (c) => { c.state = fresh(); c.stack = []; c.path = newPath(STILL); c.hold.tainted = false; };
const contextClass = (name) => {
  const C = { [name]: class {
    constructor() { illegal(); }
    get canvas() { return CONTEXT.get(this).canvas; }
    getContextAttributes() { return { alpha: true, colorSpace: "srgb", desynchronized: false, willReadFrequently: false }; }
  } }[name];
  for (const k of Object.keys(STATE_OF)) defineProperty(C.prototype, k, { get() { return CONTEXT.get(this).state.values[k]; }, set(v) { v = STATE_OF[k][1](v); if (v === undefined) return; const s = CONTEXT.get(this).state; s.values[k] = v; s.look = s.pencil = undefined; }, enumerable: true, configurable: true });
  mix(C, Path); mix(C, Context);
  return platform(C);
};
const CanvasRenderingContext2D = contextClass("CanvasRenderingContext2D");
const OffscreenCanvasRenderingContext2D = contextClass("OffscreenCanvasRenderingContext2D");
class ImageBitmapRenderingContext {
  constructor() { illegal(); }
  get canvas() { return CONTEXT.get(this).canvas; }
  transferFromImageBitmap(b) { const { hold } = CONTEXT.get(this); if (b === null) { hold.surface = undefined; return; } if (!BITMAP.has(b)) throw new TypeError("Failed to execute 'transferFromImageBitmap' on 'ImageBitmapRenderingContext': parameter 1 is not of type 'ImageBitmap'."); const from = BITMAP.get(b); hold.surface = from.surface; hold.tainted = from.tainted; b.close(); }
}
platform(ImageBitmapRenderingContext);

// Canvases

/** The one context of a canvas. */
const OWN = field();
const contextOf = (canvas, type, C, options) => {
  type = String(type); const known = OWN.get(canvas);
  if (known !== undefined) return known.type === type ? known.context : null;
  if (type==="webgl" || type==="webgl2" || type==="experimental-webgl") {
    const hold=holdOf(canvas);
    if (hold.isGone) throw fault("InvalidStateError", "Canvas already transferred");
    const gl=host.glContext(canvas,hold,surfaceOf,type==="webgl2",options);
    if (!gl) return null;
    OWN.set(canvas,{type,...gl}); host.draws=true;
    return gl.context;
  }
  if (type !== "2d" && type !== "bitmaprenderer") return null;
  if (holdOf(canvas).isGone) throw fault("InvalidStateError", "Failed to execute 'getContext' on 'HTMLCanvasElement': Cannot get context from a canvas that has transferred its control to offscreen.");
  const context = host.create((type === "2d" ? C : ImageBitmapRenderingContext).prototype), c = { canvas, hold: holdOf(canvas) };
  clear(c); host.draws = true; CONTEXT.set(context, c); OWN.set(canvas, { type, context }); return context;
};
const OFF = field();
const holdOf = (canvas) => { let hold = HOLD.get(canvas); if (hold === undefined) HOLD.set(canvas, hold = { surface: undefined, w: canvas.width, h: canvas.height, tainted: false }); return hold; };
/** A canvas that is given a size is empty again, even if the size is the same. */
resized = (canvas) => {
  const hold = HOLD.get(canvas); if (hold === undefined || hold.isGone) return;
  hold.surface = undefined; hold.w = canvas.width; hold.h = canvas.height;
  const own = OWN.get(canvas); if (own?.resize) own.resize(); else if (own !== undefined) clear(CONTEXT.get(own.context));
};
host.surfaceOf = (canvas) => HOLD.get(canvas)?.surface;
/** The canvas as a file: [type, bytes]. */
const fileOf = (hold, type, quality) => {
  const isJpeg = /^image\/jpe?g$/i.test(String(type)), q = typeof quality === "number" && quality >= 0 && quality <= 1 ? quality : 0.92, surface = surfaceOf(hold);
  return surface === undefined ? null : [isJpeg ? "image/jpeg" : "image/png", new Uint8Array(host.pictureFile(surface, isJpeg, Math.max(1, Math.round(q * 100))))];
};
const blobOf = (file) => file === null ? null : new window.Blob([file[1]], { type: file[0] });
const side = (v) => { v = Math.trunc(+v); if (!(v >= 0 && v <= Number.MAX_SAFE_INTEGER)) throw new TypeError("Failed to construct 'OffscreenCanvas': Value is outside the 'unsigned long long' value range."); return v; };
class OffscreenCanvas extends window.EventTarget {
  constructor(width, height) { need(2, arguments.length, "OffscreenCanvas"); super(); OFF.set(this, [side(width), side(height)]); }
  get width() { return OFF.get(this)[0]; } set width(v) { OFF.get(this)[0] = side(v); resized(this); }
  get height() { return OFF.get(this)[1]; } set height(v) { OFF.get(this)[1] = side(v); resized(this); }
  getContext(type, options = undefined) { need(1, arguments.length, "getContext"); return contextOf(this, type, OffscreenCanvasRenderingContext2D, options); }
  async convertToBlob(options = undefined) { const hold = holdOf(this); if (!hold.w || !hold.h) throw fault("IndexSizeError", "Failed to execute 'convertToBlob' on 'OffscreenCanvas': The size of the OffscreenCanvas is zero."); secret(hold, "convertToBlob' on 'OffscreenCanvas"); return blobOf(fileOf(hold, options?.type, options?.quality)); }
  transferToImageBitmap() { if (!OWN.has(this)) throw fault("InvalidStateError", "Failed to execute 'transferToImageBitmap' on 'OffscreenCanvas': Cannot transfer an ImageBitmap from an OffscreenCanvas with no context"); const hold = holdOf(this), b = bitmap({ surface: surfaceOf(hold), w: hold.w, h: hold.h, tainted: hold.tainted }); hold.surface = undefined; return b; }
}
host.handlers(OffscreenCanvas.prototype, ["oncontextlost", "oncontextrestored"]); platform(OffscreenCanvas);
return {
  check: canvas => secret(holdOf(canvas), "captureStream"),
  getContext: (canvas, type, options) => contextOf(canvas, type, CanvasRenderingContext2D, options),
  toBlob: (canvas, callback, type, quality) => { const hold = holdOf(canvas); secret(hold, "toBlob' on 'HTMLCanvasElement"); const blob = blobOf(fileOf(hold, type, quality)); host.setTimer(() => call(callback, undefined, blob), 0, false); },
  url: (canvas, type, quality) => { const hold = holdOf(canvas); secret(hold, "toDataURL' on 'HTMLCanvasElement"); const file = fileOf(hold, type, quality); return file === null ? "data:," : `data:${file[0]};base64,${host.base64Of(file[1].buffer, 0, file[1].length)}`; },
  /** The element shows from now on what is painted on the other one. */
  offscreen: (canvas) => { if (OWN.has(canvas) || holdOf(canvas).isGone) throw fault("InvalidStateError", "Failed to execute 'transferControlToOffscreen' on 'HTMLCanvasElement': Cannot transfer control from a canvas that has a rendering context."); const other = new OffscreenCanvas(canvas.width, canvas.height), hold = holdOf(canvas); HOLD.set(other, { surface: undefined, w: hold.w, h: hold.h, tainted: false }); HOLD.set(canvas, { get surface() { return HOLD.get(other).surface; }, get w() { return HOLD.get(other).w; }, get h() { return HOLD.get(other).h; }, get tainted() { return HOLD.get(other).tainted; }, isGone: true }); return other; },
};
};
const canvas = host.lazy("ImageData ImageBitmap createImageBitmap Path2D CanvasGradient CanvasPattern TextMetrics CanvasRenderingContext2D OffscreenCanvasRenderingContext2D ImageBitmapRenderingContext OffscreenCanvas".split(" "), build);
for (const name of ["width", "height"]) { const old = host.attrHooks.get(name); host.attrHooks.set(name, (e, ...rest) => { old?.(e, ...rest); if (host.isHtml(e, "canvas")) resized(e); }); }
// The element's methods are there from the start, so that a page can wrap them before first use.
mix(window.HTMLCanvasElement, {
  getContext(type, options = undefined) { need(1, arguments.length, "getContext"); return canvas().getContext(this, type, options); },
  toDataURL(type = undefined, quality = undefined) { return canvas().url(this, type, quality); },
  toBlob(callback, type = undefined, quality = undefined) { if (typeof callback !== "function") throw new TypeError("Failed to execute 'toBlob' on 'HTMLCanvasElement': parameter 1 is not of type 'Function'."); canvas().toBlob(this, callback, type, quality); },
  captureStream(rate) { canvas().check(this); return host.canvasStream(this,rate); },
  transferControlToOffscreen() { return canvas().offscreen(this); },
});
})
