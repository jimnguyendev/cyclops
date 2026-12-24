// Where the time of a page goes, by kind of work and by function of the machine (src/js/times.blood).
//
//   CYCLOPS=./cyclops node tools/times.mjs URL [--seconds 20] [--top 25] [--profile-dir DIR]
import { connect, pause, start } from "./client.mjs";

const args = process.argv.slice(2), option = (name, usual) => { const i = args.indexOf(name); return i < 0 ? usual : Number(args.splice(i, 2)[1]); };
const seconds = option("--seconds", 20), top = option("--top", 25);
const at = args.indexOf("--profile-dir"), kept = at < 0 ? [] : args.splice(at, 2);
const b = await start(...kept), c = await connect(b.url), p = await c.page();
await p.send("Cyclops.startTimes"); p.raw("Page.navigate", { url: args[0] }); await pause(seconds * 1000);
const { parts, slept, network } = await p.send("Cyclops.getTimes"), all = parts.reduce((s, x) => s + x.ms, 0);
for (const x of parts.sort((a, b) => b.ms - a.ms).slice(0, top)) console.log(`${String(x.ms).padStart(7)} ms ${(x.ms / all * 100).toFixed(1).padStart(5)}% ${String(x.count).padStart(9)} times  ${x.name}`);
console.log(`outside of scripts the browser slept for ${slept} ms and worked ${network} ms on what came over the wires`);
b.child.kill(); process.exit(0);
