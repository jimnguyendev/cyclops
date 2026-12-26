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
let seen = null;
const note = (e, kind, name) => { const m = markOf(e); if (seen !== null) seen.push(`${m} ${kind}${name ? ` "${short(name, 120)}"` : ""}`); return `{${m}}`; };
/** What stands in the text for an element that one can do something with. Nothing for the others. */
const mark = (e, style, inline) => {
  const name = host.name(e);
  if (name === "a" && host.hasAttr(e, "href")) { const t = inline(e) || squash(nameOf(e)); if (!t) return ""; const href = e.href, to = /^javascript:/i.test(href) ? "" : near(href); return `[${t}](${to})${note(e, "link", squash(t) + (to ? ` ${to}` : ""))} `; }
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
const markdown = () => { const body = document.body ?? document.documentElement; return body === null ? "" : host.markdown(body, mark); };
const readAs = (what) => {
  forget();
  if (what === "text" || what === "links") return host.extract(what);
  if (what === "controls") { seen = []; try { markdown(); return [...new Set(seen)].join("\n"); } finally { seen = null; } }
  return markdown();
};

// Doing

/** The page asks something (`confirm`) or says it (`alert`): nobody sits in front of it, so this is told. */
const said = []; let accepts = false; const dialog = host.dialog;
host.dialog = (type, message, preset) => {
  if (accepts) host.answerDialog(true, preset);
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
commands["Cyclops.begin"] = (p) => {
  if (p.marks > last) last = p.marks;
  said.length = 0; accepts = !!p.accept; const deed = DEEDS[p.do];
  doing = { isDone: true, before: p.do === "click" || p.do === "type" ? lines(markdown()) : undefined };
  if (deed !== undefined) deed(p); return { marks: last };
};
/** A part of `text` that ends with a line, if it can. */
const cut = (text, from, most) => {
  if (from >= text.length && from > 0) return `The page ends at ${text.length}.`;
  let to = Math.min(text.length, from + most); if (to < text.length) { const line = text.lastIndexOf("\n", to); if (line > from + most / 2) to = line; }
  return text.slice(from, to) + (to < text.length ? `\n\n(${text.length - to} more characters: read on with from=${to})` : "");
};
/** What there is to say once the page has come to rest. Nothing if its script is still busy. */
commands["Cyclops.end"] = (p) => {
  if (p.marks > last) last = p.marks;
  if (doing !== null && !doing.isDone && !p.isLast) return { isBusy: true };
  const act = doing, most = p.most ?? 20000, told = said.splice(0); doing = null; accepts = false; const out = { said: told };
  if (p.do === "run" && act !== null) { out.text = act.isDone ? cut(act.value, 0, most) : "The script is not done yet, and its promise is still open."; out.isBad = act.isBad === true; }
  else if (p.do === "look") { let r; if (p.target) { const e = find(p.target); host.scrollTo(e); r = host.rectIn(e); if (r.width === 0 || r.height === 0) refuse(`${called(e)} cannot be seen.`); r = { x: r.x + host.scroll.x, y: r.y + host.scroll.y, width: r.width, height: r.height }; } else if (p.full) { const s = host.pageSize(); r = { x: 0, y: 0, width: s.width, height: s.height }; } else r = { x: host.scroll.x, y: host.scroll.y, width: host.view.width, height: host.view.height }; out.clip = r; }
  else if (act !== null && act.before !== undefined) {
    const count = new Map(); for (const l of act.before) count.set(l, (count.get(l) ?? 0) + 1);
    const now = lines(markdown()), fresh = now.filter((l) => { const n = count.get(l) ?? 0; if (n > 0) count.set(l, n - 1); return n === 0; }), gone = [...count.values()].reduce((a, b) => a + b, 0); forget();
    out.text = fresh.length ? `New on the page:\n\n${cut(fresh.join("\n"), 0, most)}` : gone ? "" : "Nothing on the page has changed."; if (gone) out.text += `${fresh.length ? "\n\n" : ""}(${gone} lines are gone.)`;
  } else out.text = cut(readAs(p.as), p.from ?? 0, most);
  out.marks = last; return out;
};
})
