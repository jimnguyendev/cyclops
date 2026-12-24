// Makes up random programs, runs them here and in Node, and compares what they print.
//
//   CYCLOPS=./cyclops-js node tools/fuzz_js.mjs [first seed] [last seed]
//
// CYCLOPS is a command that runs a file with JavaScript. A seed always gives the same program. The
// programs are about what an engine gets wrong when it is made faster: objects that gain, lose and
// change properties in every order, prototypes that change after they were used, getters, frozen
// objects, arrays with holes, classes, closures and loops that run often enough to be remembered.
// A program that differs is cut down to the smallest one that still does.
import { execFile } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const engine = process.env.CYCLOPS ?? "./cyclops-js";
const [first, last] = [Number(process.argv[2] ?? 1), Number(process.argv[3] ?? 200)];
const folder = mkdtempSync(join(tmpdir(), "fuzz-"));
const PER_FILE = 40;

function random(seed) {
  let a = seed * 2654435761 >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A list of lines; each stands alone, so any of them can be left out. */
function program(seed) {
  const next = random(seed);
  const n = (k) => Math.floor(next() * k);
  const pick = (...list) => list[n(list.length)];
  const obj = () => "o" + n(6);
  const key = () => pick("a", "b", "c", "d", "e", "name", "length", "value", "constructor", "toString", "x" + n(90), "1", "7", "02");
  const at = () => (next() < 0.7 ? `[${JSON.stringify(key())}]` : `[${pick("s0", "s1", n(5), "'a' + " + n(3))}]`);
  const value = () => pick(n(100), `"${pick("p", "q", "")}${n(9)}"`, "null", "undefined", "true", "-0", "NaN", "1.5", obj(), `[${n(9)}, , ${n(9)}]`, `() => ${n(50)}`, `{ a: ${n(9)}, b: ${n(9)} }`);
  const call = (body) => `t(() => { ${body} });`;
  const lines = [];
  const kinds = [
    () => call(`${obj()}${at()} = ${value()};`),
    () => call(`${obj()}${at()} = ${value()};`),
    () => call(`return ${obj()}${at()};`),
    () => call(`return delete ${obj()}${at()};`),
    () => call(`const q = ${obj()}, r = ${obj()}; Object.setPrototypeOf(q, r);`),
    () => call(`Object.setPrototypeOf(${obj()}, ${pick("null", "Object.prototype", "Array.prototype", "K0.prototype", "[4, 5, 6]")});`),
    () => call(`Object.defineProperty(${obj()}, ${JSON.stringify(key())}, { value: ${value()}, writable: ${pick(true, false)}, enumerable: ${pick(true, false)}, configurable: ${pick(true, true, false)} });`),
    () => call(`Object.defineProperty(${obj()}, ${JSON.stringify(key())}, { get() { return "g" + typeof this; }, ${pick("", "set(v) { log.push('set ' + show(v)); },")} enumerable: ${pick(true, false)}, configurable: true });`),
    () => call(`Object.${pick("freeze", "seal", "preventExtensions")}(${obj()});`),
    () => `${obj()} = ${pick("{}", "{ a: 1, b: 2 }", "{ b: 2, a: 1 }", "{ a: 1, b: 2, c: 3 }", "[1, 2, 3]", "[]", "Object.create(o1)", "Object.create(null)", "new K0(3)", "new K1(4)", "function f(a, b) {}", "(() => 1)", "new Map([[1, 2]])", "{ ...o2 }", "{ ...o3, a: 9 }", "Object.assign({}, o4)", "K1", "new Proxy(o2, {})", "{ get a() { return this.b; }, b: 5 }", "{ __proto__: o0, z: 1 }", "Object.fromEntries(Object.entries(o5))")};`,
    () => call(`for (let i = 0; i < ${pick(5, 20, 100)}; i++) ${obj()}["k" + i] = i;`),
    () => call(`for (let i = 0; i < ${pick(5, 20, 100)}; i += ${pick(1, 2, 3)}) delete ${obj()}["k" + i];`),
    () => call(`let s = ""; for (const q of [o0, o1, o2, o3, o4, o5, o0, o1]) s += short(q.${pick("a", "b", "c", "name", "length", "value")}) + ","; return s;`),
    () => call(`for (const q of [o0, o1, o2, o3, o4, o5]) q.${pick("a", "b", "c", "d", "x1")} = ${n(50)};`),
    () => call(`let s = ""; for (let i = 0; i < 4; i++) { s += short(${obj()}.b); ${pick(`Object.prototype.b = i;`, `K0.prototype.b = i;`, `o0.b = i;`, `delete o1.b;`, `o2.b = i;`)} } delete Object.prototype.b; delete K0.prototype.b; return s;`),
    () => call(`return JSON.stringify(${obj()});`),
    () => call(`return Object.${pick("keys", "getOwnPropertyNames")}(${obj()}).join();`),
    () => call(`return show(Object.getOwnPropertyDescriptor(${obj()}, ${JSON.stringify(key())}));`),
    () => call(`const l = []; for (const k in ${obj()}) l.push(k); return l.join();`),
    () => call(`return ${JSON.stringify(key())} in ${obj()} && Object.hasOwn(${obj()}, ${JSON.stringify(key())});`),
    () => call(`return [Object.isFrozen(${obj()}), Object.isSealed(${obj()}), Object.isExtensible(${obj()})].join();`),
    () => call(`K0.prototype[${JSON.stringify(key())}] = ${pick(n(9), "function () { return this.a; }")};`),
    () => call(`return ${obj()}.${pick("m", "n", "a", "toString", "hasOwnProperty")}(${pick("", "'a'", 1)});`),
    () => call(`const { a, b: { c } = {}, ...rest } = ${obj()}; return show([a, c, rest]);`),
    () => call(`${pick("g0", "g1", "v0")} = ${value()}; globalThis.${pick("g0", "g1")} = ${n(99)}; return show([typeof g0, typeof g1, v0, globalThis.v0]);`),
    () => call(`return show([g0, globalThis.g0, delete globalThis.g0, typeof g0]);`),
    () => call(`${obj()}.${pick("a", "b", "count")}${pick("++", " += 'z'", " ??= 5", " ||= 6", "--")};`),
    () => call(`${obj()}.push?.(${value()}, ${value()});`),
    () => call(`return show([...(${obj()}[Symbol.iterator] ? ${obj()} : [])]);`),
    () => call(`const f = ((x) => () => x++)(${n(9)}); f(); f(); return f() + [3, 1, 2].sort().join("");`),
    () => call(`w.set(${obj()}, ${value()}); return show(w.get(${obj()}));`),
    () => call(`return Reflect.set(${obj()}, ${JSON.stringify(key())}, ${n(9)}, ${obj()});`),
  ];
  for (let i = 0; i < 24; i++) lines.push(kinds[n(kinds.length)]());
  return lines;
}

const HEAD = `"use strict-not"; const s0 = Symbol("s0"), s1 = Symbol("s1"), w = new WeakMap(); let log = [];
const short = (v) => typeof v === "object" && v !== null ? "O" : typeof v === "function" ? "F" : typeof v === "symbol" ? "S" : Object.is(v, -0) ? "-0" : String(v);
const show = (v, d = 0) => { if (typeof v !== "object" || v === null) return short(v); if (d > 2) return "..."; if (Array.isArray(v)) return "[" + Array.from(v, (x) => show(x, d + 1)).join() + "]";
  return "{" + Reflect.ownKeys(v).map((k) => { const p = Object.getOwnPropertyDescriptor(v, k); return String(k) + (p.writable ? "w" : "") + (p.enumerable ? "e" : "") + (p.configurable ? "c" : "") + ":" + (p.get || p.set ? "G" : show(p.value, d + 1)); }).join() + "}"; };
const t = (f) => { let r; try { r = short(f()); } catch (e) { r = "! " + (e?.name ?? e); } log.push(r); };
class K0 { constructor(a) { this.a = a; this.b = 2; } m() { return "m" + short(this.a); } get size() { return 7; } }
class K1 extends K0 { #p = 1; static z = 3; constructor(a) { super(a); this.c = a; } n() { return this.#p++ + short(super.m()); } }
let o0 = {}, o1 = { a: 1 }, o2 = { a: 1, b: 2 }, o3 = [1, 2, 3], o4 = new K0(1), o5 = new K1(2); var v0 = 0;
`;
const TAIL = `t(() => [o0, o1, o2, o3, o4, o5].map((o) => { try { return show(o); } catch (e) { return e.name; } }).join(" | "));`;

/** All programs of a file run after each other, each in a function so that they do not meet. */
const text = (programs) => "globalThis.out = [];\n" + programs.map((lines) => `{ const run = new Function(${JSON.stringify(HEAD + lines.join("\n") + "\n" + TAIL + '\ndelete globalThis.g0; delete globalThis.g1; return log.join("\\n");')}); let r; try { r = run(); } catch (e) { r = "!! " + e.name; } for (const k of ["b"]) delete Object.prototype[k]; out.push(r); }`).join("\n") + "\nout.join('\\n=====\\n')";

let files = 0;
function run(command, args) {
  return new Promise((done) => execFile(command, args, { timeout: 4000, maxBuffer: 1 << 26 }, (error, stdout) => done(error && !stdout ? `crash: ${error.signal ?? error.code}` : stdout.trimEnd())));
}
async function both(programs) {
  const file = join(folder, `p${files++}.js`);
  const source = text(programs);
  writeFileSync(file, source);
  writeFileSync(file + ".node.js", `const print = console.log; print((0, eval)(${JSON.stringify(source)}))`);
  const [here, node] = await Promise.all([run(engine, [file]), run(process.execPath, [file + ".node.js"])]);
  return [here.replace(/^=> /, "").split("\n=====\n"), node.split("\n=====\n")];
}
const differs = async (lines) => { const [here, node] = await both([lines]); return here[0] !== node[0] ? [here[0], node[0]] : null; };

async function smallest(lines) {
  let result = await differs(lines);
  if (!result) return null;
  for (let size = lines.length >> 1; size >= 1; size >>= 1) {
    for (let from = 0; from < lines.length; ) {
      const fewer = [...lines.slice(0, from), ...lines.slice(from + size)];
      const again = await differs(fewer);
      if (again) { lines = fewer; result = again; } else from += size;
    }
  }
  return { lines, here: result[0], node: result[1] };
}

const wrong = [];
const starts = [];
for (let s = first; s <= last; s += PER_FILE) starts.push(s);
await Promise.all(Array.from({ length: 3 }, async () => {
  while (starts.length) {
    const from = starts.shift();
    const seeds = Array.from({ length: Math.min(PER_FILE, last - from + 1) }, (_, i) => from + i);
    const [here, node] = await both(seeds.map(program));
    // One that crashes takes the others of its file with it, so they get a run of their own.
    if (here[0].startsWith("crash")) {
      for (const seed of seeds) if (await differs(program(seed))) wrong.push(seed);
      continue;
    }
    seeds.forEach((seed, i) => { if (here[i] !== node[i]) wrong.push(seed); });
  }
}));
wrong.sort((a, b) => a - b);
console.log(`${last - first + 1 - wrong.length}/${last - first + 1} programs do the same here and in Node`);
for (const seed of wrong.slice(0, Number(process.env.SHOW ?? 6))) {
  const found = await smallest(program(seed));
  if (!found) { console.log(`\nseed ${seed}: only differs together with others`); continue; }
  const [a, b] = [found.here.split("\n"), found.node.split("\n")];
  const line = a.findIndex((x, i) => x !== b[i]);
  console.log(`\nseed ${seed}\n${found.lines.map((l) => "  " + l).join("\n")}\n  here: ${a[line]?.slice(0, 300)}\n  node: ${b[line]?.slice(0, 300)}`);
}
if (wrong.length > 6) console.log(`\nseeds that differ: ${wrong.slice(0, 60).join(" ")}`);
process.exitCode = wrong.length ? 1 : 0;
