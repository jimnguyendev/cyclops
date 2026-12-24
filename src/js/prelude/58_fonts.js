// Fonts of the page: `@font-face`, `FontFace` and `document.fonts`.
//
// A file is fetched when a script asks for it, when a canvas writes with it, or when somebody takes
// a picture of the page. Reading a page needs none, and most pages would bring half a megabyte.
// `src/paint/page_fonts.blood` decides which file has which letters.
(function (host, window) {
"use strict";
const { fault, field, def, platform, handlers } = host;
const { document, EventTarget } = window;
const later = (f) => host.setTimer(f, 0, false);
const FACE = field(), byNumber = new Map(); let last = 0;

/** Only faces of a set are known to the layout, with their file. Others wait with theirs packed. */
const rename = (face, name) => { const a = FACE.get(face), known = byNumber.has(a.number); if (name === "") { byNumber.delete(a.number); host.dropFont(a.number); } else if (known) host.renameFont(a.number, name); else { byNumber.set(a.number, face); tell(face, name); if (a.bytes !== undefined) host.giveFont(a.number, a.bytes); } };
/** Whether these bytes are a font. If so, the face has it. */
const take = (face, bytes) => { const a = FACE.get(face), known = byNumber.has(a.number); if (!known) tell(face, ""); const isGood = host.giveFont(a.number, bytes); if (isGood) a.bytes = bytes; if (!known) host.dropFont(a.number); return isGood; };

/** `U+0-7F, U+4??` as first and last character by turns. */
const rangesOf = (text) => { const out = []; for (const part of text.split(",")) { const m = /^\s*U\+([0-9a-f]{0,6})(\?{0,6})(?:-([0-9a-f]{1,6}))?\s*$/i.exec(part); if (m === null || m[1] + m[2] === "") continue; const from = parseInt(m[1] + m[2].replace(/\?/g, "0"), 16), to = m[3] !== undefined ? parseInt(m[3], 16) : parseInt(m[1] + m[2].replace(/\?/g, "f"), 16); if (from <= to) out.push(from, to); } return out; };
const weightsOf = (text) => { const n = text.trim().split(/\s+/).map((w) => w === "bold" ? 700 : w === "normal" || w === "auto" ? 400 : parseFloat(w) || 400); return [n[0], n[1] ?? n[0]]; };
const partOf = (text) => { const m = /^\s*([\d.]+)%\s*$/.exec(text ?? ""); return m === null ? -1 : m[1] / 100; };
/** Where the files are, best first. Kinds that cannot be read are left out. */
const sourcesOf = (text, base) => {
  const out = [], re = /url\(\s*("[^"]*"|'[^']*'|[^)]*?)\s*\)(?:\s*format\(\s*["']?([^"')]*)["']?\s*\))?/gi;
  for (let m; (m = re.exec(text)) !== null;) { const url = m[1].replace(/^["']|["']$/g, ""), kind = m[2]?.toLowerCase(); if (url === "" || kind !== undefined && !/^(woff2?|truetype|opentype|collection)(-variations)?$/.test(kind)) continue; try { out.push(new window.URL(url, base).href); } catch { /* Not an address. */ } }
  return out;
};
const unquoted = (name) => String(name).trim().replace(/^(["'])([\s\S]*)\1$/, "$2");

class FontFace {
  constructor(family, source, about = {}) {
    if (arguments.length < 2) throw new TypeError(`Failed to construct 'FontFace': 2 arguments required, but only ${arguments.length} present.`);
    const a = { number: ++last, family: String(family), status: "unloaded", about: { style: "normal", weight: "normal", stretch: "normal", unicodeRange: "U+0-10FFFF", featureSettings: "normal", variationSettings: "normal", display: "auto", ascentOverride: "normal", descentOverride: "normal", lineGapOverride: "normal", sizeAdjust: "100%" }, sources: [], done: Promise.withResolvers(), fromSheet: false };
    for (const k in a.about) if (about[k] !== undefined) a.about[k] = String(about[k]);
    a.done.promise.catch(() => {}); FACE.set(this, a);
    if (typeof source === "string") a.sources = sourcesOf(source, document.baseURI);
    else { const bytes = ArrayBuffer.isView(source) ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength) : new Uint8Array(source); settle(this, take(this, bytes.slice()), "SyntaxError", "Invalid font data in ArrayBuffer."); }
  }
  get family() { return FACE.get(this).family; } set family(v) { const a = FACE.get(this); a.family = String(v); if (SET.has(this)) rename(this, unquoted(a.family)); }
  get status() { return FACE.get(this).status; } get loaded() { return FACE.get(this).done.promise; }
  load() { fetchFace(this); return this.loaded; }
}
for (const k of ["style", "weight", "stretch", "unicodeRange", "featureSettings", "variationSettings", "display", "ascentOverride", "descentOverride", "lineGapOverride", "sizeAdjust"])
  Object.defineProperty(FontFace.prototype, k, { get() { return FACE.get(this).about[k]; }, set(v) { FACE.get(this).about[k] = String(v); }, enumerable: true, configurable: true });
platform(FontFace);

/** Makes a face known to the layout. Without a name nothing uses it. */
const tell = (face, name) => { const { number, about: d } = FACE.get(face), size = partOf(d.sizeAdjust), ranges = rangesOf(d.unicodeRange); host.addFont(number, name, [...weightsOf(d.weight), size < 0 ? 1 : size, partOf(d.ascentOverride), partOf(d.descentOverride), partOf(d.lineGapOverride)], /^\s*(italic|oblique)/i.test(d.style), ranges.length === 2 && ranges[0] === 0 && ranges[1] === 0x10ffff ? [] : ranges); };
const settle = (face, isGood, name, message) => { const a = FACE.get(face); a.status = isGood ? "loaded" : "error"; if (isGood) a.done.resolve(face); else a.done.reject(fault(name, message)); };

/** Fetches the file of a face, from the first source that has a good one. */
const fetchFace = (face) => {
  const a = FACE.get(face); if (a.status !== "unloaded") return; a.status = "loading"; begin(face);
  const over = (isGood) => { settle(face, isGood, "NetworkError", "A network error occurred."); end(face); };
  const next = (i) => {
    if (i >= a.sources.length) { over(false); return; }
    let isRight = false;
    host.send({ method: "GET", url: a.sources[i], headers: [], mode: "cors", credentials: "same-origin", redirect: "follow", referrer: "about:client", kind: "Font" }, (what, about, bytes) => {
      if (what === "head") isRight = about.status >= 200 && about.status < 300;
      else if (what === "end") { if (isRight && bytes !== undefined && take(face, bytes)) over(true); else next(i + 1); }
      else if (what === "fail") next(i + 1);
    });
  };
  next(0);
};

// The set of a document. Faces from style sheets come first, in the order of the sheets.
const SET = new Set(); let sheetFaces = [], byRule = new WeakMap();
let running = new Set(), finished = [], ready;
const begin = (face) => { if (running.size === 0) { ready = Promise.withResolvers(); later(() => host.fire(fonts, "loading", { fontfaces: [face] }, FontFaceSetLoadEvent)); } running.add(face); };
const end = (face) => { running.delete(face); finished.push(face); if (running.size > 0) return; const all = finished; finished = []; ready.resolve(fonts); const good = all.filter((f) => f.status === "loaded"), bad = all.filter((f) => f.status === "error"); host.fire(fonts, "loadingdone", { fontfaces: good }, FontFaceSetLoadEvent); if (bad.length > 0) host.fire(fonts, "loadingerror", { fontfaces: bad }, FontFaceSetLoadEvent); };
class FontFaceSetLoadEvent extends window.Event { #faces; constructor(type, init = {}) { super(type, init); this.#faces = [...init.fontfaces ?? []]; } get fontfaces() { return this.#faces; } } platform(FontFaceSetLoadEvent);
const everything = () => { host.indexStyles(); return [...sheetFaces, ...SET].filter((f, i, all) => all.indexOf(f) === i); };

const SIZE = /^([\s\S]*?)(?:^|\s)((?:[\d.]+(?:px|pt|pc|em|rem|%|ex|ch|in|cm|mm|q|vw|vh))|(?:xx?-)?(?:small|large)|medium|smaller|larger)(?:\s*\/\s*\S+)?\s+(\S[\s\S]*)$/i;
/** The faces that a `font` asks for, for some text: all of them, or those that are not here yet. */
const facesFor = (font, text, all) => {
  const m = SIZE.exec(String(font).trim()); if (m === null) throw fault("SyntaxError", `Failed to execute 'load' on 'FontFaceSet': Could not resolve '${font}' as a font.`);
  const weight = /\b(bold|bolder|lighter|[1-9]\d{0,3})\b/i.exec(m[1])?.[1].toLowerCase() ?? "400";
  const found = host.fontsFor(m[3], weight, /\b(italic|oblique)\b/i.test(m[1]), text, all);
  return found === "" ? [] : found.split(" ").map((n) => byNumber.get(+n));
};
class FontFaceSet extends EventTarget {
  get size() { return everything().length; } get status() { return running.size > 0 ? "loading" : "loaded"; } get ready() { if (ready === undefined) { ready = Promise.withResolvers(); ready.resolve(fonts); } return ready.promise; }
  add(face) { if (!FACE.has(face)) throw new TypeError("Failed to execute 'add' on 'FontFaceSet': parameter 1 is not of type 'FontFace'."); const a = FACE.get(face); if (a.fromSheet) throw fault("InvalidModificationError", "Failed to execute 'add' on 'FontFaceSet': Cannot add a CSS-connected FontFace."); SET.add(face); rename(face, unquoted(a.family)); return this; }
  delete(face) { if (!SET.delete(face)) return false; rename(face, ""); return true; } clear() { for (const f of [...SET]) this.delete(f); } has(face) { return everything().includes(face); }
  forEach(f, self = undefined) { for (const face of everything()) f.call(self, face, face, this); } values() { return everything().values(); } keys() { return this.values(); } * entries() { for (const f of everything()) yield [f, f]; }
  load(font, text = " ") { return new Promise((yes, no) => { host.indexStyles(); const faces = facesFor(font, String(text), true); for (const f of faces) fetchFace(f); Promise.all(faces.map((f) => f.loaded)).then(yes, no); }); }
  check(font, text = " ") { host.indexStyles(); return facesFor(font, String(text), false).length === 0; }
}
FontFaceSet.prototype[Symbol.iterator] = FontFaceSet.prototype.values; handlers(FontFaceSet.prototype, ["onloading", "onloadingdone", "onloadingerror"]); platform(FontFaceSet);
const fonts = new FontFaceSet();
def(window.Document.prototype, {}); host.fontSet = () => fonts;

/** Takes over the `@font-face` rules of all style sheets: pairs of the rule and the address of its sheet. */
host.setFontRules = (rules) => {
  if (rules.length === 0 && sheetFaces.length === 0) return;
  const old = sheetFaces; sheetFaces = [];
  for (const [rule, base] of rules) {
    let face = byRule.get(rule);
    if (face === undefined) {
      const s = rule.style, get = (n) => s.getPropertyValue(n) || undefined, family = get("font-family"), src = get("src"); if (family === undefined || src === undefined) continue;
      face = new FontFace(family, "", { style: get("font-style"), weight: get("font-weight"), stretch: get("font-stretch"), unicodeRange: get("unicode-range"), display: get("font-display"), ascentOverride: get("ascent-override"), descentOverride: get("descent-override"), lineGapOverride: get("line-gap-override"), sizeAdjust: get("size-adjust") });
      const a = FACE.get(face); a.fromSheet = true; a.sources = sourcesOf(src, base ?? document.baseURI); byRule.set(rule, face);
    }
    sheetFaces.push(face);
  }
  for (const f of old) if (!sheetFaces.includes(f)) rename(f, "");
  for (const f of sheetFaces) if (!old.includes(f)) rename(f, unquoted(f.family));
};

/** Fetches what the text of the page needs, then goes on. New files may show that others are needed. */
host.loadFonts = (then, round = 0) => {
  const missing = byNumber.size === 0 || round > 2 ? "" : host.askStyle(host.missingFonts) ?? "";
  const faces = missing === "" ? [] : missing.split(" ").map((n) => byNumber.get(+n)).filter((f) => f.status === "unloaded" || f.status === "loading");
  if (faces.length === 0) { then(); return; }
  for (const f of faces) fetchFace(f);
  Promise.allSettled(faces.map((f) => f.loaded)).then(() => { host.pageSize(); host.loadFonts(then, round + 1); });
};
/** A canvas writes with what is there, and fetches the rest for the next time. */
host.wantFont = (font, text) => { if (byNumber.size === 0) return; try { for (const f of facesFor(font, text, false)) fetchFace(f); } catch { /* No font at all. */ } };
})
