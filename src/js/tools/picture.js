// A picture of the page. The page brings its images here and says what is wanted; `src/layout`
// paints it, once a request of the kind "paint" is acted on. Loaded when somebody asks.
(function (host, window) {
"use strict";
const { ask, attr, isHtml, JSON } = host;
const { document } = window;
/** How long images may take, all together. */
const PATIENCE = 5000;
/** No side of a picture is longer than this. */
const LONGEST = 16384;
const ACCEPT = "image/avif,image/webp,image/png,image/jpeg,image/gif,image/svg+xml;q=0.9,*/*;q=0.5";

const failed = new Set();
const load = (url, then) => {
  const known = host.localAnswer(url);
  if (known !== null) { then(known.bytes); return; }
  if (!/^(https?|file):/.test(url)) { then(); return; }
  return ask("fetch", { url: url.split("#")[0], method: "GET", headers: [["Accept", ACCEPT]], type: "Image", redirect: "follow" }, undefined, (what, about, bytes) => { if (what === "end") then(bytes); else if (what === "fail") then(); });
};

/** What an `img` shows. */
const sourceOf = (e) => {
  if (isHtml(e, "img")) { const from = host.pickSource(e); if (from !== null) return from.url; }
  const src = attr(e, isHtml(e, "video") ? "poster" : "src"); if (src) return host.resolve(src, e);
  const first = (attr(e, "data-srcset") ?? "").trim().split(/\s+/)[0].replace(/,$/, ""); return first ? host.resolve(first, e) : "";
};

/** Whether a canvas may be in the picture. What waits to be drawn on it takes long, see `src/webgl/later.blood`. */
const isNear = (e, area, d) => { const r = host.rectOf(e), { x, y } = host.scrollOf(d), edge = 200; return r.x + x < area.x + area.width + edge && r.x + r.width + x > area.x - edge && r.y + y < area.y + area.height + edge && r.y + r.height + y > area.y - edge; };

/** Brings the fonts, every image of a document that is in or near `area` and what frames show, then goes on. */
const gather = (area, scale, patience, then, d = document) => {
  for (const e of host.raisedOnes()) window.getComputedStyle(e, "::backdrop").backgroundColor; // so that it is known when it is painted
  const wanted = new Map(), want = (url, e) => { if (url === "" || failed.has(url)) return; if (!wanted.has(url)) wanted.set(url, []); if (e) wanted.get(url).push(e); };
  for (const url of (host.askStyle(host.wantedImages, d) ?? []).map((x) => x.url)) want(url);
  for (const e of host.query(d, "img, input[type=image], video[poster]", true)) {
    const b = host.boxAt(e); if (b === undefined) continue;
    if (attr(e, "loading") === "lazy" && (b[1] > area.y + area.height + 1000 || b[1] + b[3] < area.y - 1000)) continue;
    want(sourceOf(e), e);
  }
  for (const e of host.query(d, "canvas,video", true)) { const surface = host.surfaceOf(host.videoSource(e) ?? e); if (surface !== undefined && host.boxAt(e) !== undefined && isNear(e, area, d)) host.showSurface(e, surface); }
  const frames = host.query(d, "iframe", true).map((e) => [e, host.windowIn(e), host.boxAt(e)]).filter(([, , b]) => b !== undefined && b[2] > 1 && b[3] > 1 && b[0] < area.x + area.width && b[1] < area.y + area.height && b[0] + b[2] > area.x && b[1] + b[3] > area.y);
  let left = wanted.size + frames.length + 2, isOver = false; const running = new Set();
  const finish = () => { if (isOver) return; isOver = true; host.clearTimer(timer); for (const id of running) host.giveUp(id); then(); };
  const show = (url, elements) => { const size = host.photoSize(url, d); if (size === undefined) return; for (const e of elements) { host.showPhoto(e, url); const known = host.images.get(e), by = known?.density ?? 1, width = size[0] / by, height = size[1] / by; if (isHtml(e, "img") && (known?.width !== width || known?.height !== height)) { host.images.set(e, { ...known, isGuess: false, done: true, width, height }); host.setImage(e, width, height); } } };
  const timer = host.setTimer(finish, patience, false);
  // The page in a frame paints itself, a little faster than this one waits.
  for (const [e, number] of frames) {
    const { width, height } = host.contentSize(e), inner = host.documentIn(e), url = `canvas:frame ${number ?? host.number(e)}`;
    if (!(width >= 1 && height >= 1) || inner !== null && inner.documentElement === null) { left--; continue; }
    const shown = (what, about, bytes) => { if (isOver) return; if (bytes !== undefined && host.addPhoto(url, bytes, d)) host.showPhoto(e, url); if (--left === 0) finish(); };
    if (inner !== null) {
      host.pageSize(inner); const { x, y } = host.scrollOf(inner), part = { x, y, width: Math.round(width), height: Math.round(height) };
      gather(part, scale, patience * 0.8, () => { if (isOver) return; host.pageSize(inner); host.askStyle(host.wantedImages, inner); ask("paint", { ...part, scale, format: "png", ground: "transparent", tree: host.openLayout(inner) }, undefined, shown); }, inner);
      continue;
    }
    ask("look", { window: number, size: { width: Math.round(width), height: Math.round(height) }, scale, patience: patience * 0.8, ground: "transparent" }, undefined, shown);
  }
  for (const [url, elements] of wanted) {
    if (host.photoSize(url, d) !== undefined) { show(url, elements); left--; continue; }
    let id; id = load(url, (bytes) => { if (id !== undefined) running.delete(id); if (isOver) return; if (bytes === undefined || !host.addPhoto(url, bytes, d)) failed.add(url); else show(url, elements); if (--left === 0) finish(); });
    if (id !== undefined) running.add(id);
  }
  host.loadFonts(() => { if (--left === 0) finish(); });
  if (--left === 0) finish();
};

/** `want` is what `Page.captureScreenshot` takes. The answer goes to `ticket`, 0 is the command line. */
host.takePicture = (want, ticket) => {
  const scroll = host.scroll, view = host.view, { asker, key } = want, scale = want.scale ?? (want.clip?.scale || 1) * (view.scale || 1);
  if (want.size && (view.width !== want.size.width || view.height !== want.size.height)) host.setView(want.size);
  const areaOf = () => {
    if (want.clip) return { x: want.clip.x, y: want.clip.y, width: want.clip.width, height: want.clip.height };
    if (want.captureBeyondViewport) { const s = host.pageSize(); return { x: 0, y: 0, width: s.width, height: s.height }; }
    return { x: scroll.x, y: scroll.y, width: view.width, height: view.height };
  };
  // Also what moves for ever is shown as it is now.
  const settle = () => { host.motionsAt(null); host.sampleLayout(true); host.pageSize(); };
  settle(); // Works out the layout.
  gather(areaOf(), scale, want.patience ?? PATIENCE, () => {
    settle(); host.askStyle(host.wantedImages);
    const a = areaOf();
    a.width = Math.min(a.width, LONGEST / scale); a.height = Math.min(a.height, LONGEST / scale);
    ask("paint", { ...a, scale, format: want.format ?? "png", quality: want.quality ?? 80, ground: host.ground ?? want.ground ?? "white", ticket, asker, key });
  });
};

/** "1-3, 5, 8-" as first and last sheet. Nothing if it makes no sense. */
const rangesOf = (text) => {
  const out = [];
  for (const part of text.split(",").map((t) => t.trim()).filter(Boolean)) {
    const m = /^(\d*)\s*(-?)\s*(\d*)$/.exec(part); if (m === null || m[1] + m[3] === "") return;
    const from = +(m[1] || 1), to = m[2] === "" ? from : +(m[3] || 1e6); if (from < 1 || to < from) return;
    out.push({ from, to });
  }
  return out;
};

// Paper: what `@page` says about it, and what stands in its margins.

const UNITS = { px: 1, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6, pt: 96 / 72, pc: 16, em: 16, rem: 16 };
/** A length in pixels, or `undefined`. A share is one of `whole`. */
const pixels = (text, whole) => { const m = /^([-+]?(?:\d+\.?\d*|\.\d+))([a-z]*|%)$/i.exec(text), by = m === null ? undefined : m[2] === "%" ? whole / 100 : m[2] === "" ? (+m[1] === 0 ? 1 : undefined) : UNITS[m[2].toLowerCase()]; return by === undefined ? undefined : m[1] * by; };
const PAPERS = { a0: [841, 1189], a1: [594, 841], a2: [420, 594], a3: [297, 420], a4: [210, 297], a5: [148, 210], a6: [105, 148], b4: [250, 353], b5: [176, 250], "jis-b4": [257, 364], "jis-b5": [182, 257], letter: [215.9, 279.4], legal: [215.9, 355.6], ledger: [279.4, 431.8] };
const SIDES = ["top", "right", "bottom", "left"];
/** `size` as a width and a height, where 0 stands for the paper that is there, and which way it lies. */
const sizeOf = (text) => {
  let way, paper; const lengths = [];
  for (const w of text.toLowerCase().split(/\s+/)) { if (w === "portrait" || w === "landscape") way = w; else if (PAPERS[w] !== undefined) paper = PAPERS[w].map((n) => n * UNITS.mm); else if (w !== "auto") { const n = pixels(w); if (!(n > 0)) return; lengths.push(n); } }
  if (lengths.length > 0) return { width: lengths[0], height: lengths[1] ?? lengths[0] };
  let [width, height] = paper ?? [0, 0]; if (way === "landscape") [width, height] = [height, width];
  return { width, height, way };
};
/** The names of page styles that rules speak of. The first is that of pages without a name. */
const paperNames = () => { const names = new Set([""]); ruled.clear(); for (const rule of host.paperRules ?? []) for (const [name] of asksOf(rule)) if (names.size < 100) names.add(name); return [...names]; };
/** What a rule is for: names, and what a sheet with that name has to be. */
const ruled = new Map(), asksOf = (rule) => { let found = ruled.get(rule.of); if (found === undefined) ruled.set(rule.of, found = rule.of.split(",").map((of) => /^\s*([^\s:]*)((?::[a-z]+)*)\s*$/i.exec(of)).filter((m) => m !== null).map((m) => [m[1], m[2].toLowerCase().split(":").slice(1)])); return found; };
/** What the rules say for a sheet with this name that is all of `kinds`: size, margins as they were written, and boxes. */
const paperStyle = (page, kinds) => {
  const out = { size: undefined, margin: {}, boxes: new Map(), text: "" }, strong = new Set(), found = [];
  const say = (key, isStrong, set) => { if (strong.has(key) && !isStrong) return; if (isStrong) strong.add(key); set(); };
  for (const rule of host.paperRules ?? []) {
    let best = -1;
    for (const [name, asked] of asksOf(rule)) {
      if (name !== "" && name !== page || !asked.every((k) => kinds.includes(k))) continue;
      best = Math.max(best, asked.reduce((n, k) => n + (k === "first" || k === "blank" ? 100 : 1), name === "" ? 0 : 10000));
    }
    if (best >= 0) found.push([best, rule]);
  }
  for (const [, rule] of found.sort((x, y) => x[0] - y[0])) {
    const [, own, rest] = host.cssRules(`a{${rule.body}}`);
    for (const d of own.replace(/\/\*[\s\S]*?\*\//g, "").split(";")) {
      const at = d.indexOf(":"); if (at < 0) continue;
      const name = d.slice(0, at).trim().toLowerCase(), isStrong = /!\s*important\s*$/i.test(d), value = d.slice(at + 1).replace(/!\s*important\s*$/i, "").trim();
      if (name === "size") { const s = sizeOf(value); if (s !== undefined) say(name, isStrong, () => { out.size = s; }); }
      else if (name === "margin") { const v = value.split(/\s+/); if (v.length <= 4 && v.every((x) => x === "auto" || pixels(x, 1) !== undefined)) SIDES.forEach((side, i) => say(side, isStrong, () => { out.margin[side] = v[i] ?? v[i - 2] ?? v[0]; })); }
      else if (name.startsWith("margin-") && SIDES.includes(name.slice(7)) && (value === "auto" || pixels(value, 1) !== undefined)) say(name.slice(7), isStrong, () => { out.margin[name.slice(7)] = value; });
      else if (/^(font|color|line-height|letter-spacing)/.test(name)) out.text += `${name}:${value};`;
    }
    const boxes = host.cssRules(rest ?? ""); for (let i = 0; i + 1 < boxes.length; i += 3) { const name = boxes[i].trim().toLowerCase().slice(1); out.boxes.set(name, `${out.boxes.get(name) ?? ""};${boxes[i + 1]}`); }
  }
  return out;
};
/** Where a box in the margins is, and to which side its text goes. */
const BOXES = {
  "top-left-corner": (p) => [0, 0, p.left, p.top, "end", "center"], "top-left": (p) => [p.left, 0, p.innerWidth, p.top, "start", "center"], "top-center": (p) => [p.left, 0, p.innerWidth, p.top, "center", "center"], "top-right": (p) => [p.left, 0, p.innerWidth, p.top, "end", "center"], "top-right-corner": (p) => [p.width - p.right, 0, p.right, p.top, "start", "center"],
  "left-top": (p) => [0, p.top, p.left, p.innerHeight, "center", "start"], "left-middle": (p) => [0, p.top, p.left, p.innerHeight, "center", "center"], "left-bottom": (p) => [0, p.top, p.left, p.innerHeight, "center", "end"], "right-top": (p) => [p.width - p.right, p.top, p.right, p.innerHeight, "center", "start"], "right-middle": (p) => [p.width - p.right, p.top, p.right, p.innerHeight, "center", "center"], "right-bottom": (p) => [p.width - p.right, p.top, p.right, p.innerHeight, "center", "end"],
  "bottom-left-corner": (p) => [0, p.height - p.bottom, p.left, p.bottom, "end", "center"], "bottom-left": (p) => [p.left, p.height - p.bottom, p.innerWidth, p.bottom, "start", "center"], "bottom-center": (p) => [p.left, p.height - p.bottom, p.innerWidth, p.bottom, "center", "center"], "bottom-right": (p) => [p.left, p.height - p.bottom, p.innerWidth, p.bottom, "end", "center"], "bottom-right-corner": (p) => [p.width - p.right, p.height - p.bottom, p.right, p.bottom, "start", "center"],
};
/** The text of such a box, or nothing if it has none: strings and counters. */
const contentOf = (css, page, pages) => {
  const value = [...css.matchAll(/(?:^|;)\s*content\s*:((?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^;"'])*)/gi)].at(-1)?.[1].replace(/!\s*important\s*$/i, "").trim(); if (value === undefined || /^(none|normal)$/i.test(value)) return;
  let out = "", rest = value;
  while (rest !== "") {
    const m = /^(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|counter\(\s*(pages?)\s*(?:,\s*decimal\s*)?\))\s*/i.exec(rest); if (m === null) return;
    out += m[3] !== undefined ? (m[3].toLowerCase() === "page" ? page : pages) : (m[1] ?? m[2]).replace(/\\([0-9a-f]{1,6})\s?|\\([\s\S])/gi, (_, hex, c) => hex ? String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff) || 0xfffd) : c === "\n" ? "" : c);
    rest = rest.slice(m[0].length);
  }
  return out;
};
const DEFAULT_HEADER = `<div style="box-sizing:border-box;width:100%;display:flex;font:8pt serif;padding:0 24pt"><span class="date" style="flex:1"></span><span class="title"></span><span style="flex:1"></span></div>`;
const DEFAULT_FOOTER = `<div style="box-sizing:border-box;width:100%;display:flex;font:8pt serif;padding:0 24pt"><span class="url" style="flex:1"></span><span><span class="pageNumber"></span>/<span class="totalPages"></span></span></div>`;
/** Puts what stands in the margins below the page, sheet by sheet, where it is painted from. Answers the element, or nothing if there is none. */
const marginalia = (want, sheets, below) => {
  const hasTemplates = want.displayHeaderFooter === true; if (!hasTemplates && sheets.every((s) => s.paper.sheet.boxes.size === 0)) return;
  const holder = document.createElement("div"), root = holder.attachShadow({ mode: "closed" }), from = window.getComputedStyle(document.documentElement);
  holder.setAttribute("style", `all:initial!important;display:block!important;position:absolute!important;left:0!important;top:${below}px!important;width:${Math.max(...sheets.map((s) => s.paper.sheet.width))}px!important;height:${sheets.at(-1).below + sheets.at(-1).paper.sheet.height}px!important`);
  const now = new window.Date(), date = `${now.toLocaleDateString("en-US", { year: "2-digit", month: "numeric", day: "numeric" })}, ${now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
  const texts = { date, title: document.title, url: window.location.href, totalPages: String(sheets.length) };
  const make = (css, where) => { const e = document.createElement("div"); e.setAttribute("style", css); where.append(e); return e; };
  sheets.forEach((s, i) => {
    if (!s.isWanted) return;
    const p = s.paper.sheet, sheet = make(`position:absolute;overflow:hidden;left:0;top:${s.below}px;width:${p.width}px;height:${p.height}px`, root);
    if (hasTemplates) for (const [own, usual, edge] of [[want.headerTemplate, DEFAULT_HEADER, "top"], [want.footerTemplate, DEFAULT_FOOTER, "bottom"]]) {
      if (!own && [...p.boxes.keys()].some((k) => k.startsWith(edge))) continue;
      const e = make(`position:absolute;display:flex;left:0;width:100%;${edge}:0;padding-${edge}:20px;font-size:1px`, sheet); e.innerHTML = own || usual;
      for (const [name, text] of Object.entries({ ...texts, pageNumber: String(i + 1) })) for (const x of e.querySelectorAll(`.${name}`)) x.textContent = text;
    }
    for (const [name, css] of p.boxes) {
      const text = contentOf(css, i + 1, sheets.length), place = BOXES[name]?.(p); if (text === undefined || place === undefined || !(place[2] > 0 && place[3] > 0)) continue;
      const [x, y, width, height, across, down] = place, align = /(?:^|;)\s*text-align\s*:\s*(left|start|center|right|end)/i.exec(css)?.[1].toLowerCase(), upright = /(?:^|;)\s*vertical-align\s*:\s*(top|middle|bottom)/i.exec(css)?.[1].toLowerCase();
      const e = make(`position:absolute;box-sizing:border-box;display:flex;white-space:pre-wrap;left:${x}px;top:${y}px;width:${width}px;height:${height}px;justify-content:${{ left: "start", right: "end" }[align] ?? align ?? across};align-items:${{ top: "start", middle: "center", bottom: "end" }[upright] ?? down}`, sheet);
      const inner = document.createElement("div"); inner.setAttribute("style", `font-family:${from.fontFamily};font-size:${from.fontSize};color:${from.color};${p.text}${want.printBackground ? "print-color-adjust:exact;" : ""}${css.replace(/(^|;)\s*(content|width|height|vertical-align)\s*:(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^;"'])*/gi, "$1")}`); inner.textContent = text; e.append(inner);
    }
  });
  document.documentElement.append(holder);
  return holder;
};

/** `want` is what `Page.printToPDF` takes: lengths in inches. Answers what is wrong with it. */
host.printPage = (want, ticket) => {
  const rasterDpi = want.rasterDpi ?? 192;
  if (![96, 144, 192].includes(rasterDpi)) return "rasterDpi must be 96, 144 or 192";
  const inches = (v, usual) => (typeof v === "number" ? v : usual) * 96, ranges = rangesOf(want.pageRanges ?? "");
  const { width: oldWidth, height: oldHeight, print } = host.view; let scale = want.scale ?? 1;
  const turnBack = () => host.setView({ width: oldWidth, height: oldHeight, print });
  const usual = 1 / 2.54, known = new Map();
  /** The paper of a sheet: its size, the room on it, and where the page goes on it if that is for a larger one. */
  const paperOf = (name, ...kinds) => {
    const key = `${kinds} ${name}`; if (known.has(key)) return known.get(key);
    const s = paperStyle(name, kinds), size = s.size; let width = inches(want.paperWidth, 8.5), height = inches(want.paperHeight, 11);
    const turned = () => { [width, height] = [height, width]; };
    let onWidth, onHeight, shrink = 1, offX = 0, offY = 0;
    if (size?.width > 0) {
      onWidth = size.width; onHeight = size.height;
      if (want.preferCSSPageSize) { width = onWidth; height = onHeight; }
      else { if (onWidth !== onHeight && onWidth > onHeight !== width > height) turned(); shrink = Math.min(1, width / onWidth, height / onHeight); offX = (width - onWidth * shrink) / 2; offY = (height - onHeight * shrink) / 2; }
    } else { if (size?.way === undefined ? want.landscape : size.way === "landscape" !== width > height) turned(); onWidth = width; onHeight = height; }
    const side = (name, given) => { const v = s.margin[name]; return v === undefined || v === "auto" ? inches(given, usual) : pixels(v, name === "top" || name === "bottom" ? onHeight : onWidth); };
    const p = { top: side("top", want.marginTop), right: side("right", want.marginRight), bottom: side("bottom", want.marginBottom), left: side("left", want.marginLeft), width: onWidth, height: onHeight, boxes: s.boxes, text: s.text, shrink, offX, offY };
    p.innerWidth = p.width - p.left - p.right; p.innerHeight = p.height - p.top - p.bottom;
    // What stands in the margins goes on the paper as it is, even if the page had to shrink for that.
    p.sheet = { ...p, width, height, innerWidth: width - p.left - p.right, innerHeight: height - p.top - p.bottom };
    // A style that leaves no room for the page does not count, unless it is that of every sheet.
    const good = hasRoom(p) || name === "" && kinds.length === 1 && kinds[0] === "right" ? p : paperOf("", "right"); known.set(key, good); return good;
  };
  const hasRoom = (p) => p.top >= 0 && p.left >= 0 && p.innerWidth >= 1 && p.innerHeight >= 1 && p.sheet.width <= 20000 && p.sheet.height <= 20000;
  // The rules are those for paper, and may be other ones there.
  host.setView({ width: oldWidth, height: oldHeight, print: true }); host.pageSize();
  const isBack = window.getComputedStyle(document.documentElement).direction === "rtl", firstHand = isBack ? "left" : "right", names = paperNames();
  const papers = names.map((n) => [paperOf(n, "first", firstHand), paperOf(n, "left"), paperOf(n, "right")]);
  if (!hasRoom(papers[0][2])) { turnBack(); return "invalid print parameters: content area is empty"; }
  if (ranges === undefined) { turnBack(); return "Page range syntax error"; }
  const { innerWidth, innerHeight } = papers[0][2];
  const fit = () => { host.setView({ width: innerWidth / scale, height: innerHeight / scale, print: true }); return host.pageSize().width * scale / innerWidth; };
  host.fire(window, "beforeprint", {});
  // What is too wide for the paper gets smaller, within reason.
  const over = fit(); if (over > 1.001) { scale /= Math.min(over, 2); fit(); }
  // What goes on paper with more or less room between its margins is as much wider or narrower than it was.
  const resized = [], widest = Math.max(...papers.map((p) => p[2].innerWidth));
  if (papers.some((p) => p[2].innerWidth !== innerWidth)) {
    const wides = new Map(names.map((n, i) => [n, papers[i][2].innerWidth])), rooms = new Map();
    for (const e of host.query(document, "body, body *", true)) {
      const above = rooms.get(e.parentElement) ?? innerWidth, style = window.getComputedStyle(e), named = style.page, room = named === "" || named === "auto" ? above : wides.get(named) ?? innerWidth; rooms.set(e, room);
      const box = room === above || style.display.startsWith("inline") || style.position === "absolute" || style.position === "fixed" ? undefined : host.boxAt(e); if (box !== undefined) resized.push([e, e.getAttribute("style"), box[2] + (room - above) / scale]);
    }
    for (const [e, was, wide] of resized) e.setAttribute("style", `${was ?? ""};box-sizing:border-box!important;width:${wide}px!important;max-width:none!important`);
  }
  const restore = () => { for (const [e, was] of resized) if (was === null) e.removeAttribute("style"); else e.setAttribute("style", was); };
  const bring = (then) => gather({ x: 0, y: 0, width: widest / scale, height: host.pageSize().height }, scale * 2, PATIENCE, () => { host.pageSize(); host.askStyle(host.wantedImages); then(); });
  bring(() => {
    const flat = host.sheetsOf(document, names.join(" "), papers.flat().map((p) => p.innerHeight / scale)), sheets = []; let below = 0;
    for (let i = 0; i < flat.length; i += 8) {
      const n = i / 8 + 1, [top, low, name, isBlank, headY, head, footY, foot] = flat.slice(i, i + 8), hand = n % 2 === 1 === isBack ? "left" : "right", paper = paperOf(names[name], ...n === 1 ? ["first"] : [], hand, ...isBlank ? ["blank"] : []);
      sheets.push({ top, low, isBlank, headY, head, footY, foot, paper, below, isWanted: ranges.length === 0 || ranges.some((r) => n >= r.from && n <= r.to) }); below += paper.sheet.height;
    }
    const links = []; for (const e of host.query(document, "a[href]", true)) { const b = host.boxAt(e), url = e.href; if (b !== undefined && b[2] > 0 && b[3] > 0 && /^(https?|mailto|tel):/.test(url)) links.push({ url, x: b[0], y: b[1], width: b[2], height: b[3] }); }
    const holder = marginalia(want, sheets, host.pageSize().height + 100);
    const send = () => {
      const parts = [], still = host.fixedOnes(document), { x: scrollX, y: scrollY } = host.scroll, corner = holder === undefined ? undefined : host.boxAt(holder);
      sheets.forEach((s, i) => {
        if (!s.isWanted) return;
        const p = s.paper, { shrink, offX, offY } = p, { width, height } = p.sheet, wide = p.innerWidth / scale, push = (part) => parts.push({ sheet: i, onWidth: width, onHeight: height, ...part }), add = (y, tall, toY) => push({ x: isBack ? (innerWidth - p.innerWidth) / scale : 0, y, width: wide, height: tall, toX: offX + p.left * shrink, toY: offY + toY * shrink, scale: scale * shrink });
        // What is fixed stands at the same place of every sheet.
        const fix = (isBelow) => { for (let k = 0; k < still.length; k += 2) if (still[k + 1] === isBelow) push({ node: still[k], x: scrollX, y: scrollY, width: wide, height: p.innerHeight / scale, toX: offX + p.left * shrink, toY: offY + p.top * shrink, scale: scale * shrink }); };
        fix(true);
        if (s.head > 0) add(s.headY, s.head, p.top);
        add(s.top, s.isBlank ? 0 : Math.min(s.low - s.top, p.innerHeight / scale), p.top + s.head * scale);
        if (s.foot > 0) add(s.footY, s.foot, p.top + (s.head + s.low - s.top) * scale);
        fix(false);
        if (corner !== undefined) push({ x: corner[0], y: corner[1] + s.below, width, height, toX: 0, toY: 0, scale: 1, isOver: true });
      });
      ask("print", { rasterDpi, vector: want.vector !== false, parts, isBare: !want.printBackground, links, title: document.title, isStream: want.transferMode === "ReturnAsStream", ticket }, undefined, () => { holder?.remove(); restore(); turnBack(); host.fire(window, "afterprint", {}); });
    };
    // Pictures in the margins are brought like those of the page.
    if (holder === undefined) send(); else bring(send);
  });
};
host.setHook("pdf", (json) => {
  let trouble; try { trouble = host.printPage({ printBackground: true, preferCSSPageSize: true, ...JSON.parse(json) }, 0); } catch { trouble = "the options for the PDF are no JSON"; }
  if (trouble !== undefined) ask("print", { trouble, ticket: 0 });
});
host.setHook("picture", (json) => { host.takePicture(JSON.parse(json), 0); });
})
