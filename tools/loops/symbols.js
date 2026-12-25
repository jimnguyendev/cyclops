// Symbols as marks, keys and values, names that are deleted during `for...in`, and functions of the
// machine that are called by way of `call`.
const out = [], A = Symbol.for("a"), B = Symbol("b"), C = Symbol.for("c"), has = Object.prototype.hasOwnProperty;
const things = Array.from({ length: 60 }, (_, i) => ({ mark: [A, B, C, "a", null, undefined, 1, {}, true, 5n][i % 10], [A]: i, [i % 2 ? "x" : B]: i }));
let n = 0, t = "", k = 0;
for (let r = 0; r < 60; r++) for (const x of things) {
  const m = x.mark;
  if (m === A) n += 1; else if (m !== B && m != C) n += 3; else n += m ? 7 : 11;
  if (m == A || A == m) n += 13;
  if (typeof m === "symbol") n += 17;
  k += x[A] + (x[B] ?? 1) + (has.call(x, A) ? 1 : 0) + (has.call(x, B) ? 2 : 0) + (has.call(x, "x") ? 4 : 0) + (x.hasOwnProperty(C) ? 8 : 0);
  x[C] = r; k += x[C]; if (r % 9 === 0) delete x[C];
}
out.push(n, k);
let c = 0; const kinds = [things[0], [1, 2], "text", Object, 5, new Map(), new Proxy({ x: 1 }, {})];
for (let r = 0; r < 3000; r++) { const x = kinds[r % 7]; c = (c * 3 + (has.call(x, "x") ? 1 : 0) + (has.call(x, "length") ? 2 : 0) + (has.call(x, 1) ? 4 : 0) + (Object.is(x, x) ? 8 : 0) + (Object.is(r % 2 ? -0 : 0, 0) ? 16 : 0)) % 1000003; }
out.push(c);
for (let r = 0; r < 1200; r++) { let s = 0; for (const v of [Math.max.call(null, r, 5), "abc".charCodeAt.call("xyz", r % 3), Object.keys.call(null, { a: 1, b: 2 }).length]) s += v; c = (c + s) % 1000003; }
out.push(c);
for (let r = 0; r < 400; r++) {
  const o = { a: 1, b: 2, c: 3, d: 4, e: 5 }, p = Object.create(o, { own: { value: 1, enumerable: true, configurable: true } });
  for (const x in p) { t += x; if (x === "a") { delete o.c; o.late = 1; } if (x === "b" && r % 3) { delete o.e; p.e = 9; } if (x === "own") delete o.b; }
  const l = [1, 2, 3, 4, 5]; for (const i in l) { t += i; if (r % 2) l.pop(); else delete l[3]; }
  for (const x in o) { for (const y in o) { if (x === y) delete o[y]; else t += y; } }
  if (t.length > 500) { out.push(t); t = ""; }
}
for (let r = 0; r < 300; r++) { const o = {}; for (let i = 0; i < 90; i++) o["k" + i] = i; let s = 0; for (const x in o) { s += o[x]; delete o["k" + (o[x] + 1 + r % 5)]; } out.push(s); }
let e = 0; for (let r = 0; r < 200; r++) { try { has.call(null, "x"); } catch (x) { e += x instanceof TypeError ? 1 : 0; } try { Math.max.call(null, A); } catch (x) { e += x instanceof TypeError ? 2 : 0; } } out.push(e, typeof Function.prototype, Function.prototype(), Function.prototype.name, Function.prototype.length);
console.log(JSON.stringify(out));
