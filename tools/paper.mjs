// Pages on paper: sheets, page styles, embedded fonts and the text that can be copied out.
//
//   node tools/paper.mjs [--bin FILE]
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateSync } from "node:zlib";

const at = process.argv.indexOf("--bin"), bin = at < 0 ? process.env.CYCLOPS : process.argv[at + 1];
const folder = await mkdtemp(join(tmpdir(), "cyclops-paper-"));

/** What is in a PDF that Cyclops has written: for each sheet its size, its text, its fonts and how many pictures it has. */
const read = (file) => {
  const all = file.toString("latin1"), objects = new Map();
  for (const m of all.matchAll(/(?:^|\n)(\d+) 0 obj\n([\s\S]*?)\nendobj/g)) objects.set(+m[1], m[2]);
  const streamOf = (n) => { const o = objects.get(n), from = o.search(/stream\r?\n/); return inflateSync(Buffer.from(o.slice(o.indexOf("\n", from) + 1, o.lastIndexOf("endstream")), "latin1")).toString("latin1"); };
  const letters = new Map();
  const lettersOf = (font) => {
    if (letters.has(font)) return letters.get(font);
    const known = new Map(), map = streamOf(+/\/ToUnicode (\d+)/.exec(objects.get(font))[1]), text = (hex) => Buffer.from(hex, "hex").swap16().toString("utf16le");
    for (const block of map.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const m of block[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi)) known.set(parseInt(m[1], 16), text(m[2]));
    known.isWhole = map.includes("beginbfrange"); letters.set(font, known); return known;
  };
  const sheets = [];
  for (const o of objects.values()) {
    if (!o.startsWith("<< /Type /Page /")) continue;
    const [, width, height] = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(o).map(Number), marks = streamOf(+/\/Contents (\d+)/.exec(o)[1]);
    const fonts = new Map([.../\/Font <<(.*?)>>/.exec(o)[1].matchAll(/\/(\w+) (\d+) 0 R/g)].map((m) => [m[1], +m[2]])); let text = "", font;
    for (const m of marks.matchAll(/\/(\w+) [\d.]+ Tf|<([0-9a-f]+)>/gi)) { if (m[1] !== undefined) { font = lettersOf(fonts.get(m[1])); text += " "; } else for (const c of m[2].match(/.{4}/g) ?? []) text += font.get(parseInt(c, 16)) ?? (font.isWhole ? String.fromCharCode(parseInt(c, 16)) : "?"); }
    sheets.push({ width: Math.round(width), height: Math.round(height), text: text.replace(/\s+/g, " ").trim(), marks, pictures: (/\/XObject <<(.*?)>>/.exec(o)[1].match(/\/\w+ \d+ 0 R/g) ?? []).length });
  }
  return { sheets, embedded: [...all.matchAll(/\/FontName \/(\S+)[^>]*\/FontFile2/g)].map((m) => m[1]), size: file.length };
};

const print = async (html, options) => {
  const page = join(folder, "page.html"), out = join(folder, "page.pdf"); await writeFile(page, html);
  await new Promise((done, fail) => execFile(bin, ["fetch", `file://${page}`, "--pdf", out, ...options === undefined ? [] : ["--pdf-options", JSON.stringify(options)]], { timeout: 30000 }, (e) => e ? fail(e) : done()));
  return read(await readFile(out));
};

const A5 = "420x595", FLAT = "595x420", sizes = (p) => p.sheets.map((s) => `${s.width}x${s.height}`).join(), texts = (p) => p.sheets.map((s) => s.text).join("|");
const DOT = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
let bad = 0;
const check = (name, got, want) => { const is = JSON.stringify(got) === JSON.stringify(want); if (!is) bad++; console.log(`${is ? "ok  " : "BAD "} ${name}${is ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`}`); };

{
  const p = await print(`<title>T</title><style>body{font:16px Arial}</style><h1>Office files</h1><p>Tiếng Việt: đường, ngữ <b>bold</b></p>`);
  check("letters are text in embedded fonts", [p.embedded.length >= 2 && p.embedded.every((n) => /^[A-Z]{6}\+/.test(n)), p.sheets[0].pictures, /Office files/.test(p.sheets[0].text), p.sheets[0].text.replace(/ /g, "").includes("TiếngViệt:đường,ngữ")], [true, 0, true, true]);
  check("and the file is small", p.size < 40000, true);
  const r = await print(`<p>Office files</p>`, { vector: false });
  check("one picture for a sheet if that is asked for", [r.embedded.length, r.sheets[0].pictures, r.sheets[0].text], [0, 1, "Office files"]);
}
{
  const p = await print(`<style>div{width:90px;height:40px;margin:9px}</style><div style="box-shadow:2px 2px 9px red">shadow</div><div style="background:linear-gradient(red,blue);color:#fff">blend</div><div style="opacity:.5">pale</div><img src="${DOT}" width=50 height=50><p>plain</p>`);
  check("only what needs it is a picture", [p.sheets[0].pictures >= 2, ["shadow", "blend", "pale", "plain"].filter((w) => !p.sheets[0].text.includes(w))], [true, []]);
}
{
  const side = (n) => `@${n}{content:"${n}"}`;
  const style = `<style>@page{size:A5;margin:20mm;@bottom-center{content:counter(page) " of " counter(pages)}}@page :left{${side("top-left")}}@page :right{${side("top-right")}}@page :first{@bottom-center{content:none}}@page :blank{@top-center{content:"blank"}}@page Wide{size:A5 landscape}@page Wide:left{@top-center{content:"wide left"}}body{margin:0;font:12px/15px Arial}`;
  const p = await print(`${style}.w{page:Wide}h2{break-before:right}</style><p>one</p><div class=w>two</div><div class=w>too</div><p>three</p><h2>four</h2>`);
  check("named pages have their own size", sizes(p), [A5, FLAT, A5, A5, A5].join());
  check("left, right, first and blank ones have their own margins", texts(p), "one top-right|two too 2 of 5 top-left wide left|three 3 of 5 top-right|4 of 5 top-left blank|four 5 of 5 top-right");
  const q = await print(`${style}h2{break-before:page}</style><p>one</p><h2>two</h2>`);
  check("a cut before a tight line makes one sheet and not two", q.sheets.length, 2);
  const wide = await print(`<style>@page{size:A5;margin:0}@page w{size:A5 landscape}body{margin:0}.w{page:w;background:#00f;height:9px}</style><p>a</p><div class=w>b</div>`);
  const fill = /\n([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) re/.exec(wide.sheets[1].marks.replace(/ (?=[\d.-]+ [\d.-]+ [\d.-]+ [\d.-]+ re)/g, "\n")), scale = 1 / (+/q ([\d.]+) 0 0 -/.exec(wide.sheets[1].marks)?.[1] || 1);
  check("what is on a wider page is laid out wider", fill !== null && Math.abs(+fill[3] / scale - 595) < 2, true);
  const back = await print(`<html dir=rtl><style>@page{size:A5}@page :left{${side("top-left")}}@page :right{${side("top-right")}}h2{break-before:recto}</style><p>1</p><h2>2</h2>`);
  check("a book that is read from the right begins with a left sheet", [back.sheets.length, back.sheets[0].text.includes("top-left"), back.sheets[1].text], [3, true, "top-right"]);
}
{
  const p = await print(`<style>@page{size:A5;margin:10mm}thead{display:table-header-group}td{height:60px}</style><div style="position:fixed;top:0;right:0">mark</div><table><thead><tr><th>Head</th></tr></thead>${Array.from({ length: 30 }, (_, i) => `<tr><td>row ${i}.</td></tr>`).join("")}</table><p><a href="https://example.com/x">link</a></p>`);
  check("headings of tables and fixed things come again", [p.sheets.length > 2, p.sheets.slice(0, -1).every((s) => s.text.includes("Head") && s.text.includes("mark"))], [true, true]);
  check("every row is there once", Array.from({ length: 30 }, (_, i) => texts(p).split(`row ${i}.`).length - 1).every((n) => n === 1), true);
  const some = await print(`<style>@page{size:A5}p{break-after:page}</style><p>a</p><p>b</p><p>c</p>d`, { pageRanges: "2-3" });
  check("a range of sheets", texts(some), "b|c");
  const both = await print(`<p>body</p>`, { displayHeaderFooter: true, headerTemplate: "<span style='font-size:10px'>top</span>", footerTemplate: "<span class=pageNumber style='font-size:10px'></span>", paperWidth: 4, paperHeight: 4 });
  check("a header and a footer", [sizes(both), both.sheets[0].text], ["288x288", "body top 1"]);
}
const twice = await print("<style>@page{@bottom-center{content:counter(page)}}</style><div style='background:rgba(0,0,0,.3);padding:20px'>Paid <span style='opacity:.9'>pale</span></div>", { printBackground: true });
check("what can be seen through is not painted twice", [twice.sheets[0].pictures, /SMask/.test(twice.sheets[0].marks)], [1, false]);
check("two cuts at one place that want different sides", (await print("<p>One</p><div style='break-after:left'></div><p style='break-before:right'>Two")).sheets.map((s) => s.text), ["One", "", "Two"]);
check("a page style without room does not count", (await print("<style>@page n{margin:600px}</style><p>x<p style='page:n'>y")).sheets.map((s) => s.text), ["x", "y"]);
// From left to right as they stand: what opens in Hebrew is drawn as what closes.
check("brackets in Hebrew are the letters they were", (await print("<body dir=rtl><p>אב (גד)")).sheets[0].text.replace(/\s/g, ""), ")דג(בא");
await rm(folder, { recursive: true });
process.exitCode = bad ? 1 : 0;
