// What an agent does with a page: reads it, presses and fills in what it has read about, and hears
// what is new after that. Loaded after the debugger's half, before the first script of the page.
//
// Links, buttons and fields carry a mark such as {e12} in the Markdown. The mark stays with its
// element for as long as the document is there, and no later document of the tab uses its number: an
// agent that has read one page must not press something on the next one that it has never seen.
(function (host, window) {
"use strict";
const { attr, isHtml, parentElement: above, commands, Refused, JSON } = host;
const { document, DOMException, Map, Promise, Set, String } = window;
const { roleOf, nameOf, isHidden } = host.a11y;
// An agent looks at a page that has come to rest: what fades in is there from the start.
host.showsMotion = false;
const refuse = (message) => { throw new Refused(message); };
const squash = (t) => String(t).replace(/\s+/g, " ").trim();
const short = (t, most) => t.length > most ? `${t.slice(0, most - 1)}\u2026` : t;

// Marks

const NUMBER = host.weakKey(), byNumber = new Map(); let last = 0;
const markOf = (e) => { let n = host.weakGet(e, NUMBER); if (n === undefined) { n = ++last; host.weakSet(e, NUMBER, n); } byNumber.set(n, e); return `e${n}`; };
const find = (target) => {
  const m = /^\s*\{?e(\d+)\}?\s*$/.exec(target);
  if (m !== null) { const e = byNumber.get(+m[1]); return e !== undefined && host.isInPage(e) ? e : refuse(e === undefined ? `There is no e${m[1]} on this page. Read it to see what there is.` : `e${m[1]} is gone from the page. Read it again.`); }
  let all; try { all = host.query(document, target, true); } catch { refuse(`"${target}" is neither a mark such as e12 nor a CSS selector.`); }
  return all.find((e) => !isHidden(e)) ?? all[0] ?? refuse(`Nothing on the page matches ${target}.`);
};
const nameNode = (e) => { const id = attr(e, "id"), c = squash(attr(e, "class") ?? "").split(" ")[0]; return `<${host.name(e)}${id ? `#${id}` : ""}${c ? `.${c}` : ""}>`; };
const called = (e) => { const n = short(squash(nameOf(e)), 60); return n ? `"${n}"` : nameNode(e); };

// Reading

const ACTIVE = /^(button|checkbox|combobox|link|menuitem|menuitemcheckbox|menuitemradio|option|radio|slider|spinbutton|switch|tab|textbox|searchbox|treeitem)$/;
const INSIDE = "a[href], button, input, select, textarea, summary, [role=button], [role=link], [role=checkbox], [role=tab], [role=menuitem], [role=option], [contenteditable]";
const isOff = (e) => e.disabled === true || attr(e, "aria-disabled") === "true";
/** Addresses on the same server without its name: they are long, and there are many of them. */
const near = (href) => { const here = document.location.href.split("#")[0]; if (href.startsWith(`${here}#`)) return href.slice(here.length); const o = document.location.origin; return o !== "null" && href.startsWith(`${o}/`) ? href.slice(o.length) : short(href, 300); };
/** What an agent reads of an address. Its mark opens the link, so only another site is worth a word. `links` and `controls` say it all. */
const whither = (to) => { const m = /^https?:\/\/(?:www\.)?([^/?#]+)/i.exec(to); return m ? `(${short(m[1], 60)})` : /^[a-z][a-z0-9+.-]*:/i.test(to) ? `(${short(to, 80)})` : ""; };
let seen = null;
const note = (e, kind, name) => { const m = markOf(e); if (seen !== null) seen.push(`${m} ${kind}${name ? ` "${short(name, 120)}"` : ""}`); return `{${m}}`; };
/** What stands in the text for an element that one can do something with. Nothing for the others. */
const mark = (e, style, inline) => {
  const name = host.name(e);
  if (name === "a" && host.hasAttr(e, "href")) { const t = inline(e) || squash(nameOf(e)); if (!t) return ""; const href = e.href, to = /^javascript:/i.test(href) ? "" : near(href); return `[${t}]${whither(to)}${note(e, "link", squash(t) + (to ? ` ${to}` : ""))} `; }
  if (name === "input") {
    const type = e.type; if (type === "hidden") return "";
    if (type === "checkbox" || type === "radio") return `${e.checked ? "[x]" : "[ ]"}${isOff(e) ? "(off)" : note(e, type + (e.checked ? ", checked" : ""), squash(nameOf(e)))} `;
    if (/^(button|submit|reset|image)$/.test(type)) { const t = squash(nameOf(e)) || type; return ` [${t}]${isOff(e) ? "(off)" : note(e, "button", t)} `; }
  }
  if (name === "input" || name === "textarea" || name === "select") {
    const label = squash(nameOf(e)) || attr(e, "name") || host.name(e), v = name === "select" ? [...e.selectedOptions].map((o) => squash(o.textContent)).join(", ") : e.type === "password" ? "\u2022".repeat(Math.min(8, e.value.length)) : squash(e.value);
    return ` [${short(label, 80)}: ${short(v, 200)}]${isOff(e) ? "(off)" : note(e, name === "select" ? "choice" : "field", `${label}: ${v}`)} `;
  }
  if (name === "img") { const alt = squash(attr(e, "alt") ?? ""); return alt ? `(image: ${short(alt, 200)}) ` : ""; }
  // What stands in a frame of the same origin is read like the rest, and can be pressed.
  if (name === "iframe") { if (!isHidden(e) && host.documentIn(e)?.body?.firstElementChild) return undefined; const src = attr(e, "src"); return src && !isHidden(e) && host.rectOf(e).width > 1 ? ` [frame](${near(e.src)}) ` : ""; }
  if (attr(e, "contenteditable") !== null && attr(e, "contenteditable") !== "false") { const t = inline(e); return ` [${squash(nameOf(e)) || "text"}: ${t}]${note(e, "field", t)} `; }
  const role = roleOf(e), parent = above(e), looks = ACTIVE.test(role ?? "") || isHtml(e, "button", "summary") || style.cursor === "pointer" && parent !== null && window.getComputedStyle(parent).cursor !== "pointer" && !isHtml(e, "label");
  if (!looks || host.query(e, INSIDE, true).length > 0) return undefined;
  const t = inline(e) || squash(nameOf(e)); if (!t && !ACTIVE.test(role ?? "")) return undefined;
  const state = ["checked", "selected", "expanded", "pressed"].filter((k) => attr(e, `aria-${k}`) === "true").join(", ");
  return ` [${t || nameNode(e)}${state ? ` (${state})` : ""}]${isOff(e) ? "(off)" : note(e, role && ACTIVE.test(role) ? role : "button", squash(t) + (state ? ` (${state})` : ""))} `;
};
const forget = () => { for (const [n, e] of byNumber) if (!host.isInPage(e)) byNumber.delete(n); };
const markdown = (root) => { const body = root ?? document.body ?? document.documentElement; return body === null ? "" : host.markdown(body, mark); };
const readAs = (what, target) => {
  forget();
  if (target) return markdown(find(target));
  if (what === "text" || what === "links") return host.extract(what);
  if (what === "controls") { seen = []; try { markdown(); return [...new Set(seen)].join("\n"); } finally { seen = null; } }
  return markdown();
};

// Doing

/** The page asks something (`confirm`) or says it (`alert`): nobody sits in front of it, so it does not wait, and this is told. */
const said = []; let accepts = false; const dialog = host.dialog;
host.dialog = (type, message, preset) => {
  host.answerDialog(accepts, preset);
  const answer = dialog(type, message, preset); if (said.length < 10) said.push(type === "alert" ? `The page says: ${short(message, 500)}` : `The page asks: ${short(message, 500)} (${accepts ? "answered yes" : "answered no; to say yes, do it again with accept"})`); return answer;
};
const holds = (e, inner) => { for (let p = inner; p !== null && p !== undefined; p = above(p)) if (p === e) return true; return false; };
/** A place on the element where a mouse would meet it. */
const placeOn = (e) => {
  host.scrollTo(e); const r = host.rectIn(e); if (r.width === 0 || r.height === 0) return undefined;
  const { width, height } = host.view, left = Math.max(0, r.x), right = Math.min(width, r.x + r.width), top = Math.max(0, r.y), bottom = Math.min(height, r.y + r.height); let first;
  for (const [a, b] of [[0.5, 0.5], [0.1, 0.5], [0.9, 0.5], [0.5, 0.15], [0.5, 0.85], [0.1, 0.15], [0.9, 0.85]]) {
    const x = left + (right - left) * a, y = top + (bottom - top) * b, hit = host.deepAt(x, y).e; if (hit === null) continue;
    first ??= hit; if (holds(e, hit) || (e.labels && [...e.labels].some((l) => holds(l, hit)))) return { x, y };
  }
  if (first !== undefined) refuse(`${called(e)} is covered by ${nameNode(first)}${squash(nameOf(first)) ? ` (${called(first)})` : ""}. Close that first.`);
};
const press = (e) => {
  if (isOff(e)) refuse(`${called(e)} is switched off.`);
  // Pretty checkboxes hide the real one and show its label.
  let on = e, at = placeOn(e); if (at === undefined && e.labels?.length) { on = e.labels[0]; at = placeOn(on); }
  if (at === undefined) { if (isHidden(e)) refuse(`${called(e)} cannot be seen.`); on.click(); return; }
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) commands["Input.dispatchMouseEvent"]({ type, ...at, button: type === "mouseMoved" ? "none" : "left", clickCount: 1 });
};
const key = (key, code, text) => { const p = { key, code: key.length === 1 ? "" : key, windowsVirtualKeyCode: code, ...(text !== undefined && { text }) }; commands["Input.dispatchKeyEvent"]({ ...p, type: "keyDown" }); commands["Input.dispatchKeyEvent"]({ ...p, type: "keyUp" }); };
const changed = (e) => { host.fire(e, "input", { bubbles: true }); host.fire(e, "change", { bubbles: true }); };
/** More than this comes as if it was pasted. */
const TYPED = 300;
const fill = (e, text) => {
  if (isOff(e)) refuse(`${called(e)} is switched off.`);
  if (isHtml(e, "select")) {
    const options = [...e.options], low = squash(text).toLowerCase(), names = options.map((o) => squash(o.textContent)), found = [options.findIndex((o) => o.value === text), names.findIndex((n) => n.toLowerCase() === low), names.findIndex((n) => low !== "" && n.toLowerCase().includes(low))].find((i) => i >= 0);
    if (found === undefined) refuse(`${called(e)} has no "${text}". It has: ${names.slice(0, 40).join(" | ")}${names.length > 40 ? ` and ${names.length - 40} more` : ""}`);
    e.focus(); if (e.multiple) options[found].selected = true; else e.selectedIndex = found; changed(e); return;
  }
  if (isHtml(e, "input") && /^(checkbox|radio|button|submit|reset|image)$/.test(e.type)) refuse(`${called(e)} is not a field. Click it.`);
  if (isHtml(e, "input") && e.type === "file") refuse("Files cannot be handed over here.");
  const isText = isHtml(e, "input", "textarea"), isRich = e.isContentEditable === true || attr(e, "contenteditable") !== null; if (!isText && !isRich) refuse(`${called(e)} is not a field.`);
  if (e.readOnly === true) refuse(`${called(e)} can only be read.`);
  if (isText && /^(date|time|month|week|datetime-local|color|range)$/.test(e.type)) { const was = e.value; e.focus(); host.VALUE.set(e, text); if (e.value === "" && text !== "") { host.VALUE.set(e, was); refuse(`${called(e)} does not take "${text}": it is a field for a ${e.type}.`); } changed(e); return; }
  if (host.focusedElement() !== e) press(e); if (host.focusedElement() !== e && !holds(e, host.focusedElement())) e.focus();
  commands["Input.dispatchKeyEvent"]({ type: "keyDown", key: "a", code: "KeyA", commands: ["selectAll"] });
  if (text === "") key("Backspace", 8); else if (text.length > TYPED || /[\r\n]/.test(text)) commands["Input.insertText"]({ text }); else for (const c of text) key(c, c.toUpperCase().codePointAt(0), c);
  if (isText && e.type === "number" && e.value === "" && text !== "") refuse(`${called(e)} does not take "${text}": it is a field for a number.`);
};

const show = (v) => { if (typeof v === "string") return v; if (v === undefined) return "undefined"; if (typeof v === "function" || typeof v === "symbol" || typeof v === "bigint") return String(v); if (host.isNode(v)) return host.kind(v) === 1 ? host.outer(v) : String(v.textContent); if (host.isClass(v, "Error")) return String(v.stack ?? v); if (v instanceof DOMException) return `${v.name}: ${v.message}`; try { return JSON.stringify(v, null, 1) ?? String(v); } catch { return String(v); } };
const run = (text) => {
  const act = doing; let value;
  const over = (text, isBad) => { act.value = text; act.isBad = isBad; act.isDone = true; };
  // An expression, statements, or the body of a function, with `return` or `await`. What V8 can read is
  // run, and only once: a script that fails halfway has already done the first half. In a block its
  // `const` is gone afterwards, so that the same script works a second time.
  const way = [`(${text}\n)`, `{${text}\n}`, `(async () => (${text}\n))()`, `(async () => {${text}\n})()`].find((t) => host.parses(t)) ?? text;
  try { value = host.load(way, ""); } catch (e) { return over(show(e), true); }
  if (typeof value?.then !== "function") return over(show(value), false);
  act.isDone = false; new Promise((yes) => yes(value)).then((v) => over(show(v), false), (e) => over(show(e), true));
};

/** What is under way, and how the page read before it. */
let doing = null;
const lines = (text) => text.split("\n").filter((l) => l.trim() !== "");
const DEEDS = { click: (p) => press(find(p.target)), type: (p) => { const e = find(p.target); fill(e, p.text); if (p.enter) key("Enter", 13, "\r"); }, run: (p) => run(p.script) };
// Validate the entire plan before the first side effect. A label can only
// click an unambiguous button or link. Reusable plans name fields and never retain their values.
const validateSteps = ({ steps, values = {}, reusable, at, expect }) => {
  if (at && document.location.href !== at) refuse("Wrong starting URL. No steps ran.");
  if (reusable && (!at || !expect)) refuse("Require the starting URL and the result text.");
  if (!values || typeof values !== "object" || Array.isArray(values)) refuse("Supply field values as an object.");
  if (!Array.isArray(steps) || !steps.length || steps.length > 8) refuse("Supply 1 to 8 steps.");
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    if (step && typeof step === "object" && !Array.isArray(step)) {
      const keys = Object.keys(step);
      if (keys.length === 1 && keys[0] === "label" && typeof step.label === "string" && squash(step.label)) continue;
      if (keys.length === 2 && keys.includes("field") && keys.includes("param") &&
          typeof step.field === "string" && squash(step.field) && typeof step.param === "string" && step.param) {
        if (!Object.hasOwn(values, step.param) || typeof values[step.param] !== "string") refuse("Missing field value at step " + (i + 1) + ".");
        continue;
      }
      if (!reusable && keys.includes("target") && typeof step.target === "string" && /^e\d+$/.test(step.target) &&
          (keys.length === 1 || keys.includes("text") && typeof step.text === "string" && (keys.length === 2 || keys.length === 3 && typeof step.enter === "boolean"))) {
        // Catch an invalid plan before an earlier click can have side effects.
        if (keys.includes("text")) {
          const e = find(step.target);
          if (!isHtml(e, "input", "textarea", "select") && !e.isContentEditable && attr(e, "contenteditable") === null ||
              isHtml(e, "input") && /^(button|submit|reset|checkbox|radio|hidden|file|image)$/.test(e.type)) {
            refuse("Invalid step " + (i + 1) + ". " + step.target + " is not a field. No steps ran.");
          }
        }
        continue;
      }
    }
    refuse("Invalid step " + (i + 1) + ". Use {target} to click, {target, text, enter} to fill in a mark such as e1, {label} to click by name, or {field, param}." + (reusable ? " A saved plan cannot use marks." : ""));
  }
};
// An actionable descendant can sit inside an invisible container. Do not let
// the ordinary click fallback dispatch a plan to a control with no layout box.
const visibleStep = (e) => {
  if (hiddenBranch(e)) return false;
  const r = host.rectIn(e);
  return r.width > 0 && r.height > 0;
};
const stepAt = (p, index) => {
  const { steps, values } = p;
  const step = steps[index];
  try {
    checkAction(p, index);
    checkSchema(p, index);
    checkBinding(p, index);
    checkCounter(p, index);
    if (Object.hasOwn(step, "label") || Object.hasOwn(step, "field")) {
      const field = Object.hasOwn(step, "field"), name = squash(field ? step.field : step.label);
      const selector = field ? 'input:not([type=hidden]):not([type=password]):not([type=file]),textarea,select,[contenteditable=true]' :
        'a[href],button,input[type=submit],input[type=button],[role=button],[role=link]';
      const matches = host.query(document, selector, true)
        .filter((e) => !isOff(e) && squash(nameOf(e)) === name && visibleStep(e));
      if (matches.length !== 1) refuse("Expected one visible control named " + name + ", found " + matches.length + ".");
      if (field) {
        if (isHtml(matches[0], "input") && /^(password|file|hidden|submit|reset|button|image|checkbox|radio)$/.test(matches[0].type)) refuse("Use an explicit mark for this field.");
        fill(matches[0], values[step.param]);
      } else press(matches[0]);
    } else {
      const e = find(step.target);
      if (!visibleStep(e)) refuse("The marked control is hidden.");
      if (Object.hasOwn(step, "text")) { fill(e, step.text); if (step.enter) key("Enter", 13, "\r"); } else press(e);
    }
  } catch (error) {
    refuse("Step " + (index + 1) + " failed. Earlier steps may have taken effect. " + error.message);
  }
};
commands["Cyclops.begin"] = (p) => {
  if (p.marks > last) last = p.marks;
  said.length = 0; accepts = !!p.accept; const deed = DEEDS[p.do];
  doing = { isDone: true, before: p.do === "click" || p.do === "type" ? lines(markdown()) : undefined };
  if (p.do === "steps") { validateSteps(p); stepAt(p, 0); }
  else if (deed !== undefined) deed(p);
  return { marks: last };
};
/** A part of `text` that ends with a line, if it can. */
const cut = (text, from, most) => {
  if (from >= text.length && from > 0) return `The page ends at ${text.length}.`;
  let to = Math.min(text.length, from + most); if (to < text.length) { const line = text.lastIndexOf("\n", to); if (line > from + most / 2) to = line; }
  return text.slice(from, to) + (to < text.length ? `\n\n(${text.length - to} more characters: read on with from=${to})` : "");
};
// Keep at most one complete Markdown read per document. A partial answer cannot
// be a baseline: the agent has never seen the omitted controls.
let previous = null;
const preview = (text, most) => {
  let end = Math.min(text.length, most, 280), count = 0;
  for (const m of text.matchAll(/\{e\d+\}/g)) {
    if (m.index >= end) break;
    if (++count > 8 || m.index + m[0].length > end) { end = m.index; break; }
  }
  if (end === text.length) return text;
  if (end && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
  return text.slice(0, end).trimEnd() + "\n\n(Clipped: read without brief for the full page.)";
};
// A single contiguous replacement also reports removals, duplicates and reordering.
const difference = (before, after) => {
  if (before === after) return "Nothing on the page has changed.";
  const a = before.split("\n"), b = after.split("\n");
  let first = 0, end = a.length, to = b.length;
  while (first < end && first < to && a[first] === b[first]) first++;
  while (first < end && first < to && a[end - 1] === b[to - 1]) { end--; to--; }
  return "At line " + (first + 1) + ", remove " + (end - first) + " and insert " + (to - first) + " lines:\n" + b.slice(first, to).join("\n");
};
// A byte is a conservative token bound for byte-fallback tokenizers. Keep
// pagination instructions inside the allowance, never split a code point.
const utf8Width = (c) => c < 128 ? 1 : c < 2048 ? 2 : c < 65536 ? 3 : 4;
const bytesIn = (s) => {
  let bytes = 0;
  for (const c of s) bytes += utf8Width(c.codePointAt(0));
  return bytes;
};
const hiddenBranch = (e) => {
  for (let n = e; n; n = above(n)) if (isHidden(n)) return true;
  return false;
};
// Return only the schema of a single set of editable text fields. Keep values,
// markup, surrounding prose and selectors out of the model request.
const fieldSchema = (at, completed = []) => {
  if (!at || document.location.href !== at) return null;
  const inputs = host.query(document, "input,textarea", true);
  if (inputs.length > 256) return null;
  const rows = [], names = new Set();
  let owner;
  for (const e of inputs) {
    const type = isHtml(e, "textarea") ? "textarea" : e.type;
    if (!/^(text|email|tel|url|search|textarea)$/.test(type) ||
        isOff(e) || e.readOnly || !visibleStep(e)) continue;
    if (/^(?:cc-|one-time-code|current-password|new-password)/i.test((attr(e, "autocomplete") ?? "").split(/\s+/).pop())) continue;
    if (!rows.length) owner = e.form ?? null;
    if ((e.form ?? null) !== owner || rows.length >= 32) return null;
    const label = squash(nameOf(e)), key = label.toLowerCase();
    if (!key || key.length > 160 || names.has(key)) return null;
    names.add(key);
    const target = markOf(e), prior = completed.find(s => s.target === target);
    if (e.value !== (prior ? prior.text : "")) return null;
    rows.push({ target, label, type });
  }
  return rows.length ? rows : null;
};
const checkSchema = (p, index) => {
  if (!Object.hasOwn(p, "schema")) return;
  const live = fieldSchema(p.at, p.steps.slice(0, index));
  if (!live || !Array.isArray(p.schema) || live.length !== p.schema.length ||
      live.some(({target, label, type}, i) => target !== p.schema[i]?.target ||
        label !== p.schema[i]?.label || type !== p.schema[i]?.type) ||
      new Set(p.steps.map(s => s.target)).size !== p.steps.length ||
      p.steps.some(s => typeof s.text !== "string" || !s.text || !live.some(r => r.target === s.target)))
    refuse("Form or values changed. Inspect before retrying.");
};

// Resolve an explicit field and action in the browser's composed tree, including
// slotted controls. No values, page prose or scripts enter the returned binding.
// An empty field name asks for exactly one text editor. Reject partial scans.
const bindForm = ({ at, field, button }, afterFill = false) => {
  if (typeof at !== "string" || at !== document.location.href || !/^https?:/.test(at) ||
      typeof field !== "string" || typeof button !== "string" || !squash(button) ||
      field.length > 200 || button.length > 200 || !document.body) return null;
  const equal = (a, b) => squash(a).toLowerCase() === squash(b).toLowerCase();
  const pending = [document.body], fields = [], buttons = [];
  let remaining = 4096;
  while (pending.length) {
    const e = pending.pop();
    if (--remaining < 0) return null;
    if (host.kind(e) !== 1 || isHidden(e)) continue;
    const editable = attr(e, "contenteditable");
    const rich = editable === "" || editable === "true" || editable === "plaintext-only";
    const input = isHtml(e, "textarea") || (isHtml(e, "input") && /^(text|search|email|url|tel)$/.test(e.type));
    if ((input || rich) && (!field || equal(nameOf(e), field)) && visibleStep(e)) fields.push(e);
    if ((isHtml(e, "button") || (isHtml(e, "input") && /^(button|submit)$/.test(e.type)) ||
         attr(e, "role") === "button") && equal(nameOf(e), button) && visibleStep(e)) buttons.push(e);
    if (fields.length > 1 || buttons.length > 1) return null;
    for (const child of host.shown(e)) {
      if (pending.length >= remaining) return null;
      pending.push(child);
    }
  }
  if (fields.length !== 1 || buttons.length !== 1) return null;
  const f = fields[0], b = buttons[0];
  if (f === b || isOff(f) || isOff(b) || f.readOnly || (f.form ?? null) !== (b.form ?? null)) return null;
  const value = isHtml(f, "input", "textarea") ? f.value : f.textContent;
  if (!afterFill && value !== "") return null;
  return { field: markOf(f), button: markOf(b) };
};

// A mark alone cannot tell if a framework renamed or replaced the submit
// button while processing the input event. Re-resolve before both actions.
const checkBinding = (p, index) => {
  if (index > 1 || !Object.hasOwn(p, "binding")) return;
  const { binding, steps } = p;
  if (!binding || typeof binding !== "object" || (steps.length !== 2 && steps.length !== 3) ||
      typeof steps[0].text !== "string" || Object.hasOwn(steps[1], "text") ||
      (steps.length === 3 && !Object.hasOwn(steps[2], "label"))) refuse("Invalid bound actions.");
  const found = bindForm({ at: p.at, field: binding.field, button: binding.button }, index === 1);
  if (!found || steps[0].target !== found.field || steps[1].target !== found.button) refuse("Form changed or ambiguous.");
  if (index === 1) {
    const f = find(found.field);
    const value = isHtml(f, "input", "textarea") ? f.value : f.textContent;
    if (value !== steps[0].text) refuse("Field did not retain the requested text.");
  }
};

// A bounded counter is observable state. Re-read it after each settled click.
// The final button may start disabled, but must be unique from the outset.
const readCounter = (at, spec) => {
  if (at !== document.location.href || !/^https?:/.test(at) || !spec) return null;
  const { suffix, increment, submit } = spec;
  if (![suffix, increment, submit].every(s => typeof s === "string" && s.length <= 160 && squash(s)) ||
      increment === submit) return null;
  const labels = host.query(document, "button,[role=button]", true).filter(visibleStep);
  const named = text => labels.filter(e => squash(nameOf(e)) === text);
  const add = named(increment), finish = named(submit);
  if (add.length !== 1 || finish.length !== 1 || isOff(add[0])) return null;
  const matches = [];
  for (const e of host.query(document, "p,span,output,[role=status]", true)) {
    if (e.firstElementChild || !visibleStep(e)) continue;
    const text = squash(e.innerText), m = /^(0|[1-9]\d{0,7}) (.+)$/.exec(text);
    if (m && m[2] === suffix) matches.push(+m[1]);
  }
  if (matches.length !== 1) return null;
  return { count: matches[0], add: markOf(add[0]), finish: markOf(finish[0]) };
};
const checkCounter = (p, index) => {
  if (!Object.hasOwn(p, "counter")) return;
  const now = readCounter(p.at, p.counter);
  if (!now || !Number.isSafeInteger(p.counter.to) || !Number.isSafeInteger(p.counter.from) ||
      p.counter.from < 0 || p.steps.length !== p.counter.to - p.counter.from + 1 ||
      now.count !== p.counter.from + index || p.steps.some((s, i) =>
        Object.hasOwn(s, "text") || s.target !== (i === p.steps.length - 1 ? now.finish : now.add)))
    refuse("Counter or controls changed. Stopped before clicking.");
};

// Report the browser's own mark table separately from the page prose. A
// lookalike mark in a label or a text node never creates an action.
const actionInfo = (e) => {
  const name = host.name(e);
  const type = name === "input" ? e.type : name;
  if (isOff(e) || (name === "input" &&
      !/^(text|search|tel|email|url|number|button|submit|reset|radio|checkbox)$/.test(type)) ||
      name === "select" || name === "iframe" || name === "img") return null;
  const field = type === "textarea" || (name === "input" && /^(text|search|tel|email|url|number)$/.test(type)) ||
    (name !== "input" && e.isContentEditable);
  if (field && (e.readOnly || (name === "input" || name === "textarea" ? e.value : e.textContent) ||
      /(?:^|\s)(?:cc-\S+|one-time-code|current-password|new-password)(?:\s|$)/i.test(attr(e,"autocomplete") ?? ""))) return null;
  const label = squash(nameOf(e)) || (field ? attr(e, "placeholder") || attr(e,"name") || "" : squash(e.innerText));
  if (label.length > 240) return null;
  const href = name === "a" ? e.href : "";
  const checked = type === "radio" || type === "checkbox" ? !!e.checked : null;
  const state = ["selected","expanded","pressed","checked"].filter(k => attr(e, "aria-" + k) === "true").join(" ");
  return { target: markOf(e), kind: field ? "field" : "click", label, type, href, checked, state };
};
const actionLine = (e, actions) => {
  const info = actionInfo(e);
  if (!info) return null;
  const id = actions.push(info);
  const status = info.checked === null ? info.state : info.checked ? "checked" : "unchecked";
  return " [" + id + "]" + (info.kind === "field" ? "input " : "") + (info.label || info.type) + (status ? " (" + status + ")" : "") + " ";
};
const checkAction = (p, index) => {
  if (!Object.hasOwn(p, "actions")) return;
  const step = p.steps[index], saved = p.actions?.[index];
  if (!p.at || p.at !== document.location.href || !Array.isArray(p.actions) ||
      p.actions.length !== p.steps.length || !saved || !/^e[1-9]\d*$/.test(step.target) ||
      saved.target !== step.target || (Object.hasOwn(step,"text") ? "field" : "click") !== saved.kind)
    refuse("Invalid page action.");
  const live = actionInfo(find(step.target));
  if (!live || Object.keys(live).some(k => live[k] !== saved[k])) refuse("Control changed. Check the page before continuing.");
};

const acceptsLine = (s, match) => !match || s.toLowerCase().includes(match);

// No geometry, bitmap or print requests in this path. Respect computed
// visibility, preserve native marks, and stop walking once the page is full.
const semantic = (root, match, from, budget, actions, collect) => {
  if (!root || hiddenBranch(root)) return "";
  const skip = /^(script|style|template|noscript|head)$/;
  const inline = (e) => {
    let text = "";
    for (const child of host.shown(e)) {
      if (host.kind(child) === 3) text += host.data(child);
      else if (host.kind(child) === 1 && !skip.test(host.name(child)) && !isHidden(child)) text += " " + inline(child);
    }
    return squash(text);
  };
  let line = "", at = 0, out = "", left = budget - 36, clipped = false;
  const flush = () => {
    const s = squash(line); line = "";
    if (clipped || !s || !acceptsLine(s, match)) return;
    if (collect) { collect(s); return; }
    const start = at;
    at += s.length + 1;
    if (at <= from) return;
    const offset = Math.max(0, from - start), t = s.slice(offset);
    if (out) { out += "\n"; left--; }
    const size = bytesIn(t);
    if (size <= left) { out += t; left -= size; return; }
    let end = 0;
    for (const c of t) {
      left -= utf8Width(c.codePointAt(0));
      if (left < 0) break;
      end += c.length;
    }
    // Prefer complete lines, especially when a label precedes a mark.
    if (out) end = 0;
    else end = t.slice(0, end).replace(/\{(?:e\d*)?$/, "").length;
    out += t.slice(0, end) + "\n(more: from=" + (start + offset + end) + ")";
    clipped = true;
  };
  const walk = (n) => {
    if (host.kind(n) === 3) { line += host.data(n); return; }
    if (host.kind(n) !== 1 || skip.test(host.name(n)) || isHidden(n)) return;
    const style = window.getComputedStyle(n), name = host.name(n);
    const block = name === "br" || !/^(inline|contents)/.test(style.display);
    if (block) flush();
    if (clipped) return;
    // A frame's document and image geometry are only needed by richer reads.
    const value = name === "iframe" ? " [frame] " : mark(n, style, inline);
    if (value !== undefined) {
      if (actions && value && /\{e\d+\}\s*$/.test(value) && name !== "img" && name !== "iframe") {
        const entry = actionLine(n, actions);
        line += entry ?? " [unavailable] ";
        if (block) flush();
        return;
      }
      // Preserve the action kind even on disabled controls that have no mark.
      let kind = "";
      if (value && name !== "iframe" && name !== "img") {
        const role = roleOf(n);
        kind = name === "select" ? "choice" : name === "textarea" || n.isContentEditable ||
          (name === "input" && !/^(button|submit|reset|checkbox|radio|hidden|file|image)$/.test(n.type)) ? "field" : role || "button";
      }
      line += kind ? " " + kind + " " + value.trim() + " " : value;
    }
    else for (const child of host.shown(n)) { walk(child); if (clipped) break; }
    if (block) flush();
  };
  walk(root); flush();
  return out;
};

// Score visible semantic lines locally. Keep source numbers separate from
// relevance order so a caller can cite a passage or expand the same query.
const passages = (root, query, from, budget) => {
  const words = s => s.normalize("NFKC").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  if (typeof query !== "string" || bytesIn(query) > 1024) refuse("Expected a query of at most 1024 bytes.");
  const terms = words(query);
  if (!terms.length || terms.length > 64) refuse("Expected 1 to 64 query terms.");
  const counts = new Map(terms.map(t => [t, 0]));
  const pairs = new Set(terms.slice(1).map((t, i) => terms[i] + " " + t));
  const rows = [];
  let size = 0, length = 0, lines = 0;
  semantic(root, "", 0, budget, null, text => {
    size += bytesIn(text);
    if (++lines > 20000 || size > 1048576) refuse("Narrow the query with target or mainOnly.");
    // A heading or a term says little without the line below it.
    const above = rows.at(-1); if (above?.line === lines - 1 && above.text.length < 120) above.then = text.slice(0, 300);
    const tokens = words(text), hits = new Map(), phrases = new Set();
    length += tokens.length;
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (!counts.has(t)) continue;
      hits.set(t, (hits.get(t) ?? 0) + 1);
      const pair = tokens[i-1] + " " + t;
      if (i && pairs.has(pair)) phrases.add(pair);
    }
    for (const t of hits.keys()) counts.set(t, counts.get(t) + 1);
    if (hits.size) rows.push({ line: lines, text, hits, length: tokens.length, pairs: phrases.size });
  });
  // BM25 term saturation, with an extra vote for adjacent query words.
  for (const row of rows) {
    const norm = 1.2 * (0.5 + 0.5 * row.length * lines / length);
    row.score = row.pairs;
    for (const [t, n] of row.hits)
      row.score += Math.log((lines + 1) / (counts.get(t) + 0.5)) * n * 2.2 / (n + norm);
  }
  rows.sort((a, b) => b.score - a.score || a.line - b.line);
  const items = [];
  let left = budget - 40, next = null;
  for (let i = from; i < rows.length; i++) {
    const { line, text, then } = rows[i]; let json = JSON.stringify({ line, text, then }), bytes = bytesIn(json) + 1;
    if (bytes > left && then) { json = JSON.stringify({ line, text }); bytes = bytesIn(json) + 1; }
    if (bytes > left) {
      if (!items.length) refuse("Passage exceeds maxTokens. Increase the budget or narrow target.");
      next = i;
      break;
    }
    items.push(json); left -= bytes;
  }
  return '{"passages":[' + items.join(",") + '],"next":' + next + '}';
};

// Page complete JSON records by source row index. Never return a partial row.
const records = (selector, match, from, budget) => {
  if (!selector) refuse("Supply a row selector in target.");
  let rows;
  try { rows = host.query(document, selector, true); } catch { refuse("Invalid row selector."); }
  const items = [];
  let left = budget - 40, next = null;
  for (let i = from; i < rows.length; i++) {
    const row = rows[i];
    if (hiddenBranch(row)) continue;
    seen = [];
    let text, controls;
    try { text = squash(markdown(row)); controls = seen; } finally { seen = null; }
    if (!text || !acceptsLine(text, match)) continue;
    const json = JSON.stringify({ text, controls }), size = bytesIn(json) + 1;
    if (size > left) {
      if (!items.length) refuse("Row " + i + " exceeds maxTokens. Increase the budget or narrow target.");
      next = i;
      break;
    }
    items.push(json); left -= size;
  }
  return '{"records":[' + items.join(",") + '],"next":' + next + '}';
};

const snapshot = (p, most) => {
  const target = p.do === "read" && p.target, from = p.from ?? 0;
  if (p.query !== undefined || p.as === "semantic" || p.as === "records" || p.maxTokens !== undefined || p.match || p.mainOnly) {
    const budget = p.maxTokens ?? (p.query === undefined ? 20000 : 13500), match = squash(p.match ?? "").toLowerCase();
    if (!Number.isInteger(budget) || budget < 128 || budget > 20000) refuse("maxTokens must be 128 to 20000.");
    if (!Number.isInteger(from) || from < 0) refuse("Invalid offset.");
    previous = null;
    forget();
    if (p.query !== undefined && (match || (p.as && p.as !== "semantic") || p.brief || p.delta))
      refuse("Use query alone or with semantic.");
    if (p.as === "records") return records(target, match, from, budget);
    let root = target ? find(target) : document.body ?? document.documentElement;
    if (p.mainOnly && !target) {
      const main = host.query(document, 'main,[role=main]', true).filter((e) => !hiddenBranch(e));
      if (main.length === 1) root = main[0];
    }
    if (p.query !== undefined) return passages(root, p.query, from, budget);
    return semantic(root, match, from, budget);
  }
  const text = readAs(p.as, target);
  const full = !target && !from && (!p.as || p.as === "markdown");
  const answer = p.brief ? preview(text, most) : cut(text, from, most);
  const before = previous;
  previous = full && answer === text && text.length <= 20000 ? text : null;
  if (p.delta && before !== null && previous !== null) {
    const diff = difference(before, text);
    if (diff.length <= most) return diff;
  }
  return answer;
};

// These commands share a document-local guard. A navigation between captures
// creates a new realm and refuses the second half of the pair.
let capture = "";
commands["Cyclops.evidencePNG"] = (_, ticket) => {
  if (capture !== "png") refuse("Document changed before screenshot.");
  capture = "pdf";
  return commands["Page.captureScreenshot"]({ format: "png" }, ticket);
};
commands["Cyclops.evidencePDF"] = (_, ticket) => {
  if (capture !== "pdf") refuse("Document changed before printing.");
  capture = "";
  return commands["Page.printToPDF"]({ printBackground: true, preferCSSPageSize: true }, ticket);
};
/** What there is to say once the page has come to rest. Nothing if its script is still busy. */
commands["Cyclops.end"] = (p) => {
  if (p.marks > last) last = p.marks;
  if (doing !== null && !doing.isDone && !p.isLast) return { isBusy: true };
  if (p.do === "steps" && p.step < p.steps.length) {
    if (!p.resume || !doing || said.length) refuse("Stopped after step " + p.step + ". The document changed, a dialog opened or the page did not settle. Read before continuing.");
    stepAt(p, p.step);
    return { isNext: true };
  }
  if (p.do === "steps" && Object.hasOwn(p, "schema")) checkSchema(p, p.steps.length);
  if (p.do === "steps" && p.expect && (said.length || !squash(p.expect) || !squash(document.body?.innerText ?? "").includes(squash(p.expect)))) {
    refuse("Expected result missing or interrupted. Read the page before retrying.");
  }
  const act = doing, most = p.most ?? 20000, told = said.splice(0); doing = null; accepts = false; const out = { said: told };
  capture = p.do === "evidence" || (p.do === "steps" && p.evidence) ? "png" : "";
  if (p.do === "run" && act !== null) { out.text = act.isDone ? cut(act.value, 0, most) : "The script is not done yet, and its promise is still open."; out.isBad = act.isBad === true; }
  else if (p.do === "look") { let r; if (p.target) { const e = find(p.target); host.scrollTo(e); r = host.rectIn(e); if (r.width === 0 || r.height === 0) refuse(`${called(e)} cannot be seen.`); r = { x: r.x + host.scroll.x, y: r.y + host.scroll.y, width: r.width, height: r.height }; } else if (p.full) { const s = host.pageSize(); r = { x: 0, y: 0, width: s.width, height: s.height }; } else r = { x: host.scroll.x, y: host.scroll.y, width: host.view.width, height: host.view.height }; out.clip = r; }
  else if (act !== null && act.before !== undefined) {
    const count = new Map(); for (const l of act.before) count.set(l, (count.get(l) ?? 0) + 1);
    const now = lines(markdown()), fresh = now.filter((l) => { const n = count.get(l) ?? 0; if (n > 0) count.set(l, n - 1); return n === 0; }), gone = [...count.values()].reduce((a, b) => a + b, 0); forget();
    const all = fresh.join("\n"), text = p.brief ? preview(all, most) : cut(all, 0, most);
    out.text = fresh.length ? `New on the page:\n\n${text}` : gone ? "" : "Nothing on the page has changed.";
    // Not if something new was left out: then the rest is not as it was.
    const rest = [gone ? `${gone} lines are gone.` : "", text === all && (gone || fresh.length) ? "The rest of the page is as it was." : ""].filter(Boolean).join(" ");
    if (rest) out.text += `${fresh.length ? "\n\n" : ""}(${rest})`;
  } else if (p.do === "read" && p.as === "actions") {
    forget(); previous = null;
    const actions = [], budget = p.maxTokens ?? 4096;
    if (!Number.isInteger(budget) || budget < 128 || budget > 20000) refuse("Invalid action view budget.");
    const root = p.target ? find(p.target) : document.body ?? document.documentElement;
    out.text = semantic(root, "", 0, budget, actions);
    out.actions = !p.isLast && !told.length && p.at === document.location.href &&
      actions.length <= 128 && !out.text.includes("(more: from=") ? actions : null;
  } else if (p.do === "read" && p.as === "fields") {
    forget(); previous = null;
    out.fields = !p.isLast && !told.length ? fieldSchema(p.at) : null;
    out.text = "";
  } else if (p.do === "read" && p.as === "counter") {
    forget(); previous = null;
    out.counter = !p.isLast && !told.length ? readCounter(p.at, p.counter) : null;
    out.text = "";
  } else if (p.do === "read" && p.as === "binding") {
    forget(); previous = null;
    out.binding = !p.isLast && !told.length ? bindForm(p) : null;
    out.text = "";
  } else out.text = snapshot(p, most);
  out.marks = last; return out;
};
})
