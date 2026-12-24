// Turns obscura's own Rust tests into cases any engine can run: a page, a script, the expected value.
//
//   node tools/obscura_cases.mjs <obscura checkout> > cases.json
//
// Only tests of the simplest shape are taken: one page and `assert_eq!(evaluate(...), json)`.
// Nothing of obscura is copied into this repository; the checkout stays where it is.
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[2];
if (!root) { console.error("usage: node tools/obscura_cases.mjs <obscura checkout>"); process.exit(2); }

const source = readFileSync(join(root, "crates/obscura-js/src/runtime.rs"), "utf8");
const starts = [...source.matchAll(/#\[(?:tokio::)?test[^\]]*\]\s*(?:async )?fn (\w+)\(\)[^{]*\{/g)];
const cases = [];
const skipped = {};
const skip = why => { skipped[why] = (skipped[why] ?? 0) + 1; };

for (let i = 0; i < starts.length; i++) {
  const from = starts[i].index + starts[i][0].length;
  const body = source.slice(from, starts[i + 1]?.index ?? source.length);
  const text = tokens(body);
  const setup = text.findIndex(t => t.kind === "word" && t.text === "setup_runtime");
  if (setup < 0 || text[setup + 2]?.kind !== "string") { skip("no plain page"); continue; }
  if (text.some(t => t.kind === "word" && /^(take_dom|set_dom|state|spawn|tick|run_event_loop|set_url|await|format|with_dom)$/.test(t.text))) { skip("needs the host"); continue; }
  const steps = [];
  let fits = true;
  for (let k = 0; k < text.length; k++) {
    if (text[k].kind !== "word" || !/^(evaluate|evaluate_script|execute_script)$/.test(text[k].text)) continue;
    // execute_script takes a name first
    let at = k + 2;
    if (text[k].text === "execute_script" && text[at + 1]?.text === ",") at += 2;
    if (text[at]?.kind !== "string") { fits = false; break; }
    steps.push({ script: text[at].value, expected: expectedAfter(text, at) });
  }
  if (!fits || !steps.length) { skip("script is built at run time"); continue; }
  if (!steps.some(s => s.expected !== undefined)) { skip("no literal result"); continue; }
  cases.push({ name: starts[i][1], html: text[setup + 2].value, steps });
}
console.error(`${cases.length} of ${starts.length} tests taken; skipped: ${JSON.stringify(skipped)}`);
process.stdout.write(JSON.stringify(cases));

/** The `json!(...)` or literal that `assert_eq!` compares the call with. */
function expectedAfter(text, at) {
  let depth = 1, k = at + 1;
  for (; k < text.length && depth > 0; k++) {
    if (text[k].text === "(") depth++;
    else if (text[k].text === ")") depth--;
  }
  while (text[k]?.text === "." && /^(unwrap|expect)$/.test(text[k + 1]?.text)) {
    k += 2;
    while (text[k] && text[k].text !== ")") k++;
    k++;
  }
  if (text[k]?.text !== ",") return undefined;
  k++;
  while (text[k]?.text === "serde_json" || text[k]?.text === ":") k++;
  if (text[k]?.text !== "json" || text[k + 1]?.text !== "!") return undefined;
  k += 2;
  const parts = [];
  depth = 0;
  for (; k < text.length; k++) {
    const t = text[k];
    if (t.text === "(" ) { if (depth++) return undefined; continue; }
    if (t.text === ")") { if (--depth === 0) break; continue; }
    parts.push(t.kind === "string" ? JSON.stringify(t.value) : t.text);
  }
  try { return { json: JSON.parse(parts.join("").replace(/,([}\]])/g, "$1")) }; } catch { return undefined; }
}

/** Just enough of Rust's tokens: strings, words, numbers, and single characters. */
function tokens(s) {
  const out = [];
  let i = 0;
  while (i < s.length) {
    const rest = s.slice(i, i + 40);
    if (/\s/.test(s[i])) { i++; continue; }
    if (rest.startsWith("//")) { i = s.indexOf("\n", i); if (i < 0) break; continue; }
    const raw = /^r(#*)"/.exec(rest);
    if (raw) {
      const end = s.indexOf('"' + raw[1], i + raw[0].length);
      out.push({ kind: "string", value: s.slice(i + raw[0].length, end), text: "<string>" });
      i = end + 1 + raw[1].length;
      continue;
    }
    if (s[i] === '"') {
      let value = "", k = i + 1;
      while (s[k] !== '"') {
        if (s[k] !== "\\") { value += s[k++]; continue; }
        const c = s[k + 1];
        if (c === "\n") { k += 2; while (/\s/.test(s[k])) k++; continue; }
        if (c === "u") { const m = /^\{([0-9a-fA-F_]+)\}/.exec(s.slice(k + 2, k + 14)); value += String.fromCodePoint(parseInt(m[1], 16)); k += 2 + m[0].length; continue; }
        if (c === "x") { value += String.fromCharCode(parseInt(s.slice(k + 2, k + 4), 16)); k += 4; continue; }
        value += { n: "\n", t: "\t", r: "\r", 0: "\0" }[c] ?? c;
        k += 2;
      }
      out.push({ kind: "string", value, text: "<string>" });
      i = k + 1;
      continue;
    }
    const char = /^'(\\.[^']*|[^'\\])'/.exec(rest);
    if (char) { out.push({ kind: "char", text: char[0] }); i += char[0].length; continue; }
    const word = /^(?:[A-Za-z_]\w*|\d[\w.]*)/.exec(s.slice(i, i + 200));
    if (word) { out.push({ kind: "word", text: word[0] }); i += word[0].length; continue; }
    out.push({ kind: "char", text: s[i++] });
  }
  return out;
}
