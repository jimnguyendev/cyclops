// Canvas without pixels, and the geometry objects that come with it.
//
// State, transforms and paths are kept the way a page expects; drawing does nothing, every pixel
// reads as transparent and the width of text is an estimate.
(function (host, window) {
"use strict";
const { platform, fault, isObject, call, field, expose, mix } = host;
const { defineProperty, setPrototypeOf } = Object;
/** Defines the globals in `names` when the first of them is used. Compiling is all that start-up pays for. */
host.lazy = (names, build) => {
  let built;
  const make = () => built ??= build() ?? true;
  for (const name of names) defineProperty(window, name, { get() { make(); return window[name]; }, set(v) { make(); window[name] = v; }, enumerable: false, configurable: true });
  return make;
};
const need = (n, args, what) => { if (args < n) throw new TypeError(`Failed to execute '${what}': ${n} argument${n > 1 ? "s" : ""} required, but only ${args} present.`); };
const build = () => {
const illegal = () => { throw new TypeError("Illegal constructor"); };

// Points and matrices. A matrix is 16 numbers, column by column.

const POINT = field(), MATRIX = field();
class DOMPointReadOnly {
  constructor(x = 0, y = 0, z = 0, w = 1) { POINT.set(this, [+x, +y, +z, +w]); }
  get x() { return POINT.get(this)[0]; } get y() { return POINT.get(this)[1]; } get z() { return POINT.get(this)[2]; } get w() { return POINT.get(this)[3]; }
  matrixTransform(m = {}) { return matrixFrom(m).transformPoint(this); }
  toJSON() { const [x, y, z, w] = POINT.get(this); return { x, y, z, w }; }
  static fromPoint(p = {}) { return new this(p.x, p.y, p.z, p.w); }
}
platform(DOMPointReadOnly);
class DOMPoint extends DOMPointReadOnly {}
["x", "y", "z", "w"].forEach((k, i) => defineProperty(DOMPoint.prototype, k, { get() { return POINT.get(this)[i]; }, set(v) { POINT.get(this)[i] = +v; }, enumerable: true, configurable: true }));
platform(DOMPoint);

const identity = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const times = (a, b) => { const r = new Array(16); for (let c = 0; c < 4; c++) for (let i = 0; i < 4; i++) r[c * 4 + i] = a[i] * b[c * 4] + a[4 + i] * b[c * 4 + 1] + a[8 + i] * b[c * 4 + 2] + a[12 + i] * b[c * 4 + 3]; return r; };
const moved = (x, y, z) => { const m = identity(); m[12] = x; m[13] = y; m[14] = z; return m; };
const from2d = (a, b, c, d, e, f) => [a, b, 0, 0, c, d, 0, 0, 0, 0, 1, 0, e, f, 0, 1];
const radians = (d) => d * Math.PI / 180;
/** Turns around the axis (x, y, z) by `angle` degrees. */
const turned = (x, y, z, angle) => {
  const n = Math.hypot(x, y, z);
  if (n === 0) return identity();
  x /= n; y /= n; z /= n;
  const t = radians(angle), c = Math.cos(t), s = Math.sin(t), k = 1 - c;
  return [c + x * x * k, y * x * k + z * s, z * x * k - y * s, 0, x * y * k - z * s, c + y * y * k, z * y * k + x * s, 0, x * z * k + y * s, y * z * k - x * s, c + z * z * k, 0, 0, 0, 0, 1];
};
const inverted = (m) => {
  const rows = [0, 1, 2, 3].map((r) => [m[r], m[4 + r], m[8 + r], m[12 + r], +(r === 0), +(r === 1), +(r === 2), +(r === 3)]);
  for (let c = 0; c < 4; c++) {
    let p = c;
    for (let r = c + 1; r < 4; r++) if (Math.abs(rows[r][c]) > Math.abs(rows[p][c])) p = r;
    if (!rows[p][c]) return null;
    [rows[c], rows[p]] = [rows[p], rows[c]];
    const d = rows[c][c];
    for (let i = 0; i < 8; i++) rows[c][i] /= d;
    for (let r = 0; r < 4; r++) if (r !== c) { const f = rows[r][c]; if (f) for (let i = 0; i < 8; i++) rows[r][i] -= f * rows[c][i]; }
  }
  const out = new Array(16);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) out[c * 4 + r] = rows[r][4 + c] + 0;
  return out;
};
const parseMatrix = (text) => {
  let m = identity(), flat = true;
  text = text.trim();
  if (text === "" || text === "none") return [m, flat];
  const whole = /([a-z0-9]+)\(([^()]*)\)\s*/iy;
  let found, end = 0;
  while ((found = whole.exec(text)) !== null) {
    end = whole.lastIndex;
    const name = found[1].toLowerCase(), v = found[2].split(",").map((p) => { p = p.trim(); const n = parseFloat(p); return /turn$/.test(p) ? n * 360 : /grad$/.test(p) ? n * 0.9 : /rad$/.test(p) ? n * 180 / Math.PI : n; });
    if (name === "matrix" && v.length === 6) m = times(m, from2d(...v));
    else if (name === "matrix3d" && v.length === 16) { m = times(m, v); flat = false; }
    else if (name.startsWith("translate")) { const d = name === "translatex" ? [v[0], 0, 0] : name === "translatey" ? [0, v[0], 0] : name === "translatez" ? [0, 0, v[0]] : [v[0], v[1] ?? 0, v[2] ?? 0]; m = times(m, moved(...d)); if (/z|3d/.test(name)) flat = false; }
    else if (name.startsWith("scale")) { const [x, y, z] = name === "scalex" ? [v[0], 1, 1] : name === "scaley" ? [1, v[0], 1] : name === "scalez" ? [1, 1, v[0]] : [v[0], v[1] ?? v[0], v[2] ?? 1]; const s = identity(); s[0] = x; s[5] = y; s[10] = z; m = times(m, s); if (/z|3d/.test(name)) flat = false; }
    else if (name.startsWith("rotate")) { const axis = name === "rotatex" ? [1, 0, 0] : name === "rotatey" ? [0, 1, 0] : name === "rotate3d" ? v.slice(0, 3) : [0, 0, 1]; m = times(m, turned(...axis, v.at(-1))); if (name !== "rotate") flat = false; }
    else if (name.startsWith("skew")) { const s = identity(); if (name === "skewy") s[1] = Math.tan(radians(v[0])); else { s[4] = Math.tan(radians(v[0])); s[1] = Math.tan(radians(v[1] ?? 0)); } m = times(m, s); }
    else break;
  }
  if (end !== text.length || m.some(Number.isNaN)) throw fault("SyntaxError", `Failed to parse '${text}'.`);
  return [m, flat];
};
const ELEMENTS = ["m11", "m12", "m13", "m14", "m21", "m22", "m23", "m24", "m31", "m32", "m33", "m34", "m41", "m42", "m43", "m44"];
const LETTERS = { a: 0, b: 1, c: 4, d: 5, e: 12, f: 13 };
/** A matrix object or a dictionary of its parts, as `[sixteen numbers, is it flat]`. */
const partsOf = (o) => {
  if (MATRIX.has(o)) { const s = MATRIX.get(o); return [s.m.slice(), s.flat]; }
  const m = identity();
  for (const [k, i] of Object.entries(LETTERS)) if (o[k] !== undefined) m[i] = +o[k];
  ELEMENTS.forEach((k, i) => { if (o[k] !== undefined) m[i] = +o[k]; });
  return [m, o.is2D ?? ([2, 3, 6, 7, 8, 9, 11, 14].every((i) => m[i] === 0) && m[10] === 1 && m[15] === 1)];
};
const matrixFrom = (o) => made(DOMMatrix, ...partsOf(o));
const made = (C, m, flat) => { const out = setPrototypeOf(new DOMMatrixReadOnly(), C.prototype); MATRIX.set(out, { m, flat }); return out; };
class DOMMatrixReadOnly {
  constructor(init = undefined) {
    let m = identity(), flat = true;
    if (typeof init === "string") [m, flat] = parseMatrix(init);
    else if (init !== undefined) {
      const v = [...init].map(Number);
      if (v.length === 6) m = from2d(...v);
      else if (v.length === 16) { m = v; flat = false; }
      else throw new TypeError("Failed to construct 'DOMMatrix': The sequence must contain 6 elements for a 2D matrix or 16 elements for a 3D matrix.");
    }
    MATRIX.set(this, { m, flat });
  }
  get is2D() { return MATRIX.get(this).flat; }
  get isIdentity() { return MATRIX.get(this).m.every((v, i) => v === (i % 5 === 0 ? 1 : 0)); }
  multiply(other = {}) { return copyOf(this).multiplySelf(other); }
  translate(x = 0, y = 0, z = 0) { return copyOf(this).translateSelf(x, y, z); }
  scale(...a) { return copyOf(this).scaleSelf(...a); }
  scaleNonUniform(x = 1, y = 1) { return copyOf(this).scaleSelf(x, y); }
  scale3d(...a) { return copyOf(this).scale3dSelf(...a); }
  rotate(...a) { return copyOf(this).rotateSelf(...a); }
  rotateFromVector(x = 0, y = 0) { return copyOf(this).rotateFromVectorSelf(x, y); }
  rotateAxisAngle(x = 0, y = 0, z = 0, angle = 0) { return copyOf(this).rotateAxisAngleSelf(x, y, z, angle); }
  skewX(angle = 0) { return copyOf(this).skewXSelf(angle); }
  skewY(angle = 0) { return copyOf(this).skewYSelf(angle); }
  flipX() { return copyOf(this).multiplySelf({ a: -1 }); }
  flipY() { return copyOf(this).multiplySelf({ d: -1 }); }
  inverse() { return copyOf(this).invertSelf(); }
  transformPoint(p = {}) { const { m } = MATRIX.get(this), v = [+(p.x ?? 0), +(p.y ?? 0), +(p.z ?? 0), +(p.w ?? 1)]; return new DOMPoint(...[0, 1, 2, 3].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r] * v[3])); }
  toFloat32Array() { return new Float32Array(MATRIX.get(this).m); }
  toFloat64Array() { return new Float64Array(MATRIX.get(this).m); }
  toJSON() { const out = {}; for (const k of [...Object.keys(LETTERS), ...ELEMENTS, "is2D", "isIdentity"]) out[k] = this[k]; return out; }
  toString() { const { m, flat } = MATRIX.get(this); if (!m.every(Number.isFinite)) throw fault("InvalidStateError", "DOMMatrix cannot be serialized with NaN or Infinity values."); return flat ? `matrix(${m[0]}, ${m[1]}, ${m[4]}, ${m[5]}, ${m[12]}, ${m[13]})` : `matrix3d(${m.join(", ")})`; }
  static fromMatrix(o = {}) { return made(this, ...partsOf(o)); }
  static fromFloat32Array(a) { return new this(a); }
  static fromFloat64Array(a) { return new this(a); }
}
const copyOf = (m) => made(DOMMatrix, ...partsOf(m));
/** Multiplies on the right; `flat` says whether the factor keeps a flat matrix flat. */
const apply = (self, factor, flat = true) => { const s = MATRIX.get(self); s.m = times(s.m, factor); s.flat &&= flat; return self; };
platform(DOMMatrixReadOnly);
class DOMMatrix extends DOMMatrixReadOnly {
  multiplySelf(other = {}) { return apply(this, ...partsOf(other)); }
  preMultiplySelf(other = {}) { const s = MATRIX.get(this), [m, flat] = partsOf(other); s.m = times(m, s.m); s.flat &&= flat; return this; }
  translateSelf(x = 0, y = 0, z = 0) { return apply(this, moved(+x, +y, +z), !+z); }
  scaleSelf(x = 1, y = undefined, z = 1, ox = 0, oy = 0, oz = 0) { const s = identity(); s[0] = +x; s[5] = +(y ?? x); s[10] = +z; apply(this, moved(+ox, +oy, +oz), !+oz); apply(this, s, +z === 1); return apply(this, moved(-ox, -oy, -oz)); }
  scale3dSelf(by = 1, ox = 0, oy = 0, oz = 0) { return this.scaleSelf(by, by, by, ox, oy, oz); }
  rotateSelf(x = 0, y = undefined, z = undefined) { if (y === undefined && z === undefined) { z = x; x = y = 0; } y = +(y ?? 0); z = +(z ?? 0); if (z) apply(this, turned(0, 0, 1, z)); if (y) apply(this, turned(0, 1, 0, y), false); if (+x) apply(this, turned(1, 0, 0, +x), false); return this; }
  rotateFromVectorSelf(x = 0, y = 0) { return this.rotateSelf(Math.atan2(+y, +x) * 180 / Math.PI); }
  rotateAxisAngleSelf(x = 0, y = 0, z = 0, angle = 0) { return apply(this, turned(+x, +y, +z, +angle), !+x && !+y); }
  skewXSelf(angle = 0) { return apply(this, from2d(1, 0, Math.tan(radians(angle)), 1, 0, 0)); }
  skewYSelf(angle = 0) { return apply(this, from2d(1, Math.tan(radians(angle)), 0, 1, 0, 0)); }
  invertSelf() { const s = MATRIX.get(this), m = inverted(s.m); if (m === null) { s.m = new Array(16).fill(NaN); s.flat = false; } else s.m = m; return this; }
  setMatrixValue(text) { const [m, flat] = parseMatrix(String(text)); MATRIX.set(this, { m, flat }); return this; }
}
for (const [name, i] of [...ELEMENTS.map((n, i) => [n, i]), ...Object.entries(LETTERS)]) {
  const get = function () { return MATRIX.get(this).m[i]; };
  defineProperty(DOMMatrixReadOnly.prototype, name, { get, enumerable: true, configurable: true });
  defineProperty(DOMMatrix.prototype, name, { get, set(v) { const s = MATRIX.get(this); s.m[i] = +v; if ([2, 3, 6, 7, 8, 9, 11, 14].includes(i) ? v !== 0 : (i === 10 || i === 15) && v !== 1) s.flat = false; }, enumerable: true, configurable: true });
}
platform(DOMMatrix);
expose({ WebKitCSSMatrix: DOMMatrix, SVGMatrix: DOMMatrix, SVGPoint: DOMPoint });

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

const BITMAP = field();
class ImageBitmap {
  constructor() { illegal(); }
  get width() { return BITMAP.get(this)[0]; } get height() { return BITMAP.get(this)[1]; }
  close() { BITMAP.set(this, [0, 0]); }
}
platform(ImageBitmap);
const bitmap = (width, height) => { const b = host.create(ImageBitmap.prototype); BITMAP.set(b, [width, height]); return b; };
/** The size written in a PNG or GIF file. */
const sizeOf = (b) => b.length >= 24 && b[0] === 137 && b[1] === 80 ? [(b[16] << 24 | b[17] << 16 | b[18] << 8 | b[19]) >>> 0, (b[20] << 24 | b[21] << 16 | b[22] << 8 | b[23]) >>> 0] : b.length >= 10 && b[0] === 71 && b[1] === 73 ? [b[6] | b[7] << 8, b[8] | b[9] << 8] : b.length > 3 && b[0] === 255 && b[1] === 216 ? [1, 1] : null;
expose({
  createImageBitmap(source, sx = undefined, sy = undefined, sw = undefined, sh = undefined) {
    const no = (e) => Promise.reject(e);
    if (arguments.length === 0) return no(new TypeError("Failed to execute 'createImageBitmap' on 'Window': 1 argument required, but only 0 present."));
    let size;
    if (host.isBlob?.(source)) { size = sizeOf(host.blobBytes(source)); if (size === null) return no(fault("InvalidStateError", "The source image could not be decoded.")); }
    else if (isObject(source) && (IMAGE.has(source) || BITMAP.has(source) || host.isNode(source) || OFF.has(source))) size = [source.naturalWidth || source.videoWidth || source.width || 0, source.naturalHeight || source.videoHeight || source.height || 0];
    else return no(new TypeError("Failed to execute 'createImageBitmap' on 'Window': The provided value is not of type '(Blob or HTMLCanvasElement or HTMLImageElement or ImageBitmap or ImageData or OffscreenCanvas or SVGImageElement or HTMLVideoElement)'."));
    if (typeof sx === "number") { if (!sw || !sh) return no(new RangeError("Failed to execute 'createImageBitmap' on 'Window': The crop rect width or height is 0.")); size = [Math.abs(sw), Math.abs(sh)]; }
    else if (isObject(sx) && (sx.resizeWidth || sx.resizeHeight)) size = [sx.resizeWidth ?? Math.ceil(size[0] * sx.resizeHeight / size[1]), sx.resizeHeight ?? Math.ceil(size[1] * sx.resizeWidth / size[0])];
    if (!size[0] || !size[1]) return no(fault("InvalidStateError", "Failed to execute 'createImageBitmap' on 'Window': The source image width or height is 0."));
    return Promise.resolve(bitmap(size[0], size[1]));
  },
});

// Values that `structuredClone` copies although their parts are not own properties.
host.cloneKnown = (v) => IMAGE.has(v) ? new ImageData(v.data.slice(), v.width, v.height, { colorSpace: v.colorSpace }) : MATRIX.has(v) ? made(Object.getPrototypeOf(v) === DOMMatrix.prototype ? DOMMatrix : DOMMatrixReadOnly, ...partsOf(v)) : POINT.has(v) ? new (Object.getPrototypeOf(v) === DOMPoint.prototype ? DOMPoint : DOMPointReadOnly)(v.x, v.y, v.z, v.w) : undefined;

// Paths

const Path = {
  closePath() {}, moveTo(x, y) { need(2, arguments.length, "moveTo"); }, lineTo(x, y) { need(2, arguments.length, "lineTo"); },
  quadraticCurveTo(cx, cy, x, y) { need(4, arguments.length, "quadraticCurveTo"); }, bezierCurveTo(a, b, c, d, x, y) { need(6, arguments.length, "bezierCurveTo"); },
  arcTo(x1, y1, x2, y2, radius) { need(5, arguments.length, "arcTo"); radiusOk(radius); },
  rect(x, y, w, h) { need(4, arguments.length, "rect"); },
  roundRect(x, y, w, h, radii = 0) { need(4, arguments.length, "roundRect"); const list = Array.isArray(radii) ? radii : [radii]; if (!list.length || list.length > 4 || list.some((r) => (isObject(r) ? r.x < 0 || r.y < 0 : r < 0))) throw new RangeError("Failed to execute 'roundRect': Radius value is out of range."); },
  arc(x, y, radius, start, end, counterclockwise = false) { need(5, arguments.length, "arc"); radiusOk(radius); },
  ellipse(x, y, rx, ry, rotation, start, end, counterclockwise = false) { need(7, arguments.length, "ellipse"); radiusOk(rx); radiusOk(ry); },
};
const radiusOk = (r) => { if (r < 0) throw fault("IndexSizeError", `The radius provided (${r}) is negative.`); };
class Path2D { constructor(path = undefined) {} addPath(path, transform = undefined) { need(1, arguments.length, "addPath"); } }
mix(Path2D, Path); platform(Path2D);

// Colours, as a context hands them back: `#rrggbb`, or `rgba(...)` when see-through.

let style;
const colorOf = (text) => {
  style ??= window.document.createElement("i").style;
  style.color = "";
  style.color = text;
  let c = style.color;
  if (/^[a-z]+$/.test(c) && c !== "transparent") {
    // A name is only worked out for an element in the tree; put one there without telling anyone.
    const root = window.document.documentElement, probe = host.createNode(1, "i", 0);
    if (root === null || c === "currentcolor") return c === "currentcolor" ? "#000000" : null;
    host.setAttr(probe, "style", "color:" + c);
    host.insert(root, probe, null);
    c = host.computed(probe, "color");
    host.detach(probe);
  }
  if (c === "transparent") return "rgba(0, 0, 0, 0)";
  const m = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(c);
  return m ? "#" + m.slice(1).map((v) => (+v).toString(16).padStart(2, "0")).join("") : c || null;
};

// Contexts

class CanvasGradient { constructor() { illegal(); } addColorStop(offset, color) { need(2, arguments.length, "addColorStop"); if (!(offset >= 0 && offset <= 1)) throw fault("IndexSizeError", `The provided value (${offset}) is outside the range (0.0, 1.0).`); if (colorOf(String(color)) === null) throw fault("SyntaxError", `The value provided ('${color}') could not be parsed as a color.`); } }
class CanvasPattern { constructor() { illegal(); } setTransform(transform = undefined) {} }
platform(CanvasGradient); platform(CanvasPattern);
class TextMetrics { constructor() { illegal(); } }
platform(TextMetrics);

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
  direction: ["inherit", oneOf("ltr", "rtl", "inherit")], filter: ["none", text], letterSpacing: ["0px", text], wordSpacing: ["0px", text], fontKerning: ["auto", oneOf("auto", "normal", "none")],
  imageSmoothingEnabled: [true, (v) => !!v], imageSmoothingQuality: ["low", oneOf("low", "medium", "high")],
};
const CONTEXT = field();
const fresh = () => { const values = {}; for (const k in STATE_OF) values[k] = STATE_OF[k][0]; return { values, m: [1, 0, 0, 1, 0, 0], dash: [] }; };
/** Changes the current transform by the 2D matrix (a, b, c, d, e, f), if all are finite. */
const by = (context, a, b, c, d, e, f) => {
  if (![a, b, c, d, e, f].every(Number.isFinite)) return;
  const s = CONTEXT.get(context).state, [p, q, r, t, x, y] = s.m;
  s.m = [p * a + r * b, q * a + t * b, p * c + r * d, q * c + t * d, p * e + r * f + x, q * e + t * f + y];
};
const gradient = () => host.create(CanvasGradient.prototype);
const blank = (w, h) => new ImageData(Math.max(1, Math.abs(w | 0)), Math.max(1, Math.abs(h | 0)));
const Context = {
  save() { const c = CONTEXT.get(this), s = c.state; c.stack.push({ values: { ...s.values }, m: s.m.slice(), dash: s.dash.slice() }); },
  restore() { const c = CONTEXT.get(this); c.state = c.stack.pop() ?? c.state; },
  reset() { const c = CONTEXT.get(this); c.state = fresh(); c.stack = []; },
  isContextLost() { return false; },
  scale(x, y) { need(2, arguments.length, "scale"); by(this, +x, 0, 0, +y, 0, 0); },
  rotate(angle) { need(1, arguments.length, "rotate"); const c = Math.cos(angle), s = Math.sin(angle); by(this, c, s, -s, c, 0, 0); },
  translate(x, y) { need(2, arguments.length, "translate"); by(this, 1, 0, 0, 1, +x, +y); },
  transform(a, b, c, d, e, f) { need(6, arguments.length, "transform"); by(this, +a, +b, +c, +d, +e, +f); },
  setTransform(a = undefined, b, c, d, e, f) { let v = [1, 0, 0, 1, 0, 0]; if (arguments.length > 1) { need(6, arguments.length, "setTransform"); v = [+a, +b, +c, +d, +e, +f]; } else if (a !== undefined) { const [m] = partsOf(a); v = [m[0], m[1], m[4], m[5], m[12], m[13]]; } if (v.every(Number.isFinite)) CONTEXT.get(this).state.m = v; },
  resetTransform() { CONTEXT.get(this).state.m = [1, 0, 0, 1, 0, 0]; },
  getTransform() { return new DOMMatrix(CONTEXT.get(this).state.m); },
  setLineDash(segments) { need(1, arguments.length, "setLineDash"); const v = [...segments].map(Number); if (v.every((n) => Number.isFinite(n) && n >= 0)) CONTEXT.get(this).state.dash = v.length % 2 ? [...v, ...v] : v; },
  getLineDash() { return CONTEXT.get(this).state.dash.slice(); },
  beginPath() {}, clearRect(x, y, w, h) { need(4, arguments.length, "clearRect"); }, fillRect(x, y, w, h) { need(4, arguments.length, "fillRect"); }, strokeRect(x, y, w, h) { need(4, arguments.length, "strokeRect"); },
  fill(path = undefined, rule = undefined) {}, stroke(path = undefined) {}, clip(path = undefined, rule = undefined) {},
  isPointInPath(x, y) { need(2, arguments.length, "isPointInPath"); return false; }, isPointInStroke(x, y) { need(2, arguments.length, "isPointInStroke"); return false; },
  drawFocusIfNeeded(element) {}, scrollPathIntoView() {},
  fillText(text, x, y, max = undefined) { need(3, arguments.length, "fillText"); }, strokeText(text, x, y, max = undefined) { need(3, arguments.length, "strokeText"); },
  measureText(t) {
    need(1, arguments.length, "measureText");
    const { font } = CONTEXT.get(this).state.values, m = /([\d.]+)(px|pt|em|rem)/i.exec(font), size = m === null ? 10 : +m[1] * (/^pt$/i.test(m[2]) ? 4 / 3 : /em$/i.test(m[2]) ? 16 : 1);
    const width = host.textWidth(String(t), size) * (/monospace|courier/i.test(font) ? 1.2 : 1), out = host.create(TextMetrics.prototype);
    const values = { width, actualBoundingBoxLeft: 0, actualBoundingBoxRight: width, actualBoundingBoxAscent: size * 0.75, actualBoundingBoxDescent: size * 0.25, fontBoundingBoxAscent: size * 0.9, fontBoundingBoxDescent: size * 0.25, emHeightAscent: size * 0.8, emHeightDescent: size * 0.2, hangingBaseline: size * 0.72, alphabeticBaseline: 0, ideographicBaseline: -size * 0.2 };
    for (const k in values) defineProperty(out, k, { value: values[k], enumerable: true });
    return out;
  },
  drawImage(image, x, y) { need(3, arguments.length, "drawImage"); if (!isObject(image)) throw new TypeError("Failed to execute 'drawImage' on 'CanvasRenderingContext2D': The provided value is not of type '(HTMLCanvasElement or HTMLImageElement or HTMLVideoElement or ImageBitmap or OffscreenCanvas or SVGImageElement or VideoFrame)'."); },
  getImageData(x, y, w, h) { need(4, arguments.length, "getImageData"); if (!(w | 0) || !(h | 0)) throw fault("IndexSizeError", `Failed to execute 'getImageData' on 'CanvasRenderingContext2D': The source ${w | 0 ? "height" : "width"} is 0.`); return blank(w, h); },
  createImageData(w, h) { need(1, arguments.length, "createImageData"); if (isObject(w)) return blank(w.width, w.height); need(2, arguments.length, "createImageData"); if (!(w | 0) || !(h | 0)) throw fault("IndexSizeError", "Failed to execute 'createImageData' on 'CanvasRenderingContext2D': The source width or height is 0."); return blank(w, h); },
  putImageData(data, x, y) { need(3, arguments.length, "putImageData"); if (!IMAGE.has(data)) throw new TypeError("Failed to execute 'putImageData' on 'CanvasRenderingContext2D': parameter 1 is not of type 'ImageData'."); },
  createLinearGradient(x0, y0, x1, y1) { need(4, arguments.length, "createLinearGradient"); return gradient(); },
  createRadialGradient(x0, y0, r0, x1, y1, r1) { need(6, arguments.length, "createRadialGradient"); radiusOk(r0); radiusOk(r1); return gradient(); },
  createConicGradient(angle, x, y) { need(3, arguments.length, "createConicGradient"); return gradient(); },
  createPattern(image, repetition) { need(2, arguments.length, "createPattern"); if (!["", "repeat", "repeat-x", "repeat-y", "no-repeat", "null"].includes(String(repetition))) throw fault("SyntaxError", `Failed to execute 'createPattern' on 'CanvasRenderingContext2D': The provided type ('${repetition}') is not one of 'repeat', 'no-repeat', 'repeat-x', or 'repeat-y'.`); return host.create(CanvasPattern.prototype); },
};
const contextClass = (name) => {
  const C = { [name]: class {
    constructor() { illegal(); }
    get canvas() { return CONTEXT.get(this).canvas; }
    getContextAttributes() { return { alpha: true, colorSpace: "srgb", desynchronized: false, willReadFrequently: false }; }
  } }[name];
  for (const k of Object.keys(STATE_OF)) defineProperty(C.prototype, k, { get() { return CONTEXT.get(this).state.values[k]; }, set(v) { v = STATE_OF[k][1](v); if (v !== undefined) CONTEXT.get(this).state.values[k] = v; }, enumerable: true, configurable: true });
  mix(C, Path); mix(C, Context);
  return platform(C);
};
const CanvasRenderingContext2D = contextClass("CanvasRenderingContext2D");
const OffscreenCanvasRenderingContext2D = contextClass("OffscreenCanvasRenderingContext2D");

// Canvases

/** The one context of a canvas. There is no WebGL here, so pages take their other way. */
const OWN = field();
const contextOf = (canvas, type, C) => {
  if (String(type) !== "2d") return null;
  let context = OWN.get(canvas);
  if (context === undefined) { context = host.create(C.prototype); CONTEXT.set(context, { canvas, state: fresh(), stack: [] }); OWN.set(canvas, context); }
  return context;
};
// One transparent pixel.
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=";
const png = () => new window.Blob([Uint8Array.from(window.atob(PNG), (c) => c.charCodeAt(0))], { type: "image/png" });
const OFF = field();
const side = (v) => { v = Math.trunc(+v); if (!(v >= 0 && v <= Number.MAX_SAFE_INTEGER)) throw new TypeError("Failed to construct 'OffscreenCanvas': Value is outside the 'unsigned long long' value range."); return v; };
class OffscreenCanvas extends window.EventTarget {
  constructor(width, height) { need(2, arguments.length, "OffscreenCanvas"); super(); OFF.set(this, [side(width), side(height)]); }
  get width() { return OFF.get(this)[0]; } set width(v) { OFF.get(this)[0] = side(v); }
  get height() { return OFF.get(this)[1]; } set height(v) { OFF.get(this)[1] = side(v); }
  getContext(type, options = undefined) { need(1, arguments.length, "getContext"); return contextOf(this, type, OffscreenCanvasRenderingContext2D); }
  convertToBlob(options = undefined) { return this.width && this.height ? Promise.resolve(png()) : Promise.reject(fault("IndexSizeError", "The size of the canvas is zero.")); }
  transferToImageBitmap() { if (!OWN.has(this)) throw fault("InvalidStateError", "Cannot transfer an ImageBitmap from an OffscreenCanvas with no context"); return bitmap(this.width, this.height); }
}
host.handlers(OffscreenCanvas.prototype, ["oncontextlost", "oncontextrestored"]); platform(OffscreenCanvas);
return {
  getContext: (canvas, type) => contextOf(canvas, type, CanvasRenderingContext2D),
  toBlob: (canvas, callback) => { const blob = canvas.width && canvas.height ? png() : null; host.setTimer(() => call(callback, undefined, blob), 0, false); },
  url: () => "data:image/png;base64," + PNG,
  offscreen: (canvas) => new OffscreenCanvas(canvas.width, canvas.height),
};
};
const canvas = host.lazy("DOMPointReadOnly DOMPoint DOMMatrixReadOnly DOMMatrix WebKitCSSMatrix SVGMatrix SVGPoint ImageData ImageBitmap createImageBitmap Path2D CanvasGradient CanvasPattern TextMetrics CanvasRenderingContext2D OffscreenCanvasRenderingContext2D OffscreenCanvas".split(" "), build);
// The element's methods are there from the start, so that a page can wrap them before first use.
mix(window.HTMLCanvasElement, {
  getContext(type, options = undefined) { need(1, arguments.length, "getContext"); return canvas().getContext(this, type); },
  toDataURL(type = undefined, quality = undefined) { return this.width && this.height ? canvas().url() : "data:,"; },
  toBlob(callback, type = undefined, quality = undefined) { if (typeof callback !== "function") throw new TypeError("Failed to execute 'toBlob' on 'HTMLCanvasElement': parameter 1 is not of type 'Function'."); canvas().toBlob(this, callback); },
  captureStream() { return {}; },
  transferControlToOffscreen() { return canvas().offscreen(this); },
});
})
