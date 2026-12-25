// One place that reads a property of objects of forty shapes, `for...in` over all kinds of things
// that change on the way, `prototype` of functions of the machine, and regular expressions.
const out = [];
const make = (i) => { const o = {}; for (let k = 0; k < i % 40; k++) o["p" + k] = k; if (i % 7 !== 3) o.flags = i; if (i % 40 === 11) Object.defineProperty(o, "flags", { get() { return this.p1 + 5; }, configurable: true }); return i % 40 === 17 ? new Proxy(o, {}) : i % 40 === 19 ? Object.assign([1, 2], { flags: 7 }) : i % 40 === 23 ? Object.create({ flags: i }) : i % 40 === 29 ? "text" : i % 40 === 31 ? Object.assign(function () {}, { flags: 9 }) : o; };
const things = Array.from({ length: 200 }, (_, i) => make(i)); let a = 0, u = 0;
const read = (x) => x.flags, both = (x) => x.flags === undefined ? 0 : x.flags + (x.flags | 1), at = (x) => x.toString === undefined ? 1 : x.hasOwnProperty("flags") ? 2 : 3;
for (let r = 0; r < 30; r++) for (const x of things) { const f = read(x); if (f === undefined) u++; else a += f; a += both(x) + at(x) + (x.length ?? 0); } out.push(a, u);
const count = (o) => { let s = ""; for (const k in o) { if (Object.prototype.hasOwnProperty.call(o, k)) s += k; else s += "-" + k; } return s.length; };
let c = 0; for (let i = 0; i < 3000; i++) { const o = i % 9 === 0 ? null : i % 9 === 1 ? undefined : i % 9 === 2 ? "abc" : i % 9 === 3 ? [1, , 3] : i % 9 === 4 ? Object.create({ up: 1 }, { own: { value: 1, enumerable: true }, hidden: { value: 2 } }) : i % 9 === 5 ? {} : i % 9 === 6 ? new Uint8Array(i % 4) : i % 9 === 7 ? new Proxy({ x: 1, y: 2 }, {}) : { a: 1, b: 2, 7: 3 }; c = (c * 3 + count(o)) % 1000003; } out.push(c);
let d = 0; for (let i = 0; i < 3000; i++) { const o = { a: 1, b: 2, c: 3 }; for (const k in o) { d += k.length; if (k === "a") { delete o.b; o.z = 1; } if (i % 5 === 4 && k === "c") break; } d += Object.keys(o).length; } out.push(d);
const F = [Array, Object, Map, Function, String, class {}, function () {}, () => 1, Math.max]; let p = 0; for (let i = 0; i < 6000; i++) { const f = F[i % 9]; p += (typeof f.prototype === "object" ? 1 : 0) + (typeof f.prototype === "function" ? 10 : 0) + f.name.length + f.length; } out.push(p);
let q = 0; for (let i = 0; i < 3000; i++) { const r = /a(b+)c/gi; r.n = i; if (r.test("xxabbbc" + i)) q += r.lastIndex + r.n; q += /\d+/.exec("n" + i)[0].length; } out.push(q);
const list = []; for (let i = 0; i < 40; i++) list.push(Array.from({ length: i % 6 }, (_, k) => k)); let w = 0; for (let r = 0; r < 100; r++) for (const l of list) { for (const x of l) w += x + 1; const [x, y, ...z] = l; w += (x ?? 5) + (y ?? 7) + z.length; } out.push(w);
console.log(JSON.stringify(out));
