// Events, timers, the console, text encoding, crypto and other things every script expects.
(function (host, window) {
"use strict";
const { JSON } = host; // not the page's
const { def, tag, expose, isObject, call, needFunction: need } = host;
const { defineProperty, getPrototypeOf, setPrototypeOf, getOwnPropertyDescriptor } = Object;
const isArray = Array.isArray;

/** Defines a class of the platform: its members are enumerable, as the web standards want. */
const platform = host.platform = (C, constants) => {
  host.show(C.prototype);
  tag(C.prototype, C.name);
  if (constants) for (const o of [C, C.prototype]) for (const k of Object.keys(constants)) defineProperty(o, k, { value: constants[k], enumerable: true });
  expose({ [C.name]: C });
  return C;
};

// Exceptions

const CODES = { IndexSizeError: 1, HierarchyRequestError: 3, WrongDocumentError: 4, InvalidCharacterError: 5, NoModificationAllowedError: 7, NotFoundError: 8, NotSupportedError: 9, InUseAttributeError: 10, InvalidStateError: 11, SyntaxError: 12, InvalidModificationError: 13, NamespaceError: 14, InvalidAccessError: 15, TypeMismatchError: 17, SecurityError: 18, NetworkError: 19, AbortError: 20, URLMismatchError: 21, QuotaExceededError: 22, TimeoutError: 23, InvalidNodeTypeError: 24, DataCloneError: 25 };
class DOMException {
  #name; #message;
  constructor(message = "", options = "Error") {
    this.#message = String(message);
    this.#name = String(isObject(options) ? options.name ?? "Error" : options);
    if (isObject(options) && "cause" in options) defineProperty(this, "cause", { value: options.cause, writable: true, configurable: true });
    const at = new Error().stack;
    defineProperty(this, "stack", { value: `${this.#name}: ${this.#message}${at.slice(at.indexOf("\n"))}`, writable: true, configurable: true });
  }
  get name() { return this.#name; }
  get message() { return this.#message; }
  get code() { return CODES[this.#name] ?? 0; }
}
setPrototypeOf(DOMException.prototype, Error.prototype);
const codes = {};
for (const name of Object.keys(CODES)) codes[name === "URLMismatchError" ? "URL_MISMATCH_ERR" : name.replace(/([a-z])([A-Z])/g, "$1_$2").toUpperCase().replace(/_ERROR$/, "_ERR")] = CODES[name];
platform(DOMException, codes);
const fault = host.fault = (name, message) => new DOMException(message, name);
host.setHook("dom.syntax", (message) => { throw fault("SyntaxError", message); });

// Events

const NOTHING = {};
const STATE = host.weakKey();
class Event {
  #type; #bubbles; #cancelable; #composed; #prevented = false; #time = host.now();
  constructor(type, init = NOTHING) {
    if (arguments.length === 0) throw new TypeError("Failed to construct 'Event': 1 argument required, but only 0 present.");
    this.#type = String(type); init = init ?? NOTHING;
    this.#bubbles = !!init.bubbles; this.#cancelable = !!init.cancelable; this.#composed = !!init.composed;
    this[STATE] = { target: null, current: null, phase: 0, stopped: false, stoppedNow: false, passive: false, path: [], trusted: false, dispatching: false };
  }
  get type() { return this.#type; } get bubbles() { return this.#bubbles; } get cancelable() { return this.#cancelable; } get composed() { return this.#composed; }
  get target() { return this[STATE].target; } get srcElement() { return this[STATE].target; } get currentTarget() { return this[STATE].current; } get eventPhase() { return this[STATE].phase; }
  get defaultPrevented() { return this.#prevented; } get returnValue() { return !this.#prevented; } set returnValue(v) { if (!v) this.preventDefault(); }
  get cancelBubble() { return this[STATE].stopped; } set cancelBubble(v) { if (v) this[STATE].stopped = true; }
  get isTrusted() { return this[STATE].trusted; } get timeStamp() { return this.#time; }
  preventDefault() { if (this.#cancelable && !this[STATE].passive) this.#prevented = true; }
  stopPropagation() { this[STATE].stopped = true; }
  stopImmediatePropagation() { this[STATE].stopped = this[STATE].stoppedNow = true; }
  composedPath() { return this[STATE].current === null ? [] : this[STATE].path.map((p) => p.node); }
  initEvent(type, bubbles = false, cancelable = false) { if (arguments.length === 0) throw new TypeError("Failed to execute 'initEvent' on 'Event': 1 argument required, but only 0 present."); if (this[STATE].dispatching) return; Object.assign(this[STATE], { isBlank: false, stopped: false, stoppedNow: false, trusted: false, target: null }); this.#type = String(type); this.#bubbles = !!bubbles; this.#cancelable = !!cancelable; this.#prevented = false; }
}
platform(Event, { NONE: 0, CAPTURING_PHASE: 1, AT_TARGET: 2, BUBBLING_PHASE: 3 });

/** Makes an event class whose only job is to carry the fields of its `init`. */
const carrier = (name, Base, fields, body = NOTHING) => {
  const C = { [name]: class extends Base {
    #init;
    constructor(type, init = NOTHING) { super(type, init); init = init ?? NOTHING; const o = this.#init = {}; for (const k of Object.keys(fields)) { const v = init[k]; o[k] = v === undefined ? fields[k] : typeof fields[k] === "number" ? +v || 0 : typeof fields[k] === "boolean" ? !!v : typeof fields[k] === "string" ? String(v) : v; } }
    static read(e) { return e.#init; }
  } }[name];
  const read = C.read;
  delete C.read;
  for (const k of Object.keys(fields)) defineProperty(C.prototype, k, { ...getOwnPropertyDescriptor({ get [k]() { return read(this)[k]; } }, k), enumerable: true });
  def(C.prototype, typeof body === "function" ? body(read) : body);
  return platform(C);
};
carrier("CustomEvent", Event, { detail: null }, (read) => ({ initCustomEvent(type, bubbles = false, cancelable = false, detail = null) { if (arguments.length === 0) throw new TypeError("Failed to execute 'initCustomEvent' on 'CustomEvent': 1 argument required, but only 0 present."); if (this[STATE].dispatching) return; this.initEvent(type, bubbles, cancelable); read(this).detail = detail; } }));
const UIEvent = carrier("UIEvent", Event, { view: null, detail: 0 }, { get which() { return this.button === undefined ? this.keyCode ?? 0 : this.button + 1; } });
const keys = { ctrlKey: false, shiftKey: false, altKey: false, metaKey: false }, hasModifier = { getModifierState(k) { return !!{ Control: this.ctrlKey, Shift: this.shiftKey, Alt: this.altKey, Meta: this.metaKey }[k]; } };
const MouseEvent = carrier("MouseEvent", UIEvent, { ...keys, screenX: 0, screenY: 0, clientX: 0, clientY: 0, button: 0, buttons: 0, relatedTarget: null, movementX: 0, movementY: 0 }, { ...hasModifier, get x() { return this.clientX; }, get y() { return this.clientY; }, get pageX() { return this.clientX; }, get pageY() { return this.clientY; }, get offsetX() { return this.clientX; }, get offsetY() { return this.clientY; } });
/** Where the mouse is on the page, and on the element it is over: from inside its border. */
const onPage = (e, i) => { const s = host.isNode?.(e.target) ? host.scrollOf(e.target) : host.scroll; return (i ? e.clientY : e.clientX) + (s === undefined ? 0 : i ? s.y : s.x); };
const onTarget = (e, i) => { const t = e.target, b = host.isNode?.(t) && host.kind(t) === 1 && host.isConnected(t) ? host.boxAt(t) : undefined; return b === undefined || b === null ? onPage(e, i) : Math.round((onPage(e, i) - b[i] - (i ? t.clientTop : t.clientLeft)) * 100) / 100; };
Object.defineProperties(MouseEvent.prototype, Object.fromEntries([["x", (e) => e.clientX], ["y", (e) => e.clientY], ["pageX", (e) => onPage(e, 0)], ["pageY", (e) => onPage(e, 1)], ["offsetX", (e) => onTarget(e, 0)], ["offsetY", (e) => onTarget(e, 1)]].map(([a, f]) => [a, { get() { return f(this); }, enumerable: true, configurable: true }])));
Object.defineProperty(UIEvent.prototype, "which", { get() { return this.button === undefined ? this.keyCode ?? 0 : this.button + 1; }, enumerable: true, configurable: true });
carrier("WheelEvent", MouseEvent, { deltaX: 0, deltaY: 0, deltaZ: 0, deltaMode: 0 });
carrier("PointerEvent", MouseEvent, { pointerId: 0, width: 1, height: 1, pressure: 0, tangentialPressure: 0, tiltX: 0, tiltY: 0, twist: 0, pointerType: "", isPrimary: false });
carrier("DragEvent", MouseEvent, { dataTransfer: null });
carrier("KeyboardEvent", UIEvent, { ...keys, key: "", code: "", location: 0, repeat: false, isComposing: false, charCode: 0, keyCode: 0 }, hasModifier);
carrier("InputEvent", UIEvent, { data: null, inputType: "", isComposing: false, dataTransfer: null, targetRanges: [] }); // `57_editing.js` makes the last one a function
carrier("TextEvent", UIEvent, { data: "" });
carrier("CompositionEvent", UIEvent, { data: "" });
carrier("FocusEvent", UIEvent, { relatedTarget: null });
const TOUCH = ["screenX", "screenY", "clientX", "clientY", "pageX", "pageY", "radiusX", "radiusY", "rotationAngle", "force"];
class Touch {
  #i = {};
  constructor(init) { if (!isObject(init) || init.identifier === undefined || !host.isNode?.(init.target)) throw new TypeError("Failed to construct 'Touch': Failed to read the 'identifier' or 'target' property from 'TouchInit': Required member is undefined."); this.#i.identifier = init.identifier | 0; this.#i.target = init.target; for (const k of TOUCH) this.#i[k] = +init[k] || 0; }
  static read(t) { return t.#i; }
}
const readTouch = Touch.read; delete Touch.read;
/** Who listens outside of a shadow tree does not hear what in there was touched. */
defineProperty(Touch.prototype, "target", { get() { const { target, seenBy } = readTouch(this); return seenBy === undefined || !host.HOST.has(host.rootOf(target)) ? target : host.shownTo(target, seenBy); }, enumerable: true, configurable: true });
for (const k of ["identifier", ...TOUCH]) defineProperty(Touch.prototype, k, { get() { return readTouch(this)[k]; }, enumerable: true, configurable: true });
class TouchList { constructor() { throw new TypeError("Illegal constructor"); } item(i) { return this[i] ?? null; } }
platform(Touch); platform(TouchList); defineProperty(TouchList.prototype, Symbol.iterator, { value: Array.prototype.values, writable: true, configurable: true });
const touchList = (list) => { const l = host.create(TouchList.prototype); list.forEach((t, i) => { l[i] = t; }); defineProperty(l, "length", { value: list.length }); return l; }, noTouches = touchList([]);
const TouchEvent = carrier("TouchEvent", UIEvent, { ...keys, touches: noTouches, targetTouches: noTouches, changedTouches: noTouches });
for (const k of ["touches", "targetTouches", "changedTouches"]) { const { get } = getOwnPropertyDescriptor(TouchEvent.prototype, k), made = new WeakMap(); defineProperty(TouchEvent.prototype, k, { get() { const l = call(get, this); if (!Array.isArray(l)) return l; for (const t of l) readTouch(t).seenBy = this.currentTarget === null ? undefined : host.isNode(this.currentTarget) ? this.currentTarget : document; let t = made.get(l); if (t === undefined) made.set(l, t = touchList(l)); return t; }, enumerable: true, configurable: true }); }
const MessageEvent = carrier("MessageEvent", Event, { data: null, origin: "", lastEventId: "", source: null, ports: [] });
carrier("ErrorEvent", Event, { message: "", filename: "", lineno: 0, colno: 0, error: undefined });
carrier("PromiseRejectionEvent", Event, { promise: undefined, reason: undefined });
carrier("ProgressEvent", Event, { lengthComputable: false, loaded: 0, total: 0 });
carrier("CloseEvent", Event, { wasClean: false, code: 0, reason: "" });
carrier("HashChangeEvent", Event, { oldURL: "", newURL: "" });
carrier("PopStateEvent", Event, { state: null });
carrier("PageTransitionEvent", Event, { persisted: false });
carrier("BeforeUnloadEvent", Event, {});
carrier("SubmitEvent", Event, { submitter: null });
carrier("FormDataEvent", Event, { formData: null });
carrier("ClipboardEvent", Event, { clipboardData: null });
carrier("StorageEvent", Event, { key: null, oldValue: null, newValue: null, url: "", storageArea: null });
carrier("AnimationEvent", Event, { animationName: "", elapsedTime: 0, pseudoElement: "", animation: null });
carrier("TransitionEvent", Event, { propertyName: "", elapsedTime: 0, pseudoElement: "", animation: null });
carrier("MediaQueryListEvent", Event, { media: "", matches: false });
carrier("ToggleEvent", Event, { oldState: "", newState: "", source: null });
carrier("CommandEvent", Event, { command: "", source: null });

const LISTENERS = host.weakKey();
const listenersOf = (target) => { let list = host.weakGet(target, LISTENERS); if (list === undefined) host.weakSet(target, LISTENERS, list = []); return list; };
/** Nobody listens to `target` any more. */
host.hush = (target) => { for (const l of host.weakGet(target, LISTENERS) ?? []) l.removed = true; host.weakDelete(target, LISTENERS); host.weakDelete(target, HANDLERS); };
/** Whether somebody listens to that right at `target`. */
host.hears = (target, type) => host.weakGet(target, LISTENERS)?.some((l) => l.type === type) ?? false;
const MOTIONS = /^(transition|animation)(run|start|end|cancel|iteration)$/;
/** Some things are only done once somebody wants to know of them. */
const heard = (target, type) => { if (MOTIONS.test(type)) host.onMotionHeard?.(); else if (type === "load" || type === "error") host.hearImage?.(target); };
const captureOf = (o) => typeof o === "boolean" ? o : !!o?.capture;
/** Those that would hold up scrolling cannot, on the page as a whole, unless they say so. */
const isPassive = (target, type) => /^(touchstart|touchmove|wheel|mousewheel)$/.test(type) && (target === window || target === window.document || target === window.document.documentElement || target === window.document.body);
/** What `this` is. Without one it is the window, and the window of a frame is known by two objects. */
const self = (it) => it === undefined || it === null ? window : host.windowBehind === undefined ? it : host.windowBehind(it) ?? it;
class EventTarget {
  addEventListener(type, listener, options = undefined) {
    const target = self(this);
    if (listener === null || listener === undefined) return;
    if (!isObject(listener)) throw new TypeError("Failed to execute 'addEventListener' on 'EventTarget': parameter 2 is not of type 'Object'.");
    type = String(type); host.takeWritten?.(target, type);
    const capture = captureOf(options), list = listenersOf(target), signal = options?.signal;
    if (signal?.aborted) return;
    for (const l of list) if (l.type === type && l.listener === listener && l.capture === capture) return;
    const entry = { type, listener, capture, once: !!options?.once, passive: options?.passive === undefined ? isPassive(target, type) : !!options.passive, removed: false };
    list.push(entry); heard(target, type);
    if (signal) signal.addEventListener("abort", () => drop(target, entry), { once: true });
  }
  removeEventListener(type, listener, options = undefined) {
    const target = self(this), capture = captureOf(options);
    type = String(type);
    for (const l of listenersOf(target)) if (l.type === type && l.listener === listener && l.capture === capture) { drop(target, l); return; }
  }
  dispatchEvent(event) {
    if (!(event instanceof Event)) throw new TypeError("Failed to execute 'dispatchEvent' on 'EventTarget': parameter 1 is not of type 'Event'.");
    if (event[STATE].dispatching || event[STATE].isBlank) throw fault("InvalidStateError", "Failed to execute 'dispatchEvent' on 'EventTarget': The event is already being dispatched, or was never initialized.");
    event[STATE].trusted = false;
    return dispatch(self(this), event);
  }
}
platform(EventTarget);
const drop = (target, entry) => { entry.removed = true; const list = listenersOf(target), i = list.indexOf(entry); if (i >= 0) list.splice(i, 1); };
const runAll = (event, node, phase, capture) => {
  const s = event[STATE], list = host.weakGet(node, LISTENERS);
  s.current = node; s.phase = phase;
  if (list === undefined || list.length === 0) return;
  const type = event.type;
  for (const l of list.slice()) {
    if (l.removed || l.type !== type || l.capture !== capture) continue;
    if (l.once) drop(node, l);
    s.passive = l.passive;
    const before = window.event;
    window.event = event;
    try {
      if (l.isHandler) handle(l, node, event, type);
      else if (typeof l.listener === "function") call(l.listener, node, event);
      else { const f = l.listener.handleEvent; if (typeof f !== "function") throw new TypeError("The listener has no handleEvent method"); call(f, l.listener, event); }
    } catch (e) { host.reportIn(host.windowOf?.(node), e); }
    window.event = before;
    s.passive = false;
    if (s.stoppedNow) return;
  }
};
/** Runs an `on...` handler, whose answer counts. The one for errors of a window gets the parts one by one and returns true to say "handled". */
const handle = (l, node, event, type) => {
  const f = made(l); if (f === null) return;
  if (type === "error" && event instanceof window.ErrorEvent && (node === window || host.isWorld?.(node))) { if (call(f, node, event.message, event.filename, event.lineno, event.colno, event.error) === true) event.preventDefault(); return; }
  const answer = call(f, node, event); if (type === "beforeunload" ? answer !== undefined && answer !== null : answer === false) event.preventDefault();
};
/** Capture down to the target, then bubble up. The DOM says who is above whom. */
const dispatch = host.dispatch = (target, event) => {
  const s = event[STATE];
  s.dispatching = true; s.path = [];
  const before = host.activate?.(target, event);
  for (let node = target, shown = target; node !== null && node !== undefined;) {
    s.path.push({ node, target: shown });
    const up = host.eventParent === undefined ? null : host.eventParent(node, event);
    // Out of a shadow tree, where the event seems to come from its host.
    if (Array.isArray(up)) { shown = node = up[0]; continue; }
    node = up;
  }
  const path = s.path;
  for (let i = path.length - 1; i >= 0 && !s.stopped; i--) { s.target = path[i].target; runAll(event, path[i].node, path[i].node === path[i].target ? 2 : 1, true); }
  for (let i = 0; i < path.length && !s.stopped; i++) { const at = path[i].node === path[i].target; if (!at && !event.bubbles) continue; s.target = path[i].target; runAll(event, path[i].node, at ? 2 : 3, false); }
  s.target = path.at(-1)?.target ?? target;
  s.dispatching = s.stopped = s.stoppedNow = false; s.current = null; s.phase = 0;
  const proceed = !event.defaultPrevented;
  host.settle?.(target, event, before, proceed);
  return proceed;
};
/** Dispatches an event the browser itself makes. */
host.fire = (target, type, init, C = Event) => { const e = new C(type, init); e[STATE].trusted = true; return dispatch(target, e); };
host.trust = (e) => { e[STATE].trusted = true; return e; };
host.setHook("fire", (target, type, bubbles) => host.fire(target, type, { bubbles: !!bubbles }));

const HANDLERS = host.weakKey();
/** The function of a handler. One that is written in the page is only compiled when it is needed. */
const made = (l) => { if (l.compile !== undefined) { const f = l.compile; l.compile = undefined; l.listener = f(); } return l.listener; };
/** Makes `f` the handler of `target`, or what `compile` returns. It keeps its place among the listeners if there was one. */
const setHandler = host.setHandler = (target, type, f, compile = undefined) => {
  let all = host.weakGet(target, HANDLERS); if (all === undefined) host.weakSet(target, HANDLERS, all = {});
  const known = all[type];
  if (f === null && compile === undefined) { if (known) { drop(target, known); all[type] = undefined; } return; }
  if (known) { known.listener = f; known.compile = compile; return; }
  listenersOf(target).push(all[type] = { type, listener: f, compile, capture: false, once: false, passive: false, removed: false, isHandler: true }); heard(target, type);
};
/** `on...` properties: one listener each that can be exchanged. */
host.handlers = (proto, names) => {
  for (const name of names) {
    const type = name.slice(2);
    defineProperty(proto, name, {
      get() { const target = self(this); host.takeWritten?.(target, type); const l = host.weakGet(target, HANDLERS)?.[type]; return l === undefined ? null : made(l); },
      set(f) { const target = self(this); host.takeWritten?.(target, type); if (typeof f === "function") setHandler(target, type, f); else if (!isObject(f)) setHandler(target, type, null); },
      enumerable: true, configurable: true,
    });
  }
};
host.EVENT_NAMES = ["abort", "animationend", "animationiteration", "animationstart", "auxclick", "beforeinput", "blur", "cancel", "canplay", "change", "click", "close", "contextmenu", "copy", "cut", "dblclick", "drag", "dragend", "dragenter", "dragleave", "dragover", "dragstart", "drop", "ended", "error", "focus", "formdata", "input", "invalid", "keydown", "keypress", "keyup", "load", "loadeddata", "loadedmetadata", "loadstart", "mousedown", "mouseenter", "mouseleave", "mousemove", "mouseout", "mouseover", "mouseup", "paste", "pause", "play", "playing", "pointercancel", "pointerdown", "pointerenter", "pointerleave", "pointermove", "pointerout", "pointerover", "pointerup", "progress", "ratechange", "reset", "resize", "scroll", "scrollend", "select", "selectionchange", "selectstart", "submit", "timeupdate", "toggle", "touchcancel", "touchend", "touchmove", "touchstart", "transitionend", "volumechange", "waiting", "wheel"].map((n) => "on" + n);

// Aborting

class AbortSignal extends EventTarget {
  #reason; #aborted = false;
  constructor(key) { if (key !== STATE) throw new TypeError("Illegal constructor"); super(); }
  get aborted() { return this.#aborted; } get reason() { return this.#reason; }
  throwIfAborted() { if (this.#aborted) throw this.#reason; }
  static raise(s, reason) { if (s.#aborted) return; s.#aborted = true; s.#reason = reason === undefined ? fault("AbortError", "signal is aborted without reason") : reason; host.fire(s, "abort"); }
  static abort(reason) { const s = new AbortSignal(STATE); raise(s, reason); return s; }
  static timeout(ms) { const s = new AbortSignal(STATE); host.setTimer(() => raise(s, fault("TimeoutError", "signal timed out")), ms, false); return s; }
  static any(signals) { const s = new AbortSignal(STATE); for (const x of signals) { if (x.aborted) { raise(s, x.reason); break; } x.addEventListener("abort", () => raise(s, x.reason)); } return s; }
}
const raise = AbortSignal.raise;
delete AbortSignal.raise;
host.handlers(AbortSignal.prototype, ["onabort"]);
platform(AbortSignal);
class AbortController { #signal = new AbortSignal(STATE); get signal() { return this.#signal; } abort(reason = undefined) { raise(this.#signal, reason); } }
platform(AbortController);

// Timers

const asFunction = (f) => typeof f === "function" ? f : () => (0, eval)(String(f));
def(window, {
  setTimeout(f, ms = 0, ...args) { return host.setTimer(asFunction(f), ms, false, ...args); }, setInterval(f, ms = 0, ...args) { return host.setTimer(asFunction(f), ms, true, ...args); },
  clearTimeout(id = undefined) { host.clearTimer(id); }, clearInterval(id = undefined) { host.clearTimer(id); },
  requestAnimationFrame(f) { need(f); return host.setFrame(() => f(host.now())); }, cancelAnimationFrame(id) { host.clearTimer(id); },
  requestIdleCallback(f, options) { need(f); return host.setTimer(() => f({ didTimeout: false, timeRemaining: () => 50 }), 1, false); }, cancelIdleCallback(id) { host.clearTimer(id); },
  queueMicrotask(f) { need(f); host.defer(f); },
  reportError(e) { host.report(e); },
});

// Showing values

const inspect = host.inspect = (value, depth = 2, seen = [], nested = false) => {
  if (typeof value === "string") return nested ? (value.includes("'") ? JSON.stringify(value) : `'${value.replace(/\n/g, "\\n")}'`) : value;
  if (value === null || typeof value !== "object" && typeof value !== "function") return Object.is(value, -0) ? "-0" : String(value);
  if (typeof value === "function") { const isClass = host.isClassItself(value), name = value.name; const text = isClass ? `[class ${name || "(anonymous)"}]` : `[Function${name ? ": " + name : " (anonymous)"}]`; return text; }
  if (seen.includes(value)) return "[Circular *1]";
  if (host.isClass(value, "Error") || value instanceof DOMException) return nested ? `[${value.stack ?? String(value)}]` : value.stack ?? String(value);
  if (host.isClass(value, "RegExp")) return String(value);
  if (host.isClass(value, "Date")) return isNaN(host.dateValue(value)) ? "Invalid Date" : value.toISOString();
  if (host.isClass(value, "Node")) return host.describeNode?.(value) ?? "Node";
  if (host.isClass(value, "Boxed")) return `[${value.constructor?.name ?? "Object"}: ${inspect(value.valueOf(), 0, seen, true)}]`;
  const name = getPrototypeOf(value) === null ? "[Object: null prototype]" : value.constructor?.name ?? "Object";
  if (depth < 0) return isArray(value) ? "[Array]" : `[${name}]`;
  seen = [...seen, value];
  const show = (v) => inspect(v, depth - 1, seen, true);
  const word = (k) => typeof k === "symbol" ? `[${String(k)}]` : /^[A-Za-z_$][\w$]*$/.test(k) ? k : `'${k}'`;
  const parts = [], info = host.typedInfo(value);
  let head = name === "Object" ? "" : name + " ", open = "{", shut = "}";
  const list = isArray(value) || info !== undefined;
  if (list) {
    const n = value.length;
    open = "["; shut = "]"; head = isArray(value) ? (name === "Array" ? "" : `${name}(${n}) `) : `${name}(${n}) `;
    let holes = 0;
    const flush = () => { if (holes) parts.push(`<${holes} empty item${holes > 1 ? "s" : ""}>`); holes = 0; };
    for (let i = 0; i < n && i < 100; i++) if (i in value) { flush(); parts.push(show(value[i])); } else holes++;
    flush();
    if (n > 100) parts.push(`... ${n - 100} more item${n > 101 ? "s" : ""}`);
  } else if (host.isClass(value, "Map")) { head = `${name}(${value.size}) `; Map.prototype.forEach.call(value, (v, k) => parts.push(`${show(k)} => ${show(v)}`)); }
  else if (host.isClass(value, "Set")) { head = `${name}(${value.size}) `; Set.prototype.forEach.call(value, (v) => parts.push(show(v))); }
  else if (host.isClass(value, "Promise")) { const [state, v] = host.promiseState(value); parts.push(state === "pending" ? "<pending>" : state === "rejected" ? `<rejected> ${show(v)}` : show(v)); }
  else if (host.isClass(value, "ArrayBuffer")) parts.push(`byteLength: ${value.byteLength}`);
  const t = !list && value[Symbol.toStringTag];
  if (typeof t === "string" && t !== "" && t !== name) head = `${name === "Object" ? "Object" : name} [${t}] `;
  for (const k of Reflect.ownKeys(value)) {
    if (list && typeof k === "string" && String(k >>> 0) === k) continue;
    const d = getOwnPropertyDescriptor(value, k);
    if (d === undefined || !d.enumerable) continue;
    parts.push(`${word(k)}: ${d.get ? (d.set ? "[Getter/Setter]" : "[Getter]") : d.set ? "[Setter]" : show(d.value)}`);
  }
  if (parts.length === 0) return `${head}${open}${shut}`;
  const flat = parts.join(", ");
  if (flat.length + head.length <= 72 && !flat.includes("\n")) return `${head}${open} ${flat} ${shut}`;
  return `${head}${open}\n  ${parts.map((p) => p.replace(/\n/g, "\n  ")).join(",\n  ")}\n${shut}`;
};
host.setHook("inspect", (v) => inspect(v));
const format = host.format = (args) => {
  let first = "", rest = args;
  if (typeof args[0] === "string" && args.length > 1 && args[0].includes("%")) {
    let i = 1;
    first = args[0].replace(/%([sdifoOjc%])/g, (m, c) => { if (c === "%") return "%"; if (i >= args.length) return m; const v = args[i++]; return c === "s" ? (typeof v === "object" && v !== null ? inspect(v, 0) : String(v)) : c === "d" ? String(Number(v)) : c === "i" ? String(parseInt(v)) : c === "f" ? String(parseFloat(v)) : c === "j" ? JSON.stringify(v) : c === "c" ? "" : inspect(v, 4, [], true); });
    rest = args.slice(i);
    if (rest.length) first += " ";
  }
  return first + rest.map((v) => inspect(v)).join(" ");
};
const counts = new Map(), clocks = new Map();
let indent = "";
const log = (kind, args) => host.log(kind, indent + format(args).replace(/\n/g, "\n" + indent), args);
const console = {};
for (const [name, kind] of [["log", "log"], ["info", "info"], ["warn", "warning"], ["error", "error"], ["debug", "debug"], ["trace", "trace"]]) def(console, { [name](...args) { log(kind, args); } });
def(console, {
  dir(v) { log("dir", [v]); }, dirxml(...v) { log("log", v); }, table(v) { log("table", [v]); }, clear() {},
  assert(ok, ...args) { if (!ok) log("assert", args.length ? ["Assertion failed:", ...args] : ["Assertion failed"]); },
  group(...args) { if (args.length) log("startGroup", args); indent += "  "; }, groupCollapsed(...args) { if (args.length) log("startGroupCollapsed", args); indent += "  "; }, groupEnd() { indent = indent.slice(2); },
  count(label = "default") { const n = (counts.get(label) ?? 0) + 1; counts.set(label, n); log("count", [`${label}: ${n}`]); }, countReset(label = "default") { counts.delete(label); },
  time(label = "default") { clocks.set(label, host.now()); }, timeLog(label = "default", ...args) { log("log", [`${label}: ${host.now() - (clocks.get(label) ?? 0)}ms`, ...args]); }, timeEnd(label = "default") { log("timeEnd", [`${label}: ${host.now() - (clocks.get(label) ?? 0)}ms`]); clocks.delete(label); },
  timeStamp() {}, profile() {}, profileEnd() {},
});
tag(console, "console");
expose({ console });

// Errors nobody caught

let reporting = false, reportTo = window;
/** Reports an error to the window of a frame. */
host.reportIn = (to, e) => { const before = reportTo; reportTo = to ?? window; try { host.report(e); } finally { reportTo = before; } };
/** Addresses of scripts that other sites have sent. A page hears that something is wrong with one, but not what. */
host.closedScripts = new Set();
host.setHook("report", (error, isClosed = false) => {
  if (reporting) return false;
  reporting = true;
  try {
    const at = /\(([^()]*):(\d+):(\d+)\)|at ([^() ]*):(\d+):(\d+)/.exec(isObject(error) && typeof error.stack === "string" ? error.stack : "") ?? [];
    const message = "Uncaught " + (isObject(error) ? host.isClass(error, "Error") || error instanceof DOMException ? `${error.name}: ${error.message}` : inspect(error) : String(error));
    const file = at[1] ?? at[4] ?? "", init = isClosed || host.closedScripts.has(file) ? { message: "Script error.", filename: "", lineno: 0, colno: 0, error: null, cancelable: true } : { message, filename: file, lineno: +(at[2] ?? at[5] ?? 0), colno: +(at[3] ?? at[6] ?? 0), error, cancelable: true };
    const handled = !host.fire(reportTo, "error", init, window.ErrorEvent);
    if (!handled) { host.onError?.(init); if (!isClosed) host.onUncaught?.(error); }
    return handled;
  } finally { reporting = false; }
});
host.setHook("unhandled", (promise, reason) => { const handled = !host.fire(window, "unhandledrejection", { promise, reason, cancelable: true }, window.PromiseRejectionEvent); if (!handled) host.onUncaught?.(reason); return handled; });

// Copying values

/** Throws for what cannot leave the script that has it. */
host.canClone = (value) => {
  if (typeof value === "symbol" || typeof value === "function") throw fault("DataCloneError", `${String(value)} could not be cloned.`);
  if (!isObject(value)) return;
  if (host.isClass(value, "Promise") || host.isClass(value, "Node") || value instanceof WeakMap || value instanceof WeakSet || value instanceof EventTarget) throw fault("DataCloneError", `${Object.prototype.toString.call(value)} could not be cloned.`);
  if (host.isGone(value)) throw fault("DataCloneError", "An ArrayBuffer is detached and could not be cloned.");
};
const clone = (value, seen) => {
  if (!isObject(value) && typeof value !== "symbol") return value;
  const known = seen.get(value);
  if (known !== undefined) return known;
  host.canClone(value);
  const keep = (v) => { seen.set(value, v); return v; };
  const info = host.viewInfo(value);
  if (info !== undefined) return keep(new window[info[4]](clone(info[0], seen), info[1], info[2]));
  if (host.isClass(value, "Boxed")) return keep(Object(value.valueOf()));
  if (host.isClass(value, "Date")) return keep(new Date(host.dateValue(value)));
  if (host.isClass(value, "RegExp")) return keep(new RegExp(host.regexSource(value), host.regexFlags(value)));
  if (host.isClass(value, "ArrayBuffer")) return keep(value.slice(0));
  if (host.isClass(value, "Map")) { const out = keep(new Map()); for (const [k, v] of [...value]) out.set(clone(k, seen), clone(v, seen)); return out; }
  if (host.isClass(value, "Set")) { const out = keep(new Set()); for (const v of [...value]) out.add(clone(v, seen)); return out; }
  if (host.isClass(value, "Error")) { const C = { EvalError, RangeError, ReferenceError, SyntaxError, TypeError, URIError }[value.name] ?? Error, out = keep(new C(value.message)); defineProperty(out, "stack", { value: value.stack, writable: true, configurable: true }); if ("cause" in value) defineProperty(out, "cause", { value: clone(value.cause, seen), writable: true, configurable: true }); return out; }
  if (host.isBlob?.(value) || host.isKey(value) || host.isClass(value, "Module")) return value;
  const made = host.cloneKnown?.(value);
  if (made !== undefined) return keep(made);
  const out = keep(isArray(value) ? new Array(value.length) : {});
  for (const k of Object.keys(value)) out[k] = clone(value[k], seen);
  return out;
};
/**
 * `ports` go along as they are. `gifts` belong to the copy from then on: something of the same size
 * takes their place in it, and gets the bytes when nothing can fail any more. `made` hears what.
 */
host.clone = (v, ports = [], gifts = [], made = []) => {
  if (gifts.length === 0) return clone(v, new Map(ports.map((p) => [p, p])));
  for (const g of gifts) made.push(host.isBitmap?.(g) ? host.cloneKnown(g) : new ArrayBuffer(g.byteLength));
  const copy = clone(v, new Map([...ports.map((p) => [p, p]), ...gifts.map((g, i) => [g, made[i]])]));
  gifts.forEach((g, i) => host.giveAway(g, made[i])); return copy;
};
host.giveAway = (gift, to = undefined) => { if (host.isBitmap?.(gift)) gift.close(); else host.moveBuffer(gift, to); };
/** What a script gives away with a message, besides ports: `transfer` is a list, or options with one. */
host.giftsIn = (transfer) => {
  const gifts = [];
  for (const v of (isObject(transfer) && !(Symbol.iterator in transfer) ? transfer.transfer : transfer) ?? []) {
    const isBuffer = host.isClass(v, "ArrayBuffer"), at = gifts.length; if (!isBuffer && !host.isBitmap?.(v)) continue;
    if (gifts.includes(v) || isBuffer && host.isGone(v)) throw fault("DataCloneError", `ArrayBuffer at index ${at} is already detached.`);
    if (isBuffer && !host.canMove(v)) throw fault("DataCloneError", `ArrayBuffer at index ${at} is not detachable and could not be transferred.`);
    gifts.push(v);
  }
  return gifts;
};
def(window, { structuredClone(value, options = undefined) { return host.clone(value, [], host.giftsIn(options)); } });

// Text and bytes

const bytesOf = host.bytesOf = (v) => {
  if (host.isClass(v, "ArrayBuffer")) return new Uint8Array(v);
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  return undefined;
};
class TextEncoder {
  get encoding() { return "utf-8"; }
  encode(text = "") { return new Uint8Array(host.encodeText(String(text))); }
  encodeInto(text, target) { let read = 0, written = 0; for (const c of String(text)) { const b = this.encode(c); if (written + b.length > target.length) break; target.set(b, written); written += b.length; read += c.length; } return { read, written }; }
}
platform(TextEncoder);
const output = { "UTF-16LE": "UTF-8", "UTF-16BE": "UTF-8", replacement: "UTF-8" };
/** What a page in this encoding sends its text in. */
host.outputOf = (name) => name === undefined ? "UTF-8" : output[name] ?? name;
host.bytesAs = (text, charset) => new Uint8Array(charset === undefined || charset === "UTF-8" ? host.encodeText(text) : host.encodeAs(charset, text, false));
class TextDecoder {
  #name; #fatal; #ignore; #left = new Uint8Array(0); #started = false; #goesOn = false; #mode = 0;
  constructor(label = "utf-8", options = undefined) { const name = host.encodingName(String(label)); if (name === undefined || name === "replacement") throw new RangeError(`Failed to construct 'TextDecoder': The encoding label provided ('${label}') is invalid.`); this.#name = name; this.#fatal = !!options?.fatal; this.#ignore = !!options?.ignoreBOM; }
  get encoding() { return this.#name.toLowerCase(); } get fatal() { return this.#fatal; } get ignoreBOM() { return this.#ignore; }
  decode(input = undefined, options = undefined) {
    let bytes = input === undefined ? new Uint8Array(0) : bytesOf(input);
    if (bytes === undefined) throw new TypeError("Failed to execute 'decode' on 'TextDecoder': parameter 1 is not of type 'ArrayBuffer'.");
    if (!this.#goesOn) { this.#left = new Uint8Array(0); this.#started = false; this.#mode = 0; }
    this.#goesOn = !!options?.stream;
    if (this.#left.length) { const all = new Uint8Array(this.#left.length + bytes.length); all.set(this.#left); all.set(bytes, this.#left.length); bytes = all; this.#left = new Uint8Array(0); }
    let text;
    if (this.#name === "UTF-8" && !this.#goesOn) { try { text = host.decodeText(bytes.buffer, bytes.byteOffset, bytes.length, this.#fatal); } catch (e) { this.#goesOn = false; throw new TypeError("Failed to execute 'decode' on 'TextDecoder': The encoded data was not valid."); } }
    else {
      const [read, used, mode, bad] = host.readText(this.#name, bytes, this.#mode, !this.#goesOn);
      if (bad > 0 && this.#fatal) { this.#goesOn = false; throw new TypeError("Failed to execute 'decode' on 'TextDecoder': The encoded data was not valid."); }
      text = read; this.#mode = mode; if (used < bytes.length) this.#left = bytes.slice(used);
    }
    if (!this.#started && text.length > 0) { this.#started = true; if (!this.#ignore && text.charCodeAt(0) === 0xfeff && /^utf/i.test(this.#name)) text = text.slice(1); }
    return text;
  }
}
platform(TextDecoder);
def(window, {
  btoa(text) { const buffer = host.latinBytes(String(text)); if (buffer === undefined) throw fault("InvalidCharacterError", "Failed to execute 'btoa' on 'Window': The string to be encoded contains characters outside of the Latin1 range."); return host.base64Of(buffer, 0, buffer.byteLength); },
  atob(text) { const buffer = host.bytesOfBase64(String(text)); if (buffer === undefined) throw fault("InvalidCharacterError", "Failed to execute 'atob' on 'Window': The string to be decoded is not correctly encoded."); return host.latinText(buffer, 0, buffer.byteLength); },
});

// performance

class PerformanceEntry { #e; constructor(key, e) { if (key !== STATE) throw new TypeError("Illegal constructor"); this.#e = e; } get name() { return this.#e.name; } get entryType() { return this.#e.entryType; } get startTime() { return this.#e.startTime; } get duration() { return this.#e.duration ?? 0; } get detail() { return this.#e.detail ?? null; } toJSON() { return { ...this.#e }; } }
platform(PerformanceEntry);
let entries = [];
class Performance extends EventTarget {
  constructor(key) { if (key !== STATE) throw new TypeError("Illegal constructor"); super(); }
  now() { return host.now(); } get timeOrigin() { return host.wallTime() - host.now(); }
  get timing() { const t = this.timeOrigin; return { navigationStart: t, fetchStart: t, domLoading: t, domInteractive: t, domContentLoadedEventStart: t, domContentLoadedEventEnd: t, domComplete: t, loadEventStart: t, loadEventEnd: t, responseStart: t, responseEnd: t, requestStart: t, connectStart: t, connectEnd: t }; }
  mark(name, options = undefined) { const e = new PerformanceEntry(STATE, { name: String(name), entryType: "mark", startTime: options?.startTime ?? host.now(), detail: options?.detail }); entries.push(e); return e; }
  measure(name, from = undefined, to = undefined) { const at = (n, other) => n === undefined ? other : typeof n === "number" ? n : (() => { const e = entries.findLast((e) => e.name === n), first = window.performance.timing; if (!e && Object.hasOwn(first, n)) return first[n] === 0 ? 0 : first[n] - first.navigationStart; if (!e) throw fault("SyntaxError", `The mark '${n}' does not exist.`); return e.startTime; })(); const o = isObject(from) ? from : { start: from, end: to }, start = at(o.start, 0), end = at(o.end, host.now()); const e = new PerformanceEntry(STATE, { name: String(name), entryType: "measure", startTime: start, duration: end - start, detail: o.detail }); entries.push(e); return e; }
  clearMarks(name) { entries = entries.filter((e) => e.entryType !== "mark" || (name !== undefined && e.name !== name)); } clearMeasures(name) { entries = entries.filter((e) => e.entryType !== "measure" || (name !== undefined && e.name !== name)); } clearResourceTimings() {} setResourceTimingBufferSize() {}
  getEntries() { return entries.slice(); } getEntriesByType(type) { return entries.filter((e) => e.entryType === type); } getEntriesByName(name) { return entries.filter((e) => e.name === name); }
  toJSON() { return { timeOrigin: this.timeOrigin }; }
}
platform(Performance);
expose({ performance: new Performance(STATE) });
class PerformanceObserver { constructor(f) { need(f); } observe() {} disconnect() {} takeRecords() { return []; } static get supportedEntryTypes() { return ["mark", "measure"]; } }
platform(PerformanceObserver);

// Message channels

class MessagePort extends EventTarget {
  #send = null; #relay = null; #open = false; #waiting = []; #closed = false; #handler = null;
  constructor(key) { if (key !== STATE) throw new TypeError("Illegal constructor"); super(); }
  static ways = {
    tie(a, b) { a.#send = (v, ports) => b.#take(v, ports); b.#send = (v, ports) => a.#take(v, ports); },
    /** A port whose other end is in another machine: `send(value, ports)` brings it there. */
    far(send) { const p = new MessagePort(STATE); p.#send = send; return p; },
    take(p, v, ports) { p.#take(v, ports); }, send(p, v, ports) { p.#send?.(v, ports); },
    /** The port has gone to another machine. What comes for it follows. */
    bridge(p, relay) { p.#relay = relay; for (const [v, ports] of p.#waiting.splice(0)) relay(v, ports); },
  };
  get onmessage() { return this.#handler; } set onmessage(f) { this.#handler = typeof f === "function" ? f : null; this.start(); }
  #take(data, ports) { if (this.#closed) return; if (this.#relay) { this.#relay(data, ports); return; } if (!this.#open) { this.#waiting.push([data, ports]); return; } host.setTimer(() => { const e = host.trust(new MessageEvent("message", { data, ports })); if (this.#handler) { try { call(this.#handler, this, e); } catch (x) { host.report(x); } } dispatch(this, e); }, 0, false); }
  postMessage(data, transfer = undefined) { const ports = [...(isArray(transfer) ? transfer : transfer?.transfer ?? [])].filter((p) => p instanceof MessagePort); this.#send?.(host.clone(data, ports, host.giftsIn(transfer)), ports); }
  start() { if (this.#open) return; this.#open = true; for (const [v, ports] of this.#waiting.splice(0)) this.#take(v, ports); }
  close() { this.#closed = true; this.#send = null; }
}
const { tie } = MessagePort.ways; host.portFar = MessagePort.ways.far; host.portTake = MessagePort.ways.take; host.portSend = MessagePort.ways.send; host.portBridge = MessagePort.ways.bridge; delete MessagePort.ways;
platform(MessagePort);
class MessageChannel { #a = new MessagePort(STATE); #b = new MessagePort(STATE); constructor() { tie(this.#a, this.#b); } get port1() { return this.#a; } get port2() { return this.#b; } }
platform(MessageChannel);
const channels = new Map();
class BroadcastChannel extends EventTarget { #name; constructor(name) { super(); this.#name = String(name); const s = channels.get(this.#name) ?? new Set(); s.add(this); channels.set(this.#name, s); host.setHook("broadcast", hearOthers); } get name() { return this.#name; } postMessage(data) { const v = host.clone(data); for (const c of channels.get(this.#name) ?? []) if (c !== this) host.setTimer(() => host.fire(c, "message", { data: v }, MessageEvent), 0, false); const { root, items, parts } = host.freeze(v); host.request("broadcast", JSON.stringify({ name: this.#name, root, items }), parts); } close() { channels.get(this.#name)?.delete(this); } }
/** Another page of this origin, or a worker, has said something. Nobody tells a page that has no channel. */
const hearOthers = (json, buffer) => { const m = JSON.parse(json), all = channels.get(m.name); if (all === undefined || all.size === 0) return; const data = host.thaw(m, buffer === undefined ? new Uint8Array() : new Uint8Array(buffer)); for (const c of [...all]) if (all.has(c)) host.fire(c, "message", { data, origin: window.origin }, MessageEvent); };
host.handlers(BroadcastChannel.prototype, ["onmessage", "onmessageerror"]);
platform(BroadcastChannel);

// The debugger's `Runtime.addBinding`

/** `frame` is the number of the frame that `g` is the window of. */
host.bind = (name, g, frame = 0) => { defineProperty(g, name, { value: { [name](text) { host.binding(name, String(text), frame); } }[name], writable: true, enumerable: false, configurable: true }); };
host.setHook("addBinding", (name) => { host.bind(name, window); host.onBinding?.(name); });
host.STATE = STATE;
})
