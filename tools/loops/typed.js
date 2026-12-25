// Bytes and numbers from one kind of typed array into another, which has short ways and long ones.
const kinds = [Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array];
const numbers = [0, 1, -1, 127, 128, 200, 255, 256, 300, -129, 65535, 65536, 2147483648, -2147483649, 1.5, 2.5, -0.5, NaN, Infinity, -Infinity];
for (const From of kinds) for (const To of kinds) {
  const from = new From(numbers), to = new To(from.length + 3), out = [];
  to.set(from, 2); out.push(to.join()); out.push(new To(from).join()); out.push(new To(from.subarray(3, 9)).join());
  to.set(from.subarray(4, 7), 1); out.push(to.join());
  // Two views of one buffer, which overlap.
  const both = new ArrayBuffer(64), a = new From(both, 0, 6), b = new To(both, 8, 6); a.set([1, 2, 3, 4, 5, 6]); b.set(a); out.push(b.join());
  console.log(From.name, To.name, out.join(" | "));
}
const bigs = [0n, 1n, -1n, 2n ** 63n, 2n ** 64n - 1n];
for (const From of [BigInt64Array, BigUint64Array]) for (const To of [BigInt64Array, BigUint64Array]) { const t = new To(6); t.set(new From(bigs), 1); console.log(t.join(), new To(new From(bigs)).join()); }
for (const f of [() => new Uint8Array(new BigInt64Array(1)), () => new BigInt64Array(1).set(new Uint8Array(1)), () => new Uint8Array(2).set(new Int8Array(3))]) try { f(); console.log("no error"); } catch (e) { console.log(e.name); }
