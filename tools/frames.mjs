// What a debugger sees of frames that are a part of the page around them, and what it can do in them.
// The answers are those of Chrome: with the address of its debugger the same questions go there.
//
//   CYCLOPS=./cyclops node tools/frames.mjs [ws://127.0.0.1:9222/devtools/browser/…]
import { createServer } from "node:http";
import { connect, pause, start, until } from "./client.mjs";

const PAGES = {
  "/": `<!doctype html><body style="margin:0;height:3000px"><script>var log = [];</script><div style="height:700px">top</div><iframe id="m" name="mid" src="/mid" width="400" height="250" style="border:0;margin-left:30px"></iframe><script>m.contentWindow.document;</script>`,
  "/mid": `<!doctype html><body style="margin:0"><div style="height:300px" onmouseover="top.log.push('over')" onmouseleave="top.log.push('leave ' + (event.relatedTarget?.id ?? null))">mid</div><iframe id="n" name="nested" src="/inner" width="260" height="200" style="border:3px solid;margin-left:20px;padding:5px"></iframe>`,
  "/inner": `<!doctype html><title>inner</title><body style="margin:0;height:900px"><script>var here = [typeof early, typeof tell];</script><div style="height:400px"></div><button id="deep" style="display:block;width:100px;height:40px" onclick="top.log.push([event.type, event.clientX, event.clientY, event.pageY, event.view === window, event.isTrusted].join(' '))">deep</button><textarea id="t" style="display:block;width:150px;height:40px" onfocus="top.log.push('focus')" onblur="top.log.push('blur')"></textarea><input id="u"><div id="box" style="height:60px;width:100px;overflow:auto"><div style="height:300px">x</div></div>`,
};
const server = createServer((q, r) => { r.setHeader("content-type", "text/html"); r.end(PAGES[q.url] ?? ""); }).listen(0, "127.0.0.1"); await new Promise((d) => server.on("listening", d));
const b = process.argv[2] ? undefined : await start(), c = await connect(process.argv[2] ?? b.url), p = await c.page();
let bad = 0, all = 0; const is = (what, got, want) => { all++; const [g, w] = [got, want].map((x) => JSON.stringify(x)); if (g !== w) { bad++; console.log(`BAD  ${what}: got ${g}, want ${w}`); } };

await p.send("Page.setLifecycleEventsEnabled", { enabled: true }); await p.send("Emulation.setDeviceMetricsOverride", { width: 800, height: 600, deviceScaleFactor: 1, mobile: false });
await p.send("Page.addScriptToEvaluateOnNewDocument", { source: "window.early = 1" }); await p.send("Runtime.enable"); await p.send("Runtime.addBinding", { name: "tell" });
const url = `http://127.0.0.1:${server.address().port}`, of = (method) => c.events.filter((e) => e.sessionId === p.sessionId && e.method === method).map((e) => e.params);
const { loaderId } = await p.send("Page.navigate", { url }), isLoaded = (id, loader) => of("Page.lifecycleEvent").some((e) => e.frameId === id && e.name === "networkIdle" && (loader === undefined || e.loaderId === loader)); await until(() => isLoaded(p.targetId, loaderId), "the page");

const tree = async () => { const walk = (t) => [t.frame.name ?? "", t.frame.url.slice(url.length), (t.childFrames ?? []).map(walk)]; return walk((await p.send("Page.getFrameTree")).frameTree); };
is("the tree of frames", await tree(), ["", "/", [["mid", "/mid", [["nested", "/inner", []]]]]]);
const known = Object.fromEntries(of("Page.frameNavigated").map((e) => [e.frame.name ?? "", e.frame])), { mid, nested } = known;
is("their parents", [mid.parentId === p.targetId, nested.parentId === mid.id], [true, true]);
is("they were attached", [mid, nested].map((f) => of("Page.frameAttached").some((e) => e.frameId === f.id && e.parentFrameId === f.parentId)), [true, true]);
is("they have come to rest", [isLoaded(mid.id), isLoaded(nested.id)], [true, true]);

const worldOf = (id) => of("Runtime.executionContextCreated").filter((e) => e.context.auxData.frameId === id && e.context.auxData.isDefault).at(-1).context.id;
const run = async (f, expression, more = {}) => { const r = await p.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, ...(f && { contextId: worldOf(f.id) }), ...more }); return r.exceptionDetails ? `ERR ${r.exceptionDetails.exception?.description?.split("\n")[0]}` : more.returnByValue === false ? r.result.objectId : r.result.value; };
const log = () => run(null, "log.splice(0)"), node = (f, id) => run(f, `document.getElementById("${id}")`, { returnByValue: false });
is("a script in a frame", await run(nested, "[document.title, frameElement.id, here.join()]"), ["inner", "n", "number,function"]);
is("a function called there", (await p.send("Runtime.callFunctionOn", { functionDeclaration: "function (a) { return [document.title, this === window, a instanceof Array]; }", arguments: [{ value: 1 }], executionContextId: worldOf(nested.id), returnByValue: true })).result.value, ["inner", true, false]);
is("a method of something in there", (await p.send("Runtime.callFunctionOn", { functionDeclaration: "function () { return [this.id, document.title]; }", objectId: await node(nested, "deep"), returnByValue: true })).result.value, ["deep", "inner"]);
is("an error there", await run(nested, "null.x"), "ERR TypeError: Cannot read properties of null (reading 'x')");
const { executionContextId: apart } = await p.send("Page.createIsolatedWorld", { frameId: nested.id, worldName: "apart" }); is("a world of its own", (await p.send("Runtime.evaluate", { expression: "document.title", contextId: apart })).result.value, "inner");
await run(nested, "tell('hi')"); await until(() => of("Runtime.bindingCalled").length > 0, "the call"); is("a function of the debugger", of("Runtime.bindingCalled").map((e) => [e.payload, e.executionContextId === worldOf(nested.id)]), [["hi", true]]);
await run(nested, "console.log('from inside')"); await until(() => of("Runtime.consoleAPICalled").length > 0, "the line"); is("the console", of("Runtime.consoleAPICalled").map((e) => e.args[0].value), ["from inside"]);

const deep = await node(nested, "deep"), described = async (objectId) => (await p.send("DOM.describeNode", { objectId })).node;
is("the element of a frame", [(await described(await node(mid, "n"))).frameId === nested.id, (await described(await run(nested, "document.documentElement", { returnByValue: false }))).frameId === nested.id], [true, true]);
await p.send("DOM.getDocument"); is("who holds a frame", (await p.send("DOM.describeNode", { backendNodeId: (await p.send("DOM.getFrameOwner", { frameId: nested.id })).backendNodeId })).node.attributes.slice(0, 2), ["id", "n"]);

// Mouse and keys. Places count from the corner of the page.
const mouse = (type, x, y, more = {}) => p.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", clickCount: type === "mouseMoved" ? 0 : 1, ...more }), click = async (x, y) => { for (const t of ["mouseMoved", "mousePressed", "mouseReleased"]) await mouse(t, x, y); };
await run(nested, "deep.scrollIntoView({ block: 'center', inline: 'center' })"); is("scrolling to something in there moves all windows", [await run(null, "scrollY"), await run(mid, "scrollY"), await run(nested, "scrollY")], [538, 270, 320]);
const place = async (objectId) => { const q = (await p.send("DOM.getContentQuads", { objectId })).quads[0]; return [(q[0] + q[4]) / 2, (q[1] + q[5]) / 2]; }, at = await place(deep); is("where it is", at, [108, 300]);
is("its box", (await p.send("DOM.getBoxModel", { objectId: deep })).model.border, [58, 280, 158, 280, 158, 320, 58, 320]);
await click(...at); is("a click", await log(), ["click 50 100 420 true true"]);
await click(...await place(await node(nested, "t"))); await p.send("Input.insertText", { text: "ab" }); is("typing", [await run(nested, "t.value"), await run(nested, "document.activeElement.id"), await run(mid, "document.activeElement.id"), await run(null, "document.activeElement.id")], ["ab", "t", "n", "m"]);
for (const type of ["keyDown", "keyUp"]) await p.send("Input.dispatchKeyEvent", { type, key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 }); is("the Tab key", [await run(nested, "document.activeElement.id"), await log()], ["u", ["focus", "blur"]]);
await run(nested, "box.scrollIntoView({ block: 'center' })"); await mouse("mouseWheel", ...await place(await node(nested, "box")), { button: "none", deltaX: 0, deltaY: 40 }); await until(() => run(nested, "box.scrollTop"), "the wheel"); is("the wheel", await run(nested, "box.scrollTop"), 40);
await run(null, "scrollTo(0, 500)"); await run(mid, "scrollTo(0, 0)"); await mouse("mouseMoved", 100, 230); await mouse("mouseMoved", 700, 20); is("going out of a frame", await log(), ["over", "leave null"]);
await run(mid, "scrollTo(0, 200)"); await mouse("mouseMoved", 100, 230); await mouse("mouseMoved", 100, 350); is("going into one", await log(), ["over", "leave n"]);

const seen = async (f) => run(f, "new Promise((d) => new IntersectionObserver((all) => d(all[0].intersectionRatio > 0)).observe(deep))");
await run(null, "scrollTo(0, 0)"); is("what cannot be seen", await seen(nested), false); await run(nested, "deep.scrollIntoView()"); is("what can be seen", await seen(nested), true);

// Other pages in a frame, and its end.
await p.send("Page.navigate", { url: `${url}/inner?2`, frameId: nested.id }); await until(async () => (await tree())[2][0][2][0]?.[1] === "/inner?2", "the other page"); is("the page around it stays", await run(mid, "document.getElementById('n').id"), "n");
await run(null, "m.remove()"); await until(() => of("Page.frameDetached").length === 2, "the end"); is("frames that are gone", [of("Page.frameDetached").map((e) => e.frameId === mid.id || e.frameId === nested.id), await tree()], [[true, true], ["", "/", []]]);
await click(100, 230); is("the page goes on", await run(null, "document.activeElement === document.body"), true);
await pause(20); console.log(`${all - bad} of ${all}`); if (b !== undefined) b.child.kill(); else await c.send("Target.closeTarget", { targetId: p.targetId }); process.exit(bad ? 1 : 0);
