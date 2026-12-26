// What a reader wants from a page: its text, its links, and Markdown. Also the roles and names of
// elements, which the debugger shares. Loaded when somebody asks.
(function (host, window) {
"use strict";
const { attr, isHtml, parentElement: above } = host;
const { document } = window;

// Roles and names

const ROLES = { a: (e) => host.hasAttr(e, "href") ? "link" : null, area: "link", article: "article", aside: "complementary", blockquote: "blockquote", button: "button", caption: "caption", code: "code", datalist: "listbox", dd: "definition", del: "deletion", details: "group", dfn: "term", dialog: "dialog", dt: "term", em: "emphasis", fieldset: "group", figure: "figure", footer: (e) => inSection(e) ? null : "contentinfo", form: (e) => named(e) ? "form" : null, header: (e) => inSection(e) ? null : "banner", hr: "separator", html: "document", img: (e) => attr(e, "alt") === "" ? "presentation" : "image", ins: "insertion", li: "listitem", main: "main", math: "math", menu: "list", meter: "meter", nav: "navigation", ol: "list", optgroup: "group", option: "option", output: "status", p: "paragraph", progress: "progressbar", search: "search", section: (e) => named(e) ? "region" : null, select: (e) => e.multiple || e.size > 1 ? "listbox" : "combobox", strong: "strong", sub: "subscript", summary: "button", sup: "superscript", table: "table", tbody: "rowgroup", td: "cell", textarea: "textbox", tfoot: "rowgroup", th: (e) => attr(e, "scope") === "row" ? "rowheader" : "columnheader", thead: "rowgroup", time: "time", tr: "row", ul: "list" };
const INPUTS = { button: "button", checkbox: "checkbox", image: "button", number: "spinbutton", radio: "radio", range: "slider", reset: "button", search: "searchbox", submit: "button" };
const inSection = (e) => { for (let p = above(e); p !== null; p = above(p)) if (isHtml(p, "article", "aside", "main", "nav", "section")) return true; return false; };
const named = (e) => !!(attr(e, "aria-label") || attr(e, "aria-labelledby") || attr(e, "title"));
const roleOf = (e) => { const given = (attr(e, "role") ?? "").trim().split(/\s+/)[0]; if (given) return given; const n = host.name(e); if (/^h[1-6]$/.test(n)) return "heading"; if (n === "input") return host.hasAttr(e, "list") ? "combobox" : INPUTS[e.type] ?? "textbox"; if (n === "svg") return named(e) ? "img" : null; const r = Object.hasOwn(ROLES, n) ? ROLES[n] : null; return typeof r === "function" ? r(e) : r; };
const isHidden = (e) => { if (attr(e, "aria-hidden") === "true" || isHtml(e, "script", "style", "template", "noscript", "head")) return true; const s = window.getComputedStyle(e); return s.display === "none" || s.visibility === "hidden"; };
const FROM_CONTENT = /^(button|cell|checkbox|columnheader|gridcell|heading|link|menuitem|menuitemcheckbox|menuitemradio|option|radio|row|rowheader|switch|tab|tooltip|treeitem)$/;
const squash = (t) => t.replace(/\s+/g, " ").trim();
const textIn = (e, seen) => { let out = ""; for (const c of host.shown(e)) { if (host.kind(c) === 3) out += host.data(c); else if (host.kind(c) === 1 && !isHidden(c)) { const inner = nameOf(c, seen, true); out += /^(inline|contents)/.test(window.getComputedStyle(c).display) ? inner : ` ${inner} `; } } return out; };
const nameOf = (e, seen = new Set(), inside = false) => {
  if (seen.has(e)) return ""; seen.add(e);
  const by = attr(e, "aria-labelledby"); if (by && !inside) { const t = squash(by.split(/\s+/).map((id) => host.byId(host.ownerOf(e), id)).filter((x) => x !== null).map((x) => nameOf(x, seen, true)).join(" ")); if (t) return t; }
  const label = squash(attr(e, "aria-label") ?? ""); if (label) return label;
  if (isHtml(e, "img", "area")) { const alt = attr(e, "alt"); if (alt) return squash(alt); }
  if (isHtml(e, "input") && /^(button|submit|reset)$/.test(e.type)) return attr(e, "value") ?? { submit: "Submit", reset: "Reset" }[e.type] ?? "";
  if (isHtml(e, "input", "select", "textarea", "meter", "progress", "output") && !inside) { const t = squash([...(e.labels ?? [])].map((l) => textIn(l, seen)).join(" ")); if (t) return t; }
  if (inside && isHtml(e, "input", "textarea")) return e.value ?? "";
  const role = roleOf(e); if (inside || FROM_CONTENT.test(role ?? "")) { const t = squash(textIn(e, seen)); if (t) return inside ? textInKeep(t) : t; }
  if (isHtml(e, "fieldset", "table", "figure", "details")) { const c = host.childrenOf(e).find((x) => isHtml(x, "legend", "caption", "figcaption", "summary")); if (c) return squash(textIn(c, seen)); }
  return squash(attr(e, "title") ?? (isHtml(e, "input", "textarea") ? attr(e, "placeholder") : null) ?? "");
};
const textInKeep = (t) => t;
host.a11y = { roleOf, nameOf, isHidden };

// Markdown

const SKIP = /^(script|style|template|noscript|head|svg|canvas|iframe|object|video|audio)$/;
const escape = (t) => t.replace(/([\\`*_[\]])/g, "\\$1");
/** `mark` may say what stands for an element instead of what would. */
const markdown = host.markdown = (root, mark) => {
  const out = []; let line = "";
  const flush = (gap) => { const t = line.replace(/[ \t]+/g, " ").trim(); line = ""; if (t !== "") out.push(t); if (gap && out.length && out[out.length - 1] !== "") out.push(""); };
  const inline = (e) => { const keep = line; line = ""; const n = out.length; walkAll(e); const extra = out.splice(n); const t = [...extra, line].filter((x) => x !== "").join(" ").replace(/\s+/g, " ").trim(); line = keep; return t; };
  const block = (e, prefix, rest = prefix) => { flush(true); const from = out.length; walkAll(e); flush(false); while (out.length > from && out[out.length - 1] === "") out.pop(); for (let i = from; i < out.length; i++) out[i] = (i === from ? prefix : rest) + out[i]; out.push(""); };
  const walkAll = (e) => { for (const c of host.shown(e)) walk(c); };
  const table = (e) => { const rows = [...e.querySelectorAll("tr")].map((r) => host.childrenOf(r).filter((c) => isHtml(c, "td", "th")).map((c) => inline(c).replace(/\|/g, "\\|"))).filter((r) => r.length); if (rows.length === 0) return; const wide = Math.max(...rows.map((r) => r.length)); if (wide === 1 || e.querySelector("table") !== null) { walkAll(e); flush(true); return; } flush(true); rows.forEach((r, i) => { while (r.length < wide) r.push(""); out.push(`| ${r.join(" | ")} |`); if (i === 0) out.push(`|${" --- |".repeat(wide)}`); }); out.push(""); };
  const walk = (n) => {
    if (host.kind(n) === 3) { line += escape(host.data(n).replace(/\s+/g, " ")); return; }
    if (host.kind(n) !== 1) return; const name = host.name(n); if (SKIP.test(name) && !(mark !== undefined && name === "iframe")) return; const style = window.getComputedStyle(n); if (style.display === "none" || style.visibility === "hidden") return;
    if (mark !== undefined) { const t = mark(n, style, inline); if (t !== undefined) { if (!/^(inline|contents|none)/.test(style.display) && !isHtml(n, "a", "button", "input", "select", "textarea")) { flush(false); line += t; flush(false); } else line += t; return; } }
    if (/^h[1-6]$/.test(name)) { const t = inline(n); flush(true); if (t) out.push("#".repeat(+name[1]) + " " + t, ""); return; }
    switch (name) {
      case "iframe": flush(true); walkAll(host.documentIn(n).body); flush(true); return;
      case "br": flush(false); return;
      case "hr": flush(true); out.push("---", ""); return;
      case "a": { const t = inline(n), href = n.href; if (t) line += href && !/^javascript:/i.test(href) ? `[${t}](${href})` : t; return; }
      case "img": { const alt = squash(attr(n, "alt") ?? ""); if (alt) line += `![${escape(alt)}](${/^data:/.test(n.src) ? "" : n.src})`; return; }
      case "b": case "strong": { const t = inline(n); if (t) line += ` **${t}** `; return; }
      case "i": case "em": { const t = inline(n); if (t) line += ` *${t}* `; return; }
      case "code": case "kbd": { const t = squash(n.textContent); if (t) line += "`" + t + "`"; return; }
      case "pre": { flush(true); const lang = /(?:language|lang)-([\w+-]+)/.exec(n.querySelector("code")?.className ?? n.className ?? "")?.[1] ?? ""; out.push("```" + lang, ...n.textContent.replace(/\n$/, "").split("\n"), "```", ""); return; }
      case "blockquote": block(n, "> "); return;
      case "ul": case "ol": case "menu": { flush(!isHtml(above(n), "li")); let i = +(attr(n, "start") ?? 1) || 1; for (const c of host.shown(n)) { if (!isHtml(c, "li")) { walk(c); continue; } const mark = name === "ol" ? `${i++}. ` : "- ", from = out.length; walkAll(c); flush(false); const lines = out.splice(from).filter((x) => x !== ""); lines.forEach((l, k) => out.push((k === 0 ? mark : " ".repeat(mark.length)) + l)); } if (!isHtml(above(n), "li")) out.push(""); return; }
      case "table": table(n); return;
      case "input": if (/^(checkbox|radio)$/.test(n.type)) line += n.checked ? "[x] " : "[ ] "; else if (!/^(hidden|password)$/.test(n.type)) line += n.value || attr(n, "placeholder") ? ` [${n.value || attr(n, "placeholder")}] ` : ""; return;
      case "select": { const o = n.selectedOptions[0]; if (o) line += ` [${squash(o.textContent)}] `; return; }
      case "textarea": if (n.value) line += n.value; return;
    }
    if (/^(inline|contents)/.test(style.display)) { walkAll(n); return; }
    const isParagraph = name === "p"; flush(isParagraph); walkAll(n); flush(isParagraph);
  };
  walk(root); flush(false);
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
};
const extract = host.extract = (what) => {
  const body = document.body ?? document.documentElement; if (body === null) return "";
  if (what === "markdown") { const m = markdown(body); return document.title && !m.startsWith("# ") ? `# ${squash(document.title)}\n\n${m}` : m; }
  if (what === "text") return body.innerText.replace(/\n{3,}/g, "\n\n").trim();
  if (what === "links") return host.query(document, "a[href], area[href]", true).map((a) => `${a.href}\t${squash(a.textContent || attr(a, "aria-label") || "")}`).filter((x, i, all) => all.indexOf(x) === i).join("\n");
  return host.outer(document);
};
host.setHook("extract", extract);
})
