// Runs the test groups against one binary, several at a time, and says in one line each how they went.
//
//   node tools/check.mjs [changed | quick | full | NAME...] [--bin FILE] [--jobs N] [--old]
//
// `changed` is for while you work: the groups that have to do with the files which differ from the last
// commit, and nothing that takes long. It is no reason to leave out `quick` and `full` before a push.
// `quick` is what every change has to pass and takes about a minute. `full` adds the large public
// test suites, which are looked for in $CYCLOPS_DEV/ref (see docs/tour.md). A suite that Cyclops
// does not pass completely has a mark here: falling below it is a failure, rising above it says so.
import { execFile, execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { homedir, loadavg, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DEV = process.env.CYCLOPS_DEV ?? join(homedir(), "Library/Caches/cyclops-dev");
const tools = fileURLToPath(new URL(".", import.meta.url));
/** name, arguments, seconds it takes alone, and for the suites the number of tests that pass. */
const QUICK = [
  ["engine", ["engine.mjs"], 1], ["native media", ["native-media.mjs"], 1],
  ["pages", ["pages.mjs"], 2], ["boxes", ["boxes.mjs"], 1], ["answers", ["answers.mjs"], 1], ["hits", ["hits.mjs"], 1], ["motions", ["motions.mjs"], 3], ["sizes", ["sizes.mjs"], 6], ["relayout", ["relayout.mjs", "1", "120"], 18], ["mouse", ["mouse.mjs"], 1], ["keys", ["keys.mjs"], 1], ["frames", ["frames.mjs"], 1], ["pictures", ["pictures.mjs"], 1], ["hostile", ["hostile.mjs"], 66], ["houses", ["houses.mjs"], 28], ["shots", ["shots.mjs"], 1], ["paper", ["paper.mjs"], 1], ["turned", ["turned.mjs"], 1],
  ["images", ["images.mjs"], 8], ["fonts", ["fonts.mjs"], 9], ["profiles", ["profiles.mjs"], 1], ["files", ["files.mjs"], 24], ["code", ["code.mjs"], 4], ["tls", ["tls.mjs"], 37], ["http2", ["http2.mjs"], 3], ["sandbox", ["sandbox.mjs"], 1], ["origins", ["origins.mjs"], 11], ["proxies", ["proxies.mjs"], 5], ["mcp", ["mcp.mjs"], 15], ["api", ["api.mjs"], 3], ["leaks", ["leaks.mjs"], 37], ["like node", ["compare_js.mjs"], 10], ["fuzz", ["fuzz_js.mjs", "1", "300"], 15], ["webcrypto", ["webcrypto.mjs"], 3],
  ["signin", ["signin.mjs"], 5], ["writing", ["writing.mjs"], 2],
];
const FULL = [
  ["test262", ["test262.mjs", join(DEV, "ref/test262")], 100, 44958], ["html spec", ["html_spec.mjs", join(DEV, "ref/wpt")], 1, 1875],
  ["wasm spec", ["wasm_spec.mjs", join(DEV, "ref/wasm-testsuite"), join(DEV, "wabt")], 4, 36379], ["sites", ["sites.mjs", join(DEV, "wabt")], 45, 20], ["editors", ["editors.mjs", join(DEV, "editors")], 20, 105],
];

/** What to run after a change, by where the change was. */
const NEAR = {
  "src/url": ["pages", "origins"], "src/net/tls": ["tls", "http2"], "src/net/proxy": ["proxies"], "src/net/http2": ["http2"], "src/net/hpack": ["http2"], "src/net": ["origins", "profiles", "signin", "proxies", "tls", "http2"], "src/packing": ["images", "fonts", "pages"], "src/html": ["html spec", "pages"], "src/dom": ["relayout", "pages", "origins"], "src/css": ["relayout", "pages", "boxes", "answers", "origins"],
  "src/layout": ["relayout", "boxes", "turned", "answers", "hits", "motions", "shots", "paper", "pages"], "src/paint": ["pictures", "images", "fonts", "shots", "paper"], "src/js/tools": ["mouse", "keys", "writing", "signin", "frames", "mcp", "shots", "paper", "boxes", "pages"], "src/js": ["pages", "turned", "answers", "motions", "sizes", "keys", "writing", "origins", "like node", "webcrypto", "shots"], "src/v8": ["pages", "origins", "sandbox", "like node", "profiles", "code"],
  "src/page": ["pages", "origins", "profiles", "shots"], "src/cdp": ["houses", "signin", "origins", "shots", "mcp"], "src/mcp": ["mcp"], "src/api.blood": ["api"], "src/main.blood": ["pages", "sandbox", "shots", "api"], "src/load.blood": ["pages", "shots", "api"], "src/fence.blood": ["sandbox"],
};
const near = () => {
  const git = (...a) => execFileSync("git", a, { cwd: join(tools, ".."), encoding: "utf8" }).split("\n").filter(Boolean);
  let files = [...git("diff", "--name-only", "HEAD"), ...git("ls-files", "--others", "--exclude-standard")].filter((f) => /^(src|tools)\//.test(f)); if (files.length === 0) files = git("diff", "--name-only", "HEAD~1");
  const names = new Set(files.flatMap((f) => Object.entries(NEAR).find(([where]) => f.startsWith(where))?.[1] ?? (f.startsWith("src/") ? ["pages"] : []))); for (const [name, [tool]] of [...QUICK, ...FULL]) if (files.includes(`tools/${tool}`)) names.add(name);
  return [...QUICK, ...FULL].filter(([name]) => names.has(name));
};

const args = process.argv.slice(2), option = (name, otherwise) => { const i = args.indexOf(name); return i < 0 ? otherwise : args.splice(i, 2)[1]; };
const bin = resolve(option("--bin", process.env.CYCLOPS ?? join(DEV, "rel/cyclops"))), jobs = Number(option("--jobs", 3));
if (!existsSync(bin)) { console.error(`there is no ${bin}: build it with WORK=${DEV}/rel tools/dev.sh build`); process.exit(2); }
// A build that failed leaves the last good one in place, and then every test passes for nothing.
const source = join(tools, "../src"), newest = Math.max(...readdirSync(source, { recursive: true }).map((f) => statSync(join(source, f)).mtimeMs));
if (args.includes("--old")) args.splice(args.indexOf("--old"), 1);
else if (statSync(bin).mtimeMs < newest) { console.error(`${bin} is older than the source: build it first, or say --old`); process.exit(2); }
const all = [...QUICK, ...FULL], wanted = args.length === 0 || args[0] === "quick" ? QUICK : args[0] === "full" ? all : args[0] === "changed" ? near() : all.filter(([name]) => args.some((a) => name.includes(a)));
if (args[0] === "changed" && wanted.length === 0) { console.log("nothing has changed that a test looks at"); process.exit(0); }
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

/** These mostly wait, for a clock or for the web. They run beside the others and take no place from them. */
const WAITING = new Set(["leaks", "tls", "files"]);
const from = Date.now(), lane = (all, size) => { const queue = all.sort((a, b) => b[2] - a[2]); return Array.from({ length: size }, async () => {
  for (let next; (next = queue.shift());) {
    const r = await run(next); if (r.state === "BAD") bad++;
    console.log(`${r.state.padEnd(8)} ${r.name.padEnd(10)} ${`${r.seconds ?? "-"} s`.padStart(6)}  ${r.line}`); for (const l of r.lines ?? []) console.log(`           ${l.slice(0, 220)}`);
  }
}); };
let bad = 0;
if (loadavg()[0] > 12) console.log(`the machine is busy already (load ${loadavg()[0].toFixed(0)}): times will be longer`);
await Promise.all([...lane(wanted.filter(([name]) => !WAITING.has(name)), jobs), ...lane(wanted.filter(([name]) => WAITING.has(name)), jobs > 1 ? 3 : 1)]);
rmSync(dir, { recursive: true });
console.log(`${bad ? `${bad} of ${wanted.length} groups failed` : `all ${wanted.length} groups passed`} in ${((Date.now() - from) / 1000).toFixed(0)} s: ${bin}`);
process.exitCode = bad ? 1 : 0;
