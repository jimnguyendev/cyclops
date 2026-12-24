// A picture of the page. The page brings its images here and says what is wanted; `src/layout`
// paints it, once a request of the kind "paint" is acted on. Loaded when somebody asks.
(function (host, window) {
"use strict";
const { ask, attr, isHtml } = host;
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

/** What an `img` shows: its address, or the first one it offers. */
const sourceOf = (e) => {
  const src = attr(e, isHtml(e, "video") ? "poster" : "src"); if (src) return host.resolve(src, e);
  const first = (attr(e, "srcset") ?? attr(e, "data-srcset") ?? "").trim().split(/\s+/)[0].replace(/,$/, ""); return first ? host.resolve(first, e) : "";
};

/** Brings the fonts, every image that is in or near `area` and what frames show, then goes on. */
const gather = (area, scale, patience, then) => {
  const wanted = new Map(), want = (url, e) => { if (url === "" || failed.has(url)) return; if (!wanted.has(url)) wanted.set(url, []); if (e) wanted.get(url).push(e); };
  for (const url of (host.askStyle(host.wantedImages) ?? []).map((x) => x.url)) want(url);
  for (const e of host.query(document, "img, input[type=image], video[poster]", true)) {
    const b = host.boxAt(e); if (b === undefined) continue;
    if (attr(e, "loading") === "lazy" && (b[1] > area.y + area.height + 1000 || b[1] + b[3] < area.y - 1000)) continue;
    want(sourceOf(e), e);
  }
  for (const e of host.query(document, "canvas", true)) { const surface = host.surfaceOf(e); if (surface !== undefined && host.boxAt(e) !== undefined) host.showSurface(e, surface); }
  const frames = host.query(document, "iframe", true).map((e) => [e, host.windowIn(e), host.boxAt(e)]).filter(([, n, b]) => n !== undefined && b !== undefined && b[2] > 1 && b[3] > 1 && b[0] < area.x + area.width && b[1] < area.y + area.height && b[0] + b[2] > area.x && b[1] + b[3] > area.y);
  let left = wanted.size + frames.length + 2, isOver = false; const running = new Set();
  const finish = () => { if (isOver) return; isOver = true; host.clearTimer(timer); for (const id of running) host.giveUp(id); then(); };
  const show = (url, elements) => { const size = host.photoSize(url); if (size === undefined) return; for (const e of elements) { host.showPhoto(e, url); const known = host.images.get(e); if (isHtml(e, "img") && (known?.width !== size[0] || known?.height !== size[1])) { host.images.set(e, { ...known, done: true, width: size[0], height: size[1] }); host.setImage(e, size[0], size[1]); } } };
  const timer = host.setTimer(finish, patience, false);
  // The page in a frame paints itself, a little faster than this one waits.
  for (const [e, number] of frames) {
    const { width, height } = host.contentSize(e), url = `canvas:frame ${number}`;
    if (!(width >= 1 && height >= 1)) { left--; continue; }
    ask("look", { window: number, size: { width: Math.round(width), height: Math.round(height) }, scale, patience: patience * 0.8, ground: "transparent" }, undefined, (what, about, bytes) => { if (isOver) return; if (bytes !== undefined && host.addPhoto(url, bytes.slice().buffer)) host.showPhoto(e, url); if (--left === 0) finish(); });
  }
  for (const [url, elements] of wanted) {
    if (host.photoSize(url) !== undefined) { show(url, elements); left--; continue; }
    let id; id = load(url, (bytes) => { if (id !== undefined) running.delete(id); if (isOver) return; if (bytes === undefined || !host.addPhoto(url, bytes.slice().buffer)) failed.add(url); else show(url, elements); if (--left === 0) finish(); });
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
host.setHook("picture", (json) => { host.takePicture(JSON.parse(json), 0); });
})
