// Makes up programs that calculate in loops, runs them here and in Node, and compares the results.
//
//   CYCLOPS=./cyclops node tools/fuzz_loops.mjs [first seed] [last seed]
//
// What runs often becomes machine code, with a version for each kind of value it has met. So the
// programs do what upsets that: numbers that outgrow 32 bits, -0 and NaN in the middle of whole
// numbers, a variable that is a string from the hundredth turn on, objects of another shape, arrays
// with a hole, functions that call each other, functions that are made anew, objects in the making,
// many variables at once, errors that are caught. They run with `--eager`, which makes machine code from the start. A
// program that differs is cut down to its smallest form.
import { execFile } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const engine = process.env.CYCLOPS ?? "./cyclops", flags = (process.env.FLAGS ?? "--eager").split(" ").filter(Boolean);
const [first, last] = [Number(process.argv[2] ?? 1), Number(process.argv[3] ?? 400)], PER_FILE = 25;
const folder = mkdtempSync(join(tmpdir(), "loops-"));

function random(seed) {
  let a = seed * 2654435761 >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** A tree of statements: a string, or [head, statements, tail] for a block. */
function program(seed) {
  const next = random(seed), n = (k) => Math.floor(next() * k), pick = (...list) => list[n(list.length)];
  const locals = Array.from({ length: 4 + n(next() < 0.2 ? 30 : 8) }, (_, i) => "v" + i);
  let loops = 0, inner = [], trying = 0;
  /** Whether functions take the variables along, which then live in cells. */
  const takes = next() < 0.2;
  const local = () => pick(...locals, ...inner, ...inner);
  const number = () => pick(n(10), n(10), -n(5), n(1000), "2147483647", "-2147483648", "4294967295", "0.5", "1e10", "-0", "NaN", "9007199254740991", "1.5e300");
  const index = () => pick(...inner, `(${expr(1)}) & 7`, n(8), `${local()} & 15`);
  function expr(d) {
    if (d <= 0) return next() < 0.75 ? local() : `(${number()})`;
    return pick(
      () => `(${expr(d - 1)} ${pick("+", "-", "*", "+", "-", "/", "%")} ${expr(d - 1)})`,
      () => `(${expr(d - 1)} ${pick("&", "|", "^", "<<", ">>", ">>>")} ${expr(d - 1)})`,
      () => `(${expr(d - 1)} ${pick("|", ">>>", "&")} ${pick(0, 0, 255, 65535, 1)})`,
      () => `(${expr(d - 1)} % ${1 + n(100)})`,
      () => `(${expr(d - 1)} ${pick("<", "<=", ">", ">=", "==", "!=", "===", "!==")} ${expr(d - 1)} ? ${expr(d - 1)} : ${expr(d - 1)})`,
      () => `(${expr(d - 1)} ${pick("&&", "||", "??")} ${expr(d - 1)})`,
      () => `(${pick("- ", "~", "!", "+ ")}${expr(d - 1)})`,
      () => `${pick("A", "B", "U8", "I32", "U32", "F64", "I8", "U16", "F32")}[${index()}]`,
      () => `${pick("P", "Q", "R")}.${pick("a", "b", "c")}`,
      () => `Math.${pick("floor", "abs", "sqrt", "ceil", "trunc")}(${expr(d - 1)})`,
      () => `Math.${pick("min", "max", "imul")}(${expr(d - 1)}, ${expr(d - 1)})`,
      () => `${pick("f0", "f1", "f2", "f3")}(${expr(d - 1)}, ${expr(d - 1)})`,
      () => `${pick("P", "Q", "Q", "R")}.${pick("both", "c2")}`, () => `${pick("P", "Q")}.${pick("m", "n")}(${expr(d - 1)})`,
      () => `f1.call(${pick("null", "P")}, ${expr(d - 1)}, ${expr(d - 1)})`,
      () => `(typeof ${local()} === ${pick('"number"', '"string"')} ? ${expr(d - 1)} : ${expr(d - 1)})`,
      () => pick("g0", "g1", "c0", "A.length", "U8.length", "'abc'.length"),
      () => `H[${n(4)}].${pick("up", "in", "deep", "add")}(${expr(d - 1)})`, () => `H[${local()} & 3].${pick("get()", "up(1)", "in(2)", "deep(3)", "now", "far")}`, () => `J[${index()} % 3 | 0]?.(${expr(d - 1)})`,
      () => `sum({ a: ${expr(d - 1)}, b: ${expr(d - 1)}, c: { d: ${expr(d - 1)}, e: ${expr(d - 1)} }, name: ${local()} })`, () => `[${expr(d - 1)}, ${expr(d - 1)}, ${local()}][${n(4)}]`,
      () => `new V(${expr(d - 1)}, ${expr(d - 1)})${pick(".x", ".turn().y", ".list[1]", ".length")}`, () => `(${pick("P", "new V(1, 2)", local())} instanceof ${pick("K", "V", "Object")} ? ${expr(d - 1)} : 1)`,
      () => (takes ? `((q) => q + ${local()})(${expr(d - 1)})` : `make(${expr(d - 1)}).get()`),
    )();
  }
  function statement(d) {
    return pick(
      () => `${pick(...locals)} = ${expr(2)};`, () => `${pick(...locals)} = ${expr(2)};`, () => `${pick(...locals)} = ${expr(3)};`,
      // Everything at once is in the making here, which is more than there are registers.
      () => { const whole = () => `(${local()} ${pick("|", "^", "&")} ${local()})`, nest = (k) => k ? `(${whole()} + ${nest(k - 1)})` : expr(1); return `${pick(...locals)} = sum({ a: ${nest(n(10))}, b: ${nest(n(4))}, c: { d: ${nest(4 + n(9))}, e: [${whole()}, ${whole()}, ${nest(n(9))}][${n(3)}] }, name: ${expr(1)} });`; },
      () => `${pick(...locals)} ${pick("+=", "-=", "^=", "|=", "*=", ">>>=")} ${expr(1)};`,
      () => `${pick(...locals)}${pick("++", "--")};`,
      () => `${pick(...locals)} = (${pick(...locals)} + ${expr(1)}) | 0;`,
      () => `${pick("A", "B", "U8", "I32", "U32", "F64", "I8", "U16", "F32", "C8")}[${index()}] = ${expr(1)};`,
      () => `${pick("P", "Q", "R")}.${pick("a", "b", "c")} ${pick("=", "+=")} ${expr(1)};`,
      () => `${pick("g0", "g1", "c0")} = ${expr(1)};`, () => `H[${index()} & 3] = make(${expr(1)});`,
      () => [`if (${expr(1)})`, block(d - 1)], () => [`if (${expr(1)})`, block(d - 1)],
      () => { trying++; const inside = block(d - 1); trying--; const spare = () => `${pick(...locals)} ${pick("=", "+=")} ${expr(1)};`; return ["try", inside, pick(`catch (e) { ${pick(...locals)} = e; }`, `catch { ${spare()} }`, `catch (e) { ${spare()} } finally { ${spare()} }`, trying ? `finally { ${spare()} }` : `catch {} finally { ${spare()} }`)]; },
      () => (trying ? pick(`risk(${expr(1)});`, `${pick(...locals)} = risk(${expr(2)});`, `if (${expr(1)}) throw ${n(9)};`) : `${pick(...locals)} = ${expr(2)};`),
      () => (loops < 5 && d > 0 ? [`for (const o${loops++} of [${expr(1)}, ${expr(0)}, ${n(9)}])`, [`${pick(...locals)} += o${loops - 1};`, ...block(d - 1), ...(n(2) ? [`if (${expr(1)}) ${pick("break", "continue")};`] : [])]] : `${pick(...locals)} |= ${n(9)};`),
      () => (d > 0 && loops < 5 ? loop(d - 1) : `${pick(...locals)} = ${expr(1)};`),
      () => (inner.length ? `if (${inner.at(-1)} ${pick("===", ">")} ${n(40)}) ${pick("continue", "break", `${pick(...locals)} = "s" + ${n(3)}`, `${pick(...locals)} = null`, `${pick(...locals)} = undefined`, `${pick(...locals)} = 0.25`, "P = { b: 1, a: 2, c: 3, m: P.m, n: P.n }", `Q.x${n(5)} = 1`, "delete A[3]", "A.push(1)", "K.prototype.n = f0", "f2 = f0")};` : ";"),
    )();
  }
  const block = (d) => Array.from({ length: 1 + n(3) }, () => statement(d));
  function loop(d) {
    const i = "i" + loops++; inner.push(i);
    const made = [pick(`for (let ${i} = 0; ${i} < ${3 + n(30)}; ${i}++)`, `for (let ${i} = ${3 + n(30)}; ${i}--;)`, `for (let ${i} = 0; ${i} < A.length; ${i} += ${1 + n(3)})`, `for (var ${i} = ${n(5)}; ${i} <= ${10 + n(50)}; ${i} = ${i} + 1)`), block(d)];
    inner.pop(); return made;
  }
  return { locals: locals.map((v) => `let ${v} = ${number()};`), body: [...block(1), loop(2), ...block(1), loop(2), ...block(0)], names: locals };
}

const write = (s) => typeof s === "string" ? s : `${s[0]} { ${s[1].map(write).join(" ")} } ${s[2] ?? ""}`;
const HEAD = `var g0 = 1, g1 = 0.5; let c0 = 3; const A = [1, 2, 3, 4, 5, 6, 7, 8], B = [0.5, 1, -1, 2147483647, NaN, 0, 1e9, 3], U8 = new Uint8Array(16), I8 = new Int8Array(16), I32 = new Int32Array(16), U32 = new Uint32Array(16), F64 = new Float64Array(16), F32 = new Float32Array(16), U16 = new Uint16Array(16), C8 = new Uint8ClampedArray(16);
class K { constructor(a) { this.a = a; this.b = 2; this.c = 0.5; } m(x) { return this.a + x; } n(x) { this.b = x; return this.c; } get both() { return this.a + this.b; } get c2() { let s = 0; for (let i = 0; i < 3; i++) s += this.c; return s; } }
/** Many functions with the same code, that differ in what they took along. */
const make = (k) => { let n = k, s = 0; return { up: (x) => { n = (n + x) | 0; return n; }, get: () => n, get now() { return n + s; }, get far() { return this.now * 2; }, in(x) { s += x; return super.valueOf === Object.prototype.valueOf ? s : 0; }, deep: (x) => ((y) => y + n + s)(x), add(x) { return this.get() + x; } }; };
const H = [make(1), make(2), make(0.5), make(-3)], J = [1, 2, 3].map((k) => function self(x) { return x > 5 && x < 50 ? self(x - 5) + k : k; });
function V(x, y) { this.x = x; this.y = y; this.length = 2; this.list = new Array(2); this.list[1] = x; } V.prototype.turn = function () { return new V(this.y, this.x); }; const sum = (o) => o.a + o.b + o.c.d + o.c.e + o.name;
function risk(x) { if ((x & 7) === 3) throw x & 15; return x; } let P = new K(1), Q = new K(7), R = { a: 1, b: 2, c: 3 };
function f0(a, b) { return a + b; } function f1(a, b) { if (a > b) return a; return b | 0; } let f2 = function (a, b) { let s = a; for (let i = 0; i < 3; i++) s = (s + b) | 0; return s; }; const f3 = (a, b) => f0(a, 1) - f1(b, a);
const show = (v) => Object.is(v, -0) ? "-0" : typeof v === "string" ? JSON.stringify(v.length > 50 ? v.slice(0, 50) + v.length : v) : typeof v === "object" && v ? "O" : typeof v === "function" ? "F" : String(v);`;
const text = (programs) => `globalThis.out = [];\n${programs.map((p) => `{ const run = new Function(${JSON.stringify(`${HEAD}\nfunction work() {\n${p.locals.join(" ")}\n${p.body.map(write).join("\n")}\nreturn [${p.names.join()}].map(show).join();\n}\nconst log = []; for (let k = 0; k < 6; k++) { try { log.push(work()); } catch (e) { log.push(e.name); } }\nreturn log.concat([g0, g1, c0, P.a, P.b, P.c, Q.a, Q.b, R.a, R.b, R.c].map(show), [A, B, U8, I8, I32, U32, F64, F32, U16, C8].map((l) => Array.from(l, show).join())).join("\\n");`)}); try { out.push(run()); } catch (e) { out.push("!! " + e.name); } }`).join("\n")}\nout.join("\\n=====\\n")`;

let files = 0;
const run = (command, args, timeout) => new Promise((done) => execFile(command, args, { timeout, maxBuffer: 1 << 27 }, (error, out) => done(error && (!out || error.signal === "SIGSEGV" || error.signal === "SIGTRAP") ? `crash: ${error.signal ?? error.code}` : out.trimEnd())));
async function both(programs) {
  const file = join(folder, `p${files++}.js`), source = text(programs), limit = programs.length > 1 ? 10_000 : 1500;
  writeFileSync(file, source); writeFileSync(file + ".node.js", `console.log((0, eval)(${JSON.stringify(source)}))`);
  const [here, node] = await Promise.all([run(engine, ["js", ...flags, file], limit), run(process.execPath, [file + ".node.js"], limit)]);
  return [here.replace(/^=> /, "").split("\n=====\n"), node.split("\n=====\n")];
}
const differs = async (p) => { const [here, node] = await both([p]); return here[0] !== node[0] && !node[0].startsWith("crash") ? [here[0], node[0]] : null; };

/** Leaves out one statement after the other, as long as the result still differs. */
async function smallest(p) {
  let result = await differs(p); if (!result) return null;
  for (let again = true, tries = 0; again && tries < 4; tries++) {
    again = false;
    const visit = async (list) => {
      for (let i = 0; i < list.length; ) {
        const [gone] = list.splice(i, 1), r = await differs(p);
        if (r) { result = r; again = true; continue; }
        if (typeof gone !== "string") {
          list.splice(i, 0, ...gone[1]); const s = await differs(p);
          if (s) { result = s; again = true; continue; }
          list.splice(i, gone[1].length);
        }
        list.splice(i, 0, gone); if (typeof gone !== "string") await visit(gone[1]); i++;
      }
    };
    await visit(p.body);
  }
  return { p, here: result[0].split("\n"), node: result[1].split("\n") };
}

const wrong = [], starts = []; for (let s = first; s <= last; s += PER_FILE) starts.push(s);
await Promise.all(Array.from({ length: Number(process.env.JOBS ?? 3) }, async () => {
  for (let from; (from = starts.shift()) !== undefined;) {
    const seeds = Array.from({ length: Math.min(PER_FILE, last - from + 1) }, (_, i) => from + i), [here, node] = await both(seeds.map(program));
    // One that runs without end takes the others of its file with it, so they get a run of their own.
    if (here[0].startsWith("crash") || node[0].startsWith("crash") || here.length !== node.length) { for (const seed of seeds) if (await differs(program(seed))) wrong.push(seed); continue; }
    seeds.forEach((seed, i) => { if (here[i] !== node[i]) wrong.push(seed); });
  }
}));
wrong.sort((a, b) => a - b);
console.log(`${last - first + 1 - wrong.length}/${last - first + 1} programs calculate the same here and in Node${wrong.length ? `; wrong: ${wrong.slice(0, 20)}` : ""}`);
for (const seed of wrong.slice(0, Number(process.env.SHOW ?? 3))) {
  const found = await smallest(program(seed));
  if (!found) { console.log(`\nseed ${seed}: only differs together with others`); continue; }
  const used = JSON.stringify(found.p.body);
  console.log(`\nseed ${seed}:\n  ${found.p.locals.filter((l) => used.includes(l.split(" ")[1])).join(" ")}\n  ${found.p.body.map(write).join("\n  ")}`);
  if (found.here[0].startsWith("crash")) { console.log(`  ${found.here[0]}`); continue; }
  found.node.forEach((line, i) => { if (line !== found.here[i]) console.log(`  line ${i}\n    here ${found.here[i]?.slice(0, 200)}\n    node ${line.slice(0, 200)}`); });
}
// A small function called from 600 places gets a version for each. Making them must not take longer
// than running them: it once took minutes, because each new one was compared with copies of all.
{
  const calls = (f) => Array.from({ length: 10 }, (_, k) => `p = put(a, x + ${k + f}, p & 31);`).join(" "), names = Array.from({ length: 60 }, (_, f) => "f" + f);
  const file = join(folder, "places.js"), text = `function put(a, v, at) { for (let i = 0; i < 4; i++) a[at + i] = v >>> (8 * i) & 255; return at + 4; }
    const a = new Uint8Array(64); let n = 0; ${names.map((name, f) => `function ${name}(x) { let p = 0; ${calls(f)} return p; }`).join("\n")}
    for (let r = 0; r < 400; r++) { ${names.map((name) => `n += ${name}(r);`).join(" ")} } console.log(n, a.join());`;
  writeFileSync(file, text);
  const run = (command, args) => new Promise((done) => execFile(command, args, { timeout: 5000 }, (error, out) => done(error?.killed ? "took more than 5 s" : out.split("\n")[0])));
  const [here, node] = await Promise.all([run(engine, ["js", "--console", file]), run(process.execPath, [file])]);
  if (here !== node) { wrong.push("places"); console.log(`a function called from 600 places: here ${here.slice(0, 80)}, node ${node.slice(0, 80)}`); }
}
// Programs for what no chance would put together.
for (const name of readdirSync(new URL("loops/", import.meta.url))) {
  const file = new URL(`loops/${name}`, import.meta.url).pathname;
  const run = (command, args) => new Promise((done) => execFile(command, args, { timeout: 20000 }, (error, out) => done(error?.killed ? "took more than 20 s" : error?.signal ? `crash: ${error.signal}` : out.replace(/^=> undefined\n/m, "").trimEnd())));
  const [node, ...here] = await Promise.all([run(process.execPath, [file]), ...[["--eager"], ["--eager", "--cramped"], ["--interpret"]].map((how) => run(engine, ["js", ...how, "--console", file]))]);
  for (const out of here) if (out !== node) {
    let at = 0; while (out[at] === node[at]) at++;
    wrong.push(name); console.log(`${name}: here ${out.slice(at, at + 200)}, node ${node.slice(at, at + 200)}`);
  }
}
// Without machine code everything above would come out right as well, only slowly. Where objects and
// strings are in memory is measured, and what else is there differs from run to run, so look often.
if (process.arch === "arm64") {
  const file = join(folder, "turns.js"); writeFileSync(file, "let s = 0; for (let i = 0; i < 3e6; i++) s = s + i | 0; console.log(s);");
  const time = (...how) => new Promise((done) => { const from = performance.now(); execFile(engine, ["js", ...how, file], () => done(performance.now() - from)); });
  const slow = await time("--interpret"), times = []; for (let i = 0; i < 20; i++) times.push(await time());
  if (Math.max(...times) > slow / 2) { wrong.push("turns"); console.log(`no machine code: a loop takes ${times.map(Math.round)} ms, and ${Math.round(slow)} in the interpreter`); }
}
rmSync(folder, { recursive: true });
process.exit(wrong.length ? 1 : 0);
