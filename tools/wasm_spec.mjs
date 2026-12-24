// Runs the official WebAssembly test suite (https://github.com/WebAssembly/testsuite).
//
//   npm install wabt                      somewhere, to read the text format
//   node tools/wasm_spec.mjs <testsuite> <folder with node_modules> [part of a name] [--list] [--node]
//
// Each .wast file becomes one script that checks itself. --node runs the scripts in Node, which
// shows what is wrong with this tool rather than with cyclops. CYCLOPS names the program.
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const args = process.argv.slice(2), flag = (f) => args.includes(f), [suite, modules, part = ""] = args.filter((a) => !a.startsWith("--"));
if (!modules) { console.error("usage: node tools/wasm_spec.mjs <testsuite> <folder with node_modules> [part of a name] [--list] [--node]"); process.exit(2); }
const wabt = await createRequire(join(resolve(modules), "x.js"))("wabt")();
const FEATURES = { exceptions: false, mutable_globals: true, sat_float_to_int: true, sign_extension: true, simd: true, threads: false, multi_value: true, tail_call: true, bulk_memory: true, reference_types: true, extended_const: true };
/** What cyclops leaves out: more than one memory, 64-bit memories, typed references, garbage collection. */
const LEFT_OUT = /(64|^address0|^align0|^array|^binary0|^br_on|^call_ref|^data[01_]|^elem0|^exports0|^extern\.|^float_\w+[01]\.|^i31|^imports[0-9]|^inline-module|^instance|^linking[0-9]|^load[0-9]|^local_init|^memory-multi|^memory_\w+[0-9]\.|^memory_size_import|^ref\.|^ref_(as|cast|eq|test)|^relaxed|^i8x16_relaxed|^i16x8_relaxed|^i32x4_relaxed|^return_call_ref|^simd_memory-multi|^start0|^store[0-9]|^struct|^sub|^table-sub|^throw|^traps0|^try|^tag|^type-(canon|equivalence|rec|subtyping)|^unreached-valid|^id\.|^annotations|^memory_\w*mixed)/;
const names = readdirSync(suite).filter((n) => n.endsWith(".wast") && !LEFT_OUT.test(n) && n.includes(part)).sort();

// The text format, as far as the commands around the modules need it

const read = (text) => {
  let i = 0;
  const skip = () => { for (;;) { while (/\s/.test(text[i] ?? "")) i++; if (text.startsWith(";;", i)) { while (i < text.length && text[i] !== "\n") i++; } else if (text.startsWith("(;", i)) { let d = 0; do { if (text.startsWith("(;", i)) { d++; i += 2; } else if (text.startsWith(";)", i)) { d--; i += 2; } else i++; } while (d > 0); } else return; } };
  const string = () => {
    const out = []; i++;
    while (text[i] !== '"') {
      if (text[i] !== "\\") { const c = String.fromCodePoint(text.codePointAt(i)); out.push(...Buffer.from(c)); i += c.length; continue; }
      const c = text[++i];
      if (c === "u") { const m = /^u\{([0-9a-fA-F_]+)\}/.exec(text.slice(i, i + 20)); out.push(...Buffer.from(String.fromCodePoint(parseInt(m[1].replaceAll("_", ""), 16)))); i += m[0].length; }
      else if (/[0-9a-fA-F]/.test(c) && /[0-9a-fA-F]/.test(text[i + 1])) { out.push(parseInt(text.slice(i, i + 2), 16)); i += 2; }
      else { out.push({ t: 9, n: 10, r: 13 }[c] ?? c.charCodeAt(0)); i++; }
    }
    i++; return { bytes: out };
  };
  const form = () => {
    skip();
    if (text[i] === '"') return string();
    if (text[i] !== "(") { const from = i; while (i < text.length && !/[\s()";]/.test(text[i])) i++; if (i === from) i++; return text.slice(from, i); }
    const from = i++, list = [];
    for (;;) { skip(); if (text[i] === ")") { i++; list.text = text.slice(from, i); return list; } if (i >= text.length) throw new Error("no end"); list.push(form()); }
  };
  const forms = [];
  for (skip(); i < text.length; skip()) forms.push(form());
  return forms;
};

/** The nearest number with `bits` of mantissa, by the rules of the standard. */
const float = (t, bits) => {
  t = t.replaceAll("_", "");
  if (/nan/.test(t)) return "NaN";
  if (/inf/.test(t)) return t.startsWith("-") ? "-Infinity" : "Infinity";
  const hex = /^([+-]?)0x([0-9a-f]*)\.?([0-9a-f]*)(?:p([+-]?\d+))?$/i.exec(t);
  if (!hex) { const n = Number(t.replace(/^\+/, "")); return bits === 24 ? show(Math.fround(n)) : show(n); }
  let m = BigInt("0x" + (hex[2] + hex[3] || "0")), e = Number(hex[4] ?? 0) - 4 * hex[3].length;
  const size = m.toString(2).length, low = bits === 24 ? -149 : -1074, drop = Math.max(size - bits, low - e, 0);
  if (m !== 0n && drop > 0) { const half = 1n << BigInt(drop - 1), rest = m & ((1n << BigInt(drop)) - 1n); m >>= BigInt(drop); if (rest > half || (rest === half && m & 1n)) m++; e += drop; }
  let n = Number(m); while (e > 0) { const s = Math.min(e, 1000); n *= 2 ** s; e -= s; } while (e < 0) { const s = Math.min(-e, 1000); n *= 2 ** -s; e += s; }
  return show(hex[1] === "-" ? -n : n);
};
const show = (n) => Object.is(n, -0) ? "-0" : String(n);
const whole = (t, bits) => { t = t.replaceAll("_", ""); const minus = t.startsWith("-"), n = BigInt(t.replace(/^[+-]/, "")); return BigInt.asIntN(bits, minus ? -n : n); };
const value = (f) => {
  switch (f[0]) {
    case "i32.const": return `${whole(f[1], 32)}`;
    case "i64.const": return `${whole(f[1], 64)}n`;
    case "f32.const": return float(f[1], 24);
    case "f64.const": return float(f[1], 53);
    case "ref.null": return "null";
    case "ref.extern": return f[1] === undefined ? "ANY" : `ext(${f[1]})`;
    case "ref.func": return "FUNC";
    case "v128.const": return null;
    default: return null;
  }
};
const quote = (s) => JSON.stringify(s), name = (s) => quote(Buffer.from(s.bytes).toString());

// Vectors cannot go through JavaScript, so a module of its own makes the call and compares.

const LANES = { i8x16: ["i32", 16], i16x8: ["i32", 8], i32x4: ["i32", 4], i64x2: ["i64", 2], f32x4: ["f32", 4], f64x2: ["f64", 2] };
const hasVector = (forms) => forms.some((f) => f[0] === "v128.const" || (f[0] === "either"));
const vectorCheck = (call, expected) => {
  const types = [], pushes = [];
  for (const a of call.slice(call[1].bytes ? 2 : 3)) { types.push(a[0].split(".")[0]); pushes.push(a.text); }
  const results = expected.map((e) => e[0].split(".")[0]);
  let code = "", k = 0;
  for (let i = expected.length - 1; i >= 0; i--) {
    const e = expected[i], type = results[i];
    code += `(local.set $r${i})`;
    if (type !== "v128") {
      const nan = /nan/.test(e[1]);
      code += nan ? `(if (${type}.eq (local.get $r${i}) (local.get $r${i})) (then (return (i32.const 0))))` : type[0] === "f" ? `(if (i${type.slice(1)}.ne (i${type.slice(1)}.reinterpret_${type} (local.get $r${i})) (i${type.slice(1)}.reinterpret_${type} ${e.text})) (then (return (i32.const 0))))` : `(if (${type}.ne (local.get $r${i}) ${e.text}) (then (return (i32.const 0))))`;
      continue;
    }
    const shape = e[1], [scalar, count] = LANES[shape];
    for (let n = 0; n < count; n++) {
      const get = `(${shape}.extract_lane${count >= 8 ? "_u" : ""} ${n} (local.get $r${i}))`, lit = e[2 + n];
      if (/nan/.test(lit)) code += `(if (${scalar}.eq ${get} ${get}) (then (return (i32.const 0))))`;
      else { const as = scalar[0] === "f" ? (x) => `(i${scalar.slice(1)}.reinterpret_${scalar} ${x})` : (x) => x, mask = count === 16 ? 255n : count === 8 ? 65535n : null; code += `(if (i${scalar.slice(1)}.ne ${as(get)} ${as(`(${scalar}.const ${mask === null ? lit : whole(lit, 64) & mask})`)}) (then (return (i32.const 0))))`; }
    }
    k++;
  }
  const text = `(module (import "m" "f" (func $f (param ${types.join(" ")}) (result ${results.join(" ")}))) (func (export "check") (result i32) ${results.map((t, i) => `(local $r${i} ${t})`).join(" ")} ${pushes.join(" ")} (call $f) ${code} (i32.const 1)))`;
  return binary(text);
};

const binary = (text) => { const m = wabt.parseWat("x.wat", text, FEATURES); try { return m.toBinary({ write_debug_names: false }).buffer; } finally { m.destroy(); } };
/** The bytes of a module, or `null` for what the reader does not know either. */
const bytesOf = (f) => {
  let i = 1; if (typeof f[i] === "string" && f[i].startsWith("$")) i++;
  if (f[i] === "definition" || f[i] === "instance") return null;
  if (f[i] === "binary") return Uint8Array.from(f.slice(i + 1).flatMap((s) => s.bytes));
  try { return binary(f[i] === "quote" ? Buffer.from(f.slice(i + 1).flatMap((s) => s.bytes)).toString() : f.text); } catch (e) { return f[i] === "quote" ? null : String(e.message).split("\n")[0]; }
};
const data = (b) => `bytes("${Buffer.from(b).toString("base64")}")`;

const HEAD = `
const say = (typeof print === "function" && typeof console === "undefined") ? print : (t) => console.log(t);
const bytes = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const externs = new Map(), ext = (n) => { if (!externs.has(n)) externs.set(n, { n }); return externs.get(n); };
const ANY = Symbol(), FUNC = Symbol(), named = {}, registered = {};
let last = null, good = 0, bad = 0;
const none = () => {};
registered.spectest = { print: none, print_i32: none, print_i64: none, print_f32: none, print_f64: none, print_i32_f32: none, print_f64_f64: none, global_i32: 666, global_i64: 666n, global_f32: 666.6, global_f64: 666.6, table: new WebAssembly.Table({ element: "anyfunc", initial: 10, maximum: 20 }), memory: new WebAssembly.Memory({ initial: 1, maximum: 2 }) };
const start = (b, name) => { last = null; if (name) named[name] = null; last = new WebAssembly.Instance(new WebAssembly.Module(b), registered).exports; if (name) named[name] = last; };
const same = (a, b) => b === ANY ? a !== null : b === FUNC ? typeof a === "function" : Object.is(a, b) || (typeof b === "number" && Math.abs(b) === Infinity && Object.is(a, b));
const equal = (got, want) => want.length === 0 ? got === undefined : want.length === 1 ? same(got, want[0]) : Array.isArray(got) && got.length === want.length && got.every((v, i) => same(v, want[i]));
const text = (v) => typeof v === "bigint" ? v + "n" : Object.is(v, -0) ? "-0" : Array.isArray(v) ? "[" + v.map(text) + "]" : String(v);
const check = (line, f) => { let wrong; try { wrong = f(); } catch (e) { wrong = "threw " + e; } if (wrong === undefined) good++; else { bad++; say("FAIL " + line + ": " + wrong); } };
const returns = (line, f, want) => check(line, () => { const got = f(); return equal(got, want) ? undefined : "got " + text(got) + ", expected " + text(want); });
const throws = (line, f, kinds, what) => check(line, () => { try { f(); } catch (e) { return kinds.some((K) => e instanceof K) ? undefined : "threw " + e + " and not " + what; } return "no error, expected: " + what; });
const { CompileError, LinkError, RuntimeError } = WebAssembly;
`;

const scriptOf = (file) => {
  const text = readFileSync(join(suite, file), "utf8"), out = [HEAD];
  // After a module that `wabt` cannot read, nothing that asks for it says anything.
  let left = 0, isGone = false;
  const gone = new Set(), asks = (f) => { const c = f[0] === "invoke" || f[0] === "get" ? f : f[1]; return Array.isArray(c) && (c[0] === "invoke" || c[0] === "get") && (typeof c[1] === "string" ? gone.has(c[1]) : isGone); };
  const call = (f) => {
    let i = 1; const from = typeof f[1] === "string" ? `named[${quote(f[i++])}]` : "last", member = `${from}[${name(f[i])}]`;
    if (f[0] === "get") return `() => ${member}.value`;
    const values = f.slice(i + 1).map(value);
    return values.includes(null) ? null : `() => ${member}(${values.join(", ")})`;
  };
  for (const f of read(text)) {
    const line = text.slice(0, text.indexOf(f.text)).split("\n").length, id = typeof f[1] === "string" && f[1].startsWith("$") ? quote(f[1]) : "null";
    if (asks(f)) { left++; continue; }
    if (f[0] === "module") { const b = bytesOf(f); isGone = b === null || typeof b === "string"; if (typeof f[1] === "string" && f[1].startsWith("$")) { if (isGone) gone.add(f[1]); else gone.delete(f[1]); } if (isGone) left++; else out.push(`check(${line}, () => { start(${data(b)}, ${id}); });`); continue; }
    if (f[0] === "register") { if (f[2] ? gone.has(f[2]) : isGone) { left++; continue; } out.push(`registered[${name(f[1])}] = ${f[2] ? `named[${quote(f[2])}]` : "last"};`); continue; }
    if (f[0] === "invoke") { const c = call(f); if (c === null) left++; else out.push(`check(${line}, () => { (${c})(); });`); continue; }
    if (f[0] === "assert_return") {
      const expected = f.slice(2);
      if (hasVector([...f[1].slice(2).filter(Array.isArray), ...expected])) {
        if (expected.some((e) => e[0] === "either") || f[1][0] !== "invoke") { left++; continue; }
        let b; try { b = vectorCheck(f[1], expected); } catch (e) { left++; continue; }
        const member = typeof f[1][1] === "string" ? `named[${quote(f[1][1])}][${name(f[1][2])}]` : `last[${name(f[1][1])}]`;
        out.push(`returns(${line}, () => new WebAssembly.Instance(new WebAssembly.Module(${data(b)}), { m: { f: ${member} } }).exports.check(), [1]);`);
        continue;
      }
      const c = call(f[1]), want = expected.map(value);
      if (c === null || want.includes(null)) left++; else out.push(`returns(${line}, ${c}, [${want.join(", ")}]);`);
      continue;
    }
    const what = quote(f[2]?.bytes ? Buffer.from(f[2].bytes).toString() : "");
    if (f[0] === "assert_trap" || f[0] === "assert_exhaustion") {
      const kinds = f[0] === "assert_trap" ? "[RuntimeError]" : "[RangeError]";
      if (f[1][0] === "module") { const b = bytesOf(f[1]); if (b === null || typeof b === "string") left++; else out.push(`throws(${line}, () => start(${data(b)}), ${kinds}, ${what});`); continue; }
      const c = call(f[1]); if (c === null) left++; else out.push(`throws(${line}, ${c}, ${kinds}, ${what});`);
      continue;
    }
    if (["assert_invalid", "assert_malformed", "assert_unlinkable"].includes(f[0])) {
      const b = bytesOf(f[1]);
      if (b === null || typeof b === "string") left++; else out.push(`throws(${line}, () => ${f[0] === "assert_unlinkable" ? "start" : "new WebAssembly.Module"}(${data(b)}), [${f[0] === "assert_unlinkable" ? "LinkError" : "CompileError"}], ${what});`);
      continue;
    }
    left++;
  }
  out.push('say("DONE " + good + " " + bad);');
  return { script: out.join("\n"), left };
};

const dir = mkdtempSync(join(tmpdir(), "cyclops-wasm-")), command = flag("--node") ? ["node"] : [process.env.CYCLOPS ?? "./cyclops", "js", ...(process.env.FLAGS ?? "").split(" ").filter(Boolean), "--console"];
let all = 0, passed = 0, notRun = 0;
const queue = [...names], broken = [];
await Promise.all(Array.from({ length: Number(process.env.JOBS ?? 3) }, async () => {
  while (queue.length > 0) {
    const file = queue.shift(); let made;
    try { made = scriptOf(file); } catch (e) { broken.push(`${file}: this tool cannot read it: ${e.message}`); continue; }
    const path = join(dir, file + ".js"); writeFileSync(path, made.script); notRun += made.left;
    const [error, stdout, stderr] = await new Promise((done) => execFile(command[0], [...command.slice(1), path], { timeout: 60_000, maxBuffer: 1 << 28 }, (...r) => done(r)));
    const m = /DONE (\d+) (\d+)/.exec(stdout);
    if (!m) { broken.push(`${file}: ${error?.signal ?? ""} ${(stdout.slice(-300) + stderr.slice(0, 300)).trim()}`); continue; }
    passed += +m[1]; all += +m[1] + +m[2];
    if (+m[2] > 0) { console.log(`${m[2].padStart(5)} failed of ${String(+m[1] + +m[2]).padStart(5)}  ${file}`); if (flag("--list")) console.log(stdout.split("\n").filter((l) => l.startsWith("FAIL")).slice(0, 12).map((l) => "      " + l.slice(0, 220)).join("\n")); }
  }
}));
if (flag("--keep")) console.log(dir); else rmSync(dir, { recursive: true });
for (const b of broken) console.log("BROKEN " + b);
console.log(`${passed}/${all} passed in ${names.length - broken.length} files, ${broken.length} files broke, ${notRun} commands not run`);
process.exitCode = passed < all || broken.length > 0 ? 1 : 0;
