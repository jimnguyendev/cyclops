// Which element is at which point, and where scripts are told that elements are. The answers of Chrome
// for the pages in tools/hits are kept in tools/hits/answers.json.
//
//   CYCLOPS=./cyclops node tools/hits.mjs             compare
//   node tools/hits.mjs --record CHROME               write answers.json anew
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = new URL("hits/", import.meta.url).pathname, pages = readdirSync(dir).filter((f) => f.endsWith(".html")), record = process.argv[2] === "--record";
/** The points of a grid, line by line, and the boxes of everything that has a name. */
const ASK = `JSON.stringify({
  points: Array.from({ length: 24 }, (_, y) => Array.from({ length: 36 }, (_, x) => document.elementFromPoint(x * 25 + 12, y * 25 + 12)?.id || "-").join(" ")),
  boxes: Object.fromEntries([...document.querySelectorAll("[id]")].map((e) => { const r = e.getBoundingClientRect(); return [e.id, [r.x, r.y, r.width, r.height, e.offsetWidth, e.offsetHeight].map(Math.round).join(" ")]; })) })`;
const home = mkdtempSync(join(tmpdir(), "cyclops-hits-"));
const ask = (page) => {
  if (!record) return execFileSync(process.env.CYCLOPS ?? "./cyclops", ["fetch", `file://${dir}${page}`, "--wait", "0", "--eval", ASK], { encoding: "utf8" });
  const copy = join(home, page); writeFileSync(copy, `${readFileSync(dir + page, "utf8")}<script>addEventListener("load", () => { const said = ${ASK}; document.body.textContent = "<<" + btoa(said) + ">>"; })</script>`);
  const out = execFileSync(process.argv[3], ["--headless", `--user-data-dir=${join(home, "chrome")}`, "--window-size=1280,720", "--hide-scrollbars", "--dump-dom", `file://${copy}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 30_000 });
  return atob(/&lt;&lt;([\w+/=]+)&gt;&gt;/.exec(out)[1]);
};
const said = Object.fromEntries(pages.map((page) => [page, JSON.parse(ask(page))])); rmSync(home, { recursive: true, force: true });
if (record) { writeFileSync(dir + "answers.json", JSON.stringify(said, null, 1) + "\n"); process.exit(0); }

const wanted = JSON.parse(readFileSync(dir + "answers.json", "utf8")); let bad = 0;
for (const page of pages) {
  const wrong = [];
  wanted[page].points.forEach((line, y) => { const got = said[page].points[y].split(" "); line.split(" ").forEach((w, x) => { if (got[x] !== w) wrong.push(`${x * 25 + 12},${y * 25 + 12}: got ${got[x]}, want ${w}`); }); });
  for (const [id, box] of Object.entries(wanted[page].boxes)) if (said[page].boxes[id] !== box) wrong.push(`#${id}: got ${said[page].boxes[id]}, want ${box}`);
  console.log(`${wrong.length ? "BAD " : "ok  "} ${page}${wrong.length ? `, ${wrong.length} wrong` : ""}`); for (const w of wrong.slice(0, 12)) console.log(`     ${w}`); if (wrong.length) bad++;
}
console.log(`${pages.length - bad} of ${pages.length}`); process.exit(bad ? 1 : 0);
