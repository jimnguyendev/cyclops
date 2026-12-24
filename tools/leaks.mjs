// Memory that scripts let go of must come back. Each script runs again and again, and the browser
// may not keep growing. An element leaves about 200 bytes behind for good, hence the room.
//
//   BIN=./cyclops node tools/leaks.mjs
import { execSync } from "node:child_process";
import { connect, start } from "./client.mjs";

const scripts = {
  "canvases": `for (let i = 0; i < 20; i++) document.createElement("canvas").getContext("2d").fillText("a", 1, 20)`,
  "elements": `for (let i = 0; i < 500; i++) document.createElement("div").className = "a" + i`,
  "elements that were on the page": `for (let i = 0; i < 300; i++) { const e = document.createElement("p"); e.textContent = "a" + i; e.onclick = () => e; document.body.append(e); e.remove(); }`,
  "bytes": `for (let i = 0; i < 20; i++) new Uint8Array(200000).fill(1)`,
  "fonts": `(async () => { for (let i = 0; i < 20; i++) try { await new FontFace("X", new ArrayBuffer(200000)).loaded; } catch {} })()`,
};
const b = await start(), c = await connect(b.url), megabytes = () => +execSync(`ps -o rss= -p ${b.child.pid}`) / 1024;
let bad = 0;
for (const [name, script] of Object.entries(scripts)) {
  const p = await c.page("data:text/html,x"), rounds = async (n) => { while (n--) await p.run(`${script}; 1`); return megabytes(); };
  const before = await rounds(80), after = await rounds(240), ok = after - before < 80;
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "BAD "} ${name}: ${before.toFixed(0)} MB, and ${after.toFixed(0)} MB after three times as much`);
  await c.send("Target.closeTarget", { targetId: p.targetId });
}
c.raw("Browser.close"); await b.ended; process.exit(bad ? 1 : 0);
