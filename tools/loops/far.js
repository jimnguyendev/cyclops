// Functions that call each other so often and so deep that machine code has to make real calls.
const out = [];
function fib(n) { return n < 2 ? n : fib(n - 1) + fib(n - 2); }
out.push(fib(22));
function even(n) { return n === 0 ? true : odd(n - 1); }
function odd(n) { return n === 0 ? false : even(n - 1); }
for (let i = 0; i < 30; i++) out.push(even(i * 11));
// Values of the caller of all kinds are still there afterwards.
function mix(n, a, b, c) {
  const d = a * 1.5, o = { n, a }, s = "s" + n;
  if (n > 0) c = mix(n - 1, d % 7, !b, c + 1);
  return o.n === n && o.a === a && s === "s" + n ? c + d % 2 : NaN;
}
for (let i = 0; i < 40; i++) out.push(mix(i % 23, i, true, 0));
// Made by functions that call themselves.
function Tree(depth) { this.depth = depth; if (depth > 0) { this.left = new Tree(depth - 1); this.right = new Tree(depth - 1); } }
Tree.prototype.count = function () { return this.depth === 0 ? 1 : this.left.count() + this.right.count() + 1; };
for (let i = 0; i < 9; i++) out.push(new Tree(i).count());
// An object that changes while its caller waits, so nothing known about it may stay.
function change(o, n) { if (n === 0) { o.x = "text"; o["y" + o.i] = 1; return 1; } return change(o, n - 1) + 1; }
let sum = 0;
for (let i = 0; i < 300; i++) { const o = { i, x: 1 }; const was = o.x; sum += change(o, i % 9) + was; out.push(o.x + Object.keys(o).length); }
out.push(sum);
// Errors go through functions that only machine code knows of.
function fall(n) { if (n === 0) throw new Error("ground"); return fall(n - 1) + 1; }
function held(n) { try { return fall(n); } catch (e) { return e.message + n; } finally { sum++; } }
for (let i = 0; i < 60; i++) out.push(held(i % 13));
let deepest = 0;
function endless(n) { deepest = n; return endless(n + 1) + 1; }
for (let i = 0; i < 3; i++) { try { endless(0); } catch (e) { out.push(e instanceof RangeError, deepest > 1000); } }
// Closures and what they share.
function counter() { let n = 0; const up = (k) => (k === 0 ? n : (n++, up(k - 1))); return up; }
const up = counter();
for (let i = 0; i < 50; i++) out.push(up(i % 17));
function names() { return new Error("x").stack.split("\n").length > 2; }
function wrap(n) { return n === 0 ? names() : wrap(n - 1); }
for (let i = 0; i < 40; i++) out.push(wrap(i % 6));
console.log(JSON.stringify(out), sum);
