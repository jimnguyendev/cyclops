// CSS as scripts see it: `element.style`, style sheets, `getComputedStyle` and `matchMedia`.
(function (host, window) {
"use strict";
const { JSON } = host; // not the page's
const { platform, fault, field, changeAttr: setAttr, expose } = host;
const { defineProperty } = Object;
const { document } = window;
const attr = host.attr;

const NAMES = ("accent-color align-content align-items align-self all animation animation-delay animation-direction animation-duration animation-fill-mode animation-iteration-count animation-name animation-play-state animation-timing-function appearance aspect-ratio backdrop-filter backface-visibility background background-attachment background-blend-mode background-clip background-color background-image background-origin background-position background-position-x background-position-y background-repeat background-size block-size border border-bottom border-bottom-color border-bottom-left-radius border-bottom-right-radius border-bottom-style border-bottom-width border-collapse border-color border-image border-image-outset border-image-repeat border-image-slice border-image-source border-image-width border-inline border-left border-left-color border-left-style border-left-width border-radius border-right border-right-color border-right-style border-right-width border-spacing border-style border-top border-top-color border-top-left-radius border-top-right-radius border-top-style border-top-width border-width bottom box-shadow box-sizing break-after break-before break-inside caption-side caret-color clear clip clip-path clip-rule color color-scheme column-count column-fill column-gap column-rule column-span column-width columns contain container container-name container-type content content-visibility counter-increment counter-reset counter-set cursor direction display empty-cells fill fill-opacity fill-rule filter flex flex-basis flex-direction flex-flow flex-grow flex-shrink flex-wrap float font ascent-override descent-override line-gap-override size-adjust unicode-range font-display font-family font-feature-settings font-kerning font-size font-size-adjust font-stretch font-style font-variant font-variation-settings font-weight gap grid grid-area grid-auto-columns grid-auto-flow grid-auto-rows grid-column grid-column-end grid-column-gap grid-column-start grid-gap grid-row grid-row-end grid-row-gap grid-row-start grid-template grid-template-areas grid-template-columns grid-template-rows height hyphens image-rendering inline-size inset inset-block inset-inline isolation justify-content justify-items justify-self left letter-spacing line-break line-height list-style list-style-image list-style-position list-style-type margin margin-block margin-bottom margin-inline margin-inline-end margin-inline-start margin-left margin-right margin-top mask mask-image mask-position mask-repeat mask-size max-block-size max-height max-inline-size max-width min-block-size min-height min-inline-size min-width mix-blend-mode object-fit object-position offset opacity order orphans outline outline-color outline-offset outline-style outline-width overflow overflow-anchor overflow-wrap overflow-x overflow-y overscroll-behavior overscroll-behavior-x overscroll-behavior-y padding padding-block padding-bottom padding-inline padding-inline-end padding-inline-start padding-left padding-right padding-top page page-break-after page-break-before page-break-inside paint-order perspective perspective-origin place-content place-items place-self pointer-events position print-color-adjust quotes resize right rotate row-gap scale scroll-behavior scroll-margin scroll-margin-top scroll-padding scroll-snap-align scroll-snap-type scrollbar-color scrollbar-gutter scrollbar-width shape-outside src stop-color stop-opacity stroke stroke-dasharray stroke-dashoffset stroke-linecap stroke-linejoin stroke-miterlimit stroke-opacity stroke-width tab-size table-layout text-align text-align-last text-anchor text-decoration text-decoration-color text-decoration-line text-decoration-skip-ink text-decoration-style text-decoration-thickness text-indent text-overflow text-rendering text-shadow text-size-adjust text-transform text-underline-offset text-wrap top touch-action transform transform-box transform-origin transform-style transition transition-delay transition-duration transition-property transition-timing-function translate unicode-bidi user-select vector-effect vertical-align view-transition-name visibility white-space widows width will-change word-break word-spacing word-wrap writing-mode z-index zoom").split(" ");
NAMES.push("transition-behavior"); NAMES.sort();
const PREFIXED = "animation animation-delay animation-duration animation-name appearance backdrop-filter box-orient box-shadow box-sizing filter flex font-smoothing line-clamp overflow-scrolling perspective tap-highlight-color text-fill-color text-size-adjust text-stroke touch-callout transform transform-origin transition transition-duration transition-property user-drag user-select".split(" ").map((n) => "-webkit-" + n);
const KNOWN = new Set([...NAMES, ...PREFIXED]);
const SIDES = ["top", "right", "bottom", "left"], CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"];
/** Shorthands that set one value for each side, and the names of those. */
const BOXES = { margin: SIDES.map((s) => "margin-" + s), padding: SIDES.map((s) => "padding-" + s), inset: SIDES, "border-width": SIDES.map((s) => `border-${s}-width`), "border-style": SIDES.map((s) => `border-${s}-style`), "border-color": SIDES.map((s) => `border-${s}-color`), "border-radius": CORNERS.map((c) => `border-${c}-radius`) };
const PAIRS = { overflow: ["overflow-x", "overflow-y"], gap: ["row-gap", "column-gap"], "place-content": ["align-content", "justify-content"], "place-items": ["align-items", "justify-items"], "place-self": ["align-self", "justify-self"], "overscroll-behavior": ["overscroll-behavior-x", "overscroll-behavior-y"], "margin-inline": ["margin-left", "margin-right"], "padding-inline": ["padding-left", "padding-right"], "margin-block": ["margin-top", "margin-bottom"], "padding-block": ["padding-top", "padding-bottom"], "inset-block": ["top", "bottom"], "inset-inline": ["left", "right"] };
const ALIASES = { "page-break-before": "break-before", "page-break-after": "break-after", "page-break-inside": "break-inside", "-webkit-print-color-adjust": "print-color-adjust", "color-adjust": "print-color-adjust", "grid-gap": "gap", "grid-row-gap": "row-gap", "grid-column-gap": "column-gap", "word-wrap": "overflow-wrap", "-webkit-transform": "transform", "-webkit-transition": "transition", "-webkit-user-select": "user-select", "-webkit-box-sizing": "box-sizing", "-webkit-appearance": "appearance", "-webkit-box-shadow": "box-shadow", "-webkit-background-clip": "background-clip", "-webkit-background-origin": "background-origin", "-webkit-background-size": "background-size", "-webkit-filter": "filter", "-webkit-backdrop-filter": "backdrop-filter", "-webkit-animation": "animation", "-webkit-mask": "mask", "-webkit-mask-image": "mask-image", "-webkit-mask-size": "mask-size", "-webkit-mask-position": "mask-position", "-webkit-mask-repeat": "mask-repeat", "margin-inline-start": "margin-left", "margin-inline-end": "margin-right", "padding-inline-start": "padding-left", "padding-inline-end": "padding-right", "inline-size": "width", "block-size": "height", "inset-block-start": "top", "inset-block-end": "bottom", "inset-inline-start": "left", "inset-inline-end": "right", "min-inline-size": "min-width", "max-inline-size": "max-width", "min-block-size": "min-height", "max-block-size": "max-height", "border-start-start-radius": "border-top-left-radius", "border-start-end-radius": "border-top-right-radius", "border-end-start-radius": "border-bottom-left-radius", "border-end-end-radius": "border-bottom-right-radius", "scroll-margin-block-start": "scroll-margin-top" };
for (const n of NAMES) if (/^(animation|transition)(-|$)/.test(n)) ALIASES["-webkit-" + n] = n;
for (const [way, side] of [["inline-start", "left"], ["inline-end", "right"], ["block-start", "top"], ["block-end", "bottom"]]) for (const part of ["", "-width", "-style", "-color"]) { ALIASES[`border-${way}${part}`] = `border-${side}${part}`; }
/** Names that mean another side where text runs to the left. What they say there has `-rtl-` before the name of that side. */
const TURNS = /^(margin|padding|inset|border)-inline(-start|-end|-width|-style|-color)?(-width|-style|-color)?$|^border-(start|end)-(start|end)-radius$/, TWIN = "-rtl-"; let hasTwins = false;
const flipped = (n) => n.replace(/left|right/, (s) => s === "left" ? "right" : "left");
const BOTH = /^border-(inline|block)(-width|-style|-color)?$/;
const STYLES = "none|hidden|dotted|dashed|solid|double|groove|ridge|inset|outset", IS_LENGTH = /^[+-]?(\d+\.?\d*|\.\d+)(px|em|rem|ex|ch|vh|vw|vmin|vmax|dvh|svh|lvh|dvw|cqw|cqh|cqi|cqb|cqmin|cqmax|pt|pc|cm|mm|in|q|fr|%)?$/i, FUNCTION = /^(calc|min|max|clamp|round|mod|rem|abs|sign|sin|cos|tan|asin|acos|atan|atan2|pow|sqrt|hypot|log|exp|var|env|fit-content|minmax)\(/i;
/** A value that is one piece of arithmetic, and what it may be worked out for: properties that are a plain number, an angle or a time. */
const WORKED = /^(round|mod|rem|abs|sign|sin|cos|tan|asin|acos|atan|atan2|pow|sqrt|hypot|log|exp)\(/i, MATH = /^(calc|min|max|clamp|round|mod|rem|abs|sign|sin|cos|tan|asin|acos|atan|atan2|pow|sqrt|hypot|log|exp)\(/i, NUMBERS = { "z-index": "", order: "", opacity: "", "flex-grow": "", "flex-shrink": "", "font-weight": "", scale: "", rotate: "deg", "transition-delay": "s", "transition-duration": "s", "animation-delay": "s", "animation-duration": "s" };
/** Splits at spaces (or commas), but not inside brackets or quotes. */
const split = (text, by = " ") => host.splitCss(text, by);

// Colours

const COLORS = {}; for (const w of "aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc bisque:ffe4c4 black:000000 blanchedalmond:ffebcd blue:0000ff blueviolet:8a2be2 brown:a52a2a burlywood:deb887 cadetblue:5f9ea0 chartreuse:7fff00 chocolate:d2691e coral:ff7f50 cornflowerblue:6495ed cornsilk:fff8dc crimson:dc143c cyan:00ffff darkblue:00008b darkcyan:008b8b darkgoldenrod:b8860b darkgray:a9a9a9 darkgreen:006400 darkgrey:a9a9a9 darkkhaki:bdb76b darkmagenta:8b008b darkolivegreen:556b2f darkorange:ff8c00 darkorchid:9932cc darkred:8b0000 darksalmon:e9967a darkseagreen:8fbc8f darkslateblue:483d8b darkslategray:2f4f4f darkslategrey:2f4f4f darkturquoise:00ced1 darkviolet:9400d3 deeppink:ff1493 deepskyblue:00bfff dimgray:696969 dimgrey:696969 dodgerblue:1e90ff firebrick:b22222 floralwhite:fffaf0 forestgreen:228b22 fuchsia:ff00ff gainsboro:dcdcdc ghostwhite:f8f8ff gold:ffd700 goldenrod:daa520 gray:808080 green:008000 greenyellow:adff2f grey:808080 honeydew:f0fff0 hotpink:ff69b4 indianred:cd5c5c indigo:4b0082 ivory:fffff0 khaki:f0e68c lavender:e6e6fa lavenderblush:fff0f5 lawngreen:7cfc00 lemonchiffon:fffacd lightblue:add8e6 lightcoral:f08080 lightcyan:e0ffff lightgoldenrodyellow:fafad2 lightgray:d3d3d3 lightgreen:90ee90 lightgrey:d3d3d3 lightpink:ffb6c1 lightsalmon:ffa07a lightseagreen:20b2aa lightskyblue:87cefa lightslategray:778899 lightslategrey:778899 lightsteelblue:b0c4de lightyellow:ffffe0 lime:00ff00 limegreen:32cd32 linen:faf0e6 magenta:ff00ff maroon:800000 mediumaquamarine:66cdaa mediumblue:0000cd mediumorchid:ba55d3 mediumpurple:9370db mediumseagreen:3cb371 mediumslateblue:7b68ee mediumspringgreen:00fa9a mediumturquoise:48d1cc mediumvioletred:c71585 midnightblue:191970 mintcream:f5fffa mistyrose:ffe4e1 moccasin:ffe4b5 navajowhite:ffdead navy:000080 oldlace:fdf5e6 olive:808000 olivedrab:6b8e23 orange:ffa500 orangered:ff4500 orchid:da70d6 palegoldenrod:eee8aa palegreen:98fb98 paleturquoise:afeeee palevioletred:db7093 papayawhip:ffefd5 peachpuff:ffdab9 peru:cd853f pink:ffc0cb plum:dda0dd powderblue:b0e0e6 purple:800080 rebeccapurple:663399 red:ff0000 rosybrown:bc8f8f royalblue:4169e1 saddlebrown:8b4513 salmon:fa8072 sandybrown:f4a460 seagreen:2e8b57 seashell:fff5ee sienna:a0522d silver:c0c0c0 skyblue:87ceeb slateblue:6a5acd slategray:708090 slategrey:708090 snow:fffafa springgreen:00ff7f steelblue:4682b4 tan:d2b48c teal:008080 thistle:d8bfd8 tomato:ff6347 turquoise:40e0d0 violet:ee82ee wheat:f5deb3 white:ffffff whitesmoke:f5f5f5 yellow:ffff00 yellowgreen:9acd32".split(" ")) { const [n, hex] = w.split(":"); COLORS[n] = hex; }
/** `#f00`, `hsl(...)` and so on as `rgb(255, 0, 0)`; `null` if this is no colour. Names stay names in `style`. */
const colorOf = (text) => {
  const t = text.toLowerCase(), hex = COLORS[t] ?? (/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(t)?.[1]);
  const show = (r, g, b, a = 1) => a >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${+Math.max(a, 0).toFixed(3)})`;
  if (t === "transparent") return "rgba(0, 0, 0, 0)";
  if (t.startsWith("light-dark(")) { const both = split(t.slice(11, -1), ",").map((x) => x.trim()); return both.length === 2 && both.every((x) => x === "currentcolor" || colorOf(x) !== null) ? t : null; }
  if (hex) { const h = hex.length < 6 ? [...hex].map((c) => c + c).join("") : hex, n = (i) => parseInt(h.slice(i, i + 2), 16); return show(n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1); }
  const m = /^(rgb|hsl)a?\(([^()]*)\)$/.exec(t);
  if (m === null || /^\s*from\b/.test(m[2])) return /^(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(.*\)$/.test(t) && host.colorParts(t, "black") !== null || /^(canvas|canvastext|linktext|buttonface|buttontext|field|fieldtext|graytext|highlight|highlighttext|activetext)$/.test(t) ? t : null;
  const p = m[2].split(/[\s,/]+/).filter(Boolean); if (p.length < 3 || p.length > 4) return null;
  const a = p[3] === undefined ? 1 : p[3].endsWith("%") ? parseFloat(p[3]) / 100 : +p[3];
  if (m[1] === "rgb") { const v = p.slice(0, 3).map((x) => Math.min(255, Math.max(0, Math.round(x.endsWith("%") ? parseFloat(x) * 2.55 : +x)))); return v.some(Number.isNaN) || Number.isNaN(a) ? null : show(...v, a); }
  const h = ((parseFloat(p[0]) % 360) + 360) % 360, s = parseFloat(p[1]) / 100, l = parseFloat(p[2]) / 100, f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return Number.isNaN(h + s + l) ? null : show(f(0), f(8), f(4), a);
};
host.colorOf = colorOf;
/** A colour as `getComputedStyle` gives it: `rgb(...)` for the old ways of writing one, else the space it was made in. `current`: what `currentcolor` is. */
const computedColor = (text, current) => {
  const found = host.colorParts(text.toLowerCase(), current); if (found === null) return null;
  const [head, ...values] = found, a = values[3], show = (n) => Number.isNaN(n) ? "none" : Number.isFinite(n) ? String(+n.toFixed(6)) : `calc(${n < 0 ? "-" : ""}infinity)`;
  if (head === "") { const [r, g, b] = values.map((n) => Math.min(255, Math.max(0, Math.round(n * 255 + 1e-7)))); return a >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${+Math.max(a, 0).toFixed(3)})`; }
  return `${head}${head.startsWith("color(") ? " " : ""}${values.slice(0, 3).map(show).join(" ")}${a >= 1 ? "" : ` / ${show(a)}`})`;
};

// Declarations: `color: red; margin: 0 auto !important`

const WIDE = /^(inherit|initial|unset|revert|revert-layer)$/i;
const DISPLAYS = /^(none|block|inline|inline-block|flex|inline-flex|grid|inline-grid|table|inline-table|table-row|table-cell|table-row-group|table-header-group|table-footer-group|table-column|table-column-group|table-caption|list-item|contents|flow-root|run-in|ruby|ruby-text|-webkit-box|-webkit-inline-box|-ms-flexbox|-webkit-flex|math|block flow|inline flow-root)$/i;
const LENGTHS = new Set(["width", "height", "min-width", "min-height", "max-width", "max-height", "top", "right", "bottom", "left", ...BOXES.margin, ...BOXES.padding, "font-size", "row-gap", "column-gap", "flex-basis"]);
/** The value as it is stored, or `null` if this property cannot have it. */
const accept = (name, value) => {
  if (WIDE.test(value)) return value.toLowerCase();
  if (/\bvar\(/i.test(value)) return value;
  if (name === "all") return null;
  // Arithmetic that comes to nothing, as `round()` does, is no value.
  if (WORKED.test(value) && lengthOf(value, 100, 16) === null) return null;
  if (name === "color" || name.endsWith("-color") || name === "fill" || name === "stroke") { if (/^(currentcolor|auto|none|url\(.*\))$/i.test(value)) return value.toLowerCase(); const c = colorOf(value); return c === null ? null : COLORS[value.toLowerCase()] !== undefined || value.toLowerCase() === "transparent" ? value.toLowerCase() : c; }
  if (name === "display") return DISPLAYS.test(value) ? value.toLowerCase() : null;
  if (name === "opacity") return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?%?$/i.test(value) ? (value.endsWith("%") ? value : String(+value)) : FUNCTION.test(value) ? value : null;
  if (name === "z-index" || name === "order") return /^[+-]?\d+$/.test(value) || value === "auto" || FUNCTION.test(value) ? value : null;
  if (name === "position") return /^(static|relative|absolute|fixed|sticky|-webkit-sticky)$/i.test(value) ? value.toLowerCase() : null;
  if (/^(transition|animation)-(duration|delay)$/.test(name)) return split(value, ",").every((x) => IS_TIME.test(x = x.trim()) && !(name.endsWith("duration") && x[0] === "-") || /^calc\(/i.test(x) || x === "auto" && name === "animation-duration") ? value.toLowerCase() : null;
  if (name === "container-type") return /^(normal|scroll-state|(inline-size|size)(\s+scroll-state)?|scroll-state\s+(inline-size|size))$/i.test(value) ? value.toLowerCase() : null;
  if (name === "container-name") return /^none$/i.test(value) ? "none" : split(value).every((x) => /^-?[a-z_\u0080-\uffff\\-][^\s()"',]*$/i.test(x) && !/^(none|and|or|not|default|inherit|initial|unset|revert|revert-layer)$/i.test(x)) ? value.replace(/\s+/g, " ") : null;
  if (name === "visibility") return /^(visible|hidden|collapse)$/i.test(value) ? value.toLowerCase() : null;
  if (LENGTHS.has(name)) { if (FUNCTION.test(value)) return value; if (/^[a-z-]+$/i.test(value)) return /^-moz-/i.test(value) ? null : value.toLowerCase(); const m = IS_LENGTH.exec(value); if (m === null || (m[2] === undefined && +m[1] !== 0)) return null; if (/^-/.test(value) && !/^(margin|top|right|bottom|left)/.test(name)) return null; const n = String(+value.slice(0, value.length - (m[2] ?? "").length)); return n + (m[2] === undefined ? "px" : m[2].toLowerCase()); }
  return value;
};
/** What a shorthand with parts of different kinds sets. */
const LONG = { container: ["container-name", "container-type"], background: ["background-color", "background-image", "background-rest"], flex: ["flex-grow", "flex-shrink", "flex-basis"], "flex-flow": ["flex-direction", "flex-wrap"], "grid-column": ["grid-column-start", "grid-column-end"], "grid-row": ["grid-row-start", "grid-row-end"], "grid-area": ["grid-row-start", "grid-column-start", "grid-row-end", "grid-column-end"], "grid-template": ["grid-template-rows", "grid-template-columns", "grid-template-areas"], grid: ["grid-template-rows", "grid-template-columns", "grid-template-areas", "grid-auto-flow", "grid-auto-rows", "grid-auto-columns"], font: ["font-style", "font-weight", "font-size", "line-height", "font-family"], "list-style": ["list-style-type", "list-style-position", "list-style-image"], "text-decoration": ["text-decoration-line", "text-decoration-style", "text-decoration-color", "text-decoration-thickness"], outline: ["outline-width", "outline-style", "outline-color"], transition: ["property", "duration", "timing-function", "delay", "behavior"].map((n) => "transition-" + n), animation: ["duration", "timing-function", "delay", "iteration-count", "direction", "fill-mode", "play-state", "name"].map((n) => "animation-" + n), border: SIDES.flatMap((s) => [`border-${s}-width`, `border-${s}-style`, `border-${s}-color`]) };
for (const s of SIDES) LONG["border-" + s] = ["width", "style", "color"].map((k) => `border-${s}-${k}`);
const FONT = /^((?:(?:normal|italic|oblique|small-caps|bold|bolder|lighter|[1-9]\d\d|(?:ultra-|extra-|semi-)?(?:condensed|expanded))\s+)*)((?:x{1,3}-)?(?:small|large)|medium|smaller|larger|[+]?[\d.]+(?:[a-z]+|%)|0|(?:calc|min|max|clamp)\((?:[^()]|\([^()]*\))*\))(?:\s*\/\s*([^\s,]+))?\s+(\S[^]*)$/i;
const IS_TIME = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?m?s$/i, IS_EASE = /^(ease|linear|ease-in|ease-out|ease-in-out|step-start|step-end)$|^(cubic-bezier|steps|linear)\(/i, STILL = { "transition-property": "all", "transition-behavior": "normal", "animation-iteration-count": "1", "animation-direction": "normal", "animation-fill-mode": "none", "animation-play-state": "running", "animation-name": "none" };
const stillOf = (name) => STILL[name] ?? (name.endsWith("function") ? "ease" : "0s");
/** `transition` and `animation`: a list, and in each item the words in nearly any order. */
const timesOf = (name, value) => {
  const lists = LONG[name].map(() => []), items = split(value, ",");
  for (const item of items) {
    const found = {}, put = (n, x) => { if (found[n] !== undefined) return false; found[n] = x; return true; };
    for (const x of split(item.trim())) {
      const w = x.toLowerCase(); let ok;
      if (IS_TIME.test(w) || /^calc\(/.test(w)) ok = !(found.duration === undefined && w[0] === "-") && (put("duration", w) || put("delay", w));
      else if (IS_EASE.test(w)) ok = put("timing-function", w);
      else if (name === "transition") ok = /^(normal|allow-discrete)$/.test(w) ? put("behavior", w) : /^-{0,2}[a-z_][\w-]*$/i.test(x) && !(w === "none" && items.length > 1) && put("property", x.startsWith("--") ? x : ALIASES[w] ?? w);
      else ok = /^(infinite|[+]?(\d+\.?\d*|\.\d+))$/.test(w) && put("iteration-count", w) || /^(normal|reverse|alternate|alternate-reverse)$/.test(w) && put("direction", w) || /^(none|forwards|backwards|both)$/.test(w) && put("fill-mode", w) || /^(running|paused)$/.test(w) && put("play-state", w) || !/^[+-]?[\d.]/.test(x) && put("name", x);
      if (!ok) return null;
    }
    LONG[name].forEach((n, i) => lists[i].push(found[n.slice(name.length + 1)] ?? stillOf(n)));
  }
  return items.length === 0 ? null : LONG[name].map((n, i) => [n, lists[i].join(", ")]);
};
/** The other way: `null` if the lists are not of the same length. */
const timesText = (name, lists) => {
  const l = lists.map((x) => split(x, ",").map((y) => y.trim())), n = l.at(name === "transition" ? 0 : -1).length; if (l.some((x) => x.length !== n)) return null;
  return l[0].map((_, i) => { const out = []; LONG[name].forEach((p, k) => { const v = l[k][i]; if (v !== stillOf(p) || p.endsWith("duration") && l[LONG[name].indexOf(name + "-delay")][i] !== "0s") out.push(v); }); return out.join(" ") || (name === "transition" ? "all" : "none"); }).join(", ");
};
const parts = (name, value) => {
  const v = split(value);
  if (name === "transition" || name === "animation") return timesOf(name, value);
  if (name === "font") { if (/^(caption|icon|menu|message-box|small-caption|status-bar)$/i.test(value)) return [["font-style", "normal"], ["font-weight", "400"], ["font-size", "13px"], ["line-height", "normal"], ["font-family", "system-ui"]]; const m = FONT.exec(value); if (m === null) return null; const w = /\b(bold|bolder|lighter|[1-9]\d\d)\b/i.exec(m[1]); return [["font-style", /\b(italic|oblique)\b/i.exec(m[1])?.[1] ?? "normal"], ["font-weight", w?.[1] ?? "400"], ["font-size", m[2]], ["line-height", m[3] ?? "normal"], ["font-family", m[4]]]; }
  if (name === "list-style") { const place = v.find((x) => /^(inside|outside)$/i.test(x)), image = v.find((x) => /^(url|.*gradient)\(/i.test(x)), type = v.find((x) => x !== place && x !== image); return [["list-style-type", type ?? "disc"], ["list-style-position", place ?? "outside"], ["list-style-image", image ?? "none"]]; }
  if (name === "text-decoration") { const lines = v.filter((x) => /^(none|underline|overline|line-through|blink)$/i.test(x)), style = v.find((x) => /^(solid|double|dotted|dashed|wavy)$/i.test(x)), color = v.find((x) => /^currentcolor$/i.test(x) || colorOf(x) !== null); return [["text-decoration-line", lines.join(" ") || "none"], ["text-decoration-style", style ?? "solid"], ["text-decoration-color", color ?? "currentcolor"], ["text-decoration-thickness", v.find((x) => /^(auto|from-font|[-+.\d].*|(calc|min|max|clamp)\(.*)$/i.test(x)) ?? "auto"]]; }
  if (BOXES[name]) { if (name === "border-radius") { const r = split(value, "/")[0]; return parts4(BOXES[name], split(r)); } return v.length > 4 || v.length === 0 ? null : parts4(BOXES[name], v); }
  if (PAIRS[name]) return v.length > 2 || v.length === 0 ? null : [[PAIRS[name][0], v[0]], [PAIRS[name][1], v[1] ?? v[0]]];
  if (/^border(-(top|right|bottom|left))?$|^outline$/.test(name)) { let width = "medium", style = "none", color = "currentcolor"; for (const x of v) { if (new RegExp(`^(${STYLES})$`, "i").test(x)) style = x; else if (IS_LENGTH.test(x) && !/^[-+]?(\d*[1-9]\d*\.?\d*|\d*\.\d*[1-9]\d*)$/.test(x) || /^(thin|medium|thick)$/.test(x) || FUNCTION.test(x)) width = x; else if (/^currentcolor$/i.test(x) || colorOf(x) !== null) color = x; else if (!WIDE.test(x)) return null; } const sides = name === "border" ? SIDES.map((s) => "border-" + s) : [name]; return sides.flatMap((s) => [[s + "-width", width === "0" ? "0px" : width], [s + "-style", style], [s + "-color", accept("color", color) ?? color]]); }
  if (name === "background") { const color = v.find((x) => colorOf(x) !== null), image = v.filter((x) => /^(url|.*gradient|image-set)\(/.test(x)).join(" "); return [["background-color", color === undefined ? "initial" : accept("color", color)], ["background-image", image || "initial"], ["background-rest", v.filter((x) => x !== color && !/^(url|.*gradient|image-set)\(/.test(x) && x !== "none").join(" ") || "initial"]]; }
  if (name === "flex") { if (/^none$/i.test(value)) return [["flex-grow", "0"], ["flex-shrink", "0"], ["flex-basis", "auto"]]; if (/^auto$/i.test(value)) return [["flex-grow", "1"], ["flex-shrink", "1"], ["flex-basis", "auto"]]; const n = v.filter((x) => /^[\d.]+$/.test(x)), b = v.find((x) => !/^[\d.]+$/.test(x)); return [["flex-grow", n[0] ?? "1"], ["flex-shrink", n[1] ?? "1"], ["flex-basis", b ?? "0%"]]; }
  if (/^grid-(area|row|column)$/.test(name)) { const p = split(value, "/").map((x) => x.trim()), same = (x) => /^(?!auto$|span\b)[a-z_-][\w-]*$/i.test(x) ? x : "auto", n = LONG[name].length; if (p.length > n || p.length === 0) return null; if (n === 2) return [[LONG[name][0], p[0]], [LONG[name][1], p[1] ?? same(p[0])]]; const c = p[1] ?? same(p[0]); return [[LONG[name][0], p[0]], [LONG[name][1], c], [LONG[name][2], p[2] ?? same(p[0])], [LONG[name][3], p[3] ?? same(c)]]; }
  if (name === "grid-template" || name === "grid") return gridOf(name, value);
  if (name === "container") { const p = split(value, "/").map((x) => x.trim()); return p.length === 0 || p.length > 2 ? null : [["container-name", p[0]], ["container-type", p[1] ?? "normal"]]; }
  if (name === "flex-flow") return [["flex-direction", v.find((x) => /row|column/.test(x)) ?? "row"], ["flex-wrap", v.find((x) => /wrap/.test(x)) ?? "nowrap"]];
  return undefined;
};
/** `grid-template` and `grid`: rows, `/`, columns, with the names of areas among the rows. */
const gridOf = (name, value) => {
  const sides = split(value, "/").map((x) => x.trim()), rows = sides[0] === "none" ? "none" : sides[0], columns = sides[1] ?? "none", rest = name === "grid" ? (flow, r = "auto", c = "auto") => [["grid-auto-flow", flow], ["grid-auto-rows", r], ["grid-auto-columns", c]] : () => [];
  if (sides.length > 2 || rows === undefined) return null;
  if (name === "grid") for (const [i, way] of [[0, "row"], [1, "column"]]) if (/\bauto-flow\b/.test(sides[i] ?? "")) { const size = sides[i].replace(/\b(auto-flow|dense)\b/g, "").trim() || "auto", dense = /\bdense\b/.test(sides[i]) ? " dense" : ""; return [["grid-template-rows", i === 0 ? "none" : rows], ["grid-template-columns", i === 0 ? columns : "none"], ["grid-template-areas", "none"], ...rest(way + dense, i === 0 ? size : "auto", i === 1 ? size : "auto")]; }
  if (!/["']/.test(rows)) return [["grid-template-rows", rows], ["grid-template-columns", columns], ["grid-template-areas", "none"], ...rest("row")];
  const areas = [], sizes = []; let open = false;
  for (const x of split(rows)) if (/^["']/.test(x)) { if (open) sizes.push("auto"); areas.push('"' + x.slice(1, -1).trim() + '"'); open = true; } else { sizes.push(x); if (!x.startsWith("[")) open = false; }
  if (open) sizes.push("auto");
  return [["grid-template-rows", sizes.join(" ")], ["grid-template-columns", columns], ["grid-template-areas", areas.join(" ")], ...rest("row")];
};
const parts4 = (names, v) => [[names[0], v[0]], [names[1], v[1] ?? v[0]], [names[2], v[2] ?? v[0]], [names[3], v[3] ?? v[1] ?? v[0]]];
/** In old pages these take a length without a unit. `isLoose`: what is read now belongs to such a page. */
const BARE = /^((margin|padding)(-(top|right|bottom|left))?|border(-(top|right|bottom|left))?-width|border-spacing|(min-|max-)?(width|height)|top|right|bottom|left|font-size|letter-spacing|word-spacing|text-indent|vertical-align|background-position)$/;
let isLoose = false;
const loosely = (node, f) => { const before = isLoose; isLoose = host.isQuirky(node); try { return f(); } finally { isLoose = before; } };
/** Reads declarations into a map: name -> { value, important }. */
const readBlock = (text) => { const out = new Map(); if (text.includes("/*")) text = text.replace(/\/\*[\s\S]*?\*\//g, ""); for (const d of split(text, ";")) { const colon = d.indexOf(":"); if (colon <= 0) continue; let value = d.slice(colon + 1).trim(), important = false; const m = /\s*!\s*important$/i.exec(value); if (m !== null) { important = true; value = value.slice(0, m.index); } isReading = true; try { put(out, d.slice(0, colon).trim(), value, important); } finally { isReading = false; } } return out; };
/** While a block is read, what is not `!important` stays behind what was: a script may put anything in its place. */
let isReading = false;
const isFirm = (map, n, important) => isReading && !important && map.get(n)?.important === true;
const put = (map, name, value, important, isPlain = false) => {
  if (!isPlain && !name.startsWith("--") && name.includes("-")) {
    const own = name.toLowerCase(), both = BOTH.exec(own);
    if (both !== null) {
      // One value for both sides, or one for each.
      const two = both[2] === undefined ? [value] : split(value), ends = [`border-${both[1]}-start${both[2] ?? ""}`, `border-${both[1]}-end${both[2] ?? ""}`]; if (two.length > 2) return false;
      const a = put(map, ends[0], two[0] ?? "", important), b = put(map, ends[1], two[1] ?? two[0] ?? "", important); return a || b;
    }
    if (TURNS.test(own)) {
      const sides = new Map(); if (!put(sides, own, value, important, true)) return false; hasTwins = true;
      for (const [n, v] of sides) { const twin = TWIN + n; if (!map.has(twin)) map.set(twin, map.get(n) ?? { value: "-keep", important: false }); }
      for (const [n, v] of sides) for (const name of [n, TWIN + flipped(n)]) if (!isFirm(map, name, important)) map.set(name, v);
      return true;
    }
  }
  if (!name.startsWith("--")) { name = name.toLowerCase(); name = ALIASES[name] ?? name; if (!KNOWN.has(name)) return false; }
  else { if (isFirm(map, name, important)) return false; map.delete(name); map.set(name, { value, important }); return true; }
  if (value === "") return false;
  if (isLoose && BARE.test(name) && !value.includes("(")) value = value.replace(/(^|\s)([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)(?=\s|$)/gi, (all, a, n) => Number(n) === 0 ? all : `${a}${n}px`);
  const wide = WIDE.test(value) || /\bvar\(/i.test(value), list = wide ? (BOXES[name] ?? PAIRS[name] ?? LONG[name])?.map((n) => [n, value]) : parts(name, value);
  if (list === null) return false;
  if (list === undefined) { const v = accept(name, value); if (v === null) return false; if (map.has(name)) { const old = map.get(name); if (old.value === v && old.important === important && !map.has(TWIN + name)) return false; } settle(map, name, v, important); return true; }
  // With a variable in it, a shorthand is cut into its parts when it is used, see `piece` in values.blood.
  const checked = list.map(([n, v]) => [n, wide || v === "initial" ? v : accept(n, v)]);
  if (checked.some((x) => x[1] === null)) return false;
  for (const [n, v] of checked) if (v !== "") settle(map, n, v, important);
  return true;
};
const settle = (map, name, value, important) => {
  const twin = hasTwins ? map.get(TWIN + name) : undefined;
  if (isFirm(map, name, important)) { if (twin !== undefined && !twin.important) map.set(TWIN + name, { value, important }); return; }
  // The value for text that runs to the left is this one too, unless that was firm.
  if (twin !== undefined && !isFirm(map, TWIN + name, important)) map.delete(TWIN + name);
  map.set(name, { value, important });
};
const shortBox = (v) => v[3] !== v[1] ? v.join(" ") : v[2] !== v[0] ? v.slice(0, 3).join(" ") : v[1] !== v[0] ? v.slice(0, 2).join(" ") : v[0];
/** A shorthand that was set in one piece, because it has a variable in it or is a word like `inherit`. */
const wholeOf = (map, name) => { const names = LONG[name], v = map.get(names?.[0])?.value; return v !== undefined && (WIDE.test(v) || /\bvar\(/i.test(v)) && names.every((n) => map.get(n)?.value === v) ? v : undefined; };
const containerText = ([name, type]) => name === undefined || type === undefined ? "" : type === "normal" ? name : `${name} / ${type}`;
const read = (map, name) => {
  const own = map.get(name);
  if (own !== undefined) return own.value;
  const whole = wholeOf(map, name); if (whole !== undefined) return whole;
  const names = BOXES[name] ?? PAIRS[name];
  if (names !== undefined) { const v = names.map((n) => map.get(n)?.value); return v.includes(undefined) ? "" : v.length === 4 ? shortBox(v) : v[0] === v[1] ? v[0] : v.join(" "); }
  if (name === "border") { const s = SIDES.map((x) => read(map, "border-" + x)); return s.every((x) => x === s[0]) ? s[0] : ""; }
  if (/^border-(top|right|bottom|left)$|^outline$/.test(name)) { const w = map.get(name + "-width")?.value, s = map.get(name + "-style")?.value, c = map.get(name + "-color")?.value; if (w === undefined || s === undefined || c === undefined) return ""; return [w === "medium" ? "" : w, s === "none" ? "" : s, c === "currentcolor" ? "" : c].filter(Boolean).join(" ") || "none"; }
  if (name === "background") { const c = map.get("background-color")?.value, i = map.get("background-image")?.value, r = map.get("background-rest")?.value; return [i === "initial" ? "" : i, r === "initial" ? "" : r, c === "initial" ? "" : c].filter(Boolean).join(" ") || (i && c ? "none" : ""); }
  if (name === "font") { const [style, weight, size, line, family] = LONG.font.map((n) => map.get(n)?.value); return size === undefined || family === undefined ? "" : [style === "normal" ? "" : style, weight === "400" ? "" : weight, line === "normal" || line === undefined ? size : `${size} / ${line}`, family].filter(Boolean).join(" "); }
  if (name === "text-decoration") { const [line, style, color, thick] = LONG[name].map((n) => map.get(n)?.value); return line === undefined ? "" : [line, thick === "auto" ? "" : thick, style === "solid" ? "" : style, color === "currentcolor" ? "" : color].filter(Boolean).join(" "); }
  if (name === "list-style") { const [type, place, image] = LONG[name].map((n) => map.get(n)?.value); return type === undefined ? "" : [place === "outside" ? "" : place, image === "none" ? "" : image, type].filter(Boolean).join(" "); }
  if (/^grid-(area|row|column)$/.test(name)) { const v = LONG[name].map((n) => map.get(n)?.value); if (v.includes(undefined)) return ""; while (v.length > 1 && (v.at(-1) === "auto" || v.at(-1) === v[v.length > 2 ? v.length - 3 : 0]) && !/^(\d|span)/.test(v.at(-1))) v.pop(); return v.join(" / "); }
  if (name === "grid-template") { const [r, c, a] = LONG[name].map((n) => map.get(n)?.value); if (r === undefined || c === undefined) return ""; if (a === undefined || a === "none") return `${r} / ${c}`; const sizes = split(r); return split(a).map((x, i) => sizes[i] === undefined || sizes[i] === "auto" ? x : `${x} ${sizes[i]}`).join(" ") + (c === "none" ? "" : ` / ${c}`); }
  if (name === "transition" || name === "animation") { const v = LONG[name].map((n) => map.get(n)?.value); return v.includes(undefined) || v.some((x) => WIDE.test(x)) ? "" : timesText(name, v) ?? ""; }
  if (name === "container") return containerText(LONG[name].map((n) => map.get(n)?.value));
  if (name === "flex") { const g = map.get("flex-grow")?.value; return g === undefined || !map.has("flex-basis") ? "" : `${g} ${map.get("flex-shrink")?.value ?? 1} ${map.get("flex-basis").value}`; }
  return "";
};
/** Text again. Sides that were set together are written as one shorthand, like browsers do. */
const LOGICAL = [[/^(margin|padding)-(left|right)$/, (m) => `${m[1]}-inline-${ENDS[m[2]]}`], [/^(left|right)$/, (m) => `inset-inline-${ENDS[m[1]]}`], [/^border-(left|right)-(width|style|color)$/, (m) => `border-inline-${ENDS[m[1]]}-${m[2]}`], [/^border-(top|bottom)-(left|right)-radius$/, (m) => `border-${ENDS[m[1]]}-${ENDS[m[2]]}-radius`]], ENDS = { left: "start", right: "end", top: "start", bottom: "end" };
/** The same with the names that the page has used, where a side depends on the direction of the text. Read again, it says the same. */
const asSaid = (map) => {
  if (!hasTwins || ![...map.keys()].some((n) => n.startsWith(TWIN))) return map;
  const out = new Map(), done = new Set(), logical = (n) => { for (const [like, say] of LOGICAL) { const m = like.exec(n); if (m !== null) return say(m); } }, isSame = (a, b) => a !== undefined && a.value === b.value && a.important === b.important;
  for (const [n, v] of map) {
    if (n.startsWith(TWIN) || done.has(n)) continue;
    const left = n.replace("right", "left"), right = n.replace("left", "right"), l = map.get(left), r = map.get(right), back = { l: map.get(TWIN + left), r: map.get(TWIN + right) };
    if (left === right || back.l === undefined && back.r === undefined || logical(left) === undefined) { out.set(n, v); continue; }
    done.add(left); done.add(right);
    const say = (name, v) => { if (v !== undefined && v.value !== "-keep") out.set(name, v); };
    if (back.l === undefined || back.r === undefined) {
      // One side was said as such, after the others.
      if (back.r === undefined) { say(logical(left), l); say(logical(right), back.l); say(right, r); } else { say(logical(left), back.r); say(logical(right), r); say(left, l); }
      continue;
    }
    const isStart = isSame(l, back.r), isEnd = isSame(r, back.l);
    if (!isEnd) { say(right, r); say(left, back.l); } else if (!isStart) { say(left, l); say(right, back.r); }
    if (isStart) say(logical(left), l);
    if (isEnd) say(logical(right), r);
  }
  return out;
};
const isSide = (n) => TURNS.test(n) || LOGICAL.some(([like]) => like.test(n));
/** Takes a side out of a map in which some depend on the direction of the text, and leaves the others as they were said. Answers whether it was such a map, and there was something to take. */
const dropSide = (map, name) => {
  if (![...map.keys()].some((n) => n.startsWith(TWIN))) return false;
  const said = asSaid(map), parts = BOXES[name] ?? PAIRS[name] ?? [], ends = BOTH.exec(name); let any = false;
  for (const n of [...said.keys()]) {
    const isIn = TURNS.test(name) ? n === name || n.startsWith(`${name}-`) || ends?.[2] !== undefined && n.startsWith(`border-${ends[1]}-`) && n.endsWith(ends[2]) : n === (ALIASES[name] ?? name) || parts.includes(n) || /^border(-\w+)?$/.test(name) && n.startsWith(`${name}-`) && !n.endsWith("radius") && !TURNS.test(n);
    if (isIn) { said.delete(n); any = true; }
  }
  for (const n of [...map.keys()]) if (n.startsWith(TWIN) || isSide(n) || !said.has(n)) map.delete(n);
  for (const [n, v] of said) if (isSide(n)) put(map, n, v.value, v.important);
  return any;
};
const writeBlock = (map) => {
  const out = [], done = new Set(); map = asSaid(map);
  for (const [name, { value, important }] of map) {
    if (done.has(name)) continue;
    const mark = important ? " !important" : "", both = /^((margin|padding|inset)-inline)-(start|end)$/.exec(name);
    if (both !== null) {
      const [a, b] = ["start", "end"].map((x) => map.get(`${both[1]}-${x}`));
      if (a !== undefined && b !== undefined && a.important === b.important && !WIDE.test(a.value + b.value)) { for (const x of ["start", "end"]) done.add(`${both[1]}-${x}`); out.push(`${both[1]}: ${a.value === b.value ? a.value : `${a.value} ${b.value}`}${mark};`); continue; }
    }
    let short = Object.keys(LONG).find((s) => LONG[s].includes(name) && wholeOf(map, s) !== undefined);
    if (short !== undefined) for (const n of LONG[short]) done.add(n);
    else if (/^(font|list-style|text-decoration)-|^line-height$/.test(name)) for (const s of ["font", "list-style", "text-decoration"]) if (LONG[s].includes(name) && LONG[s].every((n) => map.has(n) && map.get(n).important === important)) { short = s; for (const n of LONG[s]) done.add(n); }
    if (short !== undefined);
    else
    if (name.startsWith("border-") && read(map, "border") !== "" && !name.endsWith("radius")) { short = "border"; for (const s of SIDES) for (const k of ["width", "style", "color"]) done.add(`border-${s}-${k}`); }
    else for (const [s, names] of [...Object.entries(BOXES), ...Object.entries(PAIRS)]) if (names.includes(name) && names.every((n) => map.has(n) && map.get(n).important === important) && !/^(margin|padding|inset)-(inline|block)$/.test(s)) { short = s; for (const n of names) done.add(n); break; }
    if (short === undefined && name.startsWith("background-") && map.has("background-rest") !== undefined && map.has("background-color") && map.has("background-image")) { short = "background"; for (const n of ["color", "image", "rest"]) done.add("background-" + n); }
    if (short === undefined && name.startsWith("flex-") && read(map, "flex") !== "" && name !== "flex-direction" && name !== "flex-wrap") { short = "flex"; for (const n of ["grow", "shrink", "basis"]) done.add("flex-" + n); }
    for (const s of ["transition", "animation", "container"]) if (short === undefined && name.startsWith(s + "-") && read(map, s) !== "" && LONG[s].every((n) => map.get(n)?.important === important)) { short = s; for (const n of LONG[s]) done.add(n); }
    out.push(short === undefined ? `${name}: ${value}${mark};` : `${short}: ${read(map, short)}${mark};`);
  }
  return out.join(" ");
};

const ABOUT = field(); // a declaration -> where its map comes from and what to do after a change
/* `background-rest` is ours. If it says nothing, pages do not see it. */
const namesIn = (map) => { const names = [...asSaid(map).keys()]; return map.get("background-rest")?.value === "initial" ? names.filter((n) => n !== "background-rest") : names; };
class CSSStyleDeclaration {
  constructor() { throw new TypeError("Illegal constructor"); }
  get cssText() { const a = ABOUT.get(this); return a.computed ? "" : writeBlock(a.read()); } set cssText(v) { const a = ABOUT.get(this); fixed(a); a.write(loosely(a.element ?? document, () => readBlock(String(v)))); }
  get length() { const a = ABOUT.get(this); return a.computed ? NAMES.length : namesIn(a.read()).length; } item(i) { const a = ABOUT.get(this); return (a.computed ? NAMES : namesIn(a.read()))[i] ?? ""; }
  getPropertyValue(name) { name = String(name); return get(this, name.startsWith("--") ? name : name.toLowerCase()); }
  getPropertyPriority(name) { const a = ABOUT.get(this); return !a.computed && a.read().get(String(name).toLowerCase())?.important ? "important" : ""; }
  setProperty(name, value, priority = "") { name = String(name); value = value === null ? "" : String(value).trim(); set(this, name, value, String(priority).toLowerCase() === "important"); }
  removeProperty(name) { const old = this.getPropertyValue(name); set(this, String(name), "", false); return old; }
  get parentRule() { return ABOUT.get(this).rule ?? null; }
}
const fixed = (a) => { if (a.computed) throw fault("NoModificationAllowedError", "Failed to set the property on 'CSSStyleDeclaration': These styles are computed, and therefore the property is read-only."); };
const get = (d, name) => { const a = ABOUT.get(d), isTurned = a.computed && TURNS.test(name) && !/inline(-width|-style|-color)?$/.test(name) && computedValue(a.element, "direction", a.pseudo) === "rtl"; name = ALIASES[name] ?? name; if (isTurned) name = flipped(name); if (a.computed) { host.motionsAt?.(a.element); if (!a.pseudo) { const v = host.motionSample?.(a.element, name); if (v !== undefined) return v; } } return a.computed ? computedValue(a.element, name, a.pseudo) : read(a.read(), name); };
const set = (d, name, value, important) => {
  const a = ABOUT.get(d); fixed(a);
  const map = a.read();
  if (value === "" && hasTwins && !name.startsWith("--") && dropSide(map, name.toLowerCase())) { a.write(map); return; }
  if (value === "") { name = name.startsWith("--") ? name : name.toLowerCase(); name = ALIASES[name] ?? name; let any = map.delete(name); const all = BOXES[name] ?? PAIRS[name] ?? (name === "border" ? SIDES.flatMap((s) => ["width", "style", "color"].map((k) => `border-${s}-${k}`)) : name === "background" ? ["background-color", "background-image", "background-rest"] : LONG[name] !== undefined ? LONG[name] : [name + "-width", name + "-style", name + "-color"]); for (const n of all) any = map.delete(n) || any; if (any) a.write(map); return; }
  if (loosely(a.element ?? document, () => put(map, name, value, important))) a.write(map);
};
const camel = (n) => n.replace(/^-/, "").replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const accessor = (key, name) => { const p = { get() { return get(this, name); }, set(v) { set(this, name, v === null || v === undefined ? "" : String(v).trim(), false); } }; host.pair(CSSStyleDeclaration.prototype, key, p.get, p.set); };
for (const n of [...NAMES, ...PREFIXED]) { accessor(n, n); const c = camel(n); if (c !== n) accessor(c, n); if (n.startsWith("-webkit-")) accessor("W" + c.slice(1), n); }
accessor("cssFloat", "float");
for (const n of Object.keys(ALIASES)) if (/^(inset|border)-(inline|block|start|end)/.test(n) && !NAMES.includes(n)) { accessor(n, n); accessor(camel(n), n); }
for (let i = 0; i < 40; i++) defineProperty(CSSStyleDeclaration.prototype, i, { get() { return this.item(i) || undefined; }, configurable: true });
defineProperty(CSSStyleDeclaration.prototype, Symbol.iterator, { value: function* () { for (let i = 0; i < this.length; i++) yield this.item(i); }, writable: true, configurable: true });
platform(CSSStyleDeclaration);
const declaration = (about) => { const d = host.create(CSSStyleDeclaration.prototype); ABOUT.set(d, about); return d; };
const INLINE = field(), PARSED = field();
/** The inline style, kept parsed as long as the attribute stays the same text. */
const inlineOf = (e) => { const text = attr(e, "style"); if (text === null) return new Map(); const known = PARSED.get(e); if (known !== undefined && known.text === text) return known.map; const map = loosely(e, () => readBlock(text)); PARSED.set(e, { text, map }); return map; };
host.styleOf = (e) => INLINE.get(e) ?? INLINE.set(e, declaration({ element: e, read: () => inlineOf(e), write: (map) => { const text = writeBlock(map); setAttr(e, "style", text); PARSED.set(e, { text, map }); } }));

// Style sheets

let sheetChanges = 0;
const AT_RULES = { media: () => CSSMediaRule, supports: () => CSSSupportsRule, layer: () => CSSLayerBlockRule, container: () => CSSContainerRule, keyframes: () => CSSKeyframesRule, "font-face": () => CSSFontFaceRule, page: () => CSSPageRule, property: () => CSSPropertyRule };
const readRules = (text, sheet, parent = null) => {
  const out = [], all = host.cssRules(text);
  for (let i = 0; i < all.length; i += 3) {
    const head = all[i], body = all[i + 1], inner = all[i + 2];
    if (body === undefined) { if (head.startsWith("@import")) out.push(makeRule(CSSImportRule, { head, sheet, parent })); else if (head.startsWith("@layer")) out.push(makeRule(CSSLayerStatementRule, { head, sheet, parent })); continue; }
    if (head[0] !== "@") { const rule = makeRule(CSSStyleRule, { selector: /\s\s|[\t\n\r]/.test(head) ? head.replace(/\s+/g, " ") : head, body, sheet, parent }); if (inner !== "") RULE.get(rule).rules = readRules(inner, sheet, rule); out.push(rule); continue; }
    const [, word, rest] = /^@([\w-]+)\s*([\s\S]*)$/.exec(head) ?? [, "", ""], C = AT_RULES[word.replace(/^-webkit-/, "")];
    if (word === "container" && !host.isContainerCss(rest)) continue;
    if (C !== undefined) out.push(makeRule(C(), { condition: rest.trim(), body, sheet, parent }));
  }
  return out;
};
const RULE = field();
const makeRule = (C, about) => { const r = host.create(C.prototype); RULE.set(r, about); return r; };
class CSSRule { constructor() { throw new TypeError("Illegal constructor"); } get type() { return 0; } get cssText() { return ""; } set cssText(v) {} get parentStyleSheet() { return RULE.get(this).sheet; } get parentRule() { return RULE.get(this).parent; } }
platform(CSSRule, { STYLE_RULE: 1, CHARSET_RULE: 2, IMPORT_RULE: 3, MEDIA_RULE: 4, FONT_FACE_RULE: 5, PAGE_RULE: 6, KEYFRAMES_RULE: 7, KEYFRAME_RULE: 8, NAMESPACE_RULE: 10, SUPPORTS_RULE: 12 });
const mapOf = (r) => { const a = RULE.get(r); return a.map ??= loosely(SHEET.get(a.sheet)?.owner ?? document, () => readBlock(a.body)); };
const styled = (r) => { const a = RULE.get(r); return a.style ??= declaration({ read: () => mapOf(r), write: (m) => { a.map = m; a.number = undefined; sheetChanges++; }, rule: r }); };
class CSSStyleRule extends CSSRule { get type() { return 1; } get selectorText() { return RULE.get(this).selector; } set selectorText(v) { const s = host.selectorText(String(v)); if (s === null) return; RULE.get(this).selector = s; sheetChanges++; } get style() { return styled(this); } set style(v) { styled(this).cssText = v; } get cssText() { const b = writeBlock(mapOf(this)); return `${this.selectorText} { ${b}${b && " "}}`; } get cssRules() { return ruleList(RULE.get(this).rules ?? []); } } platform(CSSStyleRule);
class CSSImportRule extends CSSRule { get type() { return 3; } get href() { return importOf(this).address; } get media() { const t = importOf(this).media; return { mediaText: t, length: t ? 1 : 0, item: () => t || null, toString: () => t }; } get layerName() { return importOf(this).layer ?? null; } get supportsText() { return importOf(this).supports ?? null; } get cssText() { return RULE.get(this).head + ";"; } get styleSheet() { return RULE.get(this).child ?? null; } } platform(CSSImportRule);
/** `@import url(a.css) layer(x) supports(...) screen`, in its parts. An empty `layer` is one without a name. */
const importOf = (r) => {
  const a = RULE.get(r); if (a.parts !== undefined) return a.parts;
  const p = split(a.head.slice(7).trim()), address = unquoted((p.shift() ?? "").replace(/^url\(\s*([^]*?)\s*\)$/i, "$1")), parts = { address, layer: undefined, supports: undefined };
  const layer = /^layer(?:\(\s*([^]*?)\s*\))?$/i.exec(p[0] ?? ""); if (layer !== null) { parts.layer = layer[1] ?? ""; p.shift(); }
  const needs = /^supports\(([^]*)\)$/i.exec(p[0] ?? ""); if (needs !== null) { parts.supports = needs[1]; p.shift(); }
  parts.media = p.join(" "); return a.parts = parts;
};
class CSSLayerStatementRule extends CSSRule { get nameList() { return split(RULE.get(this).head.slice(6), ","); } get cssText() { return RULE.get(this).head + ";"; } } platform(CSSLayerStatementRule);
class CSSGroupingRule extends CSSRule { get cssRules() { return ruleList(cleaned(rulesOf(this))); } insertRule(t, i = 0) { return addRule(rulesOf(this), t, i, RULE.get(this).sheet, this); } deleteRule(i) { rulesOf(this).splice(i, 1); sheetChanges++; } get cssText() { return `@${this.word} ${RULE.get(this).condition} {\n${rulesOf(this).map((r) => "  " + r.cssText).join("\n")}\n}`; } } platform(CSSGroupingRule);
const rulesOf = (r) => { const a = RULE.get(r); return a.rules ??= readRules(a.body, a.sheet, r); };
class CSSConditionRule extends CSSGroupingRule { get conditionText() { return RULE.get(this).condition; } } platform(CSSConditionRule);
class CSSMediaRule extends CSSConditionRule { get type() { return 4; } get media() { const t = RULE.get(this).condition; return { mediaText: t, length: 1, item: () => t, toString: () => t }; } } platform(CSSMediaRule);
class CSSSupportsRule extends CSSConditionRule { get type() { return 12; } } platform(CSSSupportsRule);
class CSSContainerRule extends CSSConditionRule { get containerName() { return /^(?!not\s)([\w\\-]+)(?=[\s]|$)/i.exec(this.conditionText)?.[1] ?? ""; } get containerQuery() { return this.conditionText.slice(this.containerName.length).trim(); } } platform(CSSContainerRule);
class CSSLayerBlockRule extends CSSGroupingRule { get name() { return RULE.get(this).condition; } } platform(CSSLayerBlockRule);
class CSSKeyframeRule extends CSSRule { get type() { return 8; } get keyText() { return RULE.get(this).selector; } get style() { return styled(this); } get cssText() { return `${this.keyText} { ${writeBlock(mapOf(this))} }`; } } platform(CSSKeyframeRule);
class CSSKeyframesRule extends CSSRule { get type() { return 7; } get name() { return RULE.get(this).condition; } get cssRules() { return ruleList(framesOf(this)); } appendRule(t) { framesOf(this).push(...readRules(t, null, this).map((r) => makeRule(CSSKeyframeRule, RULE.get(r)))); } get cssText() { return `@keyframes ${this.name} { \n${framesOf(this).map((r) => "  " + r.cssText).join("\n")}\n}`; } } platform(CSSKeyframesRule);
const framesOf = (r) => { const a = RULE.get(r); return a.frames ??= readRules(a.body, a.sheet, r).map((x) => makeRule(CSSKeyframeRule, RULE.get(x))); };
class CSSFontFaceRule extends CSSRule { get type() { return 5; } get style() { return styled(this); } get cssText() { return `@font-face { ${writeBlock(mapOf(this))} }`; } } platform(CSSFontFaceRule);
class CSSPageRule extends CSSRule { get type() { return 6; } get selectorText() { return RULE.get(this).condition; } get style() { return styled(this); } get cssText() { return `@page ${this.selectorText}${this.selectorText && " "}{ ${writeBlock(mapOf(this))} }`; } } platform(CSSPageRule);
class CSSPropertyRule extends CSSRule {
  get name() { return RULE.get(this).condition; }
  get syntax() { return unquoted(mapOfProperty(this).syntax ?? ""); }
  get inherits() { return mapOfProperty(this).inherits === "true"; }
  get initialValue() { return mapOfProperty(this)["initial-value"] ?? null; }
  get cssText() { return `@property ${this.name} { ${RULE.get(this).body.trim()} }`; }
} platform(CSSPropertyRule);
const unquoted = (t) => t.replace(/^(["'])(.*)\1$/, "$2");
/** What stands in a `@property` rule. These are not properties of elements, so `readBlock` would drop them. */
const mapOfProperty = (r) => { const a = RULE.get(r); if (a.words === undefined) { a.words = {}; for (const d of split(a.body.replace(/\/\*[\s\S]*?\*\//g, ""), ";")) { const colon = d.indexOf(":"); if (colon > 0) a.words[d.slice(0, colon).trim().toLowerCase()] = d.slice(colon + 1).trim(); } } return a.words; };
for (const [C, word] of [[CSSMediaRule, "media"], [CSSSupportsRule, "supports"], [CSSContainerRule, "container"], [CSSLayerBlockRule, "layer"]]) defineProperty(C.prototype, "word", { value: word });
class CSSRuleList { constructor() { throw new TypeError("Illegal constructor"); } get length() { return host.sizeOfList(this); } item(i) { return this[i] ?? null; } } platform(CSSRuleList);
defineProperty(CSSRuleList.prototype, Symbol.iterator, { value: Array.prototype.values, writable: true, configurable: true });
/** Scripts only get to see rules that can be read, with their selectors in the usual form. */
const CLEAN = new WeakSet();
const cleaned = (rules) => {
  if (CLEAN.has(rules)) return rules; CLEAN.add(rules);
  for (let i = rules.length - 1; i >= 0; i--) { const r = rules[i]; if (!(r instanceof CSSStyleRule) || r.parentRule instanceof CSSStyleRule) continue; const a = RULE.get(r), s = host.selectorText(a.selector); if (s === null) rules.splice(i, 1); else a.selector = s; }
  return rules;
};
/** The same list each time, which follows what is put in and taken out. */
const LISTS = new WeakMap();
const ruleList = (rules) => { let l = LISTS.get(rules); if (l === undefined) LISTS.set(rules, l = host.freshList(() => rules, CSSRuleList)); return l; };
const addRule = (rules, text, i, sheet, parent) => { const made = cleaned(readRules(String(text), sheet, parent)); if (made.length !== 1) throw fault("SyntaxError", `Failed to execute 'insertRule' on 'CSSStyleSheet': Failed to parse the rule '${text}'.`); if (i > rules.length) throw fault("IndexSizeError", `Failed to execute 'insertRule' on 'CSSStyleSheet': The index provided (${i}) is larger than the maximum index (${rules.length}).`); if (RULE.get(made[0]).selector !== undefined) host.matches(document.documentElement ?? document.createElement("i"), plain(RULE.get(made[0]).selector) || "*"); rules.splice(i, 0, made[0]); sheetChanges++; return i; };
const SHEET = field();
class StyleSheet { constructor() { throw new TypeError("Illegal constructor"); } get type() { return "text/css"; } get disabled() { return SHEET.get(this).disabled; } set disabled(v) { SHEET.get(this).disabled = !!v; sheetChanges++; } } platform(StyleSheet);
class CSSStyleSheet {
  constructor(options = undefined) { SHEET.set(this, { text: "", owner: null, media: options?.media ?? "", disabled: !!options?.disabled }); }
  get type() { return "text/css"; } get href() { return SHEET.get(this).href ?? null; } get ownerNode() { return SHEET.get(this).owner; } get parentStyleSheet() { return null; } get ownerRule() { return null; } get title() { return null; } get media() { const t = SHEET.get(this).media; return { mediaText: t, length: t ? 1 : 0, item: () => t || null }; } get disabled() { return SHEET.get(this).disabled; } set disabled(v) { SHEET.get(this).disabled = !!v; sheetChanges++; }
  #open(how) { if (SHEET.get(this).isClosed) throw fault("SecurityError", `Failed to ${how} 'CSSStyleSheet': Cannot access rules`); return cleaned(sheetRules(this)); }
  get cssRules() { return ruleList(this.#open("read the 'cssRules' property from")); } get rules() { return this.cssRules; } insertRule(t, i = 0) { return addRule(this.#open("execute 'insertRule' on"), t, i, this, null); } deleteRule(i) { const r = this.#open("execute 'deleteRule' on"); if (i >= r.length) throw fault("IndexSizeError", `Failed to execute 'deleteRule' on 'CSSStyleSheet': The index provided (${i}) is larger than the maximum index (${r.length - 1}).`); r.splice(i, 1); sheetChanges++; }
  addRule(s, b, i = undefined) { this.insertRule(`${s} { ${b} }`, i ?? this.#open("execute 'addRule' on").length); return -1; } removeRule(i = 0) { this.deleteRule(i); } replaceSync(t) { const s = SHEET.get(this); if (s.isClosed) throw fault("SecurityError", "Cannot replace rules"); s.text = String(t); s.rules = undefined; sheetChanges++; } replace(t) { this.replaceSync(t); return Promise.resolve(this); }
}
Object.setPrototypeOf(CSSStyleSheet.prototype, StyleSheet.prototype); platform(CSSStyleSheet);
const sheetRules = (sheet) => { const s = SHEET.get(sheet); return s.rules ??= readRules(s.text, sheet); };
const newSheet = (text, owner, href) => { const s = new CSSStyleSheet(); Object.assign(SHEET.get(s), { text, owner, href, media: owner === null ? "" : attr(owner, "media") ?? "" }); sheetChanges++; return s; };
/** The `@import` rules of a sheet. They count only before all others. */
const importsIn = (sheet) => {
  const out = []; if (!/^(?:\s|\/\*[^]*?\*\/|@charset[^;]*;|@layer[^;{]*;)*@import\b/i.test(SHEET.get(sheet).text)) return out;
  for (const r of sheetRules(sheet)) { if (r instanceof CSSImportRule) out.push(r); else if (!(r instanceof CSSLayerStatementRule)) break; }
  return out;
};
const addressOf = (r) => { const { address } = importOf(r); try { return new window.URL(address, SHEET.get(r.parentStyleSheet)?.href ?? document.baseURI).href; } catch { return ""; } };
/** A sheet that the page may not read is read in another world, see `src/js/foreign.blood`. Here it is a number. */
const readElsewhere = (sheet, text, href) => { const a = SHEET.get(sheet), said = host.foreign("read", text, href ?? "", host.isQuirky(a.owner ?? document)); Object.assign(a, { isClosed: true, text: "", key: undefined, imports: [] }, said === undefined ? {} : JSON.parse(said)); };
/** Fetches what a sheet imports, and what that imports, then goes on. */
host.loadImports = (sheet, then, above = []) => {
  const a = SHEET.get(sheet), rules = a.isClosed ? [] : importsIn(sheet), wanted = a.isClosed ? a.imports : rules.map(addressOf);
  let left = wanted.length + 1; const one = () => { if (--left === 0) then(); };
  if (above.length < 8) wanted.forEach((url, i) => {
    if (url === "" || above.includes(url)) return one();
    host.fetchSheet(url, {}, (text, isClosed) => {
      if (text === null) return one();
      const child = newSheet(a.isClosed || isClosed ? "" : text, null, url);
      if (a.isClosed || isClosed) readElsewhere(child, text, url);
      if (!a.isClosed) RULE.get(rules[i]).child = child; else if (SHEET.get(child).key !== undefined) host.foreign("import", a.key, i, SHEET.get(child).key);
      sheetChanges++; host.loadImports(child, one, [...above, url]);
    });
  }); else left = 1;
  one();
};
const OWN_SHEET = field();
/** What a loaded `<link rel=stylesheet>` holds; called when the file has come. */
/** `isClosed`: it is from another site, so the page may use it but not read it. */
host.setSheet = (link, text, href, isClosed = false) => { const sheet = newSheet(isClosed ? "" : text, link, href); if (isClosed) readElsewhere(sheet, text, href); OWN_SHEET.set(link, { text: null, sheet }); return sheet; };
host.sheetOf = (e) => { const known = OWN_SHEET.get(e); if (host.isHtml(e, "style")) { if (!host.isConnected(e)) return null; const text = host.text(e); if (known === undefined || known.text !== text) return OWN_SHEET.set(e, { text, sheet: newSheet(text, e, null) }).sheet; } return known?.sheet ?? null; };
host.styleSheets = (doc) => { const found = host.query(doc, "style, link", true).map(host.sheetOf).filter((s) => s !== null); const l = host.create(StyleSheetList.prototype); found.forEach((s, i) => { l[i] = s; }); defineProperty(l, "length", { value: found.length }); return l; };
class StyleSheetList { constructor() { throw new TypeError("Illegal constructor"); } item(i) { return this[i] ?? null; } } platform(StyleSheetList);
defineProperty(StyleSheetList.prototype, Symbol.iterator, { value: Array.prototype.values, writable: true, configurable: true });

// Media queries

const view = host.view = { width: 1280, height: 720, scale: 1, dark: false, reduced: false, touch: false, print: false };
const px = (t) => { const m = /^(-?[\d.]+)(px|em|rem)?$/.exec(t.trim()); return m === null ? NaN : m[1] * (m[2] === "em" || m[2] === "rem" ? 16 : 1); };
const feature = (t) => {
  const c = /^([\w-]+)\s*:\s*(.+)$/.exec(t);
  if (c === null) { const r = /^(.+?)\s*(<=?|>=?|=)\s*([^<>=]+?)(?:\s*(<=?|>=?)\s*(.+))?$/.exec(t); if (r !== null) { const val = (x) => x === "width" ? view.width : x === "height" ? view.height : px(x), op = (a, o, b) => o === "<" ? a < b : o === "<=" ? a <= b : o === ">" ? a > b : o === ">=" ? a >= b : a === b; return op(val(r[1]), r[2], val(r[3])) && (r[4] === undefined || op(val(r[3]), r[4], val(r[5]))); } return /^(width|height|color|hover|pointer|any-hover|any-pointer|scripting)$/.test(t) && !(view.touch && /hover/.test(t)); }
  const [, n, v] = c;
  switch (n) {
    case "min-width": return view.width >= px(v); case "max-width": return view.width <= px(v); case "min-height": return view.height >= px(v); case "max-height": return view.height <= px(v); case "width": return view.width === px(v); case "height": return view.height === px(v);
    case "orientation": return v === (view.width >= view.height ? "landscape" : "portrait"); case "prefers-color-scheme": return v === (view.dark ? "dark" : "light"); case "prefers-reduced-motion": return v === (view.reduced ? "reduce" : "no-preference"); case "hover": case "any-hover": return v === (view.touch ? "none" : "hover"); case "pointer": case "any-pointer": return v === (view.touch ? "coarse" : "fine");
    case "display-mode": return v === "browser"; case "prefers-contrast": case "prefers-reduced-transparency": case "prefers-reduced-data": return v === "no-preference"; case "forced-colors": case "inverted-colors": return v === "none"; case "scripting": return v === "enabled";
    case "min-resolution": case "-webkit-min-device-pixel-ratio": return view.scale >= parseFloat(v) / (v.endsWith("dpi") ? 96 : 1); case "max-resolution": case "-webkit-max-device-pixel-ratio": return view.scale <= parseFloat(v) / (v.endsWith("dpi") ? 96 : 1); case "min-aspect-ratio": case "max-aspect-ratio": { const [a, b = 1] = v.split("/").map(Number), r = view.width / view.height; return n[1] === "i" ? r >= a / b : r <= a / b; }
    default: return null;
  }
};
/** Conditions cut into their pieces and words, see `src/css/condition.blood`. The same ones are asked again and again. */
const CUT = new Map();
/** Whether a condition holds, with `of` to say it about one piece. `null`: nobody knows, or it is no condition. */
const holds = (text, of) => {
  let code = CUT.get(text); if (code === undefined) { if (CUT.size > 4096) CUT.clear(); CUT.set(text, code = host.conditionCss(text)); }
  const found = [];
  for (const c of code) {
    if (c === "!") { const v = found.pop(); found.push(v === null ? null : !v); }
    else if (c === "&" || c === "|") { const b = found.pop(), a = found.pop(), wins = c === "|"; found.push(a === wins || b === wins ? wins : a === null || b === null ? null : !wins); }
    else { const i = c.indexOf("("); found.push(of(c.slice(0, i), c.slice(i + 1))); }
  }
  return found[0] ?? null;
};
const inMedia = (name, inner) => name === "" ? feature(inner) : null;
const mediaMatches = host.mediaMatches = (query, size = undefined) => {
  if (size !== undefined) return inSize(size, () => mediaMatches(query));
  query = query.trim().toLowerCase(); if (query === "") return true;
  return split(query, ",").some((q) => {
    const m = /^(?:(not|only)\s+)?(?!(?:not|and|or|only)\b)([a-z][\w-]*)(?:\s+and\b(?!\()([^]*))?$/.exec(q = q.trim());
    if (m === null) return holds(q, inMedia) === true;
    let ok = m[2] === "all" || (m[2] === "screen" ? !view.print : m[2] === "print" && view.print);
    if (m[3] !== undefined) { const rest = holds(m[3].trim(), inMedia); if (rest === null) return false; ok &&= rest; }
    return ok !== (m[1] === "not");
  });
};
class MediaQueryList extends window.EventTarget { constructor() { throw new TypeError("Illegal constructor"); } get media() { return QUERY.get(this).text; } get matches() { const q = QUERY.get(this); return mediaMatches(q.text, q.size?.()); } addListener(f) { this.addEventListener("change", f); } removeListener(f) { this.removeEventListener("change", f); } }
const QUERY = field(), queries = []; host.handlers(MediaQueryList.prototype, ["onchange"]); platform(MediaQueryList);
class MediaQueryListEvent extends window.Event { #i; constructor(t, i = {}) { super(t, i); this.#i = i; } get media() { return this.#i.media ?? ""; } get matches() { return !!this.#i.matches; } } platform(MediaQueryListEvent);
/** `size` asks for the size of the window, if that is the one of a frame. Whoever listens there hears nothing of a change. */
host.queryList = (q, size = undefined) => { const l = host.create(MediaQueryList.prototype), text = String(q).trim(); QUERY.set(l, { text, size, was: mediaMatches(text, size?.()) }); if (size === undefined) queries.push(l); return l; };
host.def(window, { matchMedia(q) { return host.queryList(q); } });
/** What `f` answers in a window of that size. */
const inSize = (size, f) => { const { width, height } = view; Object.assign(view, size); try { return f(); } finally { view.width = width; view.height = height; } };
/** Another window size or colour scheme, as set over CDP. */
host.setView = (change) => { const { width, height } = view; Object.assign(view, change); sheetChanges++; for (const l of queries) { const q = QUERY.get(l), now = mediaMatches(q.text); if (now !== q.was) { q.was = now; host.dispatch(l, host.trust(new MediaQueryListEvent("change", { media: q.text, matches: now }))); } } if (view.width !== width || view.height !== height) host.fire(window, "resize", {}); for (const e of host.byTag(document, "img")) if (host.hasAttr(e, "srcset") || host.isHtml(host.parent(e), "picture")) host.changeImage(e, false); };
host.setHook("view", (json) => host.setView(JSON.parse(json)));
/** Read and kept, but nothing is done with them, or Chrome does not have them: a page that asks is better told no. */
const UNDONE = new Set("border-image border-image-source column-count column-width columns writing-mode view-transition-name -webkit-touch-callout -webkit-overflow-scrolling -webkit-box-direction".split(" "));
const UNITS = /^(px|em|ex|ch|rem|vh|dvh|svh|lvh|vw|dvw|svw|lvw|vmin|vmax|cqw|cqh|cqi|cqb|cqmin|cqmax|pt|pc|in|cm|mm|q|fr|%|deg|rad|grad|turn|s|ms|x|dppx|dpi)?$/i;
const CALLS = /^(calc|min|max|clamp|round|mod|rem|abs|sign|sin|cos|tan|asin|acos|atan|atan2|pow|sqrt|hypot|log|exp|var|env|fit-content|minmax|repeat|rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark|url|(repeating-)?(linear|radial|conic)-gradient|image-set|translate([xyz]|3d)?|scale([xyz]|3d)?|rotate([xyz]|3d)?|skew[xy]?|matrix(3d)?|perspective|cubic-bezier|steps|linear|attr|counters?|blur|brightness|contrast|drop-shadow|grayscale|hue-rotate|invert|opacity|saturate|sepia|circle|ellipse|inset|polygon|path)$/i;
/** Whether `property: value` is understood here. */
const declares = host.declares = (name, value) => {
  if (name.startsWith("--")) return true;
  value = value.trim().replace(/\s*!\s*important$/i, "");
  if (UNDONE.has(name.toLowerCase()) || value === "") return false;
  if (!put(new Map(), name, value, false)) return false;
  if (WIDE.test(value) || /\bvar\(/i.test(value)) return true;
  const bare = value.replace(/"[^"]*"|'[^']*'|url\([^)]*\)|#[0-9a-f]+/gi, " ");
  for (const [, call] of bare.matchAll(/([a-z-][\w-]*)\(/gi)) if (!CALLS.test(call)) return false;
  for (const [, unit] of bare.matchAll(/(?<![\w.-])[+-]?(?:\d*\.)?\d+(?:e[+-]?\d+)?([a-z%]*)/gi)) if (!UNITS.test(unit)) return false;
  name = name.toLowerCase(); name = ALIASES[name] ?? name;
  if (name === "display") return !/^(-ms-|ruby|run-in|math)/i.test(value);
  if (/^grid/.test(name)) return !/\b(subgrid|masonry)\b/i.test(value);
  if (/^((min|max)-)?(width|height)$|^flex-basis$/.test(name)) return !/^[a-z-]+$/i.test(value) || /^(auto|none|(-webkit-)?(min|max|fit)-content|content|stretch|-webkit-fill-available)$/i.test(value);
  return true;
};
const isSelector = (text) => { if (split(text, ",").length !== 1) return false; try { host.matches(document.documentElement ?? document.createElement("i"), text); return true; } catch { return false; } };
const inSupports = (name, inner) => {
  if (name === "") { const colon = inner.indexOf(":"); return colon > 0 && declares(inner.slice(0, colon).trim(), inner.slice(colon + 1)); }
  if (name === "selector") return isSelector(inner);
  if (name === "at-rule") return /^@(media|supports|container|layer|keyframes|font-face|property|import)$/i.test(inner);
  if (name === "font-format") return /^(woff2?|truetype|opentype|collection)$/i.test(inner);
  if (name === "font-tech") return /^(features-opentype|variations)$/i.test(inner);
  return false;
};
/** `CSS.supports` and `@supports`. The first also takes a declaration without its brackets. */
const supports = (name, value) => {
  if (value !== undefined) return declares(String(name), String(value));
  const text = String(name).trim();
  return holds(text, inSupports) ?? holds(`(${text})`, inSupports) ?? false;
};
expose({ CSS: Object.assign(host.create({ [Symbol.toStringTag]: "CSS" }), { supports, escape: host.escapeCss, registerProperty() {}, px: (v) => ({ value: v, unit: "px", toString: () => v + "px" }) }) });

// Which rules apply to an element

const plain = (s) => s.replace(/::[\w-]+(\([^)]*\))?|:(before|after)\b/g, "").trim();
const INDEX = field();
/** What a group holds. Inside a style rule its declarations belong to that rule's selector. */
const inside = (r, outer) => {
  if (outer === null) return rulesOf(r); const a = RULE.get(r); if (a.within !== undefined) return a.within;
  const [, own, rest] = host.cssRules(`a{${a.body}}`), all = readRules(rest, a.sheet, r); if (own.trim() !== "") all.unshift(makeRule(CSSStyleRule, { selector: "&", body: own, sheet: a.sheet, parent: r }));
  return a.within = all;
};
/** What the browser says itself, below all sheets of the page. */
let own; const ownRules = () => own ??= sheetRules(newSheet(host.OWN_SHEET_TEXT, document, null));
/** All rules that count in one tree (a document or a shadow root), by the id, class or tag that their last part asks for. */
const generatedRules = field();
host.generatedAnimations = () => {
  const matches = [];
  for (const root of [document, ...host.shadows]) {
    const rules = generatedRules.get(root);
    if (!rules?.names.size) continue;
    for (const [selector,pseudo] of rules.selectors) {
      try { for (const e of host.query(root,selector,true)) matches.push([e,pseudo]); } catch {}
    }
  }
  return matches;
};
host.hasKeyframes = name => generatedRules.get(document)?.names.has(name) || [...host.shadows].some(root=>generatedRules.get(root)?.names.has(name));
const measured = new Set(), ruleIndex = (root) => {
  if (measured.has(root)) return;
  // In a frame the conditions are about its own size, and to know that, the page around it is laid out.
  const { frame } = root === document ? {} : host.infoOf(host.ownerOf(host.HOST.get(root) ?? root)); let size;
  if (frame !== undefined && frame.document === host.ownerOf(host.HOST.get(root) ?? root)) { measured.add(root); try { size = host.contentSize(frame.element); } finally { measured.delete(root); } host.openLayout(frame.document); }
  let index = INDEX.get(root); const now = host.changes(), key = size === undefined ? sheetChanges : `${sheetChanges} ${size.width} ${size.height}`;
  if (index !== undefined && index.key === key && index.at === now) return;
  const sheets = [...host.styleSheets(root), ...root.adoptedStyleSheets];
  if (index !== undefined && index.key === key && index.sheets.length === sheets.length && index.sheets.every((s, i) => s === sheets[i])) { index.at = now; return; }
  const about = { id: host.startIndex(root), size, mark: "", order: 0, faces: [], papers: [], generated: { selectors: [], names: new Set() } };
  generatedRules.set(root, about.generated);
  for (const r of ownRules()) { const a = RULE.get(r); a.number ??= numberOf(r); host.addRule(about.id, a.number, 0, a.selector); }
  for (const s of sheets) { const a = SHEET.get(s); if (!a.disabled && mediaMatches(a.media, size)) handOver(about, s); }
  if (root === document) { host.setFontRules?.(about.faces); host.paperRules = about.papers; }
  INDEX.set(root, { key, at: host.changes(), sheets });
};
/** Hands the rules of a sheet over to the layout. `about` is the index that they belong to, `layer` and `when` are around them. */
const handOver = (about, sheet, layer = "", when = undefined) => {
  const a = SHEET.get(sheet), { id, size, generated, faces, papers } = about;
  if (a.isClosed) {
    const said = a.key === undefined ? undefined : host.foreign("index", a.key, id, JSON.stringify({ ...view, ...size }), layer, when); if (said === undefined) return;
    const all = JSON.parse(said); if (all.containers) host.asksContainers = true;
    for (const n of all.names) generated.names.add(n);
    papers.push(...all.papers); a.faces ??= new Map();
    for (const [body, base] of all.faces) { let r = a.faces.get(body); if (r === undefined) a.faces.set(body, r = makeRule(CSSFontFaceRule, { condition: "", body, sheet, parent: null })); faces.push([r, base]); }
    return;
  }
  const rank = (name) => host.layerAt(name), walk = (rules, layer, outer, when) => { for (const r of rules) {
    if (r instanceof CSSStyleRule) {
      const a = RULE.get(r), all = outer === null ? a.selector : split(a.selector, ",").map((s) => /&/.test(s) ? s.replace(/&/g, `:is(${outer.selector})`) : `:is(${outer.selector}) ${s}`).join(", ");
      if (/:before|:after/i.test(all) && (a.map !== undefined ? a.map.has("animation-name") : /animation(-name)?\s*:/i.test(a.body))) {
        for (const selector of split(all, ",")) {
          const m = /^(.*?)(::?)(before|after)\s*$/i.exec(selector);
          if (m) generated.selectors.push([m[1].trim() || "*","::"+m[3].toLowerCase()]);
        }
      }
      if ((a.map !== undefined ? a.map.size : a.body.trim() !== "")) { a.number ??= numberOf(r); host.addRule(id, a.number, layer === "" ? 1e6 : rank(layer) + 1, all, when); }
      if (a.rules) walk(a.rules, layer, { selector: all }, when);
    }
    else if (r instanceof CSSKeyframesRule) { const a = RULE.get(r); generated.names.add(a.condition); a.ends ??= [numberOf([r, 0]), numberOf([r, 100]), numberOf([r])]; host.addFrames(a.condition.replace(/^(["'])(.*)\1$/, "$2"), ...a.ends); }
    else if (r instanceof CSSFontFaceRule) faces.push([r, a.href]);
    else if (r instanceof CSSPageRule) papers.push({ of: RULE.get(r).condition, body: RULE.get(r).body });
    else if (r instanceof CSSPropertyRule) registered(r);
    else if (r instanceof CSSImportRule) {
      const { child } = RULE.get(r), { layer: own, supports, media } = importOf(r);
      if (supports !== undefined && !((/^[\w-]+\s*:/.test(supports) ? null : holds(supports, inSupports)) ?? holds(`(${supports})`, inSupports)) || !mediaMatches(media, size)) continue;
      const name = own === undefined ? layer : `${layer === "" ? "" : layer + "."}${own || `anonymous ${about.mark}${about.order++}`}`; if (own !== undefined) rank(name);
      if (child !== undefined) handOver(about, child, name, when);
    }
    else if (r instanceof CSSLayerStatementRule) for (const n of r.nameList) rank(layer === "" ? n : `${layer}.${n}`);
    else if (r instanceof CSSMediaRule) { if (mediaMatches(RULE.get(r).condition, size)) walk(inside(r, outer), layer, outer, when); }
    else if (r instanceof CSSSupportsRule) { if (holds(RULE.get(r).condition, inSupports)) walk(inside(r, outer), layer, outer, when); }
    else if (r instanceof CSSContainerRule) { host.asksContainers = true; walk(inside(r, outer), layer, outer, host.addCondition(id, when, RULE.get(r).condition)); }
    else if (r instanceof CSSLayerBlockRule) { const n = RULE.get(r).condition || `anonymous ${about.mark}${about.order++}`, full = layer === "" ? n : `${layer}.${n}`; rank(full); walk(inside(r, outer), full, outer, when); }
  } };
  // The initial value of a registered property is a rule below all others: on every element, or on the root if it is inherited.
  const registered = (r) => {
    const a = RULE.get(r), value = r.initialValue; if (!a.condition.startsWith("--") || value === null) return;
    const made = a.made ??= makeRule(CSSStyleRule, { selector: r.inherits ? ":root" : "*", body: `${a.condition}: ${value}`, sheet: a.sheet, parent: null }), m = RULE.get(made);
    m.number ??= numberOf(made); host.addRule(id, m.number, 0, m.selector);
  };
  walk(sheetRules(sheet), layer, null, when);
};
/** Rules by the number they have on the other side, in `src/layout`. A frame of an animation is there as its rule and which one it is. */
const NUMBERED = new Map();
const numberOf = (r) => { const n = host.nextRule(); NUMBERED.set(n, r); return n; };
const declaredBy = (n) => {
  const r = NUMBERED.get(n); if (!Array.isArray(r)) return placed(flat(mapOf(r)), SHEET.get(r.parentStyleSheet)?.href);
  const [frames, which] = r, out = [];
  for (const f of framesOf(frames)) {
    const places = split(RULE.get(f).selector, ",").map((t) => { t = t.trim().toLowerCase(); return t === "from" ? 0 : t === "to" ? 100 : /^[\d.]+%$/.test(t) ? parseFloat(t) : NaN; }).filter((x) => x >= 0 && x <= 100);
    if (places.length === 0 || which !== undefined && !places.includes(which)) continue;
    // For all frames in one, see `Frames` in `src/layout/frames.blood`. In a frame nothing is important.
    if (which === undefined) out.push("@", places.join(" "), false);
    for (const [name, d] of mapOf(f)) if (!d.important) out.push(name, d.value, false);
  }
  return placed(out, SHEET.get(frames.parentStyleSheet)?.href);
};
const flat = (map) => { const out = []; for (const [n, d] of map) out.push(n, d.value, d.important); return out; };
let indexedAt = -1, indexedKey = -1;
/** Hands over the rules of every tree if a style sheet or the page changed. */
const index = (root) => { host.beforeStyles(); const now = host.changes(); if (indexedAt !== now || indexedKey !== sheetChanges) { ruleIndex(document); for (const s of host.shadows) ruleIndex(s); indexedAt = host.changes(); indexedKey = sheetChanges; } if (root !== undefined && root !== document && !host.HOST.has(root)) ruleIndex(root); };
/** Asks the layout something. It answers with a list if it needs declarations first. */
/** Addresses count from the style sheet they stand in. */
const placed = (list, base) => { for (let i = 1; i < list.length; i += 3) if (list[i].includes("url(")) list[i] = list[i].replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"']*?))\s*\)/gi, (all, a, b, c) => { const u = a ?? b ?? c; if (u === "" || u.startsWith("#") || u.startsWith("data:")) return all; try { return `url("${new window.URL(u, base ?? document.baseURI).href}")`; } catch { return all; } }); return list; };
const ask = host.askStyle = (f, ...args) => { for (;;) { const r = f(...args); if (!Array.isArray(r) || typeof r[0] === "object") return r; for (const n of r) if (typeof n === "number" && !NUMBERED.has(n)) { if (host.foreign("block", n) !== true) host.setBlock(n, []); } else host.setBlock(n, typeof n === "number" ? declaredBy(n) : placed(flat(loosely(host.isNode(args[0]) ? args[0] : document, () => readBlock(n))))); } };
/** The value that applies, before lengths are worked out. */
const specified = host.specified = (e, name) => { index(host.rootOf(e)); return settled(host.styleValue, e, name); };
const fontSize = host.fontSize = (e) => { index(host.rootOf(e)); return settled(host.fontSizeAt, e); };
/** Asks for a style. If the size of a container may have a part in it, the page is laid out first; while that is done, the sizes of before count. */
const settled = (f, e, name, pseudo) => { const v = ask(f, e, name, pseudo); if (v !== true) return v; host.settleLayout(e); return ask(f, e, name, pseudo, true); };
/** A length in pixels: `calc()`, percentages of `whole`, `em` of `size`. `null` for words like `auto`. */
const lengthOf = host.lengthOf = (text, whole, size) => host.lengthIn(text, whole, size);
const custom = specified;
/** How an element is displayed: what floats, stands apart or is a part of a flex box or grid is a block, whatever it says. */
host.displayOf = (e) => {
  const v = specified(e, "display"); if (!v.startsWith("inline")) return v;
  const p = host.parentElement(e); if (p !== null && !/flex|grid/.test(specified(p, "display")) && !/^(absolute|fixed)$/.test(specified(e, "position")) && !/^(left|right|inline-start|inline-end)$/.test(specified(e, "float"))) return v;
  return p === null && v !== "inline" ? v : v === "inline" || v === "inline-block" ? "block" : v.slice(7);
};
const OPPOSITE = { top: "bottom", bottom: "top", left: "right", right: "left" };
/** The box that percentages and insets of a positioned element are about. Without scrolling taken into account. */
const around = (e, position) => {
  let p = host.parentElement(e);
  if (position === "absolute") while (p !== null && specified(p, "position") === "static" && specified(p, "transform") === "none") p = host.parentElement(p);
  else if (position === "fixed") while (p !== null && specified(p, "transform") === "none") p = host.parentElement(p);
  else if (position === "sticky") while (p !== null && specified(p, "overflow-y") === "visible") p = host.parentElement(p);
  else while (p !== null && /^(inline|contents)$/.test(specified(p, "display"))) p = host.parentElement(p);
  const b = p === null ? undefined : host.boxAt(p); if (b === undefined) { const { width, height } = host.windowAt(host.ownerOf(e)) ?? view; return { x: 0, y: 0, width, height }; }
  // Out of the flow, the padding counts as room.
  const size = fontSize(p), edge = (name) => lengthOf(computedValue(p, name, ""), b[2], size) ?? 0, of = (side) => edge(`border-${side}-width`) + (position === "absolute" || position === "fixed" ? 0 : edge("padding-" + side));
  return { x: b[0] + of("left"), y: b[1] + of("top"), width: b[2] - of("left") - of("right"), height: b[3] - of("top") - of("bottom") };
};
/** `top` and its like of a positioned element come out in pixels: what was written, or where the box has ended up. */
const inset = (e, side, v, position) => {
  const size = fontSize(e), show = (n) => +n.toFixed(4) + "px", across = side === "left" || side === "right";
  if (v !== "auto" && !v.includes("%")) { const n = lengthOf(v, null, size); if (n !== null) return show(n); }
  if (v === "auto" && position === "sticky" || !host.hasBox(e)) return v;
  if (position === "relative" && v === "auto") {
    const other = specified(e, OPPOSITE[side]); if (other === "auto") return "0px";
    const n = lengthOf(other, other.includes("%") ? around(e, position)[across ? "width" : "height"] : null, size); return n === null ? v : show(0 - n);
  }
  const cb = around(e, position);
  if (v !== "auto") { const n = lengthOf(v, across ? cb.width : cb.height, size); return n === null ? v : show(n); }
  const b = host.boxAt(e), margin = lengthOf(computedValue(e, "margin-" + side, ""), cb.width, size) ?? 0;
  return show((side === "left" ? b[0] - cb.x : side === "top" ? b[1] - cb.y : side === "right" ? cb.x + cb.width - b[0] - b[2] : cb.y + cb.height - b[1] - b[3]) - margin);
};
/** Whether an element has a width and a height even among letters. */
const isWhole = (e) => host.space(e) !== 0 ? host.name(e) === "svg" : /^(img|input|select|textarea|button|canvas|iframe|embed|object|video|audio|meter|progress)$/.test(host.name(e));
const computedValue = (e, name, pseudo) => {
  if (!host.isConnected(e)) return "";
  if (name.startsWith("--")) return custom(e, name);
  if (pseudo) { index(host.rootOf(e)); const v = settled(host.styleValue, e, name, pseudo); if (name === "font-size" && v?.endsWith("px")) return +parseFloat(v).toFixed(4) + "px"; if (v !== undefined && name.endsWith("color") && !v.includes("(")) return /^(currentcolor)?$/i.test(v) ? computedValue(e, "color", name === "color" ? "" : pseudo) : colorOf(v) ?? v; return v ?? (name === "content" ? "none" : host.isInherited(name) ? computedValue(e, name, "") : host.initialOf(name)); }
  const box = BOXES[name] ?? PAIRS[name];
  if (box !== undefined) { const v = box.map((n) => computedValue(e, n, "")); return v.length === 4 ? shortBox(v) : v[0] === v[1] ? v[0] : v.join(" "); }
  const size = () => fontSize(e), show = (n) => +n.toFixed(4) + "px";
  if (name === "font-size") return show(size());
  if (name === "display") return host.displayOf(e);
  if (name === "width" || name === "height") { const v = specified(e, name); if (!host.hasBox(e) || specified(e, "display") === "inline" && !isWhole(e)) return v === "auto" || v.endsWith("%") ? v : show(lengthOf(v, null, size()) ?? 0); return show(host.contentSize(e)[name]); }
  let v = specified(e, name);
  if (OPPOSITE[name] !== undefined) { const position = specified(e, "position").replace("-webkit-", ""); if (position !== "static") return inset(e, name, v, position); }
  if (NUMBERS[name] !== undefined && MATH.test(v)) { let n = lengthOf(v, null, size()); if (n !== null) { if (name === "z-index" || name === "order") n = Math.round(n); else if (name === "rotate") n = n * 180 / Math.PI; return +n.toFixed(5) + NUMBERS[name]; } }
  if (name === "color" || name.endsWith("-color") || name === "fill" || name === "stroke") {
    if (/^light-dark\(/i.test(v)) { const scheme = specified(e, "color-scheme"); v = split(v.slice(11, -1), ",")[/\bdark\b/.test(scheme) && !/\blight\b/.test(scheme) ? 1 : 0].trim(); }
    if (/^(currentcolor)?$/i.test(v)) { const from = name === "color" ? host.parentElement(e) : e; return from === null ? "rgb(0, 0, 0)" : computedValue(from, "color", ""); }
    // Plain ones are done here; what is mixed, moved between spaces or worked out, on the other side.
    if (!v.includes("(") || /^(rgb|hsl)a?\((?!from\b)[^()]*\)$/i.test(v)) return colorOf(v) ?? v;
    const parent = name === "color" ? host.parentElement(e) : e, current = !/currentcolor/i.test(v) ? "black" : parent === null ? "black" : computedValue(parent, "color", "");
    return computedColor(v, current) ?? colorOf(v) ?? v;
  }
  if (/^border-\w+-width$/.test(name) && /^(none|hidden)$/.test(specified(e, name.replace("width", "style")))) return "0px";
  if (name === "line-height") { if (/^[\d.]+$/.test(v)) return show(v * size()); const n = lengthOf(v, size(), size()); return n === null ? v : show(n); }
  if (name === "font-weight") return { bold: "700", normal: "400", bolder: "700", lighter: "100" }[v] ?? v;
  if (/^(transition|animation)-(duration|delay)$/.test(name)) return split(v, ",").map((x) => { x = x.trim(); return IS_TIME.test(x) ? +(parseFloat(x) * (x.endsWith("ms") ? 0.001 : 1)).toPrecision(6) + "s" : x; }).join(", ");
  if (name === "container") return containerText(LONG[name].map((n) => computedValue(e, n, "")));
  if (name === "transition" || name === "animation") return timesText(name, LONG[name].map((n) => computedValue(e, n, ""))) ?? "";
  if (name === "text-shadow" && v !== "none") return split(v, ",").map((one) => { const p = split(one.trim()), c = p.find((x) => /^currentcolor$/i.test(x) || colorOf(x) !== null); return [c === undefined || /^currentcolor$/i.test(c) ? computedValue(e, "color", "") : computedColor(c, "black") ?? colorOf(c), ...[0, 1, 2].map((i) => show(lengthOf(p.filter((x) => x !== c)[i] ?? "0", null, size()) ?? 0))].join(" "); }).join(", ");
  if (name === "text-decoration") { const [line, style, color, thick] = LONG[name].map((n) => specified(e, n)); return [line, thick === "auto" ? "" : computedValue(e, "text-decoration-thickness", ""), style === "solid" ? "" : style, color === "currentcolor" ? "" : computedValue(e, "text-decoration-color", "")].filter(Boolean).join(" "); }
  if (name === "text-decoration-thickness" || name === "text-underline-offset") { const n = lengthOf(v, size(), size()); return n === null ? v : show(n); }
  if (/^counter-(reset|set)$/.test(name) && v !== "none") return v.replace(/([^\s\d-][^\s]*)(?=\s+[^\s\d+-]|\s*$)/g, "$1 0");
  if (name === "transform" && v !== "none" && v !== "") return host.matrixText(e, v) ?? v;
  if (name === "opacity" && v.endsWith("%")) return String(parseFloat(v) / 100);
  if (name === "border-width" || /^(margin|padding|top|right|bottom|left|border|letter|word-spacing|min|max|row-gap|column-gap|flex-basis|text-indent|outline-width|outline-offset)/.test(name) && !v.endsWith("%")) { const n = lengthOf(v, null, size()); if (n !== null) return show(n); return v === "thin" ? "1px" : v === "medium" ? "3px" : v === "thick" ? "5px" : v; }
  if (v === "" && /^(border|outline|background|font|flex|transition|animation|text-decoration|list-style)$/.test(name)) { if (name === "flex") return ["flex-grow", "flex-shrink", "flex-basis"].map((n) => computedValue(e, n, "")).join(" "); if (name === "font") return `${computedValue(e, "font-style", "") === "normal" ? "" : "italic "}${computedValue(e, "font-weight", "") === "400" ? "" : computedValue(e, "font-weight", "") + " "}${show(size())} ${computedValue(e, "font-family", "")}`; if (name === "border") return `${computedValue(e, "border-top-width", "")} ${computedValue(e, "border-top-style", "")} ${computedValue(e, "border-top-color", "")}`; if (name === "background") return `${computedValue(e, "background-color", "")} none repeat scroll 0% 0% / auto padding-box border-box`; return "none"; }
  return v;
};
/** Declarations as names and values by turns, every shorthand in its parts. */
host.declared = (text) => { const out = []; for (const [name, d] of loosely(document, () => readBlock(text))) out.push([name, d.value]); return out; };
host.computed = (e, name) => computedValue(e, name, "");
const COMPUTED = field();
host.def(window, { getComputedStyle(e, pseudo = null) { if (!host.isNode(e) || host.kind(e) !== 1) throw new TypeError("Failed to execute 'getComputedStyle' on 'Window': parameter 1 is not of type 'Element'."); const p = pseudo === null ? "" : String(pseudo).replace(/^::?/, ""); if (p === "") return COMPUTED.get(e) ?? COMPUTED.set(e, declaration({ computed: true, element: e, pseudo: "" })); return declaration({ computed: true, element: e, pseudo: p }); } });
host.indexStyles = index;
/** Another number whenever a style may be another one. */
host.stylesAt = () => host.changes() + sheetChanges * 2 ** 32;
Object.assign(host, { split });
host.sheets = { ruleOf: (n) => [NUMBERED.get(n)].flat()[0], make: newSheet, RULE, handOver, importsIn, addressOf, declaredBy };
})
