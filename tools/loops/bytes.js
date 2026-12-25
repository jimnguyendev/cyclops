// Searching and reading bytes, `String(x)`, and `for...in` after something was deleted elsewhere.
const out = [], kinds = [Uint8Array, Int8Array, Uint8ClampedArray, Int16Array, Uint32Array, Float32Array, Float64Array, BigInt64Array]; let n = 0;
for (let i = 0; i < 1600; i++) {
  const K = kinds[i % 8], big = i % 8 === 7, v = (x) => big ? BigInt(Math.trunc(x)) : x, l = new K(12); for (let k = 0; k < 12; k++) l[k] = v(k * 11 - (i % 3) * 7);
  const base = l.subarray(i % 4); for (const x of [0, 11, -7, 255, 0.5, -0, NaN, 1e10, "11", undefined, null]) { const w = big && typeof x === "number" && x % 1 === 0 && i % 5 ? BigInt(x) : x; n = (n * 3 + base.indexOf(w) + 2 * base.includes(w) + base.indexOf(w, -4) + base.indexOf(w, 3) + (base.includes(w, 99) ? 1 : 0)) % 1000003; }
  if (K === Float64Array) { l[5] = NaN; n += l.includes(NaN) + l.indexOf(NaN); }
}
out.push(n, Uint8Array.prototype.indexOf.length, Uint8Array.prototype.fill.length, DataView.prototype.getInt16.length, DataView.prototype.setInt16.length, Uint8Array.prototype.set.length);
const d = new DataView(new ArrayBuffer(16), 2, 12); for (let i = 0; i < 1500; i++) { d.setInt16(i % 10, i * 7, i % 2 === 0); d.setFloat32(4, i / 3); n = (n + d.getInt16(i % 10) + d.getInt16(i % 10, true) + d.getUint8(i % 12) + Math.round(d.getFloat32(4))) % 1000003; try { d.getInt32(i % 13); } catch (e) { n += e.name.length; } } out.push(n);
let t = ""; const things = [1, "a", null, undefined, true, 1.5, -0, { toString() { return "own"; } }, [1, 2], Symbol("s"), 12n]; for (let i = 0; i < 1100; i++) { t += String(things[i % 11]) + String(); if (t.length > 400) t = t.slice(200); } out.push(t);
try { `${Symbol("x")}`; } catch (e) { out.push(e.name); }
const wide = {}; for (let i = 0; i < 200; i++) wide["k" + i] = i; let m = 0; const drop = (i) => { const o = { x: 1, y: 2 }; if (i % 3 === 0) delete o.x; return o.y; };
for (let r = 0; r < 60; r++) { for (const k in wide) { m += drop(wide[k]) + k.length; if (wide[k] === r) delete wide["k" + (150 + r % 40)]; } } out.push(m, Object.keys(wide).length);
console.log(JSON.stringify(out));
