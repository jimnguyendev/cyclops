// What a page costs in one or more builds: memory over time, processor time, and how long the page
// keeps the browser busy. Builds run side by side, so they see the same network and the same machine.
//
//   node tools/measure.mjs URL [--bins A,B] [--seconds 40] [--every 8] [--regions]
//
// `--regions` adds where the memory is (macOS). The numbers are footprints: what the system counts
// against the program, with compressed pages and without shared ones.
import { execFileSync } from "node:child_process";
import { mkdtempSync, copyFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { connect, pause } from "./client.mjs";
import { spawn } from "node:child_process";

const args = process.argv.slice(2), option = (name, otherwise) => { const i = args.indexOf(name); return i < 0 ? otherwise : args.splice(i, 2)[1]; };
const flag = (name) => { const i = args.indexOf(name); return i >= 0 && args.splice(i, 1).length > 0; };
const bins = option("--bins", process.env.CYCLOPS ?? "./cyclops").split(","), seconds = Number(option("--seconds", 40)), every = Number(option("--every", 8)), regions = flag("--regions"), url = args[0];
if (!url) { console.error("node tools/measure.mjs URL [--bins A,B] [--seconds 40] [--every 8] [--regions]"); process.exit(2); }
const sh = (file, ...rest) => { try { return execFileSync(file, rest, { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"], timeout: 10_000 }); } catch { return ""; } };
// `top` and not `footprint`: the number is the same, and it does not wait for the symbols of the system.
const footprint = (pid) => { const m = /^\s*\d+\s+([\d.]+)([KMG])/m.exec(sh("top", "-l", "1", "-pid", String(pid), "-stats", "pid,mem")); if (m) return Number(m[1]) * { K: 1 / 1024, M: 1, G: 1024 }[m[2]]; return Number(sh("ps", "-o", "rss=", "-p", String(pid))) / 1024; };
const processor = (pid) => sh("ps", "-o", "time=", "-p", String(pid)).trim().split(":").reduce((sum, part) => sum * 60 + Number(part), 0);

async function measure(bin, n) {
  // A copy under its own name: what is measured cannot change, and nothing else is found by it.
  const copy = join(mkdtempSync(join(tmpdir(), "cyclops-measure-")), "cyclops"); copyFileSync(bin, copy); chmodSync(copy, 0o755);
  const child = spawn(copy, ["serve", "--port", "0"], { stdio: ["ignore", "ignore", "pipe"] });
  const address = await new Promise((done) => child.stderr.on("data", (x) => { const m = /ws:\S+/.exec(x); if (m) done(m[0]); }));
  const c = await connect(address), p = await c.page(); await p.send("Runtime.enable");
  const from = Date.now(), memory = []; let longest = 0, lastBusy = 0, over = false, before = processor(child.pid), idle = 0; p.raw("Page.navigate", { url });
  // A question every 50 ms. As long as a script runs nobody answers it.
  const asking = (async () => { while (!over) { const asked = Date.now(); await Promise.race([p.raw("Runtime.evaluate", { expression: "1" }), pause(seconds * 1000)]); const took = Date.now() - asked; longest = Math.max(longest, took); if (took > 200) lastBusy = Date.now() - from; await pause(50); } })();
  while (Date.now() - from < seconds * 1000) { await pause(every * 1000); memory.push(Math.round(footprint(child.pid))); const now = processor(child.pid); idle = (now - before) / every; before = now; }
  over = true;
  const where = regions ? sh("vmmap", "--summary", String(child.pid)).split("\n").filter((l) => /MALLOC|TOTAL|VM_ALLOCATE|Stack /.test(l)).join("\n") : "";
  const result = { bin: `${"ABCDEFG"[n]} ${basename(bin)}`, "MB over time": memory.join(" "), "at the end": memory.at(-1), "CPU s": processor(child.pid).toFixed(1), "CPU % at the end": (idle * 100).toFixed(1), "last busy after s": (lastBusy / 1000).toFixed(1), "longest wait s": (longest / 1000).toFixed(1) };
  child.kill("SIGKILL"); c.close(); await asking.catch(() => {}); return [result, where];
}
const all = await Promise.all(bins.map(measure));
console.table(all.map(([r]) => r)); for (const [r, where] of all) if (where) console.log(`${r.bin}\n${where}`);
process.exit(0);
