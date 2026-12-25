// Errors, `finally` and what leaves a block early, in loops that are machine code, and private names.
const out = []; let n = 0, log = "";
const risky = (i) => { if (i % 11 === 5) throw new Error("e" + i); if (i % 13 === 7) null.x; return i; };
for (let i = 0; i < 3000; i++) { try { n += risky(i); } catch (e) { n += e.message.length; } finally { n++; } } out.push(n);
const nested = (i) => { let s = 0; try { s += 1; try { s += risky(i); if (i % 7 === 3) return s; } catch (e) { s += 100; if (i % 2) throw e; } finally { s += 1000; if (i % 17 === 4) return -s; } s += 5; } catch { s += 10000; } finally { n += s; } return s; };
for (let i = 0; i < 2500; i++) n = (n + nested(i)) % 1000003; out.push(n);
const leave = (list) => { let s = 0; outer: for (const x of list) { for (const y of [1, 2, 3]) { try { if (x === y) continue outer; if (x + y === 9) break outer; s += x * y; } finally { s++; } } } return s; };
for (let i = 0; i < 1200; i++) n = (n + leave([i % 5, 2, i % 9, 4])) % 1000003; out.push(n);
class Closer { constructor(k) { this.k = k; } [Symbol.iterator]() { return this; } next() { return { done: this.k-- <= 0, value: this.k }; } return() { log += "c"; return {}; } }
for (let i = 0; i < 600; i++) { try { for (const v of new Closer(i % 5)) { n += v; if (v === 2) break; if (v === 1 && i % 3) throw i; } } catch (e) { n += e; } } out.push(n, log.length);
const depth = (k) => { try { return k === 0 ? risky(5) : depth(k - 1) + 1; } finally { n++; } };
for (let i = 0; i < 300; i++) { try { n += depth(i % 20); } catch (e) { n += e.message.length + 1; } } out.push(n);
const deep = (k) => { try { return k === 0 ? risky(5) : deep(k - 1); } catch (e) { if (k % 3) throw e; return k; } };
for (let i = 0; i < 400; i++) { try { n += deep(i % 20); } catch (e) { n += 7; } } out.push(n);
let over = 0; const endless = (k) => { try { return endless(k + 1); } catch (e) { over = Math.max(over, k); throw e; } }; try { endless(0); } catch (e) { out.push(e instanceof RangeError, over > 500); }
const rethrow = []; for (let i = 0; i < 200; i++) { try { try { risky(i); } finally { if (i % 11 === 5) rethrow.push(i); } } catch (e) { rethrow.push(e.message); } } out.push(rethrow.join());
class P { #a = 1; #list = []; static #made = 0; static get made() { return P.#made; } constructor(i) { this.#a = i; P.#made++; } #twice() { return this.#a * 2; } get #half() { return this.#a / 2; } set #half(v) { this.#a = v * 2; } add(x) { this.#a += x; this.#a++; this.#list.push(x); this.#half = this.#half + 1; return this.#twice() + this.#list.length; } static is(o) { return #a in o; } static steal(o) { return o.#a; } }
const ps = [new P(1), new P(2)]; for (let i = 0; i < 2000; i++) { const p = i % 50 === 0 ? new P(i) : ps[i % 2]; n = (n + p.add(i % 5) + (P.is(p) ? 1 : 0) + (P.is(out) ? 1000 : 0)) % 1000003; if (i % 100 === 99) try { P.steal({}); } catch (e) { n += e.name.length; } } out.push(n, P.made);
const make = () => class { #v = 3; get(o) { return o.#v; } bump() { return ++this.#v; } }; const classes = [make(), make(), make()], ones = classes.map((C) => new C());
for (let i = 0; i < 1500; i++) { const c = ones[i % 3]; n = (n + c.bump() + c.get(c)) % 1000003; if (i % 10 === 0) try { n += c.get(ones[(i + 1) % 3]); } catch (e) { n += 3; } } out.push(n);
const keys = [], weak = new WeakMap(), held = new WeakSet(); for (let i = 0; i < 1500; i++) { const k = i % 2 ? { i } : function () {}; keys.push(k); weak.set(k, i); if (i % 3) held.add(k); k.after = i; const o = keys[(i * 7) % keys.length]; n = (n + weak.get(o) + (held.has(o) ? 1 : 0) + o.after + (weak.has(out) ? 1 : 0)) % 1000003; } out.push(n);
for (let i = 0; i < 500; i++) { const b = new ArrayBuffer(16), v = new Uint8Array(b, i % 8, 4); v[1] = i; try { n += new Uint16Array(b, i % 3, 2)[0]; } catch (e) { n++; } n += v[1] + v.byteOffset; } out.push(n);
console.log(JSON.stringify(out));
