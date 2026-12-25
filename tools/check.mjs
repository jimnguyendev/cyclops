// Runs the test groups against one binary, several at a time, and says in one line each how they went.
//
//   node tools/check.mjs [quick | full | NAME...] [--bin FILE] [--jobs N] [--old]
//
// `quick` is what every change has to pass and takes about a minute. `full` adds the large public
// test suites, which are looked for in $CYCLOPS_DEV/ref (see docs/tour.md). A suite that Cyclops
// does not pass completely has a mark here: falling below it is a failure, rising above it says so.
import { execFile } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { homedir, loadavg, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DEV = process.env.CYCLOPS_DEV ?? join(homedir(), "Library/Caches/cyclops-dev");
const tools = fileURLToPath(new URL(".", import.meta.url));
/** name, arguments, seconds it takes alone, and for the suites the number of tests that pass. */
const QUICK = [
  ["pages", ["pages.mjs"], 1], ["boxes", ["boxes.mjs"], 3], ["hits", ["hits.mjs"], 3], ["pictures", ["pictures.mjs"], 5], ["hostile", ["hostile.mjs"], 15], ["houses", ["houses.mjs"], 12], ["shots", ["shots.mjs"], 5],
  ["images", ["images.mjs"], 10], ["fonts", ["fonts.mjs"], 10], ["profiles", ["profiles.mjs"], 5], ["files", ["files.mjs"], 5], ["tls", ["tls.mjs"], 10], ["sandbox", ["sandbox.mjs"], 5], ["origins", ["origins.mjs"], 8], ["leaks", ["leaks.mjs"], 25], ["like node", ["compare_js.mjs"], 10], ["fuzz", ["fuzz_js.mjs", "1", "300"], 15], ["webcrypto", ["webcrypto.mjs"], 3],
];
const FULL = [
  ["test262", ["test262.mjs", join(DEV, "ref/test262")], 240, 40368], ["html spec", ["html_spec.mjs", join(DEV, "ref/wpt")], 30, 1874],
  ["wasm spec", ["wasm_spec.mjs", join(DEV, "ref/wasm-testsuite"), join(DEV, "wabt")], 60, 36379], ["sites", ["sites.mjs", join(DEV, "wabt")], 60, 20],
];

const args = process.argv.slice(2), option = (name, otherwise) => { const i = args.indexOf(name); return i < 0 ? otherwise : args.splice(i, 2)[1]; };
const bin = resolve(option("--bin", process.env.CYCLOPS ?? join(DEV, "rel/cyclops"))), jobs = Number(option("--jobs", 3));
if (!existsSync(bin)) { console.error(`there is no ${bin}: build it with WORK=${DEV}/rel tools/dev.sh build`); process.exit(2); }
// A build that failed leaves the last good one in place, and then every test passes for nothing.
const source = join(tools, "../src"), newest = Math.max(...readdirSync(source, { recursive: true }).map((f) => statSync(join(source, f)).mtimeMs));
if (args.includes("--old")) args.splice(args.indexOf("--old"), 1);
else if (statSync(bin).mtimeMs < newest) { console.error(`${bin} is older than the source: build it first, or say --old`); process.exit(2); }
const all = [...QUICK, ...FULL], wanted = args.length === 0 || args[0] === "quick" ? QUICK : args[0] === "full" ? all : all.filter(([name]) => args.some((a) => name.includes(a)));
if (wanted.length === 0) { console.error(`no such group; there are: ${all.map(([name]) => name).join(", ")}`); process.exit(2); }

// A copy, so that a build in the meantime does not change what is tested.
const dir = mkdtempSync(join(tmpdir(), "cyclops-check-")), copy = join(dir, "cyclops");
copyFileSync(bin, copy); chmodSync(copy, 0o755);

const counted = (text) => { const all = [...text.matchAll(/(\d+)\s*(?:\/|of)\s*(\d+)/g)]; return all.length ? Number(all.at(-1)[1]) : NaN; };
const run = ([name, [tool, ...rest], , mark]) => new Promise((done) => {
  if (mark !== undefined && !existsSync(rest[0])) { done({ name, state: "left out", line: `${rest[0]} is not there` }); return; }
  const from = Date.now(), env = { ...process.env, CYCLOPS: copy, JOBS: "3" };
  execFile("nice", ["node", join(tools, tool), ...rest], { env, maxBuffer: 1 << 28, timeout: 900_000 }, (error, out, err) => {
    const lines = (out + err).trim().split("\n"), line = lines.at(-1) ?? "", count = counted(lines.slice(-5).join("\n")), seconds = ((Date.now() - from) / 1000).toFixed(0);
    const ok = mark === undefined ? !error : count >= mark && !/CRASHED/.test(line);
    const more = mark !== undefined && count > mark ? `  (${count - mark} more than the mark: raise it)` : "";
    done({ name, state: ok ? "ok" : "BAD", line: line.slice(0, 120) + more, seconds, lines: ok ? [] : lines.filter((l) => /BAD|FAIL|wanted|got|rror/.test(l)).slice(-12) });
  });
});

const queue = [...wanted].sort((a, b) => b[2] - a[2]), from = Date.now(); let bad = 0;
if (loadavg()[0] > 12) console.log(`the machine is busy already (load ${loadavg()[0].toFixed(0)}): times will be longer`);
await Promise.all(Array.from({ length: jobs }, async () => {
  for (let next; (next = queue.shift());) {
    const r = await run(next); if (r.state === "BAD") bad++;
    console.log(`${r.state.padEnd(8)} ${r.name.padEnd(10)} ${`${r.seconds ?? "-"} s`.padStart(6)}  ${r.line}`); for (const l of r.lines ?? []) console.log(`           ${l.slice(0, 220)}`);
  }
}));
rmSync(dir, { recursive: true });
console.log(`${bad ? `${bad} of ${wanted.length} groups failed` : `all ${wanted.length} groups passed`} in ${((Date.now() - from) / 1000).toFixed(0)} s: ${bin}`);
process.exitCode = bad ? 1 : 0;
