// Runs DOM cases taken from another browser's tests and compares the answers.
//
//   node tools/obscura_cases.mjs <obscura checkout> > cases.json
//   node tools/dom_cases.mjs cases.json [part of a name]
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { Script } from "node:vm";
const [file, filter = ""] = process.argv.slice(2), cyclops = process.env.CYCLOPS ?? "./cyclops", before = process.env.CYCLOPS_ARGS?.split(" ") ?? ["page"];
// Cases that call `__obscura_*` test hooks of the browser they were written for; they say nothing here.
const all = JSON.parse(readFileSync(file, "utf8")).filter(c => c.name.includes(filter)), cases = all.filter(c => !JSON.stringify(c.steps).includes("__obscura_")), dir = mkdtempSync(join(tmpdir(), "cyclops-dom-"));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
let good = 0, asked = 0, bad = [];
const run = (args) => new Promise(done => execFile(cyclops, args, { encoding: "utf8", timeout: 6000, killSignal: "SIGKILL", maxBuffer: 1 << 26 }, (error, stdout, stderr) => done({ stdout, stderr, status: error ? error.code ?? 1 : 0 })));
// Some cases use `return` outside a function, which their browser allowed.
const whole = (script) => { try { new Script(script); return script; } catch { return `(function () { ${script}\n})()`; } };
const check = async (c, n) => {
  // The last value of each script as JSON, the way `Runtime.evaluate` would answer it.
  const scripts = c.steps.map(s => `(() => { const v = (0, eval)(${JSON.stringify(whole(s.script))}); return v === undefined ? "undefined" : JSON.stringify(v); })()`);
  const page = join(dir, `${n}.html`), steps = join(dir, `${n}.js`);
  writeFileSync(page, c.html); writeFileSync(steps, scripts.join("\x1e"));
  const answer = await run([...before, `--html=${page}`, steps]);
  const got = answer.stdout.split("\x1e"), wrong = [];
  c.steps.forEach((s, i) => { if (s.expected === undefined) { if (got[i]?.startsWith("Uncaught")) wrong.push({ script: s.script, got: got[i] }); return; } let v = got[i]; try { v = JSON.parse(v); } catch {} if (!same(v, s.expected.json)) wrong.push({ script: s.script, got: got[i], expected: JSON.stringify(s.expected.json) }); });
  asked++; if (wrong.length === 0 && answer.status === 0) good++; else bad.push({ n, name: c.name, wrong, crash: answer.status !== 0 ? answer.stderr.slice(-300) || "no answer in time" : undefined });
};
let next = 0;
await Promise.all(Array.from({ length: Number(process.env.JOBS ?? 3) }, async () => { while (next < cases.length) { const n = next++; await check(cases[n], n); } }));
bad.sort((a, b) => a.n - b.n);
rmSync(dir, { recursive: true });
for (const b of bad) { console.log(`FAIL ${b.name}${b.crash ? "  CRASH " + b.crash : ""}`); for (const w of b.wrong.slice(0, 2)) console.log(`   ${w.script.replace(/\s+/g, " ").slice(0, 260)}\n   got      ${String(w.got).slice(0, 300).replace(/\n/g, " ")}\n   expected ${w.expected ?? "no error"}`); }
console.log(`${good}/${asked} cases give the expected answers (${all.length - cases.length} that need another browser's hooks are not counted)`);
