// XML: read strictly, and written with its namespaces.
//
// Pages may be XML too (`application/xhtml+xml`), and scripts read feeds, drawings and answers of
// old servers with it. Unlike HTML, one mistake spoils the whole text.
(function (host, window) {
"use strict";
const { fault, platform, infoOf, childrenOf, HTML, NS } = host;
const { document, Document, XMLDocument } = window;
const { setPrototypeOf } = Object;
const ELEMENT = 1, TEXT = 3, CDATA = 4, INSTRUCTION = 7, COMMENT = 8, DOCTYPE = 10;
const XML = "http://www.w3.org/XML/1998/namespace", XMLNS = "http://www.w3.org/2000/xmlns/";

// Reading

const NAME = "[:A-Z_a-z\\u00c0-\\u{effff}][-.:\\w\\u00b7\\u00c0-\\u{effff}]*", VALUE = "\\s*=\\s*(?:\"[^\"<]*\"|'[^'<]*')";
const TOKEN = new RegExp(`<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>|<!--((?:(?!--)[\\s\\S])*)-->|<\\?(${NAME})(?:\\s+([\\s\\S]*?))?\\?>|<!DOCTYPE((?:[^>["']|"[^"]*"|'[^']*')*)(?:\\[((?:[^\\]"']|"[^"]*"|'[^']*')*)\\]\\s*)?>|</(${NAME})\\s*>|<(${NAME})((?:\\s+${NAME}${VALUE})*)\\s*(/?)>|([^<]+)`, "uy");
const ATTRIBUTE = new RegExp(`(${NAME})\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "gu");
const KNOWN = { __proto__: null, lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
class Broken { constructor(why) { this.why = why; } }
const spoil = (why) => { throw new Broken(why); };
/** The entities of HTML, which the document types of XHTML bring along. */
const named = (name) => { const t = host.createNode(ELEMENT, "i", 0); host.setInner(t, `&${name};`); const s = host.text(t); return s === `&${name};` ? undefined : s; };
const resolve = (text, entities) => !text.includes("&") ? text : text.replace(/&(?:#x([0-9a-f]+);|#(\d+);|([^\s;&]+);)?/gi, (whole, hex, digits, name) => {
  if (hex !== undefined || digits !== undefined) { const n = hex !== undefined ? parseInt(hex, 16) : +digits; return n > 0x10ffff || n === 0 || n >= 0xd800 && n < 0xe000 ? spoil("xmlParseCharRef: invalid xmlChar value") : String.fromCodePoint(n); }
  if (name === undefined) spoil("xmlParseEntityRef: no name");
  return KNOWN[name] ?? entities[name] ?? (entities.isHtml ? named(name) : undefined) ?? spoil(`Entity '${name}' not defined`);
});
/** Puts what `text` holds into `top`. `scope` has the prefixes known there. */
const read = (d, top, text, scope, entities) => {
  text = text.replace(/\r\n?/g, "\n"); if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const open = [top], scopes = [scope], isPage = top === d; let at = 0, m, hasRoot = false;
  const declaration = isPage && /^<\?xml\s[^>]*?\?>/.exec(text); if (declaration) at = declaration[0].length;
  try {
    for (; at < text.length; at = TOKEN.lastIndex) {
      TOKEN.lastIndex = at; m = TOKEN.exec(text); if (m === null) spoil("StartTag: invalid element name");
      const into = open[open.length - 1], isOutside = isPage && open.length === 1;
      if (m[11] !== undefined) {
        if (m[11].includes("]]>")) spoil("Sequence ']]>' not allowed in content");
        if (isOutside) { if (/[^ \t\n]/.test(m[11])) spoil(hasRoot ? "Extra content at the end of the document" : "Start tag expected, '<' not found"); } else host.insert(into, d.createTextNode(resolve(m[11], entities)), null);
      } else if (m[8] !== undefined) {
        if (isOutside && hasRoot) spoil("Extra content at the end of the document");
        let names = scopes[scopes.length - 1]; const attrs = [], seen = new Set();
        if (m[9] !== "") for (const a of m[9].matchAll(ATTRIBUTE)) {
          const name = a[1], value = resolve((a[2] ?? a[3]).replace(/[\t\n]/g, " "), entities); if (seen.has(name)) spoil(`Attribute ${name} redefined`); seen.add(name); attrs.push([name, value]);
          if (name === "xmlns" || name.startsWith("xmlns:")) { if (names === scopes[scopes.length - 1]) names = { __proto__: names }; if (name !== "xmlns" && value === "") spoil(`xmlns:${name.slice(6)}: Empty XML namespace is not allowed`); names[name.slice(6)] = value; }
        }
        const colon = m[8].indexOf(":"), prefix = colon < 0 ? "" : m[8].slice(0, colon), space = names[prefix]; if (prefix !== "" && !space) spoil(`Namespace prefix ${prefix} on ${m[8].slice(colon + 1)} is not defined`);
        const e = d.createElementNS(space || null, m[8]); let spaces;
        for (const [name, value] of attrs) {
          const c = name.indexOf(":"); let ns = null;
          if (name === "xmlns" || c > 0 && name.slice(0, c) === "xmlns") ns = XMLNS; else if (c > 0) ns = names[name.slice(0, c)] || spoil(`Namespace prefix ${name.slice(0, c)} for ${name.slice(c + 1)} on ${m[8]} is not defined`);
          if (ns !== null) { host.prefixes = true; (spaces ??= NS.get(e) ?? NS.set(e, new Map())).set(name, ns); }
          host.setAttr(e, name, value);
        }
        host.insert(into, e, null); if (isOutside) hasRoot = true;
        if (m[10] === "") { open.push(e); scopes.push(names); }
      } else if (m[7] !== undefined) {
        if (open.length < 2 || host.name(into) !== m[7]) spoil(`Opening and ending tag mismatch: ${open.length < 2 ? "" : host.name(into)} and ${m[7]}`);
        open.pop(); scopes.pop();
      } else if (m[1] !== undefined) { if (isOutside) spoil("StartTag: invalid element name"); host.insert(into, d.createCDATASection(m[1]), null); }
      else if (m[2] !== undefined) host.insert(into, d.createComment(m[2]), null);
      else if (m[3] !== undefined) { if (/^xml$/i.test(m[3])) spoil("XML declaration allowed only at the start of the document"); host.insert(into, d.createProcessingInstruction(m[3], m[4] ?? ""), null); }
      else {
        if (!isOutside || hasRoot || d.doctype) spoil("StartTag: invalid element name");
        const t = /^\s+([^\s>]+)(?:\s+PUBLIC\s+(?:"([^"]*)"|'([^']*)'))?(?:\s+SYSTEM)?(?:\s*(?:"([^"]*)"|'([^']*)'))?\s*$/.exec(m[5]); if (t === null) spoil("xmlParseDocTypeDecl : no DOCTYPE name !");
        const pub = t[2] ?? t[3] ?? "", n = document.implementation.createDocumentType(t[1], pub, t[4] ?? t[5] ?? ""); host.own(n, d); host.insert(d, n, null);
        if (/^-\/\/W3C\/\/DTD (XHTML|MathML)/.test(pub)) entities.isHtml = true;
        // Only plain ones: what an entity stands for is not looked at again, so none can blow up.
        for (const e of (m[6] ?? "").matchAll(/<!ENTITY\s+([^\s%]+)\s+(?:"([^"]*)"|'([^']*)')\s*>/g)) if (!/[<&]/.test(e[2] ?? e[3])) entities[e[1]] ??= e[2] ?? e[3];
      }
    }
    if (open.length > 1) spoil(`Premature end of data in tag ${host.name(open[open.length - 1])}`);
    if (isPage && !hasRoot) spoil("Document is empty");
  } catch (e) { if (!(e instanceof Broken)) throw e; const lines = text.slice(0, at).split("\n"); return `error on line ${lines.length} at column ${lines[lines.length - 1].length + 1}: ${e.why}`; }
  return "";
};
const START = { __proto__: null, xml: XML, "": "" };
/** Another document out of a text. If the text is broken, there is a `<parsererror>` in it, and `onBad` hears of it. */
host.parseXml = (text, type, onBad = undefined) => {
  const d = new Document(); setPrototypeOf(d, XMLDocument.prototype); Object.assign(infoOf(d), { url: infoOf(document).url, type });
  const why = read(d, d, String(text), START, { __proto__: null }); if (why === "") { for (const s of host.byTag(d, "script")) host.started.set(s, true); return d; }
  onBad?.(why);
  for (const c of childrenOf(d)) host.detach(c);
  const e = d.createElementNS("http://www.mozilla.org/newlayout/xml/parsererror.xml", "parsererror"); e.appendChild(d.createTextNode(`This page contains the following errors:${why}`)); host.insert(d, e, null); return d;
};
/** What is between two tags, read where `context` is. */
host.xmlFragment = (text, context) => {
  const d = host.ownerOf(context), f = d.createDocumentFragment(), scope = { __proto__: START }, above = [];
  for (let p = context; p !== null && host.kind(p) === ELEMENT; p = host.parent(p)) above.unshift(p);
  for (const p of above) { if (p.prefix !== null) scope[p.prefix] = p.namespaceURI; else scope[""] = p.namespaceURI ?? ""; for (const a of host.attrNames(p)) if (a === "xmlns" || a.startsWith("xmlns:")) scope[a.slice(6)] = host.attr(p, a); }
  const why = read(d, f, text, scope, { __proto__: null }); if (why !== "") throw fault("SyntaxError", "The provided markup is invalid XML, and therefore cannot be inserted into an XML document.");
  for (const s of host.query(f, "script", true)) host.started.set(s, true); return f;
};
/** The page itself is XML. If it is broken, it stays as it was read: as HTML. */
host.setHook("xml", (text) => {
  let why = ""; const d = host.parseXml(text, "application/xhtml+xml", (w) => { why = w; }); if (why !== "") { host.log("error", why); return; }
  for (const c of childrenOf(document)) host.detach(c);
  for (const c of childrenOf(d)) { host.detach(c); host.insert(document, c, null); host.own(c, document); }
  for (const s of host.byTag(document, "script")) host.started.drop(s);
  infoOf(document).isHtml = false; host.hasXml = true; setPrototypeOf(document, XMLDocument.prototype);
});
class DOMParser { parseFromString(text, type) { if (arguments.length < 2) throw new TypeError(`Failed to execute 'parseFromString' on 'DOMParser': 2 arguments required, but only ${arguments.length} present.`); text = String(text); type = String(type); if (!/^(text\/html|text\/xml|application\/xml|application\/xhtml\+xml|image\/svg\+xml)$/.test(type)) throw new TypeError(`Failed to execute 'parseFromString' on 'DOMParser': The provided value '${type}' is not a valid enum value of type SupportedType.`); return type === "text/html" ? host.newDocument(text, type, true) : host.parseXml(text, type); } }
platform(DOMParser);

// Writing

const VOID = new Set("area base basefont bgsound br col embed frame hr img input keygen link meta param source track wbr".split(" "));
const safe = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"), safeValue = (s) => safe(s).replace(/"/g, "&quot;").replace(/\t/g, "&#9;").replace(/\n/g, "&#xA;").replace(/\r/g, "&#xD;");
/** Which prefixes stand for a namespace: a map from the one to a list of the others. */
const know = (map, ns, prefix) => { map.set(ns, [...map.get(ns) ?? [], prefix]); };
const chosen = (map, ns, wanted) => { const all = map.get(ns); return all === undefined ? null : all.includes(wanted) ? wanted : all[all.length - 1]; };
const write = (n, inherited, known, count) => {
  const k = host.kindOf(n);
  if (k === TEXT) return safe(host.data(n)); if (k === CDATA) return `<![CDATA[${host.data(n)}]]>`; if (k === COMMENT) return `<!--${host.data(n)}-->`; if (k === INSTRUCTION) return `<?${host.name(n)} ${host.data(n)}?>`;
  if (k === DOCTYPE) return `<!DOCTYPE ${host.name(n)}${n.publicId ? ` PUBLIC "${n.publicId}"` : n.systemId ? " SYSTEM" : ""}${n.systemId ? ` "${n.systemId}"` : ""}>`;
  if (k !== ELEMENT) return childrenOf(n).map((c) => write(c, inherited, known, count)).join("");
  const ns = n.namespaceURI, { localName: local, prefix } = n, map = new Map(known), locals = new Map(), attrs = host.attrNames(n).map((a) => [a, host.attrSpace(n, a), host.attr(n, a)]);
  let standard = null, hidesOwn = false, name = local, extra = "";
  for (const [a, space, value] of attrs) if (space === XMLNS) { if (a === "xmlns") standard = value; else { const p = a.slice(6), of = value === "" ? null : value; if (value === XML || map.get(of)?.includes(p)) continue; know(map, of, p); locals.set(p, value); } }
  const invent = (space) => { const p = `ns${count.n++}`; know(map, space, p); return p; };
  if (inherited === ns) { if (standard !== null) hidesOwn = true; if (ns === XML) name = `xml:${local}`; }
  else {
    const found = prefix === "xmlns" ? "xmlns" : prefix === null && standard !== null && standard === (ns ?? "") ? null : chosen(map, ns, prefix);
    if (found !== null) { name = `${found}:${local}`; if (standard !== null && standard !== XML) inherited = standard === "" ? null : standard; }
    else if (prefix !== null) { let p = prefix; if (locals.has(p)) p = invent(ns); else know(map, ns, p); name = `${p}:${local}`; extra = ` xmlns:${p}="${safeValue(ns ?? "")}"`; if (standard !== null) inherited = standard === "" ? null : standard; }
    else { if (standard === null || standard !== (ns ?? "")) { hidesOwn = true; extra = ` xmlns="${safeValue(ns ?? "")}"`; } inherited = ns; }
  }
  let out = `<${name}${extra}`;
  for (const [a, space, value] of attrs) {
    const c = a.indexOf(":"), own = space === null || c < 0 ? null : a.slice(0, c), rest = space === null || c < 0 ? a : a.slice(c + 1); let p = null;
    if (space === XMLNS) { if (value === XML || own === null && hidesOwn || own !== null && !locals.has(rest) && known.get(value === "" ? null : value)?.includes(rest)) continue; if (own !== null) p = "xmlns"; }
    else if (space === XML) p = "xml";
    else if (space !== null) { p = chosen(map, space, own); if (p === null) { if (own !== null && !locals.has(own)) know(map, space, p = own); else p = invent(space); out += ` xmlns:${p}="${safeValue(space)}"`; } }
    out += ` ${p === null ? "" : `${p}:`}${rest}="${safeValue(value)}"`;
  }
  const inside = childrenOf(host.content(n) ?? n);
  if (inside.length === 0) { if (ns !== HTML) return `${out}/>`; if (VOID.has(local)) return `${out} />`; }
  return `${out}>${inside.map((c) => write(c, inherited, map, count)).join("")}</${name}>`;
};
const writeXml = host.writeXml = (n) => write(n, null, new Map([[XML, ["xml"]]]), { n: 1 });
/** What is inside of `e`, as `innerHTML` has it in XML documents. */
host.innerXml = (e) => childrenOf(host.content(e) ?? e).map(writeXml).join("");
class XMLSerializer { serializeToString(n) { if (arguments.length === 0) throw new TypeError("Failed to execute 'serializeToString' on 'XMLSerializer': 1 argument required, but only 0 present."); return writeXml(host.needNode(n, "serializeToString")); } }
platform(XMLSerializer);
})
