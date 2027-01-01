// `transitionend` and its kind.
//
// The style sheets say where a transition or an animation ends (`src/layout/frames.blood`). What is in
// between is worked out here whenever there is a layout or a script asks for a style, and handed over as
// a sample. Animations without an end are only looked at for a picture or a style: nobody waits for
// them, and a page with a spinner would be laid out again each time.
//
// Events fire at their times. For that somebody has to notice the change: the page is looked at a moment
// after it changed, and whenever somebody asks for a style or a place (`src/layout/motions.blood`). That
// costs time, so it begins with the first such question, or when the page listens to such an event.
// Many pages change a class first and listen then, so waiting for the listener alone is too late.
(function (host, window) {
"use strict";
const { field, def, platform, isObject, colorOf, askStyle: ask, specified, lengthOf, fontSize } = host;
const { document, Animation, KeyframeEffect, DOMMatrix } = window;
const BAR = "\u0001", END = "\u0002";

const VALUES = field(); // an element -> what its properties were at the last look
const running = new Set(); // { e, isAnimation, name, to, last, wait, rounds, begun, timers, shown }, times in milliseconds
let isLooking = false, lookedAt = -1, soon = false, isFirstLook = false;
host.wantsLook = false;
host.onMotionHeard = () => { if (host.wantsLook) return; host.wantsLook = true; look(null); };
/** After a change, like the next picture in a browser. A page that takes long to look at is looked at less often. */
host.lookSoon = () => { if (soon) return; soon = true; host.setTimer(() => { soon = false; sweep(); look(null); }, Math.max(16, host.lookBreak()), false); };
/** Before a script gets to know a style of `e`, or a place if there is no `e`. */
host.motionsAt = (e) => { if (!host.wantsLook) { host.wantsLook = true; look(null); } look(e); };

const look = (e) => {
  if (isLooking || e !== null && !host.isConnected(e)) return;
  isLooking = true;
  try {
    host.indexStyles(e === null ? undefined : host.rootOf(e));
    const now = host.stylesAt(); if (now === lookedAt) return;
    const found = ask(host.movingAt, e === null ? undefined : e);
    isFirstLook = lookedAt === -1;
    if (e === null) lookedAt = now;
    if (found !== undefined) for (let i = 0; i < found.length; i += 4) compare(found[i], found[i + 1], found[i + 2], found[i + 3]);
    if (isFirstLook && e === null) host.sinceAt();
    if (e === null) { sampleGenerated(); for (const r of [...running]) if (!host.isConnected(r.e) || !host.wasSeen(r.e)) cancel(r); }
  } finally { isLooking = isFirstLook = false; }
};
/** What is there at the first look has been moving since it came, or since the page could be seen. So many milliseconds. */
const lateFor = (e) => { if (!isFirstLook || host.readyAt === undefined) return 0; const since = host.sinceAt(e); return since === undefined ? 0 : Math.max(0, host.now() - Math.max(since, host.readyAt)); };

const LENGTHS = /^(width|height|(min|max)-|top$|right$|bottom$|left$|margin|padding|border-.*-(width|radius)$|font-size|line-height|(letter|word)-spacing|text-indent|stroke-(width|dash)|outline-(width|offset)|flex-basis|(row|column)-gap)/;
/** Whether something is to be seen between two values. A word like `auto` is no place to come from. */
const canMove = (e, name, a, b) => {
  if (a === b || a === "" || b === "") return false;
  if (/color$|^(fill|stroke)$/.test(name)) { const x = colorOf(a), y = colorOf(b); return (x ?? a) !== (y ?? b); }
  if (name === "visibility") return a === "visible" || b === "visible";
  if (LENGTHS.test(name)) { if (/^[a-z-]+$/i.test(a) || /^[a-z-]+$/i.test(b)) return false; const size = fontSize(e), x = lengthOf(a, null, size), y = lengthOf(b, null, size); return x === null || y === null || x !== y; }
  if (/^(opacity|flex-(grow|shrink)|z-index|font-weight)$/.test(name)) { const n = (t) => t === "normal" ? 400 : t === "bold" ? 700 : parseFloat(t) / (t.endsWith("%") ? 100 : 1); return !Number.isNaN(n(a) - n(b)) && n(a) !== n(b); }
  return !/^grid/.test(name) || a !== "none" && b !== "none";
};

const compare = (e, isNew, text, before) => {
  const isFirst = before !== "", old = isNew ? undefined : isFirst ? new Map(before.split(END).map((l) => l.split(BAR)).map(([n, v]) => [n, [v]])) : VALUES.get(e), now = new Map(), motions = []; let all;
  for (const line of text.split(END)) { const [n, ...rest] = line.split(BAR); if (n === "@") motions.push(rest); else if (n === "*") all = rest; else if (n !== "") now.set(n, rest); }
  VALUES.set(e, now);
  if (isNew) for (const r of [...running]) if (r.e === e && !r.pseudo) cancel(r);
  // Animations go by their name: one that was there already goes on.
  const mine = [...running].filter((r) => r.e === e && !r.pseudo && r.isAnimation), known = isNew ? [] : NAMED.get(e) ?? [];
  NAMED.set(e, motions.map((m) => m[0]));
  for (const r of mine) if (!motions.some((m) => m[0] === r.name)) cancel(r);
  for (const [name, last, wait, rounds, isPaused, way, fill, curve] of motions) {
    const one = mine.find((r) => r.name === name);
    if (one !== undefined) { Object.assign(one, { way, fill, curve, tracks: undefined }); if (isPaused !== "" && !one.isPaused) pause(one); else if (isPaused === "" && one.isPaused) resume(one); continue; }
    if (known.includes(name)) continue;
    begin({ e, isAnimation: true, name, last: last * 1000, wait: wait * 1000, rounds: rounds === "infinite" ? Infinity : +rounds, isPaused: isPaused !== "", way, fill, curve });
  }
  const names = new Set([...now.keys(), ...(isFirst ? [] : old?.keys() ?? [])]);
  for (const r of [...running]) if (r.e === e && !r.isAnimation && !now.has(r.name) && all === undefined) cancel(r);
  if (old === undefined) return;
  for (const name of names) {
    // What has gone out of the rules or come into them went to or came from what it is without them.
    const [to, last, wait, curve] = now.get(name) ?? (all === undefined ? [] : [specified(e, name), ...all]); if (to === undefined) continue;
    const from = old.has(name) ? old.get(name)[0] : isFirst || host.isInherited(name) ? to : host.initialOf(name), r = [...running].find((r) => r.e === e && !r.isAnimation && r.name === name);
    if (from === to || r !== undefined && r.to === to) continue;
    const current = r && sample(r, frameTime());
    if (r !== undefined) cancel(r);
    if (+last + +wait > 0 && canMove(e, name, from, to)) begin({ e, isAnimation: false, name, from:current ?? from, to, timing:curve || "ease", last: last * 1000, wait: wait * 1000, rounds: 1 });
  }
};
const NAMED = field(); // an element -> its animations at the last look, also those that are over

// Keep pseudo-elements independent from animations of their originating element.
// Only sheets with animation rules on generated content need an extra lookup.
let generated = new Map();
const sampleGenerated = () => {
  const matches = host.generatedAnimations();
  if (!matches.length && !generated.size) return;
  const next = new Map();
  for (const [e, pseudo] of matches) {
    let byName = next.get(e);
    if (!byName) next.set(e, byName = new Map());
    if (byName.has(pseudo)) continue;
    const style = window.getComputedStyle(e, pseudo);
    if (["", "none", "normal"].includes(style.content) || style.display === "none") continue;
    const names = style.animationName.split(",").map(x => x.trim());
    const value = (text, i) => { const list = text.split(","); return list[i % list.length].trim(); };
    const time = text => (parseFloat(text) || 0) * (text.endsWith("ms") ? 1 : 1000);
    const active = new Set();
    byName.set(pseudo, active);
    for (let i = 0; i < names.length; i++) {
      const name = names[i];
      if (!host.hasKeyframes(name)) continue;
      active.add(name);
      const paused = value(style.animationPlayState, i) === "paused";
      const old = [...running].find(r => r.e === e && r.pseudo === pseudo && r.name === name);
      if (old) {
        if (paused !== old.isPaused) paused ? pause(old) : resume(old);
      } else if (!generated.get(e)?.get(pseudo)?.has(name)) {
        const count = value(style.animationIterationCount, i);
        begin({e, pseudo, name, isAnimation:true, last:time(value(style.animationDuration,i)),
          wait:time(value(style.animationDelay,i)), rounds:count === "infinite" ? Infinity : +(count || 1), isPaused:paused});
      }
    }
  }
  for (const r of [...running]) if (r.pseudo && !next.get(r.e)?.get(r.pseudo)?.has(r.name)) cancel(r);
  generated = next;
};

// How far along

const curves = {ease:[.25,.1,.25,1], "ease-in":[.42,0,1,1], "ease-out":[0,0,.58,1], "ease-in-out":[.42,0,.58,1]};
/** `linear(0, 0.5 20%, 1)`: points with straight lines between them. Places that are not given are spread out evenly. */
const alongPoints = (timing, x) => {
  const points = [];
  for (const part of timing.slice(7, -1).split(",")) {
    const words = part.trim().split(/\s+/), y = parseFloat(words.find((w) => !w.endsWith("%"))), places = words.filter((w) => w.endsWith("%")).map((w) => parseFloat(w) / 100);
    if (Number.isNaN(y)) return; for (const at of places.length ? places : [undefined]) points.push({ at, y });
  }
  if (points.length < 2) return points[0]?.y;
  points[0].at ??= 0; points.at(-1).at ??= 1;
  for (let i = 1; i < points.length; i++) if (points[i].at === undefined) { let k = i; while (points[k].at === undefined) k++; points[i].at = points[i - 1].at + (points[k].at - points[i - 1].at) / (k - i + 1); }
  let i = 0; while (i < points.length - 2 && x >= points[i + 1].at) i++;
  const a = points[i], b = points[i + 1]; return b.at === a.at ? b.y : a.y + (b.y - a.y) * (x - a.at) / (b.at - a.at);
};
const progress = (timing, x) => {
  if (x >= 1 || timing === "linear") return x;
  const steps = /^steps\(\s*(\d+)\s*(?:,\s*((?:jump-)?(?:start|end|none|both)))?\s*\)$/.exec(timing);
  if (steps || timing==="step-start" || timing==="step-end") {
    const count = +(steps?.[1] ?? 1), where=steps?.[2] ?? timing;
    const jumps=count+(where==="jump-both"?1:where==="jump-none"?-1:0);
    if (count<1 || jumps<1) return;
    const at=Math.floor(x*count)+ +(where.endsWith("start") || where==="jump-both");
    return Math.min(1,at/jumps);
  }
  if (x<=0) return 0;
  if (/^linear\(/.test(timing)) return alongPoints(timing, x);
  const curve = curves[timing] ?? (/^cubic-bezier\(/.test(timing) ? timing.slice(13,-1).split(",").map(Number) : null);
  if (!curve || curve.length !== 4 || !curve.every(Number.isFinite)) return undefined;
  const bezier = (a,b,t) => 3*t*(1-t)*((1-t)*a+t*b)+t*t*t;
  let lo = 0, hi = 1;
  for (let i=0;i<26;i++) {
    const mid=(lo+hi)/2;
    if (bezier(curve[0],curve[2],mid)<x) lo=mid; else hi=mid;
  }
  return bezier(curve[1],curve[3],(lo+hi)/2);
};
// Between two values

const mix = (a, b, t) => a + (b - a) * t;
const rounded = (x) => String(+x.toPrecision(6));
const rgba = (e, text) => {
  const m = /^rgba?\(([^)]+)\)$/.exec(colorOf(/^currentcolor$/i.test(text) ? host.computed(e, "color") : text)); if (!m) return;
  const v = m[1].split(/[\s,/]+/).map(Number); if (v.length === 3) v.push(1);
  if (v.length === 4 && v.every(Number.isFinite)) return v;
};
const mixColors = (a, b, t) => {
  const alpha = Math.max(0, Math.min(1, mix(a[3], b[3], t))), rgb = [0, 1, 2].map((i) => alpha ? Math.max(0, Math.min(255, Math.round(mix(a[i] * a[3], b[i] * b[3], t) / alpha))) : 0);
  return alpha === 1 ? `rgb(${rgb.join(", ")})` : `rgba(${rgb.join(", ")}, ${+alpha.toFixed(5)})`;
};
const TURNS = { turn: 360, rad: 180 / Math.PI, grad: 0.9 }, IS_LENGTH = /^(%|px|r?em|ex|ch|r?lh|cap|ic|[sld]?v(w|h|i|b|min|max)|cq(w|h|i|b|min|max)|cm|mm|q|in|pt|pc)$/;
const PIECE = /(#[\da-f]{3,8}\b|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\))|([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)(%|[a-z]+)?|url\([^)]*\)|"[^"]*"|[a-z-][\w-]*\(?|\S/gi;
/** A value as its numbers, its colours and the words between them. Nothing if it has to be worked out first. */
const piecesOf = (e, text) => {
  if (/\b(calc|min|max|clamp|var|env)\(/i.test(text)) return; const out = [];
  for (const [word, color, number, unit = ""] of text.matchAll(PIECE)) {
    if (number !== undefined) { const u = unit.toLowerCase(), by = TURNS[u]; out.push(by === undefined ? { number: +number, unit: u } : { number: number * by, unit: "deg" }); continue; }
    const c = color !== undefined || /^[a-z]+$/i.test(word) ? rgba(e, word) : undefined; out.push(c !== undefined ? { color: c } : { word: word.toLowerCase().startsWith("url(") ? word : word.toLowerCase() });
  }
  return out;
};
const numberBetween = (a, b) => {
  const unit = a.number === 0 ? b.unit : a.unit || b.unit, isZero = a.number === 0 && IS_LENGTH.test(a.unit) && IS_LENGTH.test(unit) || b.number === 0 && IS_LENGTH.test(b.unit) && IS_LENGTH.test(unit);
  if (a.unit === b.unit || isZero || a.number === 0 && a.unit === "" || b.number === 0 && b.unit === "") return (t) => rounded(mix(a.number, b.number, t)) + unit;
  if (IS_LENGTH.test(a.unit) && IS_LENGTH.test(b.unit)) return (t) => `calc(${rounded(a.number * (1 - t))}${a.unit} + ${rounded(b.number * t)}${b.unit})`;
};
/** Values that are built alike, piece by piece. */
const piecesBetween = (a, b) => {
  if (a === undefined || b === undefined || a.length !== b.length || a.length === 0) return;
  const all = a.map((x, i) => { const y = b[i]; return x.word !== undefined ? x.word === y.word ? () => x.word : undefined : x.color !== undefined ? y.color && ((t) => mixColors(x.color, y.color, t)) : y.unit === undefined ? undefined : numberBetween(x, y); });
  if (all.some((f) => f === undefined)) return;
  return (t) => { let out = ""; for (const f of all) { const s = f(t); out += out === "" || out.endsWith("(") || s === ")" || s === "," ? s : " " + s; } return out; };
};
/** A list of shadows, each as its colour and its lengths. */
const shadowsOf = (e, text, count) => {
  if (text === "none") return []; const out = [];
  for (const one of host.split(text, ",")) {
    const all = piecesOf(e, one); if (all === undefined) return;
    const lengths = all.filter((p) => p.unit !== undefined).map((p) => ({ number: p.number, unit: p.unit || "px" })); while (lengths.length < count) lengths.push({ number: 0, unit: "px" });
    out.push([all.find((p) => p.color) ?? { color: rgba(e, "currentcolor") }, ...lengths, ...all.filter((p) => p.word === "inset")]);
  }
  return out;
};
const shadowsBetween = (e, name, from, to) => {
  const count = name === "box-shadow" ? 4 : 3, a = shadowsOf(e, from, count), b = shadowsOf(e, to, count); if (a === undefined || b === undefined) return;
  const nothing = (like) => like.map((p) => p.color ? { color: [0, 0, 0, 0] } : p.unit !== undefined ? { number: 0, unit: p.unit } : p), all = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) { const f = piecesBetween(a[i] ?? nothing(b[i]), b[i] ?? nothing(a[i])); if (f === undefined) return; all.push(f); }
  return (t) => all.map((f) => f(t)).join(", ");
};
/** `none` as the filters of another list that do nothing. */
const clear = (list) => { let by = 0; return list.map((p) => { if (p.word?.endsWith("(")) by = /^(brightness|contrast|saturate|opacity)/.test(p.word) ? 1 : 0; return p.color ? { color: [0, 0, 0, 0] } : p.unit === undefined ? p : p.unit === "%" ? { number: by * 100, unit: "%" } : { number: by, unit: p.unit }; }); };

// `transform`: step by step where both take the same steps, and by what comes of them where they do not.

const STEP = /([a-z\d]+)\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/gi;
const stepsOf = (text) => [...(text === "none" ? "" : text).matchAll(STEP)].map(([, name, args]) => {
  const v = host.split(args, ",").map((x) => x.trim());
  switch (name = name.toLowerCase()) {
    case "translatex": return ["translate", v[0], "0px"]; case "translatey": return ["translate", "0px", v[0]]; case "translate": return ["translate", v[0], v[1] ?? "0px"];
    case "translate3d": return parseFloat(v[2]) === 0 ? ["translate", v[0], v[1]] : [name, ...v];
    case "scalex": return ["scale", v[0], "1"]; case "scaley": return ["scale", "1", v[0]]; case "scale": return ["scale", v[0], v[1] ?? v[0]];
    case "scale3d": return +v[2] === 1 ? ["scale", v[0], v[1]] : [name, ...v];
    case "rotatez": return ["rotate", ...v]; case "skew": return ["skew", v[0], v[1] ?? "0deg"]; default: return [name, ...v];
  }
});
const stepText = ([name, ...v]) => `${name}(${v.join(", ")})`;
const noStep = ([name, ...v]) => name === "matrix" ? [name, 1, 0, 0, 1, 0, 0].map(String) : name === "matrix3d" || name === "perspective" ? undefined : name === "rotate3d" ? [name, v[0], v[1], v[2], "0deg"] : [name, ...v.map((x) => name.startsWith("scale") ? "1" : `0${/[a-z]*$/i.exec(x)[0]}`)];
let isGiving = false, isBlind = false;
/** The box that shares are of. Samples for a layout take the one of the layout before; `host.sampledBlindly` says if there was none. */
const boxNow = (e) => { if (!isGiving) return host.hasBox(e) ? host.boxAt(e) : null; const b = host.boxAt(e); if (b === undefined) isBlind = true; return b ?? null; };
host.sampledBlindly = () => { const was = isBlind; isBlind = false; return was; };
/** `transform` as a matrix, or `undefined` if it makes no sense. */
const matrixOf = (e, text) => {
  const size = fontSize(e); let box;
  const plain = stepsOf(text).map(([name, ...v]) => stepText([name, ...(!name.startsWith("translate") ? v : v.map((x, i) => { if (/^[-+]?[\d.]+px$|^0$/.test(x)) return x; if (box === undefined) box = boxNow(e); return `${lengthOf(x, (name === "translatez" ? 0 : box?.[2 + i]) ?? 0, size) ?? 0}px`; }))])).join(" ");
  try { return new DOMMatrix(plain); } catch { return; }
};
/** Without depth, however it was written. */
const isFlat = (m) => m.is2D || m.toFloat64Array().every((v, i) => i < 2 || i === 4 || i === 5 || i === 12 || i === 13 || v === (i % 5 === 0 ? 1 : 0));
const shownMatrix = (m) => isFlat(m) ? `matrix(${[m.a, m.b, m.c, m.d, m.e, m.f].map(shortly).join(", ")})` : `matrix3d(${[...m.toFloat64Array()].map(shortly).join(", ")})`;
const shortly = (x) => rounded(Math.abs(x) < 1e-9 ? 0 : x);
host.matrixText = (e, text) => { const m = matrixOf(e, text); return m && shownMatrix(m); };
const components = (m) => { const sx = Math.hypot(m.a, m.b); if (sx) return [m.e, m.f, Math.atan2(m.b, m.a), sx, (m.a * m.d - m.b * m.c) / sx, (m.a * m.c + m.b * m.d) / sx]; };
const matricesBetween = (e, from, to) => {
  const at = (t) => {
    const a = matrixOf(e, from), b = matrixOf(e, to); if (!a || !b) return;
    if (!isFlat(a) || !isFlat(b)) { const x = a.toFloat64Array(), y = b.toFloat64Array(); return `matrix3d(${[...x].map((n, i) => shortly(mix(n, y[i], t))).join(", ")})`; }
    const x = components(a), y = components(b); if (!x || !y) return;
    if (Math.abs(y[2] - x[2]) > Math.PI) y[2] += Math.sign(x[2] - y[2]) * 2 * Math.PI;
    const [e5, f6, r, sx, sy, k] = x.map((v, i) => mix(v, y[i], t)), c = Math.cos(r), s = Math.sin(r); return `matrix(${[c * sx, s * sx, c * k - s * sy, s * k + c * sy, e5, f6].map(shortly).join(", ")})`;
  };
  // A share is one of the box as it is at the time.
  const isFixed = !/%|calc/.test(from + to), first = at(0); return first === undefined ? undefined : isFixed ? at : (t) => at(t) ?? first;
};
const transformsBetween = (e, from, to) => {
  const a = stepsOf(from), b = stepsOf(to), all = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? noStep(b[i]), y = b[i] ?? noStep(a[i]); let f;
    if (x !== undefined && y !== undefined && x[0] === y[0] && x.length === y.length && !x[0].startsWith("matrix")) { const parts = x.slice(1).map((v, k) => amountBetween(e, v, y[k + 1])); if (parts.every(Boolean)) f = (t) => `${x[0]}(${parts.map((p) => p(t)).join(", ")})`; }
    if (f === undefined) { const rest = matricesBetween(e, a.slice(i).map(stepText).join(" ") || "none", b.slice(i).map(stepText).join(" ") || "none"); if (rest === undefined) return; all.push(rest); break; }
    all.push(f);
  }
  return (t) => all.map((f) => f(t)).join(" ");
};
/** One number, also one that has to be worked out first. */
const amountBetween = (e, from, to) => piecesBetween(piecesOf(e, from), piecesOf(e, to)) ?? (/\d/.test(from) && /\d/.test(to) ? (t) => `calc((${from}) * ${+(1 - t).toFixed(9)} + (${to}) * ${+t.toFixed(9)})` : undefined);

/** What `currentcolor` is for `color` itself. */
const aboveColor = (e) => { const p = host.parentElement(e); return p === null ? "rgb(0, 0, 0)" : host.computed(p, "color"); };
const FIRST = { "stroke-dashoffset": "0", "stroke-dasharray": "none", "stroke-width": "1", "outline-offset": "0px", "fill-opacity": "1", "stroke-opacity": "1", "background-position": "0% 0%" };
/** `0` is a length here. */
const WITH_LENGTHS = /^(translate|clip-path)$|(position|origin)$/;
const WORDS = { "font-weight": { normal: "400", bold: "700" }, place: { left: "0%", top: "0%", center: "50%", right: "100%", bottom: "100%" } };
const NOT_BELOW_ZERO = /^((min-|max-)?(width|height)|padding|border|font-(size|weight)|outline-width|stroke-(width|dasharray)|flex-|(row|column)-gap|line-height)/;
/** What a property shows when it is `t` of the way, as a function. Nothing if there is nothing in between. */
const between = (e, name, from, to) => {
  [from, to] = [from, to].map((v) => v === "" ? FIRST[name] ?? "" : name === "opacity" && v.endsWith("%") ? String(parseFloat(v) / 100) : name === "color" && /^currentcolor$/i.test(v) ? aboveColor(e) : v);
  const words = WORDS[/(position|origin)$/.test(name) ? "place" : name]; if (words !== undefined) [from, to] = [from, to].map((v) => v.replace(/[a-z]+/g, (w) => words[w] ?? w));
  if (from === to) return () => to; if (from === "" || to === "") return;
  if (name === "visibility") return from === "visible" || to === "visible" ? (t) => t <= 0 ? from : t >= 1 ? to : "visible" : undefined;
  if (name === "display") return from === "none" || to === "none" ? (t) => t <= 0 ? from : t >= 1 ? to : from === "none" ? to : from : undefined;
  if (name === "transform") return transformsBetween(e, from, to);
  if (name === "box-shadow" || name === "text-shadow") return shadowsBetween(e, name, from, to);
  if (/color$|^(fill|stroke)$/.test(name)) { const a = rgba(e, from), b = rgba(e, to); return a && b && ((t) => mixColors(a, b, t)); }
  let a = piecesOf(e, from), b = piecesOf(e, to);
  if (WITH_LENGTHS.test(name)) [a, b] = [a, b].map((all) => { all = all?.map((p) => p.number === 0 && p.unit === "" ? { number: 0, unit: "px" } : p); if (all?.length === 1 && words !== undefined && all[0].unit) all.push({ number: 50, unit: "%" }); return all; });
  if (name.endsWith("filter")) {
    // Shares of one are numbers, and a shadow begins with its colour.
    for (const all of [a, b]) if (all) for (let i = 0, from = -1; i < all.length; i++) { const p = all[i]; if (p.word?.endsWith("(")) from = i; else if (p.unit === "%") all[i] = { number: p.number / 100, unit: "" }; else if (p.color && all[from]?.word === "drop-shadow(") { all.splice(i, 1); all.splice(from + 1, 0, p); from = -1; } }
    if (from === "none" && b) a = clear(b); else if (to === "none" && a) b = clear(a); }
  if (/^(translate|scale|rotate)$/.test(name)) { const none = { number: name === "scale" ? 1 : 0, unit: "" }; if (from === "none" && b) a = b.map((p) => ({ ...none, unit: p.unit })); if (to === "none" && a) b = a.map((p) => ({ ...none, unit: p.unit })); while (a && b && a.length !== b.length) { const less = a.length < b.length ? a : b; less.push(name === "scale" ? less[0] : none); } }
  const f = piecesBetween(a, b) ?? (LENGTHS.test(name) && /^calc\(|\d/.test(from) && /^calc\(|\d/.test(to) ? amountBetween(e, from, to) : undefined); if (f === undefined) return;
  const limit = name === "opacity" ? (v) => Math.min(1, Math.max(0, v)) : name === "z-index" || name === "order" ? Math.round : NOT_BELOW_ZERO.test(name) ? (v) => Math.max(0, v) : undefined;
  return limit === undefined ? f : (t) => f(t).replace(/^-?[\d.]+(?:e-?\d+)?(?=[a-z%]*$)/, (v) => String(limit(+v)));
};

// What is to be seen at the moment

/**
 * The time of the picture that scripts get to see. As in a browser, it stands still during a task and for as long as a
 * picture stays, or each question for a place would lay out the page once more.
 */
const frameTime = () => { const task = host.taskTime(); if (task !== frameTask) { frameTask = task; const now = host.now(); if (now - frame >= 16 || now < frame) nextFrame(); } return frame; };
/** `turn` goes up with the time and with whatever else changes what is to be seen. */
let frame = -Infinity, frameTask, turn = 0;
/** Something has begun or was set to another time, and that is to be seen at once. */
const nextFrame = () => { turn++; return frame = host.now(); };
host.frameTime = frameTime; host.nextFrame = nextFrame;

/** How much of it is over, in milliseconds without the delay. */
const timeIn = (r, now) => (r.isPaused ? r.passed : now - r.begun) - r.wait;
const sample = (r, now) => { const part = r.interpolate && progress(r.timing, Math.max(0, Math.min(1, timeIn(r, now) / r.last))); return part === undefined ? undefined : r.interpolate(part); };
/** How far an animation is in its frames, or nothing if it does not show. */
const placeIn = (r, now) => {
  if (r.run !== undefined) return scriptedPlace(r);
  const t = timeIn(r, now), whole = lengthIn(r); let n = 0, x = 0;
  if (t < 0) { if (!/^(backwards|both)$/.test(r.fill)) return; }
  else if (t >= whole) { if (!/^(forwards|both)$/.test(r.fill)) return; if (r.rounds > 0 && r.rounds < Infinity) { n = Math.ceil(r.rounds) - 1; x = r.rounds % 1 || 1; } }
  else { n = Math.floor(t / r.last); x = t / r.last - n; }
  return r.way === "reverse" || r.way === (n % 2 === 1 ? "alternate" : "alternate-reverse") ? 1 - x : x;
};
/** The same for an animation of a script, which has a clock of its own, and may go on showing what it came to. */
const scriptedPlace = (r) => {
  const { run } = r, it = run.effect.getComputedTiming(), t = run.currentTime; if (t === null) return;
  const length = it.duration, whole = it.activeDuration, isBack = run.playbackRate < 0, active = t - it.delay, rounds = it.iterations; let sum;
  // While nobody watches, what ends is over from the start.
  if (!host.showsMotion && run.playState === "running") { if (it.endTime === Infinity || !/^(forwards|both)$/.test(it.fill)) return; sum = it.iterationStart + rounds; }
  else if (active < 0 || active === 0 && isBack) { if (!/^(backwards|both)$/.test(it.fill)) return; sum = it.iterationStart; }
  else if (active >= whole) { if (!/^(forwards|both)$/.test(it.fill)) return; sum = it.iterationStart + rounds; }
  else sum = it.iterationStart + active / length;
  if (sum === Infinity) return; let n = Math.floor(sum), x = sum - n; if (x === 0 && n > it.iterationStart && active >= whole) { n--; x = 1; }
  const way = it.direction; if (way === "reverse" || way === (n % 2 === 1 ? "alternate" : "alternate-reverse")) x = 1 - x;
  return progress(it.easing, x) ?? x;
};
/** The frames by property: what it is at which place, and what it is without the animation. */
const tracksOf = (r) => {
  if (r.run !== undefined) { const now = host.stylesAt(); if (r.tracks === undefined || r.isOpen && r.tracksAt !== now) { r.tracks = scriptedTracks(r); r.tracksAt = now; } return r.tracks; }
  if (r.tracks !== undefined) return r.tracks;
  const all = new Map(), tracks = r.tracks = new Map(); let places = [], curve = r.curve;
  const text = ask(host.framesOf, r.e, r.name); if (typeof text !== "string") return tracks;
  for (const line of text.split(END)) {
    const [name, a, b] = line.split(BAR);
    if (name === "@") { places = a.split(" ").map((x) => x / 100); curve = b || r.curve; }
    else if (name === "=") {
      const plain = b, list = [...all.get(a).values()].sort((x, y) => x.at - y.at);
      if (list[0].at > 0) list.unshift({ at: 0, value: plain, curve: r.curve }); if (list.at(-1).at < 1) list.push({ at: 1, value: plain });
      tracks.set(a, { plain, list, ways: [] });
    } else if (name !== "") { let its = all.get(name); if (its === undefined) all.set(name, its = new Map()); for (const at of places) its.set(at, { at, value: a, curve }); }
  }
  return tracks;
};
const kebab = (key) => key === "cssFloat" ? "float" : key === "cssOffset" ? "offset" : key.startsWith("--") ? key : key.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
const NOT_A_VALUE = new Set(["offset", "easing", "composite", "computedOffset"]);
/** Frames as `animate()` takes them, a list of them or lists by property, as such a list: `{ at, easing, said }`. */
const framesIn = (given) => {
  const out = [], spread = (list) => { const n = list.length; if (n === 1) { list[0].at ??= 1; return list; } if (n) { list[0].at ??= 0; list[n - 1].at ??= 1; } for (let i = 1; i < n; i++) if (list[i].at === undefined) { let k = i; while (list[k].at === undefined) k++; list[i].at = list[i - 1].at + (list[k].at - list[i - 1].at) / (k - i + 1); } return list; };
  const place = (v) => { if (v === null || v === undefined) return; v = typeof v === "string" && v.endsWith("%") ? parseFloat(v) / 100 : +v; if (!Number.isFinite(v)) throw new TypeError("Failed to read the 'offset' property: The provided double value is non-finite."); if (v < 0 || v > 1) throw new TypeError("Offsets must be null or in the range [0,1]."); return v; };
  const said = (k, v) => [k, String(v)], inOrder = (list) => { let last = 0; for (const { at } of list) if (at !== undefined) { if (at < last) throw new TypeError("Offsets must be monotonically non-decreasing."); last = at; } return list; };
  if (given !== null && given !== undefined && !isObject(given)) throw new TypeError("Keyframes must be an object or null.");
  if (typeof given?.[Symbol.iterator] === "function") return spread(inOrder([...given].map((f) => { f ??= {}; if (!isObject(f)) throw new TypeError("Keyframes must be objects."); return { at: place(f.offset), easing: String(f.easing ?? "linear"), said: Object.entries(f).filter(([k, v]) => !NOT_A_VALUE.has(k) && v !== null && v !== undefined).map(([k, v]) => said(k, v)) }; })));
  const places = [given?.offset ?? []].flat(), curves = [given?.easing ?? "linear"].flat();
  for (const [key, v] of Object.entries(given ?? {})) { if (NOT_A_VALUE.has(key)) continue; const list = Array.isArray(v) ? v : [v]; out.push(...spread(list.map((x, i) => ({ at: place(places[i]), easing: String(curves[i % curves.length] ?? "linear"), said: x === null || x === undefined ? [] : [said(key, x)] })))); }
  return out.sort((a, b) => a.at - b.at);
};
host.framesIn = framesIn;
const scriptedTracks = (r) => {
  const all = new Map(), tracks = new Map(); r.isOpen = false;
  for (const { at, easing, said } of host.framesGiven(r.run.effect)) for (const [key, v] of said) for (const [name, value] of host.declared(`${kebab(key)}: ${v}`)) {
    if (name.startsWith("--") || /^(animation|transition)/.test(name)) continue;
    let its = all.get(name); if (its === undefined) all.set(name, its = new Map()); its.set(at, { at, value, curve: easing });
  }
  for (const [name, its] of all) {
    const plain = ask(host.plainValue, r.e, name), list = [...its.values()].map((x) => /^(inherit|initial|unset|revert)$/.test(x.value) ? { ...x, value: plain } : x.value.includes("var(") ? { ...x, value: x.value.replace(/var\(\s*(--[\w-]+)\s*(?:,([^()]*))?\)/g, (_, n, or) => host.computed(r.e, n) || (or ?? "")) } : x);
    // What the rules say may change meanwhile.
    if (list[0].at > 0 || list.at(-1).at < 1 || [...its.values()].some((x) => /var\(|^(inherit|initial|unset|revert)$/.test(x.value))) r.isOpen = true;
    if (list[0].at > 0) list.unshift({ at: 0, value: plain, curve: "linear" }); if (list.at(-1).at < 1) list.push({ at: 1, value: plain });
    tracks.set(name, { plain, list, ways: [] });
  }
  return tracks;
};
const valueAt = (e, name, { list, ways }, x) => {
  let i = 0; while (i < list.length - 2 && x >= list[i + 1].at) i++;
  const a = list[i], b = list[i + 1], t = (x - a.at) / (b.at - a.at); ways[i] ??= between(e, name, a.value, b.value) ?? ((t) => t < 0.5 ? a.value : b.value);
  return ways[i](progress(a.curve, t) ?? t);
};
const MINE = new Map(); // an element -> what moves it
const GIVEN = new Map(); // an element -> the samples that the layout has of it
/** Whether an animation is looked at now. Without an end, only if somebody asks for it; and while nobody watches the page, only if it is paused, so that all is there that is to come. */
const counts = (r, all) => r.run !== undefined ? all || r.run.playState !== "running" || r.run.effect.getComputedTiming().endTime !== Infinity : r.isPaused || host.showsMotion && (all || lengthIn(r) !== Infinity);
/** Brings the samples of an element up to date. `all` is whether those without an end are wanted too; the others stay as they were shown last. */
const give = (e, now, all) => { const was = isGiving; isGiving = true; try { giveNow(e, now, all); } finally { isGiving = was; } };
/** What moves an element. What began last counts most, whether a rule or a script began it: Chrome does so too. */
const inTurn = (e) => [...MINE.get(e) ?? []];
const giveNow = (e, now, all) => {
  const next = new Map(), old = GIVEN.get(e), mine = inTurn(e), said = [];
  for (const r of mine) if (r.isAnimation && r.run === undefined && counts(r, true) && (r.isPaused || /^(forwards|both)$/.test(r.fill) && r.rounds !== Infinity)) for (const [name, { plain }] of tracksOf(r)) next.set(name, plain);
  for (const r of mine) if (r.isAnimation) {
    if (counts(r, all)) { const x = placeIn(r, now); r.values = new Map(); if (x !== undefined) for (const [name, track] of tracksOf(r)) r.values.set(name, valueAt(e, name, track, x)); }
    if (r.values !== undefined) for (const [name, v] of r.values) next.set(name, v);
  }
  if (host.showsMotion) for (const r of mine) if (!r.isAnimation) { const v = sample(r, now); if (v !== undefined) next.set(r.name, v); }
  for (const [name, v] of next) if (old?.get(name) !== v) said.push(name, v);
  if (old !== undefined) for (const name of old.keys()) if (!next.has(name)) said.push(name, "");
  if (said.length > 0) host.motionValues(e, said);
  if (next.size > 0) GIVEN.set(e, next); else GIVEN.delete(e);
};
host.showsMotion = false;
host.sampleLayout = (all = false) => {
  if (LOST.size > 0) findLost(); if (MINE.size === 0) return; if (all) nextFrame(); const now = frameTime(), styles = host.stylesAt(); if (shownTurn === turn && shownStyles === styles) return;
  for (const [e, mine] of [...MINE]) { if (!host.isConnected(e)) for (const r of mine) if (r.run !== undefined) lose(r); give(e, now, all); }
  // One that is a share of a box it does not have yet is asked for again at once.
  shownTurn = isBlind ? -1 : turn; shownStyles = styles;
};
let shownTurn = -1, shownStyles;
/** Scripted animations of elements that are not in the page now. Nobody holds them here: who has the element has them too. */
const LOST = new Set(), LEFT = field();
const lose = (r) => { drop(r); if (r.run.playState === "idle") return; const own = LEFT.get(r.e) ?? new Set(); own.add(r); LEFT.set(r.e, own); LOST.add(host.refOf(r.e)); host.forgetAnimation(r.run, true); };
/** Lets go of what was taken out of the page, also if nobody asks for a layout. */
const sweep = () => { if (LOST.size > 0) findLost(); for (const [e, mine] of [...MINE]) if (!host.isConnected(e)) for (const r of [...mine]) if (r.run !== undefined) lose(r); };
const findLost = () => { for (const ref of LOST) { const e = ref.deref(); if (e !== undefined && !host.isConnected(e)) continue; LOST.delete(ref); if (e === undefined) continue; const own = LEFT.get(e) ?? []; LEFT.delete(e); for (const r of own) if (r.run.playState !== "idle" && EFFECTS.get(r.run) === r) { add(r); host.forgetAnimation(r.run, false); } } };
// What scripts move, see `Animation` in `55_layout.js`.
const EFFECTS = field(), ELSEWHERE = field();
const add = (r) => { turn++; const mine = MINE.get(r.e); if (mine === undefined) MINE.set(r.e, new Set([r])); else mine.add(r); };
const drop = (r) => { const mine = MINE.get(r.e); if (!mine?.delete(r)) return; turn++; give(r.e, frameTime(), false); if (mine.size === 0) MINE.delete(r.e); host.wantCheck(); };
/** While something moves, those who watch places and sizes hear of it, on a large page less often. */
const tellWatchers = () => { if (isTelling || !host.showsMotion || !host.isWatching()) return; isTelling = true; host.setTimer(() => { isTelling = false; for (const mine of MINE.values()) for (const r of mine) if (r.run !== undefined ? r.run.playState === "running" && counts(r, false) : !r.isPaused && counts(r, false)) { const from = host.now(); host.checkWatchers(); checkTook = host.now() - from; tellWatchers(); return; } }, Math.max(50, checkTook * 10), false); };
let isTelling = false, checkTook = 0; host.onWatch = tellWatchers;
/** Moved by something else than time, such as how far the page is scrolled. */
host.isElsewhere = (a) => { ELSEWHERE.set(a, true); };
host.onFrames = (effect) => { for (const mine of MINE.values()) for (const r of mine) if (r.run?.effect === effect) { r.tracks = undefined; nextFrame(); } };
host.onAnimated = (a) => {
  if (RUN.has(a) || ELSEWHERE.has(a)) return; const { effect } = a, e = effect?.target; let r = EFFECTS.get(a);
  if (!e || !host.isNode(e) || host.framesGiven(effect) === undefined) return; const isOver = a.playState === "finished";
  if (a.playState === "idle" || isOver && !/^(forwards|both)$/.test(effect.getComputedTiming().fill)) { if (r !== undefined) drop(r); return; }
  if (r === undefined || r.e !== e) EFFECTS.set(a, r = { e, isAnimation: true, run: a }); add(r);
  // One that is over and stays goes when a later one says all that it says, or they would pile up.
  if (isOver) { const names = [...tracksOf(r).keys()], mine = [...MINE.get(e)]; for (const old of mine.slice(0, mine.indexOf(r))) if (old.run?.playState === "finished" && [...tracksOf(old).keys()].every((n) => names.includes(n))) drop(old); }
  host.lookSoon(); host.whenRemoved(watchGone); tellWatchers();
};
/** What an animation shows now, for `commitStyles()`. */
host.shownBy = (a) => { const r = EFFECTS.get(a), x = r && placeIn(r, host.now()); return x === undefined ? [] : [...tracksOf(r)].map(([name, track]) => [name, valueAt(r.e, name, track, x)]); };
/** Some of these may move while the whole is asked for. */
const SHORT = /^(margin|padding|inset|border(-(top|right|bottom|left|color|width|radius))?|background|font|flex|gap|outline|overflow|text-decoration)$/;
/** What a script gets to see of a property that moves, or `undefined` if that is as the layout has it. */
host.motionSample = (e, name) => {
  if (MINE.size === 0) return; const now = frameTime();
  // What comes from above moves with it.
  for (let p = host.parentElement(e); p !== null; p = host.parentElement(p)) if (MINE.has(p) && [...MINE.get(p)].some((r) => counts(r, true) && (r.isAnimation ? [...tracksOf(r).keys()] : [r.name]).some((n) => host.isInherited(n)))) give(p, now, true);
  const mine = inTurn(e); if (mine.length === 0) return;
  const r = host.showsMotion ? mine.findLast((r) => !r.isAnimation && r.name === name) : undefined; let v = r && sample(r, now);
  if (v === undefined) for (const r of mine) if (r.isAnimation && counts(r, true)) { const track = tracksOf(r).get(name), x = track && placeIn(r, now); if (x !== undefined) v = valueAt(e, name, track, x); else if (track !== undefined) v ??= track.plain; }
  if (v === undefined) { if (SHORT.test(name)) give(e, now, true); return; }
  if (/^(rgba?\([\d., ]+\)|-?[\d.]+px)$/.test(v) || /^(opacity|z-index|order|flex-(grow|shrink)|font-weight|scale)$/.test(name)) return v;
  if (name === "transform") return v === "none" ? v : host.matrixText(e, v);
  give(e, now, true);
};
// Their times

const lengthIn = (r) => r.last === 0 || r.rounds === 0 ? 0 : r.last * r.rounds;
const say = (r, what, seconds) => { host.fire(r.e, (r.isAnimation ? "animation" : "transition") + what, { bubbles: true, pseudoElement: r.pseudo ?? "", elapsedTime: +seconds.toFixed(6), [r.isAnimation ? "animationName" : "propertyName"]: r.name, animation: objectOf(r) }, r.isAnimation ? window.AnimationEvent : window.TransitionEvent); };
const at = (r, ms, f) => { r.timers.push(host.setTimer(f, Math.max(0, ms), false)); };
const watchGone = () => { if (running.size > 0 || MINE.size > 0) host.lookSoon(); };
const begin = (r) => { nextFrame(); if (!r.isAnimation && r.last > 0) r.interpolate = between(r.e, r.name, r.from, r.to); if (!r.pseudo) add(r); host.whenRemoved(watchGone); tellWatchers(); r.timers = []; r.passed = r.isAnimation && !r.isPaused ? lateFor(r.e) : 0; r.hasStarted = false; running.add(r); if (!r.isAnimation) at(r, 0, () => say(r, "run", Math.max(0, -r.wait) / 1000)); if (!r.isPaused) go(r); else if (r.wait <= 0) { r.hasStarted = true; at(r, 0, () => say(r, "start", 0)); } };
/** Sets the timers for what is still to come. `passed` is how much of the whole is over. */
const go = (r) => {
  r.begun = nextFrame() - r.passed; const end = r.wait + lengthIn(r), early = Math.min(Math.max(0, -r.wait), lengthIn(r)) / 1000;
  if (!r.hasStarted) at(r, r.wait - r.passed, () => { r.hasStarted = true; say(r, "start", early); });
  if (r.isAnimation && r.last >= 1 && r.rounds > 1) round(r, Math.floor(Math.max(0, r.passed - r.wait) / r.last) + 1);
  if (end !== Infinity) at(r, end - r.passed, () => { stop(r); say(r, "end", lengthIn(r) / 1000); r.shown?.finish(); });
};
const round = (r, n) => { if (n < r.rounds) at(r, r.wait + n * r.last - (host.now() - r.begun), () => { round(r, n + 1); say(r, "iteration", n * r.last / 1000); }); };
const stop = (r) => { for (const t of r.timers) host.clearTimer(t); r.timers = []; running.delete(r); drop(r); };
const cancel = (r) => { if (!running.has(r)) return; stop(r); const passed = Math.min(lengthIn(r), Math.max(0, (r.isPaused ? r.passed : host.now() - r.begun) - r.wait)) / 1000; host.setTimer(() => say(r, "cancel", passed), 0, false); r.shown?.cancel(); };
const pause = (r) => { nextFrame(); r.passed = host.now() - r.begun; r.isPaused = true; for (const t of r.timers) host.clearTimer(t); r.timers = []; };
const resume = (r) => { nextFrame(); r.isPaused = false; go(r); tellWatchers(); };
/** Once more from the start, after it was over or called off. */
const again = (r, isPaused) => { if (!host.isConnected(r.e)) return; r.isPaused = isPaused; host.adoptAnimation(r.shown); begin(r); };

// As objects, for `getAnimations()`

const RUN = field();
const own = (C) => class extends C {
  #mine() { const r = RUN.get(this); return r !== undefined && running.has(r) ? r : undefined; }
  get playState() { const r = this.#mine(); return r === undefined ? super.playState : r.isPaused ? "paused" : "running"; }
  get currentTime() { const r = this.#mine(); return r === undefined ? super.currentTime : r.isPaused ? r.passed : frameTime() - r.begun; }
  set currentTime(v) { const r = this.#mine(); if (r === undefined) { super.currentTime = v; return; } for (const t of r.timers) host.clearTimer(t); r.timers = []; r.passed = +v; nextFrame(); if (!r.isPaused) go(r); }
  get startTime() { const r = this.#mine(); return r === undefined ? super.startTime : r.isPaused ? null : r.begun; } set startTime(v) { const r = this.#mine(); if (r === undefined) super.startTime = v; else if (v !== null) this.currentTime = host.now() - v; }
  finish() { const r = RUN.get(this); if (r !== undefined && running.has(r)) { if (lengthIn(r) === Infinity) throw host.fault("InvalidStateError", "Failed to execute 'finish' on 'Animation': Cannot finish Animation with an infinite target effect end."); stop(r); host.setTimer(() => say(r, "end", lengthIn(r) / 1000), 0, false); } super.finish(); }
  reverse() {}
  cancel() { const r = RUN.get(this); if (r !== undefined && running.has(r)) cancel(r); else super.cancel(); }
  pause() { const r = RUN.get(this); if (r === undefined) return; if (!running.has(r)) again(r, true); else if (!r.isPaused) pause(r); } play() { const r = RUN.get(this); if (r === undefined) return; if (!running.has(r)) again(r, false); else if (r.isPaused) resume(r); }
};
const CSSTransition = { CSSTransition: class extends own(Animation) { get transitionProperty() { return RUN.get(this).name; } } }.CSSTransition, CSSAnimation = { CSSAnimation: class extends own(Animation) { get animationName() { return RUN.get(this).name; } } }.CSSAnimation;
platform(CSSTransition); platform(CSSAnimation);
const objectOf = (r) => {
  if (r.shown !== undefined) return r.shown;
  const key = r.name.replace(/-([a-z])/g, (_, c) => c.toUpperCase()), a = new (r.isAnimation ? CSSAnimation : CSSTransition)(new KeyframeEffect(r.e, r.isAnimation ? [] : [{ [key]: r.from }, { [key]: r.to }], { duration: r.last, delay: r.wait, iterations: r.rounds }));
  RUN.set(a, r); host.adoptAnimation(a); return r.shown = a;
};
const moving = () => { host.motionsAt(null); return [...running].map(objectOf); };
const scripted = { element: window.Element.prototype.getAnimations, page: window.Document.prototype.getAnimations };
def(window.Element.prototype, { getAnimations(options) { const isDeep = !!options?.subtree; return [...moving().filter((a) => { const e = a.effect.target; return e === this || isDeep && host.holds(this, e); }), ...(isDeep ? host.call(scripted.page, document).filter((a) => a.effect?.target && host.holds(this, a.effect.target)) : host.call(scripted.element, this))]; } });
def(window.Document.prototype, { getAnimations() { return [...moving(), ...host.call(scripted.page, document)]; } });
})
