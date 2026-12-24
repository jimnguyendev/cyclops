// An object in the making, while what goes into it needs all the registers there are. Then its
// number is only on the stack, and has to come back before the next property.
const wide = (a, b, c, d, e, f, g, h) => {
  return {
    first: [a + 1, b + 2, c + 3, d + 4, e + 5, f + 6, g + 7, h + 8],
    sum: (a + 1) * ((b + 2) * ((c + 3) * ((d + 4) - ((e + 5) * ((f + 6) - ((g + 7) * (h + 8))))))),
    second: { x: a ^ b, y: { z: c ^ d, w: { v: e ^ f, u: (g ^ h) + ((a | b) - ((c | d) - ((e | f) - (g | h)))) } } },
    mixed: a / 3 + (b / 5 - (c / 7 + (d / 9 - (e / 11 + (f / 13 - (g / 15 + h / 17)))))),
    last: h,
  };
};
const deep = (n, k) => n == 0 ? { k, end: true } : { n, left: { k: k + n, l: { m: k - n, r: { s: k * n, t: [n, k, n + k] } } }, down: deep(n - 1, k + 1), after: n + k };
let sum = 0;
let text = "";
for (let i = 0; i < 4000; i++) {
  const o = wide(i, i + 1, i + 2, i + 3, i & 7, i & 15, i & 31, i & 63);
  sum = (sum + o.sum + o.second.y.w.u + o.first[7] + o.last + Math.round(o.mixed * 100)) % 1000003;
  if (i % 500 == 0) text += JSON.stringify(o);
  const p = deep(4, i);
  sum = (sum + p.down.down.left.l.r.t[2] + p.down.after + p.left.l.m) % 1000003;
  if (i % 800 == 0) text += JSON.stringify(p);
}
console.log(sum, text);
