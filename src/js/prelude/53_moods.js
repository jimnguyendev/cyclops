// What style sheets may ask about the moment: where the pointer is, what has the focus, whether a
// field is filled in well, and which popovers and dialogs are open.
//
// The tree in Blood keeps these as moods of a node (`Document.set_mood`). Here they are told as
// soon as they change, except for the validity of fields: that is only worked out when asked for.
(function (host, window) {
"use strict";
const { fault, field, attr, hasAttr: has, isHtml, setMood } = host;
const { document, HTMLElement, HTMLDialogElement } = window;
const { defineProperty } = Object;
/** An element and all around it, out of shadow trees too. */
const path = (e) => { const out = []; for (let n = e; n !== null && n !== undefined; n = host.parent(n) ?? host.HOST.get(n) ?? null) if (host.kind(n) === 1) out.push(n); return out; };
/** The same, but what lies above everything else stands by itself. */
const reach = (e) => { const all = path(e), i = all.findIndex((x) => raised.includes(x)); return i < 0 ? all : all.slice(0, i + 1); };

host.setHovered = (e) => setMood("hover", reach(e)); host.setActive = (e) => setMood("active", reach(e));
let isByKey = true, pressed = -Infinity; host.onPress = (isKey) => { isByKey = isKey; pressed = host.now(); };
/** Whether the user has just pressed something here. For some seconds a page may do more then. */
host.isPressed = () => host.now() - pressed < 5000;
const isField = (e) => isHtml(e, "textarea", "select") || isHtml(e, "input") && !/^(checkbox|radio|button|submit|reset|image|file|color|range)$/.test(e.type) || has(e, "contenteditable");
host.onFocusMoved = (e) => { const all = reach(e), own = all.filter((x) => x === e || host.SHADOW.has(x) && host.isInside(e, host.SHADOW.get(x))); setMood("focus", own); setMood("focus-within", all); setMood("focus-visible", e !== null && (isByKey || isField(e)) ? own : []); };
host.setTarget = (url) => { const at = url.indexOf("#"), id = at < 0 ? "" : url.slice(at + 1); let e = null; if (id !== "") { e = host.byId(document, id); if (e === null) try { e = host.byId(document, decodeURIComponent(id)); } catch {} } setMood("target", e === null ? [] : [e]); };

// Fields

const ASKS = /:(?:user-)?(?:in)?valid\b|:(?:in|out-of)-range\b/; let checkedAt = -1;
/** Works out which fields are filled in well, if `selector` wants to know. */
host.beforeMatch = (selector) => { if (ASKS.test(selector)) checkFields(); };
const checkFields = () => {
  if (checkedAt === host.changes()) return;
  const good = [], bad = [], within = [], beyond = [], goodSeen = [], badSeen = [], bads = new Set();
  for (const e of host.query(document, "input, select, textarea, button, output", true)) {
    if (!e.willValidate) continue; const v = e.validity, seen = host.wasUsed(e);
    if (v.valid) { good.push(e); if (seen) goodSeen.push(e); } else { bad.push(e); if (seen) badSeen.push(e); for (const f of [host.formOf(e), ...path(e).filter((p) => isHtml(p, "fieldset"))]) if (f) bads.add(f); }
    if (isHtml(e, "input") && /^(number|range|date|month|week|time|datetime-local)$/.test(e.type) && (has(e, "min") || has(e, "max") || e.type === "range")) (v.rangeUnderflow || v.rangeOverflow ? beyond : within).push(e);
  }
  for (const f of host.query(document, "form, fieldset", true)) (bads.has(f) ? bad : good).push(f);
  setMood("valid", good); setMood("invalid", bad); setMood("in-range", within); setMood("out-of-range", beyond); setMood("user-valid", goodSeen); setMood("user-invalid", badSeen);
  checkedAt = host.changes();
};
host.beforeStyles = () => { if (host.watched("validity")) checkFields(); };

// Above everything: popovers and modal dialogs

const raised = [], MODAL = field(), POPOVER = field(); // how a popover was opened: { kind, source }
const tell = () => { host.setRaised(raised); setMood("modal", raised.filter((e) => MODAL.get(e))); setMood("popover-open", raised.filter((e) => POPOVER.has(e))); };
host.raisedOnes = () => raised;
/** Which of the open ones came last. */
const TURN = field(); let turns = 0;
const raise = (e) => { TURN.set(e, ++turns); raised.push(e); host.whenRemoved(left); tell(); }, lower = (e) => { const i = raised.indexOf(e); if (i >= 0) { raised.splice(i, 1); tell(); } };
const kindOf = (e) => { const v = attr(e, "popover"); if (v === null) return null; const l = v.toLowerCase(); return l === "" || l === "auto" ? "auto" : l === "hint" ? "hint" : "manual"; };
/** Several changes in one go are told as one. */
const TOLD = field();
const toggled = (e, oldState, newState) => { const waits = TOLD.get(e); if (waits !== undefined) { waits.newState = newState; return; } const t = { oldState, newState }; TOLD.set(e, t); host.setTimer(() => { TOLD.drop(e); host.fire(e, "toggle", t, window.ToggleEvent); }, 0, false); };
const canShow = (e, isOpen, what) => { if (kindOf(e) === null) throw fault("NotSupportedError", `Failed to execute '${what}' on 'HTMLElement': Not supported on elements that do not have a valid value for the 'popover' attribute.`); if (POPOVER.has(e) !== isOpen) return false; if (!host.isConnected(e)) throw fault("InvalidStateError", `Failed to execute '${what}' on 'HTMLElement': Invalid on disconnected popover elements.`); if (!isOpen && isHtml(e, "dialog") && has(e, "open")) throw fault("InvalidStateError", `Failed to execute '${what}' on 'HTMLElement': The dialog is already open.`); return true; };
const show = (e, source, what = "showPopover") => {
  if (!canShow(e, false, what)) return;
  if (!host.fire(e, "beforetoggle", { cancelable: true, oldState: "closed", newState: "open", source: source ?? null }, window.ToggleEvent) || !canShow(e, false, what)) return;
  const kind = kindOf(e), old = host.focusedElement(); if (kind !== "manual") closeAbove(e, source); if (!canShow(e, false, what)) return;
  POPOVER.set(e, { kind, source, old }); raise(e); toggled(e, "closed", "open");
  const first = has(e, "autofocus") ? e : host.query(e, "[autofocus]", false); if (first !== null) first.focus();
};
const hide = (e, isQuiet = false) => {
  const p = POPOVER.get(e); if (p === undefined) return;
  if (p.kind !== "manual") closeAbove(e, undefined, false);
  if (!isQuiet) { host.fire(e, "beforetoggle", { oldState: "open", newState: "closed" }, window.ToggleEvent); if (!POPOVER.has(e)) return; }
  const had = host.focusedElement(); POPOVER.drop(e); lower(e); if (!isQuiet) toggled(e, "open", "closed"); if (p.old && had !== null && host.holds(e, had) && host.isConnected(p.old)) p.old.focus();
};
/** Closes the popovers that `e` does not belong into. It belongs into one that it is in, or whose button has opened it. */
const closeAbove = (e, source, withOwn = true) => {
  const around = new Set(); for (let at = e; at;) { for (const p of path(at)) around.add(p); at = at === e ? source : POPOVER.get(at)?.source; if (at) { const next = path(at).find((p) => POPOVER.has(p)); for (const p of path(at)) around.add(p); at = next !== undefined && next !== e ? next : undefined; } }
  if (!withOwn) { const i = raised.indexOf(e); for (const p of raised.slice(i + 1).reverse()) if (POPOVER.get(p)?.kind !== undefined && POPOVER.get(p).kind !== "manual") hide(p); return; }
  for (const p of [...raised].reverse()) if (POPOVER.has(p) && POPOVER.get(p).kind !== "manual" && !around.has(p)) hide(p);
};
/** A press somewhere closes what the place does not belong to. */
host.dismiss = (target, x = 0, y = 0) => { dismissDialog(target, x, y); if (raised.length === 0) return; const near = path(target); for (const p of [...raised].reverse()) { const how = POPOVER.get(p); if (how === undefined || how.kind === "manual") continue; if (near.includes(p)) break; const button = near.find((b) => aimOf(b) !== null); if (button !== undefined && aimOf(button) === p) break; if (raised.some((q) => near.includes(q) && raised.indexOf(q) > raised.indexOf(p))) break; hide(p); } };
/** Escape closes the topmost of them. Answers whether there was one. */
host.escape = () => {
  for (const e of [...new Set([...raised, ...opened])].sort((a, b) => TURN.get(b) - TURN.get(a))) {
    if (POPOVER.has(e)) { if (POPOVER.get(e).kind === "manual") continue; hide(e); return true; }
    if (closing(e) !== "none") { e.requestClose(); return true; } if (MODAL.get(e)) return true;
  }
  return false;
};
/** Attributes that point to an element, by its id or because a script has said so. */
const AIMS = field();
const pointed = (b, name) => { const id = attr(b, name); if (id === null) return null; const e = id === "" ? AIMS.get(b)?.[name] : undefined; return e !== undefined ? host.isConnected(e) && host.rootOf(e) === host.rootOf(b) ? e : null : host.byId(host.rootOf(b), id); };
const point = (b, name, e) => { if (e === null || e === undefined) { b.removeAttribute(name); return; } if (!host.isNode(e) || host.kind(e) !== 1) throw new TypeError(`Failed to set the property on '${b.constructor.name}': Failed to convert value to 'Element'.`); b.setAttribute(name, ""); (AIMS.get(b) ?? AIMS.set(b, {}))[name] = e; };
for (const name of ["popovertarget", "commandfor"]) host.attrHooks.set(name, (b) => { const a = AIMS.get(b); if (a !== undefined) a[name] = undefined; });
const aimOf = (b) => { if (!isHtml(b, "button", "input")) return null; const e = pointed(b, "popovertarget") ?? pointed(b, "commandfor"); return e !== null && kindOf(e) !== null ? e : null; };
/** What a button does by its attributes. Answers whether it does anything. */
host.obey = (b) => {
  const forId = attr(b, "commandfor");
  if (forId !== null && isHtml(b, "button")) {
    const e = pointed(b, "commandfor"), command = attr(b, "command") ?? ""; if (e === null) return true; const low = command.toLowerCase(), isOwn = command.startsWith("--");
    if (!isOwn && !/^(show-modal|close|request-close|show-popover|hide-popover|toggle-popover)$/.test(low)) return true;
    if (!host.fire(e, "command", { cancelable: true, command: isOwn ? command : low, source: b }, window.CommandEvent) || isOwn) return true;
    if (kindOf(e) !== null && low.endsWith("popover")) { if (POPOVER.has(e)) { if (low !== "show-popover") hide(e); } else if (low !== "hide-popover") show(e, b); }
    else if (isHtml(e, "dialog")) { if (low === "show-modal") { if (!has(e, "open")) e.showModal(); } else if (has(e, "open")) { if (low === "close") e.close(attr(b, "value") ?? undefined); else if (low === "request-close") e.requestClose(attr(b, "value") ?? undefined); } }
    return true;
  }
  const e = aimOf(b); if (e === null || attr(b, "popovertarget") === null) return false; const how = (attr(b, "popovertargetaction") ?? "").toLowerCase();
  if (POPOVER.has(e)) { if (how !== "show") hide(e); } else if (how !== "hide") show(e, b); return true;
};
const add = (C, parts) => { for (const k of Object.keys(parts)) defineProperty(C.prototype, k, { ...Object.getOwnPropertyDescriptor(parts, k), enumerable: true }); };
add(HTMLElement, {
  get popover() { return kindOf(this); }, set popover(v) { if (v === null || v === undefined) host.dropAttr(this, "popover"); else this.setAttribute("popover", String(v)); },
  showPopover(options = undefined) { show(this, options?.source); }, hidePopover() { if (canShow(this, true, "hidePopover")) hide(this); },
  togglePopover(options = undefined) { const force = typeof options === "boolean" ? options : options?.force; if (POPOVER.has(this)) { if (force !== true) this.hidePopover(); } else if (force !== false) show(this, options?.source, "togglePopover"); else canShow(this, true, "togglePopover"); return POPOVER.has(this); },
});
for (const C of [window.HTMLButtonElement, window.HTMLInputElement]) add(C, {
  get popoverTargetElement() { return pointed(this, "popovertarget"); }, set popoverTargetElement(e) { point(this, "popovertarget", e); },
  get popoverTargetAction() { const v = (attr(this, "popovertargetaction") ?? "").toLowerCase(); return v === "show" || v === "hide" ? v : "toggle"; }, set popoverTargetAction(v) { this.setAttribute("popovertargetaction", String(v)); },
});
add(window.HTMLButtonElement, {
  get commandForElement() { return pointed(this, "commandfor"); }, set commandForElement(e) { point(this, "commandfor", e); },
  get command() { const v = attr(this, "command") ?? "", l = v.toLowerCase(); return v.startsWith("--") ? v : /^(show-modal|close|request-close|show-popover|hide-popover|toggle-popover)$/.test(l) ? l : ""; }, set command(v) { this.setAttribute("command", String(v)); },
});
const attrHook = host.attrHooks.get("popover"); host.attrHooks.set("popover", (e, value, ...rest) => { attrHook?.(e, value, ...rest); if (POPOVER.has(e) && kindOf(e) !== POPOVER.get(e).kind) hide(e); });

// Dialogs

const FOCUSABLE = "input, select, textarea, button, a[href], [tabindex], iframe, summary, [contenteditable]";
const enter = (d) => { const first = host.query(d, "[autofocus]", true).concat(host.query(d, FOCUSABLE, true)).find((e) => host.canFocus(e) || has(e, "tabindex")); const old = host.focusedElement(); if (first !== undefined) first.focus(); else if (old !== null) host.moveFocus(null); return old; };
const BACK = field(); // what had the focus before a dialog came
/** The open dialogs, and what the user may close them with. */
const opened = [], closing = (d) => { const v = (attr(d, "closedby") ?? "").toLowerCase(); return v === "any" || v === "closerequest" || v === "none" ? v : MODAL.get(d) ? "closerequest" : "none"; };
const dismissDialog = (target, x, y) => {
  const top = opened[opened.length - 1]; if (top === undefined || closing(top) !== "any") return;
  const r = host.rectOf(top), isInside = path(target).includes(top) && (target !== top || x >= r.left && x < r.right && y >= r.top && y < r.bottom); if (!isInside) top.requestClose();
};
const open = (d, isModal) => { if (!host.fire(d, "beforetoggle", { cancelable: true, oldState: "closed", newState: "open" }, window.ToggleEvent) || has(d, "open")) return; host.changeAttr(d, "open", ""); toggled(d, "closed", "open"); TURN.set(d, ++turns); opened.push(d); host.whenRemoved(left); if (isModal) { closeAbove(d, undefined); MODAL.set(d, true); raise(d); } BACK.set(d, host.focusedElement()); enter(d); };
const forgetOpen = (d) => { const i = opened.indexOf(d); if (i >= 0) opened.splice(i, 1); };
const close = (d, value) => { if (!has(d, "open")) return; host.fire(d, "beforetoggle", { oldState: "open", newState: "closed" }, window.ToggleEvent); if (!has(d, "open")) return; host.dropAttr(d, "open"); toggled(d, "open", "closed"); MODAL.drop(d); lower(d); forgetOpen(d); if (value !== undefined) d.returnValue = value; const old = BACK.get(d); BACK.drop(d); if (old && host.isConnected(old)) old.focus(); else { const e = host.focusedElement(); if (e !== null && host.holds(d, e)) host.moveFocus(null); } host.setTimer(() => host.fire(d, "close", {}), 0, false); };
add(HTMLDialogElement, {
  get closedBy() { return closing(this); }, set closedBy(v) { this.setAttribute("closedby", String(v)); },
  show() { if (has(this, "open")) { if (!MODAL.get(this)) return; throw fault("InvalidStateError", "Failed to execute 'show' on 'HTMLDialogElement': The dialog is already open as modal."); } open(this, false); },
  showModal() {
    if (has(this, "open")) { if (MODAL.get(this)) return; throw fault("InvalidStateError", "Failed to execute 'showModal' on 'HTMLDialogElement': The dialog is already open as non-modal, and therefore cannot be opened as modal."); }
    if (!host.isConnected(this)) throw fault("InvalidStateError", "Failed to execute 'showModal' on 'HTMLDialogElement': The element is not in a Document."); if (POPOVER.has(this)) throw fault("InvalidStateError", "Failed to execute 'showModal' on 'HTMLDialogElement': The dialog is already open as a Popover, and therefore cannot be opened as modal."); open(this, true);
  },
  close(value = undefined) { close(this, value === undefined ? undefined : String(value)); }, requestClose(value = undefined) { if (has(this, "open") && host.isConnected(this) && host.fire(this, "cancel", { cancelable: true })) close(this, value === undefined ? undefined : String(value)); },
});
/** What leaves the page is not above it any more. */
const left = () => { for (const d of [...opened]) if (!host.isConnected(d)) forgetOpen(d); for (const e of [...raised]) if (!host.isConnected(e)) { MODAL.drop(e); if (POPOVER.has(e)) hide(e, true); else lower(e); } };
/** The browser's own style sheet for what the tables in `src/layout/defaults.blood` leave out. */
host.OWN_SHEET_TEXT = `dialog{position:absolute;left:0;right:0;width:fit-content;height:fit-content;margin:auto;border:solid;padding:1em;background-color:white;color:black}
dialog:modal{position:fixed;overflow:auto;top:0;bottom:0;max-width:calc(100% - 6px - 2em);max-height:calc(100% - 6px - 2em)}dialog:modal::backdrop{background-color:rgba(0,0,0,0.1)}
[popover]:not(:popover-open):not(dialog[open]){display:none}[popover]{position:fixed;top:0;right:0;bottom:0;left:0;width:fit-content;height:fit-content;margin:auto;border:solid;padding:0.25em;overflow:auto;color:black;background-color:white}`;
})
