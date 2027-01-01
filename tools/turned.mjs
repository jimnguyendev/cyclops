// Text that runs to the left: where the boxes and the words of the pages in tools/turned are, and which
// sides `start` and `end` stand for. The answers of Chrome are kept in tools/turned/answers.json.
//
//   CYCLOPS=./cyclops node tools/turned.mjs           compare, more than 1 pixel off is a mistake
//   node tools/turned.mjs --record CHROME             write answers.json anew
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = new URL("turned/", import.meta.url).pathname, pages = readdirSync(dir).filter((f) => f.endsWith(".html")), record = process.argv[2] === "--record";
const ASK = `(() => {
  const out = [], half = (n) => Math.round(n * 2) / 2;
  for (const e of document.querySelectorAll("body *")) { if (/^(script|option|br|colgroup)$/.test(e.localName)) continue; const b = e.getBoundingClientRect(); out.push([e.id || e.parentElement.id + ">" + e.localName, ...[b.x, b.y, b.width, b.height].map(half)]); }
  const walk = document.createTreeWalker(document.body, 4), range = document.createRange();
  for (let n; n = walk.nextNode();) if (!/^(script|option|style)$/.test(n.parentElement.localName)) for (const m of n.data.matchAll(/\\S+/g)) { range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length); const b = range.getBoundingClientRect(); out.push([m[0], half(b.x), half(b.y), half(b.width)]); }
  return JSON.stringify({ boxes: out, more: window.more?.() ?? [] });
})()`;
const home = mkdtempSync(join(tmpdir(), "cyclops-turned-"));
const ask = (page) => {
  if (!record) return execFileSync(process.env.CYCLOPS ?? "./cyclops", ["fetch", `file://${dir}${page}`, "--wait", "0", "--eval", ASK], { encoding: "utf8" });
  const copy = join(home, page); writeFileSync(copy, `${readFileSync(dir + page, "utf8")}<script>addEventListener("load", () => { const said = ${ASK}; document.body.textContent = "<<" + btoa(unescape(encodeURIComponent(said))) + ">>"; })</script>`);
  const out = execFileSync(process.argv[3], ["--headless", `--user-data-dir=${join(home, "chrome")}`, "--window-size=1280,720", "--hide-scrollbars", "--dump-dom", `file://${copy}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 30000 });
  return Buffer.from(/&lt;&lt;([\w+/=]+)&gt;&gt;/.exec(out)[1], "base64").toString();
};
const said = Object.fromEntries(pages.map((page) => [page, JSON.parse(ask(page))])); rmSync(home, { recursive: true, force: true });
if (record) { writeFileSync(dir + "answers.json", "{\n" + pages.map((page) => `${JSON.stringify(page)}: { "boxes": [\n${said[page].boxes.map((b) => JSON.stringify(b)).join(",\n")}\n], "more": [\n${said[page].more.map((m) => JSON.stringify(m)).join(",\n")}\n] }`).join(",\n") + "\n}\n"); process.exit(0); }

const wanted = JSON.parse(readFileSync(dir + "answers.json", "utf8")); let bad = 0;
for (const page of pages) {
  const wrong = [], { boxes, more } = wanted[page], got = said[page];
  boxes.forEach((b, i) => { const g = got.boxes[i]; if (g === undefined || g[0] !== b[0] || b.slice(1).some((n, k) => Math.abs(n - g[k + 1]) > 1)) wrong.push(`wanted ${b.join(" ")}, got ${g?.join(" ")}`); });
  more.forEach((m, i) => { if (got.more[i] !== m) wrong.push(`wanted ${m}\n       got ${got.more[i]}`); });
  console.log(wrong.length ? "BAD " : "ok  ", page, `${boxes.length + more.length - wrong.length} of ${boxes.length + more.length}`);
  for (const w of wrong.slice(0, 12)) console.log("    " + w);
  if (wrong.length) bad++;
}
process.exit(bad ? 1 : 0);
