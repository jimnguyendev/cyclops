// Which picture an `<img>` shows: `srcset`, `sizes` and `<picture>`.
(function (host, window) {
"use strict";
const { attr, hasAttr: has, isHtml, view } = host;

const PICTURES = /^image\/(png|x-png|apng|jpe?g|gif|webp|svg\+xml|bmp|x-icon|vnd\.microsoft\.icon)$/i, SPACE = /[\t\n\f\r ]/;

/** `a.png 1x, b.png 2x` as `[{ url, w, x }]`. What cannot be read is left out. */
const candidates = host.sourceSet = (text) => {
  const out = [], n = text.length; let at = 0;
  for (;;) {
    while (at < n && (SPACE.test(text[at]) || text[at] === ",")) at++;
    if (at >= n) return out;
    let from = at; while (at < n && !SPACE.test(text[at])) at++;
    let url = text.slice(from, at); const words = [];
    if (url.endsWith(",")) url = url.replace(/,+$/, "");
    else {
      let depth = 0, word = "";
      for (;; at++) {
        const c = text[at];
        if (c === undefined || c === "," && depth === 0) { if (word !== "") words.push(word); at++; break; }
        if (SPACE.test(c) && depth === 0) { if (word !== "") words.push(word); word = ""; continue; }
        if (c === "(") depth = 1; else if (c === ")") depth = 0;
        word += c;
      }
    }
    let w, x, h, isBad = false;
    for (const d of words) {
      const whole = /^\d+$/.test(d.slice(0, -1)), kind = d[d.length - 1];
      if (kind === "w" && whole) { if (w !== undefined || x !== undefined || +d.slice(0, -1) === 0) isBad = true; else w = +d.slice(0, -1); }
      else if (kind === "x" && /^-?(\d+|\d*\.\d+)(e[+-]?\d+)?$/i.test(d.slice(0, -1))) { const v = +d.slice(0, -1); if (w !== undefined || x !== undefined || h !== undefined || v < 0) isBad = true; else x = v; }
      else if (kind === "h" && whole) { if (h !== undefined || x !== undefined || +d.slice(0, -1) === 0) isBad = true; else h = +d.slice(0, -1); }
      else isBad = true;
    }
    if (h !== undefined && w === undefined) isBad = true;
    if (!isBad) out.push({ url, w, x });
  }
};

const LENGTH = /^[+-]?(\d+|\d*\.\d+)(e[+-]?\d+)?(px|em|rem|ex|ch|cap|ic|lh|rlh|cm|mm|q|in|pc|pt|[sld]?v(w|h|min|max|i|b))$/i, SUM = /^(calc|min|max|clamp|abs|round|hypot)\(.*\)$/is;
/** How wide the picture will be: the first part of `sizes` whose condition holds. */
const widthIn = host.sizeIn = (text, e) => {
  for (const part of host.splitCss(text.replace(/\/\*[^]*?\*\//g, ""), ",")) {
    const words = host.splitCss(part.trim(), " "), last = words.pop() ?? ""; let width;
    if (last.toLowerCase() === "auto") { if (words.length === 0 && attr(e, "loading")?.toLowerCase() === "lazy") { width = host.isConnected(e) ? host.contentSize(e).width : 0; if (!(width > 0)) width = undefined; } }
    else if (/^[+-]?0+(\.0+)?$/.test(last)) width = 0;
    else if (LENGTH.test(last) || SUM.test(last)) { const v = host.lengthIn(last, NaN, 16); if (v !== null && v >= 0) width = v; }
    if (width === undefined) continue;
    if (words.length === 0) return width;
    // Conditions that nobody knows count as not fulfilled.
    if (/^(and|or)$/i.test(words[words.length - 1]) || words.some((w) => !/^\(|^(not|and|or|only|all|screen|print)$/i.test(w))) continue;
    if (host.mediaMatches(words.join(" "))) return width;
  }
  return view.width;
};

/** The picture to show, `{ url, density }`, or `null` if there is none. */
const pick = host.pickSource = (e) => {
  const box = host.parent(e), offers = [];
  if (box !== null && isHtml(box, "picture")) for (const s of host.childrenOf(box)) {
    if (s === e) break;
    if (isHtml(s, "source") && has(s, "srcset") && (!has(s, "media") || host.mediaMatches(attr(s, "media"))) && (!has(s, "type") || attr(s, "type").trim() === "" || PICTURES.test(attr(s, "type").split(";")[0].trim()))) offers.push(s);
  }
  for (const s of [...offers, e]) {
    let list = candidates(attr(s, "srcset") ?? "");
    const hasWidths = list.some((c) => c.w !== undefined);
    if (s === e) { const src = attr(e, "src") ?? ""; if (src.trim() !== "" && !hasWidths && !list.some((c) => (c.x ?? 1) === 1)) list.push({ url: src }); }
    if (list.length === 0) continue;
    const width = hasWidths ? widthIn(attr(s, "sizes") ?? attr(e, "sizes") ?? "", e) : 0, seen = new Set();
    list = list.map((c) => ({ url: c.url, density: c.w === undefined ? c.x ?? 1 : width === 0 ? Infinity : c.w / width })).filter((c) => !seen.has(c.density) && seen.add(c.density)).sort((a, b) => a.density - b.density);
    const wanted = view.scale || 1, best = list.find((c) => c.density >= wanted) ?? list[list.length - 1];
    return { url: host.resolve(best.url, e), density: best.density, width: width || undefined };
  }
  return null;
};
})
