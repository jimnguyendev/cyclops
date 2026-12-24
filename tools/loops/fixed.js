// Variables of outer functions that keep their value for a long time, become part of the code, and then change.
const out = [];
let step = 1, scale = null, table = [1, 2, 3], work = (x) => x + step, on = true, name = "a"; var late; const K = { k: 5 }, LIMIT = 1000;
function turn(i) { let s = on ? work(i) : -1; s += table[i % 3] + K.k + (late === undefined ? 0 : late) + (scale === null ? 0 : scale) + name.length; return s > LIMIT ? s - LIMIT : s; }
let a = 0; for (let i = 0; i < 9000; i++) { if (i === 1000) step = 2; if (i === 2000) table = [5, 6, 7]; if (i === 3000) work = (x) => x * step; if (i === 4000) on = false; if (i === 4500) on = true; if (i === 5000) late = 3; if (i === 6000) scale = 0.5; if (i === 7000) name = "abc"; if (i === 8000) late = 4; a = (a * 3 + turn(i)) % 1000003; } out.push(a);
// Changed from inside the loop that uses it, by a function, by many functions with the same code, by a getter.
const module = (() => { let count = 0, last = null, mode = 0; const read = () => count * 10 + mode; return { read, add: () => { count++; }, set mode(m) { mode = m; }, keep: (x) => { const before = last; last = x; return before; }, get all() { return count + mode; } }; })();
let b = 0; for (let i = 0; i < 6000; i++) { b += module.read(); if (i > 2000) module.add(); if (i % 1500 === 1499) module.mode = i; b += module.keep(i) ?? 7; b += module.all; b %= 1e9; } out.push(b);
const make = (start) => { let n = start; return { get: () => n, set: (v) => { n = v; } }; }; const one = make(5); let c = 0; const read = () => one.get() + 1; for (let i = 0; i < 6000; i++) { if (i === 3000) one.set(50); if (i > 4000) make(i).set(3); c += read(); } out.push(c);
const others = [make(1), make(2), make(3)], from = others[1].get; let d = 0; for (let i = 0; i < 6000; i++) { d += from(); if (i > 2000) others[i % 3].set(i); } out.push(d);
// Used before it has a value, in a loop that waits for it.
let e = 0; { const peek = () => { try { return soon; } catch (x) { return x instanceof ReferenceError ? 100 : 0; } }; for (let i = 0; i < 2000; i++) e += peek(); let soon = 1; for (let i = 0; i < 2000; i++) { e += peek(); if (i === 1000) soon = 2; } } out.push(e);
{ let f = 0; const fs = []; for (let i = 0; i < 50; i++) fs.push(() => i++); for (let k = 0; k < 4000; k++) f += fs[k % 50](); out.push(f); }
{ let phase = 0, g = 0; const go = (i) => { if (i % 1000 === 999) { phase = i; } return phase + 1; }; for (let i = 0; i < 6000; i++) { const x = phase; g += go(i) + phase - x; } out.push(g); }
function rec(n) { return n < 2 ? n : rec(n - 1) + rec(n - 2); } out.push(rec(18)); { const old = rec; rec = (n) => old(n) + 1; } out.push(rec(12));
let h = 0, big = 1; const wide = (x) => (x | 0) + 2147483647; for (let i = 0; i < 5000; i++) { h = wide(i) + wide(-i) + ((i * 7919) | 0) + (h & 0xffff) | 0; big = big + wide(i) + i % 7; } out.push(h, big);
console.log(JSON.stringify(out));
