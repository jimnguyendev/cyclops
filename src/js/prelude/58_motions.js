// `transitionend` and its kind.
//
// Layout holds the target value. Computed styles and layout sample transitions. Events fire at
// their times. For that somebody has to notice the change: the page is looked at a moment after it
// changed, and whenever somebody asks for a style or a place (`src/layout/motions.blood`). That
// costs time, so it begins with the first such question, or when the page listens to such an event.
// Many pages change a class first and listen then, so waiting for the listener alone is too late.
(function (host, window) {
"use strict";
const { field, def, platform, colorOf, askStyle: ask, specified, lengthOf, fontSize } = host;
const { document, Animation, KeyframeEffect } = window;
const BAR = "\u0001", END = "\u0002";

const VALUES = field(); // an element -> what its properties were at the last look
const running = new Set(); // { e, isAnimation, name, to, last, wait, rounds, begun, timers, shown }, times in milliseconds
let isLooking = false, lookedAt = -1, soon = false, cost = 0;
host.wantsLook = false;
host.onMotionHeard = () => { if (host.wantsLook) return; host.wantsLook = true; look(null); };
/** After a change, like the next picture in a browser. A page that takes long to look at is looked at less often. */
host.lookSoon = () => { if (soon) return; soon = true; host.setTimer(() => { soon = false; look(null); }, Math.max(16, Math.min(cost * 10, 500)), false); };
/** Before a script gets to know a style of `e`, or a place if there is no `e`. */
host.motionsAt = (e) => { if (!host.wantsLook) { host.wantsLook = true; look(null); } look(e); };

const look = (e) => {
  if (isLooking || e !== null && !host.isConnected(e)) return;
  isLooking = true;
  try {
    host.indexStyles(e === null ? undefined : host.rootOf(e));
    const now = host.stylesAt(); if (now === lookedAt) return;
    const start = host.now(), found = ask(host.movingAt, e === null ? undefined : e);
    if (e === null) lookedAt = now;
    if (found !== undefined) for (let i = 0; i < found.length; i += 4) compare(found[i], found[i + 1], found[i + 2], found[i + 3]);
    if (e === null) { sampleGenerated(); for (const r of [...running]) if (!host.isConnected(r.e) || !host.wasSeen(r.e)) cancel(r); cost = host.now() - start; }
  } finally { isLooking = false; }
};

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
  for (const [name, last, wait, rounds, isPaused] of motions) {
    const one = mine.find((r) => r.name === name);
    if (one !== undefined) { if (isPaused !== "" && !one.isPaused) pause(one); else if (isPaused === "" && one.isPaused) resume(one); continue; }
    if (known.includes(name)) continue;
    begin({ e, isAnimation: true, name, last: last * 1000, wait: wait * 1000, rounds: rounds === "infinite" ? Infinity : +rounds, isPaused: isPaused !== "" });
  }
  const names = new Set([...now.keys(), ...(isFirst ? [] : old?.keys() ?? [])]);
  for (const r of [...running]) if (r.e === e && !r.isAnimation && !now.has(r.name) && all === undefined) cancel(r);
  if (old === undefined) return;
  for (const name of names) {
    // What has gone out of the rules or come into them went to or came from what it is without them.
    const [to, last, wait, curve] = now.get(name) ?? (all === undefined ? [] : [specified(e, name), ...all]); if (to === undefined) continue;
    const from = old.has(name) ? old.get(name)[0] : isFirst || host.isInherited(name) ? to : host.initialOf(name), r = [...running].find((r) => r.e === e && !r.isAnimation && r.name === name);
    if (from === to || r !== undefined && r.to === to) continue;
    const current = r && sample(r, host.now());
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

// Sample numeric computed values without invalidating layout at every read.
const curves = {ease:[.25,.1,.25,1], "ease-in":[.42,0,1,1], "ease-out":[0,0,.58,1], "ease-in-out":[.42,0,.58,1]};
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
  const curve = curves[timing] ?? (/^cubic-bezier\(/.test(timing) ? timing.slice(13,-1).split(",").map(Number) : null);
  if (!curve || curve.length !== 4 || !curve.every(Number.isFinite)) return undefined;
  const bezier = (a,b,t) => 3*t*(1-t)*((1-t)*a+t*b)+t*t*t;
  let lo = 0, hi = 1;
  for (let i=0;i<18;i++) {
    const mid=(lo+hi)/2;
    if (bezier(curve[0],curve[2],mid)<x) lo=mid; else hi=mid;
  }
  return bezier(curve[1],curve[3],(lo+hi)/2);
};
// Resolve both endpoints once. A layout samples every transition at one instant.
const mix = (a,b,t) => a+(b-a)*t;
const rounded = x => +x.toFixed(5);
const rgba = text => {
  const m = /^rgba?\(([^)]+)\)$/.exec(colorOf(text));
  if (!m) return;
  const v = m[1].split(",").map(Number);
  if (v.length===3) v.push(1);
  if (v.every(Number.isFinite)) return v;
};
const components = value => {
  if (/%|\d(?:em|rem|vw|vh)\b/i.test(value)) return;
  try {
    const m = new window.DOMMatrix(value);
    const sx = Math.hypot(m.a,m.b);
    if (!sx || !m.is2D) return;
    return [m.e,m.f,Math.atan2(m.b,m.a),sx,(m.a*m.d-m.b*m.c)/sx,(m.a*m.c+m.b*m.d)/sx];
  } catch {}
};
const interpolator = ({name,from,to}) => {
  if (/color$|^(fill|stroke)$/.test(name)) {
    const a=rgba(from), b=rgba(to);
    if (!a || !b) return;
    return t=>{
      const alpha=Math.max(0,Math.min(1,mix(a[3],b[3],t)));
      const rgb=[0,1,2].map(i=>alpha ? Math.max(0,Math.min(255,Math.round(mix(a[i]*a[3],b[i]*b[3],t)/alpha))) : 0);
      return alpha===1 ? "rgb("+rgb.join(", ")+")" : "rgba("+rgb.join(", ")+", "+rounded(alpha)+")";
    };
  }
  if (name==="transform") {
    const a=components(from), b=components(to);
    if (!a || !b) return;
    if (Math.abs(b[2]-a[2])>Math.PI) b[2]+=Math.sign(a[2]-b[2])*2*Math.PI;
    return t=>{
      const [x,y,r,sx,sy,k]=a.map((v,i)=>mix(v,b[i],t)), c=Math.cos(r), s=Math.sin(r);
      return "matrix("+[c*sx,s*sx,c*k-s*sy,s*k+c*sy,x,y].map(rounded).join(", ")+")";
    };
  }
  const number=/^([+-]?(?:\d*\.)?\d+)(px|%)?$/;
  const a=number.exec(from), b=number.exec(to);
  if (!a || !b || a[2]!==b[2]) return;
  return t=>{
    let value=mix(+a[1],+b[1],t);
    if (name==="opacity") value=Math.min(1,Math.max(0,value));
    if (name==="z-index") value=Math.round(value);
    return String(rounded(value))+(a[2]||"");
  };
};
const sample = (r,now) => {
  if (!r.interpolate) return;
  const x=Math.max(0,Math.min(1,((r.isPaused?r.passed:now-r.begun)-r.wait)/r.last));
  const fraction=progress(r.timing,x);
  if (fraction!==undefined) return r.interpolate(fraction);
};
host.transitionSample = (e,name) => {
  for (const r of running) if (r.e===e && !r.isAnimation && r.name===name) return sample(r,host.now());
};
host.sampleLayout = () => {
  if (!running.size) return;
  const now=host.now();
  for (const r of running) if (r.interpolate) {
    const value=sample(r,now);
    if (value!==undefined && value!==r.sampled) host.motionValue(r.e,r.name,r.sampled=value);
  }
};
// Their times

const lengthIn = (r) => r.last === 0 || r.rounds === 0 ? 0 : r.last * r.rounds;
const say = (r, what, seconds) => { host.fire(r.e, (r.isAnimation ? "animation" : "transition") + what, { bubbles: true, pseudoElement: r.pseudo ?? "", elapsedTime: +seconds.toFixed(6), [r.isAnimation ? "animationName" : "propertyName"]: r.name, animation: objectOf(r) }, r.isAnimation ? window.AnimationEvent : window.TransitionEvent); };
const at = (r, ms, f) => { r.timers.push(host.setTimer(f, Math.max(0, ms), false)); };
const watchGone = () => { if (running.size > 0) host.lookSoon(); };
const begin = (r) => { if (!r.isAnimation && r.last>0) r.interpolate=interpolator(r); host.whenRemoved(watchGone); r.timers = []; r.passed = 0; r.hasStarted = false; running.add(r); if (!r.isAnimation) at(r, 0, () => say(r, "run", Math.max(0, -r.wait) / 1000)); if (!r.isPaused) go(r); else if (r.wait <= 0) { r.hasStarted = true; at(r, 0, () => say(r, "start", 0)); } };
/** Sets the timers for what is still to come. `passed` is how much of the whole is over. */
const go = (r) => {
  r.begun = host.now() - r.passed; const end = r.wait + lengthIn(r), early = Math.min(Math.max(0, -r.wait), lengthIn(r)) / 1000;
  if (!r.hasStarted) at(r, r.wait - r.passed, () => { r.hasStarted = true; say(r, "start", early); });
  if (r.isAnimation && r.last >= 1 && r.rounds > 1) round(r, Math.floor(Math.max(0, r.passed - r.wait) / r.last) + 1);
  if (end !== Infinity) at(r, end - r.passed, () => { stop(r); say(r, "end", lengthIn(r) / 1000); r.shown?.finish(); });
};
const round = (r, n) => { if (n < r.rounds) at(r, r.wait + n * r.last - (host.now() - r.begun), () => { round(r, n + 1); say(r, "iteration", n * r.last / 1000); }); };
const stop = (r) => { for (const t of r.timers) host.clearTimer(t); r.timers = []; if (r.sampled!==undefined) host.motionValue(r.e,r.name,""); running.delete(r); };
const cancel = (r) => { if (!running.has(r)) return; stop(r); const passed = Math.min(lengthIn(r), Math.max(0, (r.isPaused ? r.passed : host.now() - r.begun) - r.wait)) / 1000; host.setTimer(() => say(r, "cancel", passed), 0, false); r.shown?.cancel(); };
const pause = (r) => { r.passed = host.now() - r.begun; r.isPaused = true; for (const t of r.timers) host.clearTimer(t); r.timers = []; if (r.shown) r.shown.playState = "paused"; };
const resume = (r) => { r.isPaused = false; go(r); if (r.shown) r.shown.playState = "running"; };

// As objects, for `getAnimations()`

const RUN = field();
const own = (C) => class extends C {
  finish() { const r = RUN.get(this); if (r !== undefined && running.has(r)) { if (lengthIn(r) === Infinity) throw host.fault("InvalidStateError", "Failed to execute 'finish' on 'Animation': Cannot finish Animation with an infinite target effect end."); stop(r); host.setTimer(() => say(r, "end", lengthIn(r) / 1000), 0, false); } super.finish(); }
  cancel() { const r = RUN.get(this); if (r !== undefined && running.has(r)) cancel(r); else super.cancel(); }
  pause() { const r = RUN.get(this); if (r !== undefined && running.has(r) && !r.isPaused) pause(r); } play() { const r = RUN.get(this); if (r !== undefined && running.has(r) && r.isPaused) resume(r); }
};
const CSSTransition = { CSSTransition: class extends own(Animation) { get transitionProperty() { return RUN.get(this).name; } } }.CSSTransition, CSSAnimation = { CSSAnimation: class extends own(Animation) { get animationName() { return RUN.get(this).name; } } }.CSSAnimation;
platform(CSSTransition); platform(CSSAnimation);
const objectOf = (r) => {
  if (r.shown !== undefined) return r.shown;
  const key = r.name.replace(/-([a-z])/g, (_, c) => c.toUpperCase()), a = new (r.isAnimation ? CSSAnimation : CSSTransition)(new KeyframeEffect(r.e, r.isAnimation ? [] : [{ [key]: r.from }, { [key]: r.to }], { duration: r.last, delay: r.wait, iterations: r.rounds }));
  RUN.set(a, r); a.playState = r.isPaused ? "paused" : "running"; a.startTime = r.isPaused ? null : r.begun; a.currentTime = r.isPaused ? r.passed : host.now() - r.begun; return r.shown = a;
};
const moving = () => { host.motionsAt(null); return [...running].map(objectOf); };
const scripted = { element: window.Element.prototype.getAnimations, page: window.Document.prototype.getAnimations };
def(window.Element.prototype, { getAnimations(options) { const isDeep = !!options?.subtree; return [...moving().filter((a) => { const e = a.effect.target; return e === this || isDeep && host.holds(this, e); }), ...(isDeep ? host.call(scripted.page, document).filter((a) => a.effect?.target && host.holds(this, a.effect.target)) : host.call(scripted.element, this))]; } });
def(window.Document.prototype, { getAnimations() { return [...moving(), ...host.call(scripted.page, document)]; } });
})
