// Arrays that are walked through and taken apart, while they change, have holes, or are walked in another way.
const out = [];
const sum = (list) => { let s = 0; for (const x of list) s += typeof x === "number" ? x : x === undefined ? 100 : 7; return s; };
let a = 0; for (let i = 0; i < 4000; i++) { const list = i % 7 === 6 ? [1, , 3] : i % 11 === 10 ? new Set([i, 2]) : i % 13 === 12 ? "ab" : i % 17 === 16 ? [] : [i, 2.5, "x"]; a += sum(list); } out.push(a);
const swap = (p) => { let [x, y = 9, , z] = p; [x, y] = [y, x]; return x * 100 + y * 10 + (z === undefined ? 1 : z); };
let b = 0; for (let i = 0; i < 4000; i++) b += swap(i % 5 === 4 ? [1] : i % 9 === 8 ? [1, 2, 3, 4, 5] : i % 14 === 13 ? [3, undefined, 0, 0] : [i, 2, 3]); out.push(b);
let c = 0; for (let i = 0; i < 1000; i++) { const list = [1, 2, 3]; for (const x of list) { c += x; if (list.length < 9 && i % 3 === 0) list.push(x); if (i % 5 === 0 && x === 2) list.length = 2; } } out.push(c);
const find = (list, v) => { for (const x of list) { if (x === v) return x; if (x === null) continue; if (x === "stop") break; } return -1; }; let d = 0; for (let i = 0; i < 4000; i++) d += find([1, null, 2, i % 3 ? "stop" : 5, 6], i % 7); out.push(d);
let e = 0; const pairs = new Map([[1, 2], [3, 4]]); for (let i = 0; i < 2000; i++) { for (const [k, v] of pairs) e += k * v; for (const [k, [v]] of [[1, [2]], [i, [3]]]) e += k * v; } out.push(e);
const count = function () { let s = 0; for (const x of arguments) s += x; const [p, q] = arguments; return s + p * q; }; let f = 0; for (let i = 0; i < 2000; i++) f += count(i, 2, 3); out.push(f);
function* steps(n) { for (let i = 0; i < n; i++) { const [x, y] = [i, i * 2]; yield x + y; } } let g = 0; for (let i = 0; i < 300; i++) { for (const x of steps(i % 6)) g += x; const [p, q = 5] = steps(i % 3); g += (p ?? 1) + q; } out.push(g);
const inner = (m) => { let s = 0; for (const row of m) for (const x of row) s = (s * 3 + x) | 0; return s; }; let h = 0; for (let i = 0; i < 1500; i++) h = (h + inner([[1, 2, i], [], [3], [i, i]])) | 0; out.push(h);
let t = 0; for (let i = 0; i < 2000; i++) { try { for (const x of i % 50 === 49 ? null : [1, 2]) { t += x; if (i % 40 === 39) throw new Error("x"); } const [q] = i % 60 === 59 ? {} : [4]; t += q; } catch (x) { t += x instanceof TypeError ? 1000 : 10; } } out.push(t);
const [first, ...rest] = [1, 2, 3]; let r = 0; for (let i = 0; i < 2000; i++) { const [x, ...more] = [i, 2, 3, i]; r += more.length + more[2] + x; } out.push(first, rest.length, r);
class Twice extends Array { *[Symbol.iterator]() { for (let i = 0; i < this.length; i++) { yield this[i]; yield this[i]; } } } const twice = Twice.from([1, 2, 3]); let w = 0; for (let i = 0; i < 2000; i++) { w += sum(i % 4 === 3 ? twice : [1]); const [p, q] = i % 4 === 2 ? twice : [5, 6]; w += p * 10 + q; } out.push(w);
const own = [1, 2]; own[Symbol.iterator] = function* () { yield 40; }; let o = 0; for (let i = 0; i < 2000; i++) o += sum(i % 3 ? own : [2]); out.push(o);
const usual = Array.prototype[Symbol.iterator]; let z = 0; for (let i = 0; i < 3000; i++) { if (i === 1500) Array.prototype[Symbol.iterator] = function* () { yield 11; }; if (i === 2500) Array.prototype[Symbol.iterator] = usual; z += sum([1, 2]); const [p] = [3]; z += p; } out.push(z);
Array.prototype[1] = 77; let y = 0; for (let i = 0; i < 1000; i++) y += sum([1, , 2]); delete Array.prototype[1]; out.push(y);
console.log(JSON.stringify(out));
