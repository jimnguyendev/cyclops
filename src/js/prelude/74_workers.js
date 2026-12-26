// Workers.
//
// A worker has a machine of its own, a tab that nobody sees (see `cdp/workers.blood`), so nothing it
// does to its globals reaches the page. The two only send messages, as pages in frames do. Besides
// what the scripts say, there are notes: "ready" when the worker listens, "error" and "close", and
// "needs" for scripts that it wants to import. `importScripts` must answer at once, and nothing
// here can wait for the network. So the worker gives up, the page loads those scripts, and the
// worker starts again from nothing in a new machine, with the scripts at hand.
(function (host, window) {
"use strict";
const { call, platform, fault, ask, windows } = host;
const { EventTarget, document, MessagePort } = window;
const { defineProperty, setPrototypeOf } = Object;
const info = host.infoOf(document), later = (f) => host.setTimer(f, 0, false);
const portsIn = (transfer) => { const list = Array.isArray(transfer) ? transfer : transfer?.transfer; return list === undefined ? [] : [...list].filter((p) => p instanceof MessagePort); };

/** An address of a blob means something only in the machine that has made it. So those that a text names go along with it. */
const blobsIn = (text, sent) => { const out = []; if (host.blobs.size > 0) for (const [url] of text.matchAll(/blob:[^\s"'`\\)]+/g)) { const b = host.blobs.get(url); if (b !== undefined && !sent.has(url)) { sent.add(url); out.push([url, b]); } } return out; };
const keepBlobs = (list, sent) => { for (const [url, b] of list) { sent.add(url); host.blobs.set(url, b); } };
/** Sends to the other side; `note` is for what the scripts do not see. */
const tell = (to, note, data, ports, sent, gifts = []) => {
  host.sendTo(to, data, ports, { note, isWorker: true }, gifts, (items) => { const blobs = blobsIn(items, sent); if (blobs.length) host.sendTo(to, blobs, [], { note: "blobs", isWorker: true }); });
};

// The page's side

class Worker extends EventTarget {
  #link;
  constructor(url, options = undefined) {
    host.need(1, arguments.length, "Worker"); super();
    const to = host.resolve(String(url)), link = this.#link = { number: host.newWindow(), queue: [], sent: new Set(), to, name: String(options?.name ?? ""), type: options?.type === "module" ? "module" : "classic" };
    if (host.parseUrl(to) === null) throw fault("SyntaxError", `Failed to construct 'Worker': The URL '${url}' is invalid.`);
    if (/^https?:/.test(to) && !host.sameOrigin(to, info.url)) throw fault("SecurityError", `Failed to construct 'Worker': Script at '${to}' cannot be accessed from origin '${window.origin}'.`);
    link.take = (m, data, ports) => this.#take(m, data, ports); windows.set(link.number, link);
    this.#load(to, (text, at) => { if (text === null) { this.#end(); this.#fail("", at); } else { link.to = at; this.#start(text); } });
  }
  #load(url, then) {
    const known = host.localAnswer(url); if (known !== null) { later(() => then(known.error ? null : known.bytes, url)); return; }
    host.loadFile(url, "Script", (error, head, bytes) => { const bad = error !== null || !head.isGood; if (error !== null) host.log("error", `Failed to load resource: ${error} ${url}`); then(bad ? null : bytes, head?.url ?? url); }, { mode: "same-origin", credentials: "same-origin" });
  }
  #start(text) {
    const w = this.#link; if (windows.get(w.number) !== w) return;
    const sent = w.sent, blobs = host.blobs.size > 0 && host.bytesHave(text, "blob:") ? blobsIn(host.decode(text), sent) : [];
    ask("worker", { window: w.number, url: w.to }, host.toBytes({ text, blobs, name: w.name, type: w.type }));
  }
  #fail(message, filename = "", lineno = 0, colno = 0) { host.fire(this, "error", { message, filename, lineno, colno, cancelable: true }, window.ErrorEvent); }
  #end() { const w = this.#link; if (windows.get(w.number) !== w) return false; windows.delete(w.number); w.queue = undefined; return true; }
  #take(m, data, ports) {
    const w = this.#link;
    switch (m.note) {
      case undefined: host.fire(this, "message", { data, ports }, window.MessageEvent); break;
      case "blobs": keepBlobs(data, w.sent); break;
      case "ready": { const q = w.queue; w.queue = null; for (const send of q ?? []) send(); break; }
      case "error": this.#fail(...data); break;
      case "close": this.terminate(); break;
    }
  }
  postMessage(data, transfer = undefined) {
    const w = this.#link, ports = portsIn(transfer), gifts = host.giftsIn(transfer); if (windows.get(w.number) !== w) return;
    if (w.queue === null) { tell({ window: w.number }, undefined, data, ports, w.sent, gifts); return; }
    const moved = [], copy = host.clone(data, ports, gifts, moved); w.queue.push(() => tell({ window: w.number }, undefined, copy, ports, w.sent, moved));
  }
  terminate() { if (this.#end()) ask("frameGone", { window: this.#link.number }); }
}
host.handlers(Worker.prototype, ["onmessage", "onmessageerror", "onerror"]); platform(Worker);

/** The thread of a worker is gone. */
host.setHook("workerFell", (number) => { const link = windows.get(number); link?.take({ note: "error" }, ["The worker crashed", "", 0, 0]); link?.take({ note: "close" }); });

// The worker's side

const NOT_HERE = /^(HTML|SVG|CSS(?!StyleSheet)|XPath|Mouse|Wheel|Pointer|Drag|Keyboard|Input|Composition|Focus|Touch|Media|Mutation|WebKitMut|Intersection|Resize|Range$|Static|Abstract|Caret|Selection|Node|Tree|Named|Character|Document|DOMImpl|DOMParser|DOMToken|DOMStringMap|Style|Shadow|Element|Custom(?!Event)|Radio|Validity|TextTrack|Clipboard|Submit|Toggle|Animation|Transition|Keyframe|PageTransition|PopState|HashChange|BeforeUnload|Screen|Visual|Window$|Location$|History$|Storage$|MathML|Attr$|Text$|Comment$|CDATA|Processing|XML(?!HttpRequest)|Image$|Audio$|Option$|UIEvent$|CanvasRenderingContext2D$|PerformanceNavigation|(moveTo|moveBy|resizeTo|resizeBy|alert|confirm|prompt|open|stop|focus|blur|print|find|history|screen.*|scroll.*|inner.*|outer.*|page.Offset|length|status|closed|opener|external|frame.*|.*bar|.*bars|visualViewport|clientInformation|parent|top|window|document|localStorage|sessionStorage|customElements|matchMedia|getComputedStyle|getSelection|request?IdleCallback|requestIdleCallback|cancelIdleCallback|captureEvents|releaseEvents|devicePixelRatio|originAgentCluster)$)/;
const HANDLERS = /^on(message|messageerror|error|languagechange|offline|online|rejectionhandled|unhandledrejection)$/;
/** Turns this machine, made for a page, into the scope of a worker that belongs to the tab `owner`. */
host.beWorker = (owner) => {
  const to = { tab: owner }, sent = new Set(), note = (name, data) => tell(to, name, data, [], sent); let isOver = false;
  class WorkerGlobalScope extends EventTarget { constructor() { throw new TypeError("Illegal constructor"); } } platform(WorkerGlobalScope);
  class DedicatedWorkerGlobalScope extends WorkerGlobalScope {} platform(DedicatedWorkerGlobalScope);
  for (const k of Object.getOwnPropertyNames(window)) if (/^on/.test(k) ? !HANDLERS.test(k) : NOT_HERE.test(k)) delete window[k];
  host.giveReaderSync();
  setPrototypeOf(window, DedicatedWorkerGlobalScope.prototype);
  const own = (values) => { for (const k of Object.keys(values)) defineProperty(window, k, { value: values[k], writable: true, enumerable: true, configurable: true }); };
  /** The file of a script. If it has to come from the network the whole machine waits here, see park.blood. */
  const bytesOf = (url) => {
    const known = host.localAnswer(url); if (known !== null) return known.error ? null : known.bytes;
    const id = host.loadFile(url, "Script", (error, head, bytes) => host.unpark(error !== null || !head.isGood ? null : bytes), { seal: true }), bytes = host.park(id);
    if (bytes === false) { ask("cancel", { id }); return null; } return bytes;
  };
  const { postMessage, close, importScripts } = {
    postMessage(data, transfer = undefined) { if (arguments.length === 0) throw new TypeError("Failed to execute 'postMessage' on 'DedicatedWorkerGlobalScope': 1 argument required, but only 0 present."); if (!isOver) tell(to, undefined, data, portsIn(transfer), sent, host.giftsIn(transfer)); },
    close() { if (!isOver) { note("close"); isOver = true; } },
    importScripts(...urls) {
      for (const url of urls.map((u) => host.resolve(String(u)))) {
        const bytes = bytesOf(url); if (bytes === null) throw fault("NetworkError", `Failed to execute 'importScripts' on 'WorkerGlobalScope': The script at '${url}' failed to load.`);
        const bad = host.load(bytes, url); if (bad !== undefined) { host.report(bad); throw fault("NetworkError", "Script error."); }
      }
    },
  };
  own({ postMessage, close, importScripts, WorkerGlobalScope, DedicatedWorkerGlobalScope });
  host.onError = ({ message, filename, lineno, colno }) => note("error", [message, filename, lineno, colno]);
  host.onLetter = (m, data, ports) => { if (m.note === "blobs") keepBlobs(data, sent); else host.fire(window, "message", { data, ports }, window.MessageEvent); };
  const ready = () => {
    // `function onmessage() {}` takes the place of the handler for good, and means to be it.
    for (const k of ["onmessage", "onerror"]) if (Object.getOwnPropertyDescriptor(window, k)?.configurable === false) window.addEventListener(k.slice(2), (e) => { const f = window[k]; if (typeof f === "function") call(f, window, e); });
    note("ready");
  };
  host.setHook("work", (buffer) => {
    const job = host.fromBytes(new Uint8Array(buffer)); keepBlobs(job.blobs, sent); own({ name: job.name });
    if (job.type === "module") { host.runModuleScript(null, host.decode(job.text), (e) => { if (e !== undefined) host.report(e.reason); ready(); }, (e) => host.report(e.reason)); return; }
    try { host.load(job.text, info.url); } catch (e) { host.report(e); }
    ready();
  });
};
/** What the web adds to the language, as it is before a page has changed anything. The windows of frames have it from here. */
host.web = Object.create(window.EventTarget.prototype);
for (const k of Reflect.ownKeys(window)) if (!host.LANGUAGE.has(k) || k === "console" || k === "WebAssembly") Object.defineProperty(host.web, k, Object.getOwnPropertyDescriptor(window, k));
host.gone = [...host.LANGUAGE].filter((k) => !Object.hasOwn(window, k));
})
