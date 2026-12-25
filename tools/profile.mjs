// Which functions of a page its scripts spend their time in. The first thing to know about a page
// that is slow: a function that a browser is expected to have may be worked out by hand there.
//
//   CYCLOPS=./cyclops node tools/profile.mjs URL [--seconds 20] [--top 15] [--depth 6] [--save FILE]
//
// `own` is the share of a function itself, `all` includes what it calls. Then comes how the hottest
// ones were reached. `--save` writes the file that DevTools opens (Performance, Load profile).
import { writeFileSync } from "node:fs";
import { connect, pause, start } from "./client.mjs";

const args = process.argv.slice(2), option = (name, otherwise) => { const i = args.indexOf(name); return i < 0 ? otherwise : args.splice(i, 2)[1]; };
const seconds = Number(option("--seconds", 20)), top = Number(option("--top", 15)), depth = Number(option("--depth", 6)), save = option("--save"), url = args[0];
if (!url) { console.error("node tools/profile.mjs URL [--seconds 20] [--top 15] [--depth 6] [--save FILE]"); process.exit(2); }

const { child, url: address } = await start(), c = await connect(address), p = await c.page();
await p.send("Runtime.enable"); await p.send("Profiler.enable"); await p.send("Profiler.start");
p.raw("Page.navigate", { url }); await pause(seconds * 1000);
const said = await p.send("Profiler.stop"); c.close(); child.kill();
if (save) writeFileSync(save, JSON.stringify(said.profile));

const place = (f) => f.functionName === "(root)" ? "(root)" : `${f.functionName || "(no name)"}  ${f.url.replace(/^.*\/(?=[^/]+$)/, "").slice(0, 50)}:${f.lineNumber + 1}:${f.columnNumber + 1}`;
function show(title, { nodes, samples }) {
  const by = new Map(nodes.map((n) => [n.id, n])), parent = new Map(), sum = new Map(), own = new Map(), all = new Map(), ways = new Map();
  for (const n of nodes) for (const k of n.children ?? []) parent.set(k, n.id);
  for (let i = nodes.length - 1; i >= 0; i--) { const n = nodes[i]; sum.set(n.id, n.hitCount + (n.children ?? []).reduce((s, k) => s + sum.get(k), 0)); }
  const add = (map, key, n) => map.set(key, (map.get(key) ?? 0) + n), share = (n) => `${(100 * n / samples.length).toFixed(1)}%`.padStart(6);
  for (const n of nodes) {
    const name = place(n.callFrame), above = []; add(own, name, n.hitCount);
    for (let k = parent.get(n.id); k !== undefined; k = parent.get(k)) above.push(place(by.get(k).callFrame));
    if (!above.includes(name)) add(all, name, sum.get(n.id)); // a function that calls itself counts once
    if (n.hitCount) { if (!ways.has(name)) ways.set(name, new Map()); add(ways.get(name), above.slice(0, depth).join("\n                 < "), n.hitCount); }
  }
  console.log(`\n${title}: ${samples.length} samples\n   own    all`);
  const hot = [...own].sort((a, b) => b[1] - a[1]).slice(0, top).filter(([, n]) => n > 0);
  for (const [name, n] of hot) console.log(`${share(n)} ${share(all.get(name) ?? n)}  ${name}`);
  for (const [name] of hot.slice(0, 3)) { const [way, n] = [...ways.get(name)].sort((a, b) => b[1] - a[1])[0]; console.log(`\n${share(n)}  ${name}\n                 < ${way}`); }
}
for (const b of said.before) if (b.profile.samples.length > 20) show(`before: ${b.url.slice(0, 80)}`, b.profile);
show("the page", said.profile);
for (const w of said.workers) if (w.profile.samples.length > 20) show(`worker ${w.url.slice(0, 80)}`, w.profile);
process.exit(0);
