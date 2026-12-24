// Runs the parser tests that browsers share (https://github.com/web-platform-tests/wpt).
//
//   CYCLOPS=./cyclops node tools/html_spec.mjs <checkout> [part of a file name] [--list]
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2), list = args.includes("--list"), [checkout, part = ""] = args.filter((a) => !a.startsWith("--"));
if (!checkout) { console.error("usage: node tools/html_spec.mjs <checkout> [part of a file name] [--list]"); process.exit(2); }
const folder = join(checkout, "html/syntax/parsing/resources");

/** A file is a list of tests; a test is a list of parts that begin with `#name`. */
const testsOf = (text) => text.split(/(?:^|\n)#data\n/).slice(1).map((test) => {
  const out = { data: "", document: "", fragment: null, isOff: false, isOn: false }, lines = test.split("\n"); let at = "data"; const parts = { data: [] };
  for (const line of lines) { const m = /^#(errors|new-errors|document-fragment|document|script-off|script-on|description)$/.exec(line); if (m) { at = m[1]; parts[at] = []; } else parts[at].push(line); }
  out.data = parts.data.join("\n"); out.document = parts.document.join("\n").replace(/\n+$/, ""); out.fragment = parts["document-fragment"]?.[0] ?? null; out.isOff = "script-off" in parts; out.isOn = "script-on" in parts;
  return out;
});

/** Runs in the page: the tree the way the tests write it. */
const inside = (tests) => {
  const SPACES = { "http://www.w3.org/2000/svg": "svg ", "http://www.w3.org/1998/Math/MathML": "math " };
  const show = (node, depth, out) => {
    const pad = "| " + "  ".repeat(depth);
    if (node.nodeType === 10) out.push(`${pad}<!DOCTYPE ${node.name}${node.publicId || node.systemId ? ` "${node.publicId}" "${node.systemId}"` : ""}>`);
    else if (node.nodeType === 8) out.push(`${pad}<!-- ${node.data} -->`);
    else if (node.nodeType === 3) out.push(`${pad}"${node.data}"`);
    else if (node.nodeType === 1) {
      out.push(`${pad}<${SPACES[node.namespaceURI] ?? ""}${node.localName}>`);
      const names = [...node.attributes].map((a) => [a.namespaceURI ? a.name.replace(":", " ") : a.name, a.value]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
      for (const [k, v] of names) out.push(`${pad}  ${k}="${v}"`);
      if (node.localName === "template" && node.content) { out.push(`${pad}  content`); for (const c of node.content.childNodes) show(c, depth + 2, out); }
      for (const c of node.childNodes) show(c, depth + 1, out);
    }
    return out;
  };
  return tests.map((t) => {
    try {
      if (t.fragment === null) { const out = [], d = t.isOn ? document.implementation.createHTMLDocument() : new DOMParser().parseFromString(t.data, "text/html"); if (t.isOn) { d.open(); d.write(t.data); d.close(); } for (const c of d.childNodes) show(c, 0, out); return out.join("\n"); }
      const [space, name] = t.fragment.includes(" ") ? t.fragment.split(" ") : ["", t.fragment];
      const e = space ? document.createElementNS(space === "svg" ? "http://www.w3.org/2000/svg" : "http://www.w3.org/1998/Math/MathML", name) : document.createElement(name);
      e.innerHTML = t.data; const out = []; for (const c of (e.content ?? e).childNodes) show(c, 0, out); return out.join("\n");
    } catch (x) { return `threw ${x}`; }
  });
};

const dir = mkdtempSync(join(tmpdir(), "cyclops-html-"));
let good = 0, all = 0;
for (const name of readdirSync(folder).filter((n) => n.endsWith(".dat") && n.includes(part)).sort()) {
  // `DOMParser` runs no scripts, a document that is written to and `innerHTML` do.
  const tests = testsOf(readFileSync(join(folder, name), "utf8")).filter((t) => !(t.isOff && t.fragment !== null)), file = join(dir, `${name}.js`);
  writeFileSync(file, `console.log(JSON.stringify((${inside})(${JSON.stringify(tests)})));`);
  const out = await new Promise((done) => execFile(process.env.CYCLOPS ?? "./cyclops", ["js", file], { encoding: "utf8", timeout: 30_000, maxBuffer: 1 << 28 }, (_, a, b) => done(a + b)));
  let got = []; try { got = JSON.parse(out.split("\n")[0]); } catch { console.log(`${name} broke: ${out.slice(0, 200)}`); }
  const bad = tests.map((t, i) => [t, got[i]]).filter(([t, g]) => t.document !== g);
  good += tests.length - bad.length; all += tests.length;
  if (bad.length) console.log(`${String(bad.length).padStart(5)} failed of ${String(tests.length).padStart(4)}  ${name}`);
  if (list) for (const [t, g] of bad) console.log(`--- ${JSON.stringify(t.data)}${t.fragment ? ` in ${t.fragment}` : ""}\nwanted\n${t.document}\ngot\n${g}`);
}
rmSync(dir, { recursive: true });
console.log(`${good}/${all} trees as they should be`);
