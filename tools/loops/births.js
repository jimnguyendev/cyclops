// Objects that machine code makes and fills: properties by the names that arrays and functions keep for
// themselves, holes, objects that nothing may be added to, and `instanceof` while prototypes change.
const out = [];
function Big(n) { this.sign = n < 0; this.words = null; this.length = 0; if (n !== null) { this.words = new Array(3); for (let i = 0; i < 3; i++) this.words[i] = n + i; this.length = 3; } }
Big.prototype.trim = function () { while (this.length > 1 && this.words[this.length - 1] % 4 === 0) this.length--; return this; };
let a = 0; for (let i = 0; i < 6000; i++) { const b = new Big(i % 9 === 8 ? null : i); if (b.words) b.trim(); a = (a * 7 + b.length + (b.words ? b.words[1] : 5)) % 1000003; } out.push(a);
// Arrays, functions and plain objects can all have a shape without names.
const setLength = (o, n) => { o.length = n; return o.length; }; let l = 0; const f = function (x, y) {};
for (let i = 0; i < 6000; i++) { const o = i % 5 === 3 ? [1, 2, 3, 4] : i % 11 === 10 ? f : {}; l += setLength(o, i % 3) + Object.keys(o).length * 10 + (Array.isArray(o) ? o.join("").length : 0); } out.push(l);
const addName = (o, v) => { o.name = v; o.prototype = v; return o; }; let k = 0; for (let i = 0; i < 4000; i++) { const o = addName(i % 6 === 5 ? function g() {} : i % 7 === 6 ? [] : {}, i); k += String(o.name).length + (typeof o.prototype === "number" ? 1 : 0) + Object.keys(o).length; } out.push(k);
// Nothing goes into these, or a setter wants to know.
const add = (o, v) => { "use strict"; o.extra = v; return o.extra; }; let z = 0; const P = {};
for (let i = 0; i < 6000; i++) { if (i === 4000) Object.defineProperty(P, "extra", { set(v) { z += v % 5; }, get() { return 3; }, configurable: true }); if (i === 5000) delete P.extra; if (i === 5500) Object.defineProperty(P, "extra", { value: 2, writable: false }); const o = Object.create(P); o.a = 1; if (i % 13 === 12) Object.preventExtensions(o); try { z += add(o, i); } catch (e) { z += e instanceof TypeError ? 10000 : 0; } } out.push(z);
const many = (n) => { const o = {}; o.a = n; o.b = n + 1; o.c = "x" + n; o.d = null; o.e = [n]; o.f = { n }; o.g = n * 0.5; o.h = undefined; o.i = true; return o; }; let m = 0; for (let i = 0; i < 4000; i++) { const o = many(i); o.b++; m += o.a + o.b + o.c.length + o.e[0] + o.f.n + o.g + (o.i ? 1 : 0) + Object.keys(o).length; } out.push(m);
// A prototype that gets properties while others look through it.
let p = 0; for (let i = 0; i < 3000; i++) { const base = {}, o = Object.create(base); base.x = i; const before = o.x; base.y = 2; o.x = 5; p += before + o.x + o.y + (o.w === undefined ? 1 : 0); if (i % 100 === 99) base.w = 1; p += o.w ?? 0; } out.push(p);
const fill = (list, v) => { for (let i = 0; i < list.length; i++) list[i] = v + i; return list; }; let h = 0;
for (let i = 0; i < 3000; i++) { const x = new Array(i % 17); if (i % 19 === 18) Object.freeze(x); if (i % 23 === 22) Object.preventExtensions(x); if (i % 29 === 28) x.own = 1; fill(x, i); h += x.reduce((s, y) => s + y, 0) + Object.keys(x).length; } out.push(h);
let e = 0; for (let i = 0; i < 2000; i++) { try { e += new Array(i % 50 === 49 ? -1 : i % 7).length + new Array().length + new Array(1.0 * (i % 3)).length; } catch (x) { e += x instanceof RangeError ? 100 : 0; } } out.push(e);
function A() {} function B() {} B.prototype = Object.create(A.prototype); const bound = A.bind(null), odd = { [Symbol.hasInstance]: (v) => v === 3 }; let t = 0;
for (let i = 0; i < 6000; i++) { if (i === 3000) A.prototype = { late: true }; if (i === 4500) Object.defineProperty(B, Symbol.hasInstance, { value: () => i % 2 === 0 }); const v = i % 6 === 0 ? new A() : i % 6 === 1 ? new B() : i % 6 === 2 ? i : i % 6 === 3 ? null : i % 6 === 4 ? "text" : []; t += (v instanceof A ? 1 : 0) + (v instanceof B ? 10 : 0) + (v instanceof Object ? 100 : 0) + (v instanceof bound ? 1000 : 0) + (v instanceof Array ? 10000 : 0) + (i % 6 === 2 && 3 instanceof odd ? 1 : 0); } out.push(t);
let w = 0; for (let i = 0; i < 4000; i++) { try { w += ({}) instanceof (i % 100 === 99 ? {} : i % 100 === 98 ? () => 1 : A) ? 1 : 0; } catch (x) { w += 7; } } out.push(w);
Number.prototype.twice = function () { return this * 2; }; let n = ""; for (let i = 0; i < 4000; i++) { const x = i % 2 ? i : i / 8; n = (x.toString(16) + x.twice() + (x.nothing === undefined) + (255 - i % 9).toString(2)).slice(-40) + n.slice(0, 20); } out.push(n);
console.log(JSON.stringify(out));
