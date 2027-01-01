// Points and matrices: `DOMPoint`, `DOMMatrix` and their older names.
(function (host, window) {
"use strict";
const { platform, fault, field, expose } = host;
const { defineProperty, setPrototypeOf } = Object;
/** Defines the globals in `names` when the first of them is used. Compiling is all that start-up pays for. */
host.lazy = (names, build) => {
  let built;
  const make = () => built ??= build() ?? true;
  for (const name of names) defineProperty(window, name, { get() { make(); return window[name]; }, set(v) { make(); window[name] = v; }, enumerable: false, configurable: true });
  return make;
};
host.need = (n, args, what) => { if (args < n) throw new TypeError(`Failed to execute '${what}': ${n} argument${n > 1 ? "s" : ""} required, but only ${args} present.`); };
const build = () => {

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
    else if (name === "perspective") { const s = identity(); if (v[0] > 0) s[11] = -1 / Math.max(v[0], 1); m = times(m, s); flat = false; }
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

// Values that `structuredClone` copies although their parts are not own properties.
host.cloneKnown = (v) => MATRIX.has(v) ? made(Object.getPrototypeOf(v) === DOMMatrix.prototype ? DOMMatrix : DOMMatrixReadOnly, ...partsOf(v)) : POINT.has(v) ? new (Object.getPrototypeOf(v) === DOMPoint.prototype ? DOMPoint : DOMPointReadOnly)(v.x, v.y, v.z, v.w) : undefined;
/** The class and what its constructor takes, for `freeze`. */
host.knownParts = (v) => { const copy = host.cloneKnown(v); if (copy === undefined) return undefined; if (POINT.has(copy)) return [copy.constructor.name, [copy.x, copy.y, copy.z, copy.w]]; const [m, isFlat] = partsOf(copy); return [copy.constructor.name, [isFlat ? [m[0], m[1], m[4], m[5], m[12], m[13]] : [...m]]]; };
/** Six numbers of anything that says what a matrix is. */
return { flatOf: (o) => { const [m] = partsOf(o); return [m[0], m[1], m[4], m[5], m[12], m[13]]; }, matrixOf: (six) => new DOMMatrix(six) };
};
host.geometry = host.lazy("DOMPointReadOnly DOMPoint DOMMatrixReadOnly DOMMatrix WebKitCSSMatrix SVGMatrix SVGPoint".split(" "), build);
})
