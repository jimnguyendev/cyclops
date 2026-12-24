// Opens real sites and says how many of the words that Chrome shows cyclops prints too.
//
//   npm install puppeteer-core            somewhere, to drive Chrome
//   CYCLOPS=./cyclops node tools/sites.mjs <folder with node_modules> [part of an address] [--missing]
//
// CHROME names the browser to compare with. --missing lists words that were not found. Sites
// change from one minute to the next, so 100% is not always possible, and some block robots.
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const args = process.argv.slice(2), missing = args.includes("--missing"), [modules, part = ""] = args.filter((a) => !a.startsWith("--"));
if (!modules) { console.error("usage: node tools/sites.mjs <folder with node_modules> [part of an address] [--missing]"); process.exit(2); }
const puppeteer = createRequire(join(resolve(modules), "x.js"))("puppeteer-core");
const SITES = ["https://react.dev/", "https://developer.mozilla.org/en-US/docs/Web/JavaScript", "https://en.wikipedia.org/wiki/Web_browser", "https://news.ycombinator.com/", "https://docs.python.org/3/tutorial/index.html", "https://www.rust-lang.org/", "https://go.dev/", "https://lobste.rs/", "https://quotes.toscrape.com/js/", "https://todomvc.com/examples/react/dist/", "https://vuejs.org/", "https://vite.dev/", "https://preactjs.com/", "https://github.com/tc39/test262", "https://excalidraw.com/", "https://tailwindcss.com/", "https://nextjs.org/docs", "https://blood-lang.org/", "https://angular.dev/", "https://svelte.dev/", "https://vnexpress.net/", "https://www.npmjs.com/package/react", "https://stackoverflow.com/questions", "https://www.bbc.com/news"].filter((s) => s.includes(part));

const words = (text) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []);
const profile = mkdtempSync(join(tmpdir(), "cyclops-sites-"));
const chrome = await puppeteer.launch({ executablePath: process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, userDataDir: profile, args: ["--mute-audio", "--no-first-run"] });
const inChrome = async (url) => {
  const page = await chrome.newPage();
  try { await page.goto(url, { waitUntil: "networkidle2", timeout: 20_000 }).catch(() => {}); return await page.evaluate(() => document.body?.innerText ?? ""); } finally { await page.close(); }
};
const here = (url) => new Promise((done) => { const from = Date.now(); execFile(process.env.CYCLOPS ?? "./cyclops", ["fetch", url, "--text", "--timeout", "20000"], { encoding: "utf8", timeout: 30_000, maxBuffer: 1 << 26 }, (_, out, err) => done([out, ((Date.now() - from) / 1000).toFixed(1), err])); });

let next = 0, good = 0, crashed = 0;
await Promise.all(Array.from({ length: 3 }, async () => {
  while (next < SITES.length) {
    const url = SITES[next++];
    try {
      const [text, [out, seconds, err]] = await Promise.all([inChrome(url), here(url)]), want = words(text), got = words(out), lost = [...want].filter((w) => !got.has(w));
      if (err.includes("blood crash")) crashed++;
      const share = want.size ? Math.round(100 * (1 - lost.length / want.size)) : 0; if (share >= 97) good++;
      console.log(`${String(share).padStart(4)}%  ${String(want.size).padStart(5)} words  ${seconds.padStart(5)} s  ${url}${out.trim() ? "" : `  ${err.trim().split("\n")[0]}`}`);
      if (missing) console.log(`       ${lost.slice(0, 60).join(" ")}`);
    } catch (e) { console.log(`   ?  ${url} ${e.message}`); }
  }
}));
await chrome.close(); rmSync(profile, { recursive: true, force: true });
console.log(`${good} of ${SITES.length} sites have at least 97%${crashed ? `, and ${crashed} CRASHED it` : ""}`);
if (crashed) process.exit(1);
