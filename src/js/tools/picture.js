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
const ACCEPT = "image/webp,image/png,image/jpeg,image/gif,image/svg+xml;q=0.9,*/*;q=0.5";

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
  for (const e of host.query(d, "canvas", true)) { const surface = host.surfaceOf(e); if (surface !== undefined && host.boxAt(e) !== undefined) host.showSurface(e, surface); }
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
  host.pageSize(); // Works out the layout.
  gather(areaOf(), scale, want.patience ?? PATIENCE, () => {
    host.pageSize(); host.askStyle(host.wantedImages);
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

/** `want` is what `Page.printToPDF` takes: lengths in inches. Answers what is wrong with it. */
host.printPage = (want, ticket) => {
  const inches = (v, usual) => (typeof v === "number" ? v : usual) * 96, ranges = rangesOf(want.pageRanges ?? "");
  let width = inches(want.paperWidth, 8.5), height = inches(want.paperHeight, 11); if (want.landscape) [width, height] = [height, width];
  const top = inches(want.marginTop, 0.4), left = inches(want.marginLeft, 0.4), innerWidth = width - left - inches(want.marginRight, 0.4), innerHeight = height - top - inches(want.marginBottom, 0.4);
  if (!(top >= 0 && left >= 0 && innerWidth >= 1 && innerHeight >= 1 && width <= 20000 && height <= 20000)) return "invalid print parameters: content area is empty";
  if (ranges === undefined) return "Page range syntax error";
  const { width: oldWidth, height: oldHeight, print } = host.view; let scale = want.scale ?? 1;
  const fit = () => { host.setView({ width: innerWidth / scale, height: innerHeight / scale, print: true }); return host.pageSize().width * scale / innerWidth; };
  host.fire(window, "beforeprint", {});
  // What is too wide for the paper gets smaller, within reason.
  const over = fit(); if (over > 1.001) { scale /= Math.min(over, 2); fit(); }
  gather({ x: 0, y: 0, width: innerWidth / scale, height: host.pageSize().height }, scale * 2, PATIENCE, () => {
    host.pageSize(); host.askStyle(host.wantedImages);
    const links = []; for (const e of host.query(document, "a[href]", true)) { const b = host.boxAt(e), url = e.href; if (b !== undefined && b[2] > 0 && b[3] > 0 && /^(https?|mailto|tel):/.test(url)) links.push({ url, x: b[0], y: b[1], width: b[2], height: b[3] }); }
    ask("print", { width, height, left, top, innerWidth, innerHeight, scale, isBare: !want.printBackground, ranges, links, title: document.title, isStream: want.transferMode === "ReturnAsStream", ticket }, undefined, () => {
      host.setView({ width: oldWidth, height: oldHeight, print }); host.fire(window, "afterprint", {});
    });
  });
};
host.setHook("pdf", (json) => { host.printPage(JSON.parse(json), 0); });
host.setHook("picture", (json) => { host.takePicture(JSON.parse(json), 0); });
})
