// Objects that machine code makes by itself, out of dead ones: nothing of the dead may show.
class Point { constructor(x, y) { this.x = x; this.y = y; } add(o) { return new Point(this.x + o.x, this.y + o.y); } }
class Wide { constructor(i) { this.a = i; this.b = i + 1; this.c = "s" + i; this.d = null; this.e = undefined; this.f = i / 2; this.g = this; this.h = i; this.i = i; this.j = i; } }
class Empty {}
const kept = [], sum = { points: 0, wide: 0, odd: 0 };
function work(n) {
  let p = new Point(0, 0); const one = new Point(1, 2);
  for (let i = 0; i < n; i++) {
    p = p.add(one);
    const w = new Wide(i), e = new Empty(), plain = { i, w }, none = {};
    if (Object.keys(e).length || Object.keys(none).length || "x" in e || none.x !== undefined || e.i !== undefined) sum.odd++;
    if (Object.getPrototypeOf(none) !== Object.prototype || !(w instanceof Wide) || w instanceof Point) sum.odd++;
    if (i % 7 === 0) { Object.freeze(e); e.x = 1; if (e.x !== undefined) sum.odd++; } else { e.x = i; if (e.x !== i) sum.odd++; }
    if (i % 11 === 0) { const child = Object.create(plain); if (child.i !== i || Object.keys(child).length) sum.odd++; plain.late = i; if (child.late !== i) sum.odd++; }
    if (i % 5 === 0) { const f = function () { return i; }; f.prototype.z = i; if (new f().z !== i) sum.odd++; }
    if (i % 1000 === 0) kept.push(plain, w, p, e);
    sum.wide += w.a + w.b + w.j;
  }
  return p.x + p.y;
}
for (let k = 0; k < 4; k++) sum.points += work(60000);
let good = 0;
for (let i = 0; i < kept.length; i += 4) { const [plain, w, p, e] = kept.slice(i, i + 4); if (plain.w === w && w.g === w && w.c === "s" + plain.i && p.y === 2 * p.x && Object.keys(w).join("") === "abcdefghij" && (Object.isFrozen(e) ? e.x === undefined : e.x === plain.i)) good++; }
console.log(JSON.stringify(sum), kept.length, good);
// Text and numbers put together.
let text = 0; const names = new Set();
for (let i = 0; i < 30000; i++) { const s = "n" + i + (i & 1 ? "ă" : "x") + -i + (i / 8) + (i * 1e6); text = (text * 31 + s.length + s.charCodeAt(s.length - 1)) | 0; names.add("k" + (i % 977)); }
console.log(text, names.size, "a" + 0 + 10 + 4294967295 + 4294967296 + -0 + 1e21, 5 + "" + 12 + "é" + "€" + 7);
