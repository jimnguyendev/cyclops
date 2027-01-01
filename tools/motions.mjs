// Things that move: what is seen of them on the way, the same as in Chrome.
//
//   node tools/motions.mjs [--bin FILE] [--chrome FILE]   with a Chrome, its answers are written down anew
//
// The answers of Chrome are in `motions.json`. Numbers may be off by a hair.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFile, spawn } from "node:child_process";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect, pause } from "./client.mjs";

const option = (name) => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1]; };
const bin = option("--bin") ?? process.env.CYCLOPS, chrome = option("--chrome"), file = new URL("motions.json", import.meta.url), folder = mkdtempSync(join(tmpdir(), "motions-"));

/** The frames, the style and the property that is asked for. */
const CASES = {
  spin: ["to{transform:rotate(1turn)}", "", "transform"], list: ["from{transform:translateX(-100%) scale(.5)}to{transform:none}", "", "transform"], mixed: ["from{transform:translateX(50%)}to{transform:translate(0,20px)}", "", "transform"], differ: ["from{transform:rotate(30deg)}to{transform:translateX(10px) scale(2)}", "", "transform"],
  three: ["from{transform:rotateY(0deg)}to{transform:rotateY(90deg)}", "", "transform"], persp: ["from{transform:perspective(400px) rotateX(90deg)}to{transform:perspective(400px) rotateX(0deg)}", "", "transform"], t3d: ["from{transform:translate3d(0,100%,0)}to{transform:translateZ(0)}", "", "transform"],
  oneprop: ["from{translate:0 10px}to{translate:none}", "", "translate"], scale: ["from{scale:.5}", "", "scale"], rot: ["to{rotate:90deg}", "", "rotate"], fil: ["from{filter:blur(4px) brightness(50%)}to{filter:none}", "", "filter"], drop: ["to{filter:drop-shadow(2px 2px 4px blue)}", "", "filter"],
  shadow2: ["from{box-shadow:0 0 0 0 rgba(0,0,0,.5),inset 0 2px 4px red}to{box-shadow:0 0 0 10px rgba(0,0,0,0),inset 0 4px 8px blue}", "", "boxShadow"], text: ["to{text-shadow:1px 1px 2px black}", "", "textShadow"],
  bg: ["from{background-position:200% 0}to{background-position:-200% 0}", "background:linear-gradient(90deg,red,blue);background-size:200% 100%", "backgroundPosition"], clip: ["from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}", "", "clipPath"], poly: ["from{clip-path:polygon(0 0,0 0,0 100%)}to{clip-path:polygon(0 0,100% 0,100% 100%)}", "", "clipPath"],
  vis: ["from{visibility:hidden}", "", "visibility"], disp: ["to{display:none}", "", "display"], z: ["from{z-index:1}to{z-index:10}", "position:relative", "zIndex"], radius: ["to{border-radius:50%}", "", "borderTopLeftRadius"], marg: ["from{margin-left:-50px}", "", "marginLeft"], em: ["from{letter-spacing:.5em}to{letter-spacing:1px}", "", "letterSpacing"], fs: ["from{font-size:10px}to{font-size:2em}", "", "fontSize"], fw: ["from{font-weight:normal}to{font-weight:bold}", "", "fontWeight"],
  cur: ["to{color:currentcolor}", "color:red", "color"], calcw: ["from{width:calc(100% - 20px)}to{width:10px}", "", "width"], auto: ["from{width:auto}to{width:10px}", "", "width"], mh: ["from{max-height:0}to{max-height:500px}", "", "maxHeight"], inh: ["from{color:inherit}to{color:blue}", "", "color"], bd: ["from{border-color:red}to{border-color:blue}", "border:1px solid", "borderTopColor"], lh: ["from{line-height:1}to{line-height:2}", "", "lineHeight"], op: ["from{opacity:0}", "opacity:50%", "opacity"], back: ["from{opacity:.2;animation-timing-function:steps(4)}50%{opacity:1;animation-timing-function:ease-in}", "", "opacity"], lin: ["from{opacity:0;animation-timing-function:linear(0,.8 20%,1)}", "", "opacity"], imp: ["from{opacity:0!important;width:5px}to{width:10px}", "", "opacity"], twice: ["from{opacity:0}from{width:0}to{width:100px}", "", "opacity"] };

/** What a script does with animations. It runs in the page. */
const script = async () => {
  const out = {}, cs = (e) => getComputedStyle(e), at = (e, f, o, t) => { const x = e.animate(f, o); x.pause(); x.currentTime = t; return x; }, wait = (n) => new Promise((d) => setTimeout(d, n));
  const say = async (n, f) => { try { out[n] = await f(); } catch (x) { out[n] = x.name; } };
  await say("half", () => { at(a, [{ opacity: 0 }, { opacity: 1 }], 1000, 250); return cs(a).opacity; });
  await say("lists", () => { at(b, { transform: ["translateX(0)", "translateX(100%)"], backgroundColor: ["red", "blue", "lime"], easing: "ease-in" }, { duration: 1000 }, 500); return [cs(b).transform, cs(b).backgroundColor, b.getBoundingClientRect().x]; });
  await say("one frame", () => { at(c, { width: "100px" }, 1000, 500); return cs(c).width + c.offsetWidth; });
  await say("forwards", async () => { const x = d.animate([{ opacity: 1 }, { opacity: 0.25 }], { duration: 30, fill: "forwards" }); await x.finished; const was = [x.playState, x.currentTime, cs(d).opacity]; x.cancel(); return [...was, x.playState, x.currentTime, cs(d).opacity]; });
  await say("gone after", async () => { const x = d.animate([{ opacity: 0 }, { opacity: 0 }], 30); const was = cs(d).opacity; await x.finished; return [was, cs(d).opacity]; });
  await say("turns", () => [0, 1000, 1500, 2500, 3999, 4000].map((t) => { const x = at(e, [{ opacity: 0 }, { opacity: 1 }], { duration: 1000, iterations: 4, direction: "alternate", fill: "both", easing: "ease-in" }, t), v = cs(e).opacity; x.cancel(); return v; }));
  await say("delays", () => [["none", 100], ["backwards", 100], ["both", 3000], ["none", 3000]].map(([fill, t]) => { const x = at(e, [{ opacity: 0.1 }, { opacity: 0.9 }], { duration: 1000, delay: 500, endDelay: 200, fill }, t), v = cs(e).opacity; x.cancel(); return v; }));
  await say("start of a round", () => { const x = at(e, [{ opacity: 0 }, { opacity: 1 }], { duration: 1000, iterationStart: 0.5, iterations: 1.25, fill: "both" }, 1250), v = cs(e).opacity; x.cancel(); return v; });
  await say("later goes first", () => { at(f, { opacity: [0, 1] }, 1000, 500); at(f, { opacity: [0.2, 0.4] }, 1000, 500); return cs(f).opacity; });
  await say("offsets", () => { at(g, [{ opacity: 0 }, { opacity: 0.8, offset: 0.2, easing: "steps(2)" }, { opacity: 0.4 }], 1000, 700); return cs(g).opacity; });
  await say("shorthands", () => { at(h, [{ margin: "0px", border: "0px solid red" }, { margin: "20px 40px", border: "10px solid red" }], 1000, 500); return [cs(h).marginLeft, cs(h).marginTop, cs(h).borderTopWidth]; });
  await say("rates", async () => { const x = i.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1000, fill: "both" }); x.currentTime = 400; x.playbackRate = 0; const v = [cs(i).opacity, x.currentTime]; x.playbackRate = -1; x.currentTime = 20; await x.finished; return [...v, x.currentTime, cs(i).opacity, x.playState]; });
  await say("finish", () => { const x = i.animate([{ opacity: 0 }, { opacity: 0.5 }], { duration: 1000, iterations: Infinity }); try { x.finish(); } finally { x.cancel(); } });
  await say("commit", () => { const x = at(j, { width: ["0px", "100px"] }, { duration: 1000, fill: "both" }, 300); x.commitStyles(); x.cancel(); return [j.style.width, cs(j).width]; });
  await say("of a style sheet", () => { const [x] = css.getAnimations(); x.pause(); x.currentTime = 7000; const v = [cs(css).opacity, x.playState, x.currentTime, x.animationName]; x.finish(); return [...v, x.playState, cs(css).opacity, css.getAnimations().length]; });
  await say("cancelled", async () => { const x = a.animate({ opacity: [0, 1] }, 1000), p = x.finished; x.cancel(); await p; });
  await say("aborts", async () => { css.style.animation = "none"; css.offsetWidth; css.style.animation = "k 10s"; const [x] = css.getAnimations(), p = x.finished; x.cancel(); const was = cs(css).opacity; try { await p; } catch (e) { return [e.name, was, x.playState]; } });
  await say("endless", () => { const x = a.animate([{ transform: "rotate(0)" }, { transform: "rotate(360deg)" }], { duration: 1000, iterations: Infinity }); x.pause(); x.currentTime = 1250; return cs(a).transform; });
  // What is wrong is refused where it is said, and nothing else suffers from it.
  const tried = (...given) => { try { const x = k.animate(...given); x.cancel(); return "taken"; } catch (x) { return x.name; } };
  await say("wrong frames", () => [tried([null, { opacity: 0 }], 100), tried(null, 100), tried(7, 100), tried([7], 100), tried([{ offset: "50%", opacity: 0 }], 100), tried([{ offset: 2, opacity: 0 }], 100), tried([{ offset: 0.5 }, { offset: 0.2 }], 100), tried([{ opacity: { toString() { throw new RangeError("no"); } } }], 100), k.offsetWidth]);
  await say("wrong times", () => [tried({ opacity: 0 }, { duration: NaN }), tried({ opacity: 0 }, { duration: -1 }), tried({ opacity: 0 }, { duration: "300" }), tried({ opacity: 0 }, { duration: 9, iterations: -1 }), tried({ opacity: 0 }, { duration: 9, delay: Infinity }), tried({ opacity: 0 }, { duration: 9, iterations: Infinity })]);
  await say("times left out", () => { const x = at(k, { opacity: [0, 1] }, { duration: 1000, delay: undefined, easing: undefined, iterations: undefined, fill: undefined }, 500), v = [cs(k).opacity, x.effect.getTiming().delay, x.effect.getTiming().iterations]; x.cancel(); return v; });
  await say("time stands still in a task", () => { const x = k.animate({ width: ["0px", "100px"] }, 1000), v = [x.currentTime, k.offsetWidth], from = performance.now(); while (performance.now() - from < 40); v.push(x.currentTime === v[0], k.offsetWidth === v[1]); x.cancel(); return v.slice(2); });
  await say("played again", async () => { css.style.animation = "none"; css.offsetWidth; css.style.animation = "k 10s linear infinite"; const [x] = css.getAnimations(); x.finished.catch(() => {}); x.cancel(); const v = [x.playState, cs(css).opacity]; x.play(); x.pause(); x.currentTime = 2500; v.push(x.playState, cs(css).opacity); x.play(); v.push(x.playState); css.style.animation = "none"; return v; });
  await say("from above", () => { const c = box.firstElementChild, x = at(box, { color: ["rgb(0, 0, 0)", "rgb(200, 100, 0)"], fontSize: ["10px", "30px"], margin: ["0px", "20px"] }, 1000, 500), v = [cs(c).color, cs(c).fontSize, cs(c).width, cs(box).margin]; x.cancel(); return [...v, cs(c).color]; });
  await say("rules and scripts", async () => { const x = at(l, { opacity: [0.5, 0.5] }, 1000, 500), v = [cs(l).opacity]; l.style.animation = "k 10s linear -2s paused"; l.offsetWidth; await wait(60); v.push(cs(l).opacity); x.cancel(); v.push(cs(l).opacity); const y = at(l, { opacity: [0.7, 0.7] }, 1000, 500); v.push(cs(l).opacity); await wait(60); v.push(cs(l).opacity); y.cancel(); return v; });
  await say("names", () => { m.style.setProperty("--c", "rgb(10, 20, 30)"); const x = at(m, { color: ["var(--c)", "var(--c)"] }, 1000, 500), v = [cs(m).color]; m.style.setProperty("--c", "rgb(40, 50, 60)"); v.push(cs(m).color); x.cancel(); return v; });
  await say("out and in again", async () => { const p = m.parentNode; m.animate({ opacity: [0.5, 0.5] }, { duration: 50, iterations: Infinity }); m.offsetWidth; m.remove(); p.offsetWidth; await wait(60); const v = [document.getAnimations().some((x) => x.effect.target === m)]; p.append(m); m.offsetWidth; v.push(cs(m).opacity, m.getAnimations().length); m.getAnimations()[0]?.cancel(); return v; });
  await say("watchers", async () => { const seen = [], w = new IntersectionObserver((all) => seen.push(all.at(-1).isIntersecting)); far.animate({ left: ["-500px", "50px"] }, { duration: 200, fill: "forwards" }); w.observe(far); await wait(500); w.disconnect(); return [seen[0], seen.at(-1), far.getBoundingClientRect().x]; });
  return JSON.stringify(out);
};

const PLACED = `<div class=p id=x1 style="animation:a1 10s linear -5s,a2 10s linear 5s forwards"></div><div class=p id=x2 style="animation:a1 10s linear -5s,a2 10s linear -5s"></div><div class=p id=x3 style="animation:a1 1s linear -9s 1.5 alternate both"></div><div class=p id=x4 style="animation:a1 1s linear -2.25s 3 alternate-reverse both"></div><div class=p id=x5 style="animation:a1 1s linear 5s 1 reverse both"></div><div class=p id=x6 style="animation:a1 1s linear 5s"></div><div class=p id=x7 style="opacity:.3!important;animation:a1 1s linear -.5s"></div>`;
const frames = `<!doctype html><style>${Object.entries(CASES).map(([n, [f, s]]) => `@keyframes k-${n}{${f}} #${n}{height:10px;${s};animation:k-${n} 10s linear -3.7s paused}`).join("\n")} @keyframes a1{from{opacity:0}to{opacity:1}}@keyframes a2{from{opacity:.5}to{opacity:.6}}.p{animation-play-state:paused!important}</style>${Object.keys(CASES).map((n) => `<div id=${n}>t</div>`).join("")}${PLACED}`;
const scripted = `<!doctype html><style>div{height:10px;width:200px}#css{animation:k 10s linear -2s}@keyframes k{from{opacity:0}to{opacity:1}}</style>${[..."abcdefghijkl"].map((n) => `<div id=${n}></div>`).join("")}<div id=css></div><div id=box><p style="width:2em">x</p></div><div id=m></div><div id=far style="position:fixed;left:-500px"></div>`;
const own = `@keyframes in{from{opacity:0;transform:translateY(40px)}}@keyframes spin{to{transform:rotate(360deg)}}`, things = `<div class=a>fades in</div><div class=b>later</div><div class=c></div>`, still = `body{margin:20px}.c{width:60px;height:60px;border:4px solid;border-top-color:red}`;
const PAGES = { "/frames": frames, "/scripted": scripted, "/still": `<style>${still}</style>${things}`, "/moves": `<style>${own}${still}.a{animation:in .2s both}.b{animation:in .4s 90s both}.c{animation:spin 8s linear infinite}</style>${things}` };
const server = createServer((q, r) => { r.setHeader("content-type", "text/html"); r.end(PAGES[q.url] ?? ""); }).listen(0, "127.0.0.1"); await new Promise((done) => server.once("listening", done));
const at = `http://127.0.0.1:${server.address().port}`, asked = [...Object.entries(CASES).map(([n, c]) => [n, c[2]]), ...[1, 2, 3, 4, 5, 6, 7].map((n) => [`x${n}`, "opacity"])];
const QUESTIONS = { "/frames": `JSON.stringify(Object.fromEntries(${JSON.stringify(asked)}.map(([n, p]) => [n, getComputedStyle(document.getElementById(n))[p]])))`, "/scripted": `(${script})()` };

const begin = (cmd, args) => new Promise((done, fail) => { const c = spawn(cmd, args, { stdio: ["ignore", "ignore", "pipe"] }); c.on("exit", () => fail(new Error(`${cmd} ended`))); c.stderr.on("data", (d) => { const m = /ws:\S+/.exec(d); if (m !== null) done([c, m[0]]); }); });
const answers = async (cmd, args) => {
  const [child, address] = await begin(cmd, args), browser = await connect(address), page = await browser.page(), out = {}; child.removeAllListeners("exit");
  await page.send("Emulation.setDeviceMetricsOverride", { width: 800, height: 600, deviceScaleFactor: 1, mobile: false });
  for (const [path, expression] of Object.entries(QUESTIONS)) { page.raw("Page.navigate", { url: at + path }); await pause(400); const r = await page.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }); if (r.result.value === undefined) throw new Error(JSON.stringify(r)); Object.assign(out, JSON.parse(r.result.value)); }
  const pictures = {}; for (const path of ["/still", "/moves"]) { page.raw("Page.navigate", { url: at + path }); await pause(700); pictures[path] = (await page.send("Page.captureScreenshot", { format: "png" })).data; }
  const shown = (await page.send("Runtime.evaluate", { expression: `[...document.querySelectorAll("div")].map((e) => getComputedStyle(e).opacity).join(" ")`, returnByValue: true })).result.value;
  child.kill(); return { out, pictures, shown };
};
/** The same words, and numbers that are as good as the same. */
const isSame = (a, b) => {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => isSame(v, b[i]));
  const NUMBER = /-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/g, x = String(a), y = String(b), n = x.match(NUMBER) ?? [], m = y.match(NUMBER) ?? [];
  return x.replace(NUMBER, "#") === y.replace(NUMBER, "#") && n.every((v, i) => Math.abs(v - m[i]) <= 0.005 + Math.abs(m[i]) * 0.001);
};

let bad = 0, count = 0; const say = (isGood, name, ...more) => { count++; if (!isGood) { bad++; console.log(`BAD  ${name}`, ...more); } };
try {
  if (chrome !== undefined) { const { out } = await answers(chrome, ["--remote-debugging-port=0", `--user-data-dir=${join(folder, "chrome")}`, "about:blank"]); writeFileSync(file, `${JSON.stringify(out, null, 1)}\n`); console.log("written", Object.keys(out).length); } else {
    const want = JSON.parse(readFileSync(file, "utf8")), { out, pictures, shown } = await answers(bin, ["serve", "--port", "0"]);
    for (const name of Object.keys(want)) say(isSame(out[name], want[name]), name, "\n  got ", JSON.stringify(out[name]), "\n  want", JSON.stringify(want[name]));
    say(shown === "1 0 1", "what a debugger sees of a page that moves", shown); say(pictures["/still"] !== pictures["/moves"], "a picture on the way");
    // On the command line a page has come to rest: what is still to fade in is there, and what turns for ever stands.
    const [a, b] = await Promise.all(["/still", "/moves"].map((path) => new Promise((done, fail) => { const to = join(folder, `${path.slice(1)}.png`); execFile(bin, ["fetch", at + path, "--screenshot", to, "--wait", "100"], { timeout: 15000 }, (error) => error ? fail(error) : done(readFileSync(to))); })));
    say(a.equals(b), "a picture of a page at rest");
  }
} finally { rmSync(folder, { recursive: true, force: true }); server.close(); }
if (chrome === undefined) console.log(bad === 0 ? `${count} of ${count}` : `${count - bad} of ${count}`);
process.exit(bad === 0 ? 0 : 1);
