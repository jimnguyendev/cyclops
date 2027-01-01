// What the mouse does to a caret and to a selection. The answers are those of Chrome.
//
//   CYCLOPS=./cyclops node tools/mouse.mjs
import { connect, start } from "./client.mjs";

const b = await start(), c = await connect(b.url), p = await c.page(); await p.send("Page.enable"); await p.send("Runtime.enable");
const run = async (e) => { const r = (await p.send("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true })); return r.exceptionDetails ? "ERR " + r.exceptionDetails.exception?.description : r.result.value; };
const m = (type, x, y, o = {}) => p.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, ...o });
const click = async (x, y, n = 1, o = {}) => { await m("mouseMoved", x, y, { button: "none", buttons: 0 }); for (let i = 1; i <= n; i++) { await m("mousePressed", x, y, { clickCount: i, ...o }); await m("mouseReleased", x, y, { clickCount: i, ...o }); } };
const drag = async (x, y, x2, y2) => { await m("mouseMoved", x, y, { button: "none", buttons: 0 }); await m("mousePressed", x, y); for (let i = 1; i <= 4; i++) await m("mouseMoved", x + (x2 - x) * i / 4, y + (y2 - y) * i / 4); await m("mouseReleased", x2, y2); };
await p.send("Page.setDocumentContent", { frameId: p.targetId, html: `<body style="margin:0"><input id=i style="position:absolute;left:20px;top:20px;width:300px;font:16px monospace"><textarea id=t style="position:absolute;left:20px;top:60px;width:300px;height:80px;font:16px monospace"></textarea><p id=q style="position:absolute;left:20px;top:150px;margin:0;font:16px monospace">one two <b>three</b></p><div id=d contenteditable style="position:absolute;left:20px;top:200px;width:300px;font:16px monospace"><div><br></div></div><button id=u style="position:absolute;left:20px;top:250px">press</button><p style="position:absolute;left:20px;top:300px;margin:0;user-select:none">fixed text</p>` });
const f = (id) => run(`[${id}.selectionStart, ${id}.selectionEnd, ${id}.selectionDirection].join()`), reset = (id, v) => run(`${id}.value = ${JSON.stringify(v)}; ${id}.setSelectionRange(0, 0); ${id}.blur(); 1`), sel = () => run(`(() => { const s = getSelection(); return [s.toString(), s.type, s.anchorNode?.nodeName, s.anchorOffset].join() })()`);
let bad = 0, all = 0; const is = (what, got, want) => { all++; if (got !== want) { bad++; console.log(`BAD  ${what}: got ${got}, want ${want}`); } };
await reset("i", "one two three"); await click(280, 32); is("a click after the text", await f("i"), "13,13,none");
await click(62, 32); is("a click between two letters", await f("i"), "4,4,none"); await click(66, 32, 2); is("a double click", await f("i"), "4,7,forward"); await click(66, 32, 3); is("a triple click", await f("i"), "0,13,none");
await drag(24, 32, 90, 32); is("dragging", await f("i"), "0,7,forward"); await drag(90, 32, 24, 32); is("dragging back", await f("i"), "0,7,backward");
await click(62, 32); await p.send("Input.insertText", { text: "X" }); is("typing after a click", await run("i.value"), "one Xtwo three");
await reset("t", "one two\nthree four"); await click(62, 72); is("the first line of a textarea", await f("t"), "4,4,none"); await click(62, 90); is("the second line", await f("t"), "12,12,none"); await click(62, 90, 2); is("a word in the second line", await f("t"), "8,13,forward");
await click(66, 158, 2); is("a word of a paragraph", await sel(), "two,Range,#text,4"); await click(30, 260); is("a button leaves the selection", await sel(), "two,Range,#text,4"); await click(30, 308, 2); is("text that cannot be selected", await sel(), "two,Range,#text,4");
await click(66, 158); is("a click in a paragraph", (await sel()).slice(0, 12), ",Caret,#text"); await drag(22, 158, 120, 158); is("dragging over a paragraph", await sel(), "one two th,Range,#text,0");
await click(30, 210); await p.send("Input.insertText", { text: "hello you" }); await click(40, 210); await p.send("Input.insertText", { text: "_" }); is("an editor", await run("d.textContent"), "he_llo you");
// What was clicked and is gone must not stay in memory for it.
await run(`(() => { const c = document.createElement("canvas"); c.width = c.height = 1000; c.style = "position:absolute;left:400px;top:0"; c.getContext("2d").fillRect(0, 0, 9, 9); c.id = "gone"; document.body.append(c); })()`); await click(500, 100); await run("gone.remove()");
for (let i = 0; i < 3; i++) { await run("new Promise((f) => setTimeout(f, 50))"); await p.send("HeapProfiler.collectGarbage"); }
is("bytes of a canvas that was clicked and taken away", (await p.send("Cyclops.getMemory")).pages[0].parts.find((x) => x.name === "canvases").bytes, 0);
// A slider follows the keys and the mouse. A setter that a script has put on it, as React does, hears nothing of that.
await run(`document.body.innerHTML = '<style>input{position:absolute;left:20px;margin:0;width:216px;height:16px}</style><input type=range id=a min=0 max=10 value=3 style="top:20px"><input type=range id=s min=5 max=99 step=10 style="top:60px"><div dir=rtl><input type=range id=r value=40 style="top:100px"></div><input type=range id=x disabled value=40 style="top:140px"><input type=range id=n value=900 max=-5 min=2>'; window.log = [];
for (const t of ["input", "change"]) document.addEventListener(t, (e) => log.push(t + e.target.value)); { const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value"); Object.defineProperty(a, "value", { get() { return d.get.call(this); }, set(v) { log.push("setter"); d.set.call(this, v); } }); }`);
const heard = () => run("log.splice(0).join()"), key = async (id, k) => { await run(id + ".focus()"); for (const type of ["rawKeyDown", "keyUp"]) await p.send("Input.dispatchKeyEvent", { type, key: k, code: k }); return heard(); };
is("where sliders stand", await run("[a, s, r, x, n].map((e) => e.value).join()"), "3,55,40,40,2");
for (const [id, k, want] of [["a", "ArrowRight", 4], ["a", "ArrowDown", 3], ["a", "PageUp", 4], ["a", "Home", 0], ["a", "End", 10], ["s", "ArrowUp", 65], ["s", "PageDown", 55], ["s", "End", 95], ["r", "ArrowRight", 39], ["r", "ArrowUp", 40]]) is(`${k} on slider ${id}`, await key(id, k), `input${want},change${want}`);
is("a slider at its end", await key("s", "End"), "");
for (const [id, y, want] of [["a", 28, "input3,input6,input0,change0"], ["s", 68, "input25,input65,input5,change5"], ["r", 108, "input75,input39,input100,change100"], ["x", 148, ""]]) { await m("mousePressed", 78, y); await m("mouseMoved", 150, y); await m("mouseMoved", 3, y + 99); await m("mouseReleased", 3, y + 99); is(`dragging slider ${id}`, await heard(), want); }
is("a slider never stops its form", await run(`(() => { const e = document.createElement("input"); e.type = "range"; e.step = 10; e.setAttribute("value", 55); const was = e.checkValidity(); e.value = 60; return [was, e.checkValidity(), e.value].join(); })()`), "true,true,65");
is("what a slider makes of a value", await run("['7.6', '99', '', 'x'].map((v) => { s.value = v; return s.value; }).join()"), "5,95,55,55");
console.log(`${all - bad} of ${all}`); b.child.kill(); process.exit(bad ? 1 : 0);
