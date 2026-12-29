import installExtractor from "./extract.js";

const byId = id => document.getElementById(id);
const editor = byId("editor"), preview = byId("preview"), shot = byId("shot");
const result = byId("result"), copy = byId("copy-result"), sizes = byId("sizes");
const presets = document.querySelectorAll("[data-sample]"), formats = document.querySelectorAll("[data-format]");
const example = `<h1>Two days in Saigon</h1>
<p>Start with <strong>coffee</strong> by the river.</p>
<ul>
  <li>Walk through the book street</li>
  <li>Visit the fine arts museum</li>
</ul>
<a href="https://example.org/saigon">Open the guide</a>`;
let draft = example, sample = "weekly", format = "markdown", samples;
let pending;
const command = byId("command");

// Supply the DOM operations used by src/js/tools/extract.js. Layout and innerText
// come from the visitor's browser. The static examples use the native engine.
const host = {
  name: n => n.localName, kind: n => n.nodeType, data: n => n.data,
  isHtml: (n, ...tags) => tags.includes(n?.localName),
  parentElement: n => n.parentElement, attr: (n, key) => n.getAttribute(key),
  shown: n => n.childNodes, childrenOf: n => Array.from(n.children),
  query: (root, selector) => Array.from(root.querySelectorAll(selector)),
  setHook() {},
};
function initFrame() {
  if (preview.contentDocument?.body?.hasAttribute("inert")) {
    installExtractor(host, preview.contentWindow);
    if (sample === "custom") render();
  }
}
preview.addEventListener("load", initFrame);
initFrame();

// Parse into inert template contents. Only fresh structural nodes and text
// enter the sandbox. No user styles, active content or resource attributes.
const tags = new Set(("main article section header footer aside nav div span p small time h1 h2 h3 h4 h5 h6 " +
  "ul ol li dl dt dd pre code kbd blockquote b strong i em del s u mark sup sub hr br a figure figcaption " +
  "table thead tbody tfoot tr td th caption").split(" "));
function populate(html) {
  const doc = preview.contentDocument;
  doc.body.replaceChildren();
  doc.title = "";
  if (html.length > 50000) throw Error("Try a smaller sample (up to 50,000 characters).");
  const template = document.createElement("template");
  template.innerHTML = html;
  doc.title = template.content.querySelector("title")?.textContent ?? "";
  let count = 0;
  function append(parent, element, depth, inTable) {
    if (depth > 48 || ++count > 3000) throw Error("Try a shorter or less deeply nested fragment.");
    if (element.nodeType === 3) return parent.append(element.data);
    const tag = element.localName;
    if (!tag || /^(script|style|template|noscript|title|svg|math|iframe|object|audio|video)$/.test(tag)) return;
    if (tag === "table" && inTable) throw Error("Try a table without nested tables.");
    if (tags.has(tag)) {
      const node = doc.createElement(tag);
      if (tag === "a") {
        const href = element.getAttribute("href")?.trim();
        if (/^https?:\/\//i.test(href)) node.href = href;
      }
      if (tag === "ol") node.start = element.start;
      node.hidden = element.hasAttribute("hidden");
      parent.append(node);
      parent = node;
    }
    for (const child of element.childNodes) append(parent, child, depth + 1, inTable || tag === "table");
  }
  const fragment = doc.createDocumentFragment();
  for (const element of template.content.childNodes) append(fragment, element, 0, false);
  for (const table of fragment.querySelectorAll("table")) {
    if (table.rows.length > 200 || [...table.rows].some(row => row.cells.length > 64))
      throw Error("Try a table with at most 200 rows and 64 columns.");
  }
  doc.body.append(fragment);
}

const bytes = text => new TextEncoder().encode(text).length;
function render() {
  clearTimeout(pending);
  copy.textContent = "Copy";
  byId("copy-command").textContent = "Copy command";
  copy.disabled = true;
  sizes.textContent = "";
  result.scrollTop = 0;
  const local = sample === "custom";
  command.parentElement.hidden = local;
  if (!local) command.textContent = "cyclops fetch https://jimnguyendev.github.io/cyclops/demo/" + sample + ".html --" + format;
  const input = local ? draft : samples?.[sample]?.html;
  if (input == null || (local && !host.extract)) {
    result.textContent = "Loading…";
    return;
  }
  try {
    if (local) populate(input);
    const text = local ? host.extract(format) : samples[sample][format];
    if (text && format === "markdown") {
      result.replaceChildren();
      for (const line of text.split(/(?<=\n)/)) {
        const span = document.createElement("span");
        span.textContent = line;
        if (line.startsWith("#")) span.className = "heading";
        else if (line.startsWith("[")) span.className = "link";
        result.append(span);
      }
    } else result.textContent = text || (format === "links" ? "No HTTP or HTTPS links found." : "No visible text. Try adding a heading.");
    copy.disabled = !text;
    const from = bytes(input), to = bytes(text);
    const gain = from > to && to ? " · " + Math.round(100 * (1 - to / from)) + "% smaller" : "";
    sizes.textContent = from.toLocaleString("en-US") + " B HTML → " + to.toLocaleString("en-US") + " B" + gain;
  } catch (error) {
    result.textContent = error.message;
  }
}
function showSource(editing) {
  editor.hidden = !editing;
  shot.hidden = editing || sample === "custom";
  preview.hidden = sample !== "custom";
  preview.classList.toggle("behind", editing);
  preview.inert = editing;
  byId("visual").setAttribute("aria-pressed", String(!editing));
  byId("source").setAttribute("aria-pressed", String(editing));
}
function choose(name) {
  sample = name;
  const local = name === "custom";
  for (const button of presets) {
    const active = button.dataset.sample === name;
    button.setAttribute("aria-pressed", String(active));
    if (active && !local) {
      shot.src = button.querySelector("img").src;
      shot.alt = button.textContent + " rendered by Cyclops";
    }
  }
  byId("reset").hidden = byId("clear-draft").hidden = !local;
  for (const ext of ["png", "pdf"]) {
    const link = byId(ext);
    link.hidden = local;
    if (!local) link.href = new URL(name + "." + ext, import.meta.url);
  }
  byId("visual").textContent = local ? "Preview" : "Screenshot";
  byId("origin").textContent = local
    ? "Cyclops extracts locally from your browser’s preview. Basic HTML and absolute web links only. Scripts, styles and external resources are off."
    : "Pre-rendered by " + (samples?.version ?? "Cyclops").replace(/^cyclops/, "Cyclops") + " · 900 × 570 px";
  editor.readOnly = !local;
  editor.value = local ? draft : samples?.[name]?.html ?? "";
  editor.scrollTop = 0;
  showSource(local);
  render();
}
for (const button of presets) button.onclick = () => choose(button.dataset.sample);
for (const button of formats) button.onclick = () => {
  format = button.dataset.format;
  for (const option of formats) option.setAttribute("aria-pressed", String(option === button));
  render();
};
byId("visual").onclick = () => showSource(false);
byId("source").onclick = () => showSource(true);
byId("reset").onclick = () => { draft = example; choose("custom"); };
byId("clear-draft").onclick = () => { draft = ""; choose("custom"); editor.focus(); };
editor.oninput = () => {
  draft = editor.value;
  clearTimeout(pending);
  copy.disabled = true;
  pending = setTimeout(render, 120);
};
function bindCopy(button, target) {
  const label = button.textContent;
  let feedback;
  button.onclick = async () => {
    const value = target.textContent;
    clearTimeout(feedback);
    try {
      await navigator.clipboard.writeText(value);
      if (value !== target.textContent) return;
      button.textContent = "Copied";
    } catch {
      window.getSelection().selectAllChildren(target);
      button.textContent = "Selected";
    }
    feedback = setTimeout(() => { button.textContent = label; }, 1600);
  };
}
bindCopy(copy, result);
bindCopy(byId("copy-command"), command);
try {
  const response = await fetch(new URL("samples.json", import.meta.url));
  if (!response.ok) throw Error();
  samples = await response.json();
  if (sample !== "custom") choose(sample);
} catch {
  if (sample !== "custom") choose("custom");
  for (const button of presets) if (button.dataset.sample !== "custom") button.disabled = true;
  byId("origin").prepend("Samples unavailable. Reload to retry. ");
}
