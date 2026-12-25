// What machine code asks the engine to do for it, with things now and then that need a script.
const out = [], text = Object.prototype.toString, tagged = { [Symbol.toStringTag]: "Mine" }, asked = { get [Symbol.toStringTag]() { calls++; return "Asked"; } }; let calls = 0;
const kinds = [{}, [], "s", 1, null, undefined, true, () => 1, new Map(), /x/, new Date(0), tagged, asked, new Uint8Array(1), new Error("e"), Symbol("q"), 5n, new Proxy([], {})];
let s = ""; for (let i = 0; i < 1800; i++) { s += text.call(kinds[i % 18]).slice(8, -1); if (s.length > 3000) s = s.slice(-300); } out.push(s, calls);
let n = 0; for (let i = 0; i < 2000; i++) { const w = ["", "a", "abc", "$x"][i % 4]; n = (n * 3 + (w[0] === "$" ? 1 : w[0] === undefined ? 2 : 3) + (w[2] ? 5 : 0) + (w[i % 5] === undefined ? 7 : 0)) % 1000003; } out.push(n);
const list = []; for (let i = 0; i < 3000; i++) { list.push(i, i); if (i % 7 === 6) { n += list.length; list.length = i % 2 ? 0 : 3; } if (i % 500 === 499) { list.length = 40; n += list.length + (39 in list ? 1 : 0); try { list.length = -1; } catch (e) { n += e.name.length; } } } out.push(n, list.length);
const still = Object.freeze([1, 2]); for (let i = 0; i < 300; i++) { const l = i % 50 === 9 ? still : [1, 2, 3]; l.length = 0; n += l.length; } out.push(n);
for (let i = 0; i < 2000; i++) { const o = [{ a: 1 }, { b: 1 }, [1], new Proxy({ a: 1 }, {}), function a() {}, Object.create({ a: 2 })][i % 6]; n = (n * 5 + ("a" in o ? 1 : 0) + (0 in o ? 2 : 0) + ("name" in o ? 4 : 0) + (Symbol.iterator in o ? 8 : 0)) % 1000003; } out.push(n);
for (let i = 0; i < 300; i++) { try { n += "a" in (i % 30 === 29 ? "text" : { a: 1 }) ? 1 : 0; } catch (e) { n += e.name.length; } } out.push(n);
const r = /(\d)(x)?/g, once = /b+/; let t = ""; for (let i = 0; i < 1500; i++) { t = ("a1x2b" + i).replace(r, "<$1$2$$>").replace(once, "[$&]"); let m; r.lastIndex = i % 3; while ((m = r.exec("0x1x" + i))) { n += m.index + m[1].length + r.lastIndex; } n += once.test(t) ? 1 : 0; n += /^a/i.exec("Abc") ? 1 : 0; } out.push(t, n);
const odd = /z/g; Object.defineProperty(odd, "lastIndex", { writable: false, value: 0 }); let e = 0; for (let i = 0; i < 200; i++) { try { odd.exec("y"); } catch (x) { e++; } } out.push(e);
const wide = (o, v) => { o.late = v; return o.late; }; for (let i = 0; i < 4000; i++) { const o = {}; for (let k = 0; k < i % 35; k++) o["q" + k] = k; if (i % 35 === 33) Object.defineProperty(o, "late", { set(x) { n += x; }, get() { return 3; }, configurable: true }); if (i % 35 === 34) Object.freeze(o); n = (n + (wide(i % 35 === 32 ? new Proxy(o, {}) : o, i) ?? 0)) % 1000003; } out.push(n);
String.prototype[4] = "four"; for (let i = 0; i < 300; i++) n += ("ab"[4] ?? "").length + ("ab"[3] === undefined ? 1 : 0); delete String.prototype[4]; out.push(n);
for (let i = 0; i < 600; i++) { const l = Array.from({ length: i % 6 }, (_, k) => k); for (const k in l) { n += +k; if (i % 4 === 1) l.length = 2; } } out.push(n);
console.log(JSON.stringify(out));
