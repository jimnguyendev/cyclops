// Runs the official JavaScript test suite (https://github.com/tc39/test262) against cyclops.
//
//   node tools/test262.mjs <checkout> [part of a path] [--list]    --list names every failed test
//
// CYCLOPS says which program to run, `./cyclops js` if it is not set.
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join, relative } from "node:path";

const args = process.argv.slice(2), list = args.includes("--list"), [checkout, part = ""] = args.filter((a) => !a.startsWith("--"));
if (!checkout) { console.error("usage: node tools/test262.mjs <checkout> [part of a path] [--list]"); process.exit(2); }
const command = process.env.CYCLOPS ? [process.env.CYCLOPS] : ["./cyclops", "js"];

/** Parts of the language cyclops says it does not have. They are counted, not hidden. */
const MISSING = new Set(["Temporal", "SharedArrayBuffer", "Atomics", "Atomics.pause", "Atomics.waitAsync", "resizable-arraybuffer", "arraybuffer-transfer", "tail-call-optimization", "ShadowRealm", "decorators", "import-defer", "source-phase-imports", "source-phase-imports-module-source", "import-attributes", "json-modules", "import-text", "import-bytes", "dynamic-import", "top-level-await", "cross-realm", "caller", "explicit-resource-management", "Float16Array", "iterator-sequencing", "joint-iteration", "regexp-modifiers", "canonical-tz", "Intl-enumeration", "uint8array-base64", "Math.sumPrecise", "Array.fromAsync", "nonextensible-applies-to-private", "immutable-arraybuffer", "await-dictionary", "legacy-regexp", "regexp-duplicate-named-groups", "IsHTMLDDA", "host-gc-required", "upsert", "error-stack-accessor"]);
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith(".js") && !e.name.includes("_FIXTURE") ? [join(dir, e.name)] : []);
const harness = new Map();
const include = (name) => { if (!harness.has(name)) harness.set(name, readFileSync(join(checkout, "harness", name), "utf8")); return harness.get(name); };
const listOf = (text, key) => { const m = new RegExp(`^${key}:\\s*\\[([^\\]]*)\\]`, "m").exec(text); if (m) return m[1].split(",").map((s) => s.trim()).filter(Boolean); const n = new RegExp(`^${key}:\\s*\\n((?:\\s+- .*\\n?)+)`, "m").exec(text); return n ? n[1].split("\n").map((s) => s.replace(/^\s+- /, "").trim()).filter(Boolean) : []; };

const root = join(checkout, "test");
const files = (part.startsWith("annexB") ? ["annexB"] : ["language", "built-ins"]).flatMap((d) => walk(join(root, d))).filter((f) => f.includes(part));
const dir = mkdtempSync(join(tmpdir(), "cyclops-262-"));
const jobs = [];
let skipped = 0;
for (const file of files) {
  const source = readFileSync(file, "utf8"), meta = /\/\*---([\s\S]*?)---\*\//.exec(source)?.[1].replace(/\r\n?/g, "\n") ?? "";
  const flags = listOf(meta, "flags"), features = listOf(meta, "features");
  if (flags.includes("module") || flags.includes("CanBlockIsFalse") || features.some((f) => MISSING.has(f)) || /\$262\.(createRealm|agent|detachArrayBuffer|IsHTMLDDA|AbstractModuleSource)|detachArrayBuffer\.js/.test(source)) { skipped++; continue; }
  const negative = /^negative:\s*\n\s+phase:\s*(\w+)\s*\n\s+type:\s*(\w+)/m.exec(meta);
  const isAsync = flags.includes("async");
  const parts = flags.includes("raw") ? [] : ["assert.js", "sta.js", ...(isAsync ? ["doneprintHandle.js"] : []), ...listOf(meta, "includes")].map(include);
  // The harness is a script of its own, so that a directive or a syntax error in the test counts.
  jobs.push({ file, before: `var print = (t) => console.log(t);\n` + parts.join("\n"), text: (flags.includes("onlyStrict") ? '"use strict";\n' : "") + source, negative: negative && { phase: negative[1], type: negative[2] }, isAsync });
}
const check = (job, out) => {
  const failure = /(?:^|\n)Uncaught (?:\(in promise\) )?([\s\S]*)$/.exec(out);
  if (job.negative) return failure !== null && failure[1].includes(job.negative.type) ? null : `expected ${job.negative.type}, got ${out.slice(0, 80)}`;
  if (failure) return failure[1].split("\n")[0].slice(0, 160);
  if (job.isAsync) return out.includes("Test262:AsyncTestComplete") ? null : /Test262:AsyncTestFailure:(.*)/.exec(out)?.[1].slice(0, 160) ?? "never finished";
  return null;
};
const SIZE = 60, chunks = [];
for (let i = 0; i < jobs.length; i += SIZE) chunks.push(jobs.slice(i, i + SIZE));
const before = new Map();
const beforeFile = (text) => { if (!before.has(text)) { const f = join(dir, `harness${before.size}.js`); writeFileSync(f, text); before.set(text, f); } return before.get(text); };
let counter = 0;
const slow = [];
const run = (batch) => new Promise((resolve) => {
  const start = Date.now();
  const paths = batch.flatMap((job) => { job.path ??= join(dir, `${counter++}.js`); if (!job.written) { writeFileSync(job.path, job.text); job.written = true; } return [`${beforeFile(job.before)}+${job.path}`]; });
  execFile(command[0], [...command.slice(1), "--records", "--console", ...paths], { timeout: batch.length === 1 ? 5_000 : 20_000, maxBuffer: 1 << 28 }, async (error, stdout) => {
    slow.push([Date.now() - start, relative(root, batch[0].file)]);
    const outs = stdout.split("\x1e");
    if (!error && outs.length > batch.length) { batch.forEach((job, i) => { job.failure = check(job, outs[i]); }); return resolve(); }
    // One of them took the program down or hung: the finished ones count, the next one is it.
    const done = Math.min(outs.length - 1, batch.length - 1);
    for (let i = 0; i < done; i++) batch[i].failure = check(batch[i], outs[i]);
    if (batch.length === 1) { batch[0].failure = `CRASH ${error?.signal ?? error?.code}`; return resolve(); }
    await run([batch[done]]);
    if (done + 1 < batch.length) await run(batch.slice(done + 1));
    resolve();
  });
});
await Promise.all(Array.from({ length: Number(process.env.JOBS ?? 3) }, async () => { while (chunks.length) await run(chunks.shift()); }));
rmSync(dir, { recursive: true });

const groups = new Map();
for (const job of jobs) { const key = relative(root, job.file).split("/").slice(0, 2).join("/"), g = groups.get(key) ?? [0, 0]; g[0]++; if (job.failure === null) g[1]++; groups.set(key, g); }
const failed = jobs.filter((j) => j.failure !== null);
if (list) for (const j of failed) console.log(`${relative(root, j.file)}\t${j.failure}`);
else {
  for (const [key, [all, good]] of [...groups].filter(([, [a, g]]) => a > g).sort((a, b) => (b[1][0] - b[1][1]) - (a[1][0] - a[1][1])).slice(0, 45)) console.log(`${String(all - good).padStart(5)} failed of ${String(all).padStart(5)}  ${key}`);
}
if (args.includes("--slow")) for (const [ms, name] of slow.sort((a, b) => b[0] - a[0]).slice(0, 15)) console.log(`${ms} ms from ${name}`);
console.log(`${jobs.length - failed.length}/${jobs.length} passed (${(100 * (jobs.length - failed.length) / jobs.length).toFixed(1)}%), ${skipped} skipped for features cyclops does not have`);
