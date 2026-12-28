// Whether a page that changes bit by bit looks like one that is laid out from the start. Makes pages out
// of everything that a layout knows, changes them at random, asks where things are after each change, and
// compares that with what comes out when a new style sheet makes the browser forget it all.
//
//   CYCLOPS=./cyclops node tools/relayout.mjs [SEED] [ROUNDS]
import { connect, start } from "./client.mjs";

const first = Number(process.argv[2] ?? 1), rounds = Number(process.argv[3] ?? 60);
const work = (seed) => {
  let state = seed * 2654435761 >>> 0; const roll = (n) => { state = Math.imul(state ^ state >>> 15, 2246822519) + 0x9e3779b9 >>> 0; return ((state ^ state >>> 13) >>> 0) % n; }, pick = (list) => list[roll(list.length)];
  const styles = ["", "", "", "display:flex", "display:flex;flex-direction:column", "display:flex;flex-wrap:wrap;gap:4px", "display:grid;grid-template-columns:1fr 2fr", "display:inline-block", "display:inline", "display:none", "display:contents", "float:left;width:60px", "float:right", "clear:both",
    "position:relative;top:3px", "position:relative;top:10%", "position:absolute;bottom:0;right:0", "position:absolute;left:10%", "position:fixed;top:5px", "position:sticky;top:0", "overflow:auto;height:80px", "overflow:hidden", "height:50%", "width:50%", "height:120px", "margin:12px 0", "margin:-6px 0 4px", "margin:0 auto;width:100px",
    "padding:5px", "border:2px solid", "font-size:20px", "font-size:1.3em", "line-height:2", "white-space:pre", "white-space:nowrap;overflow:hidden;text-overflow:ellipsis", "text-align:center", "text-align:right", "vertical-align:middle", "vertical-align:top;display:inline-block", "flex:1", "flex:0 0 40px", "align-self:center", "min-width:70px", "max-height:30px",
    "aspect-ratio:2;width:40px", "transform:translate(4px,2px)", "display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden", "display:list-item;list-style-position:inside", "display:table", "display:table-cell", "columns:2", "word-break:break-all;width:50px"];
  const words = ["a", "some words of text", " ", "", "averylongwordthatdoesnotfitanywhere", "two\nlines", "one more message in the chat that is long enough for two lines or three, if it is narrow", "x  y", "😀 hi"];
  const names = ["div", "div", "div", "div", "p", "span", "span", "b", "ul", "li", "button", "img", "input", "br", "table", "details", "fieldset", "form", "h2", "section", "select", "textarea", "svg", "canvas"];
  const look = document.createElement("style"); look.textContent = ".k1{color:red;padding-left:3px}.k2>span{font-weight:bold}.k3::before{content:'» '}.k3::after{content:attr(title)}.k4 div{margin-top:7px}.k5+div{border-top:3px solid}.k6:empty{height:9px}.k1:last-child{padding-top:4px}.k2~.k3{margin-left:9px}p:nth-child(2n){font-size:18px}div:not(:first-child)>b{letter-spacing:1px}.k4:first-of-type span{padding:2px}.k5 + * b{font-size:11px}section:has(> img){border:1px solid}input:disabled{height:31px}input:read-only{margin-left:3px}button:default{height:41px}input:indeterminate{width:44px}button:disabled + *{margin-top:5px}:default + b{padding:3px}.k6:only-child::after{content:'!'}[title] i,[slot=a]{text-indent:5px}table{border-collapse:collapse}td{border:1px solid;padding:2px}"; document.head.append(look);
  const reset = document.createElement("style"); document.head.append(reset); document.body.style.cssText = pick(["", "margin:0;display:flex;height:600px", "width:400px"]);
  const make = (depth) => {
    const name = pick(names), e = name === "svg" ? document.createElementNS("http://www.w3.org/2000/svg", "svg") : document.createElement(name); if (roll(3) === 0) e.setAttribute("style", pick(styles)); if (roll(4) === 0) e.setAttribute("class", "k" + (1 + roll(6)));
    if (name === "table") { for (let r = 0; r < 1 + roll(3); r++) { const row = e.insertRow(); for (let c = 0; c < 1 + roll(3); c++) row.insertCell().append(roll(3) || depth <= 0 ? pick(words) : make(depth - 1)); } return e; }
    if (name === "details") { e.append(document.createElement("summary")); e.firstChild.append("sum"); e.open = roll(2) === 0; } if (name === "fieldset" && roll(2)) { const l = document.createElement("legend"); l.append("name"); e.append(l); }
    if (name === "select") { e.append(new Option(pick(words))); return e; } if (["img", "svg", "canvas"].includes(name)) { e.setAttribute("width", 10 + roll(40)); e.setAttribute("height", 10 + roll(40)); return e; } if (name === "input" && roll(2)) { e.type = "radio"; e.name = "r" + roll(2); e.checked = roll(3) === 0; } if (["input", "br", "textarea"].includes(name)) return e;
    for (let i = roll(4); i-- > 0;) e.append(roll(2) || depth <= 0 ? pick(words) : make(depth - 1)); return e;
  };
  for (let i = 0; i < 14; i++) document.body.append(make(4));
  const all = () => [...document.body.querySelectorAll("*")], texts = () => { const w = document.createTreeWalker(document.body, 4), out = []; while (w.nextNode()) out.push(w.currentNode); return out; };
  const steps = {
    append: () => pick([document.body, ...all().filter((e) => /^(DIV|P|SPAN|SECTION|LI|UL|TD)$/.test(e.tagName))]).append(roll(2) ? make(2) : pick(words)), before: () => { const e = pick(all()); e.parentNode.insertBefore(make(2), e); }, remove: () => pick(all()).remove(),
    move: () => { const e = pick(all()), to = pick(all().filter((x) => /^(DIV|SECTION|UL)$/.test(x.tagName))); if (to && !e.contains(to)) to.prepend(e); }, word: () => { const t = pick(texts()); if (t) t.data = pick(words); }, style: () => pick(all()).setAttribute("style", pick(styles)), class: () => { pick(all()).className = "k" + (1 + roll(6)); },
    title: () => pick(all()).setAttribute("title", pick(words)), scroll: () => { const e = pick(all()); e.scrollTop = roll(60); }, page: () => scrollTo(0, roll(200)), open: () => { const e = pick([...document.querySelectorAll("details")]); if (e) e.open = !e.open; }, size: () => { const e = pick([...document.querySelectorAll("img,canvas,svg")]); if (e) e.setAttribute("width", 5 + roll(60)); },
    value: () => { const e = pick([...document.querySelectorAll("input,textarea")]); if (e) e.value = pick(words); }, shadow: () => { const e = pick(all().filter((x) => /^(DIV|SPAN|SECTION)$/.test(x.tagName) && !x.shadowRoot)); if (e && roll(4) === 0) e.attachShadow({ mode: "open" }).innerHTML = "<p>in <slot></slot></p><slot name=a>none</slot>"; }, slot: () => pick(all()).setAttribute("slot", pick(["a", ""])),
    off: () => { const e = pick([...document.querySelectorAll("fieldset,button,input")]); if (e) e.disabled = !e.disabled; }, legend: () => { const e = pick([...document.querySelectorAll("fieldset")]); if (e) e.prepend(document.createElement("legend")); }, check: () => { const e = pick([...document.querySelectorAll("[type=radio]")]); if (e) e.checked = !e.checked; },
  };
  const range = document.createRange(), measure = () => { const out = [], r = (b) => [b.x, b.y, b.width, b.height]; const see = (root) => { for (const n of root.childNodes) { if (n.nodeType === 1) { out.push([n, "box", r(n.getBoundingClientRect()), [n.scrollHeight, n.scrollWidth, n.offsetTop]]); if (n.shadowRoot) see(n.shadowRoot); see(n); } else if (n.nodeType === 3) { range.selectNodeContents(n); out.push([n, "text", [...range.getClientRects()].flatMap(r)]); } } }; see(document.body); return out; };
  const path = (n) => { const out = []; for (; n && n !== document.body; n = n.parentNode ?? n.host) out.unshift(n.nodeType === 1 ? `${n.localName}${n.className?.baseVal ?? n.className ? "." + n.className : ""}[${n.getAttribute("style") ?? ""}]` : n.nodeName); return out.join(" > "); };
  const done = []; for (let i = 0; i < 40; i++) {
    for (let k = 1 + roll(3); k-- > 0;) { const name = pick(Object.keys(steps)); if (all().length === 0) break; done.push(name); steps[name](); if (roll(2)) document.body.lastElementChild?.getBoundingClientRect(); }
    const kept = measure(); reset.textContent = `.never${i}{color:red}`; const fresh = measure();
    // The innermost one says most. What is rounded to whole pixels may tip over at a half.
    let worst = null; for (let k = 0; k < fresh.length; k++) for (const at of [2, 3]) { const a = kept[k][at] ?? [], b = fresh[k][at] ?? []; if (a.length !== b.length || a.some((x, j) => Math.abs(x - b[j]) > (at === 3 ? 1 : 0.01))) { const where = path(fresh[k][0]); if (!worst || where.startsWith(worst.where)) worst = { seed, step: i, done: done.slice(-4), what: fresh[k][1], where, inside: (fresh[k][0].outerHTML ?? fresh[k][0].data).slice(0, 700), kept: a, fresh: b }; } }
    if (worst) return worst;
  }
  return null;
};
const b = await start(), c = await connect(b.url); let bad = 0; const from = performance.now();
for (let seed = first; seed < first + rounds; seed++) {
  // Most pages are of today, some follow the rules of the nineties, in which class names are the same in capitals.
  const p = await c.page(seed % 4 ? "data:text/html,<!doctype html><title>t</title><body>" : "data:text/html,<title>t</title><body>"); for (let i = 0; i < 100 && await p.run("document.title") !== "t"; i++) await new Promise((d) => setTimeout(d, 5));
  const said = await p.send("Runtime.evaluate", { expression: `JSON.stringify((${work})(${seed}))`, returnByValue: true }), wrong = said.exceptionDetails ? { seed, threw: said.exceptionDetails.exception?.description ?? said.exceptionDetails.text } : JSON.parse(said.result.value);
  if (wrong) { bad++; console.log("BAD ", JSON.stringify(wrong)); } await c.send("Target.closeTarget", { targetId: p.targetId }); if (bad > 7) break;
}
console.log(`${bad ? `${bad} pages came out differently` : `ok   ${rounds} pages, 40 checks each`}, ${((performance.now() - from) / 1000).toFixed(1)} s`); b.child.kill("SIGKILL"); process.exit(bad ? 1 : 0);
