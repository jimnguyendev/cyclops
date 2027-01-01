// What `40_url.js` and `52_style.js` find around them in the world where style sheets of other sites are
// read, see `src/js/foreign.blood`. There is no page here, only rules and what becomes of them.
(function (host, window) {
"use strict";
const nothing = () => {}, { setHook } = host;
const field = () => { const m = new WeakMap(); return { get: (o) => m.get(o), set: (o, v) => { m.set(o, v); return v; }, has: (o) => m.has(o), drop: (o) => { m.delete(o); } }; };
Object.assign(host, {
  field, platform: (C) => host.expose({ [C.name]: C }), handlers: nothing, changeAttr: nothing, setHook: nothing,
  /** For `foreign.js`: the hooks that the page's own scripts have set stay as they are. */
  answerAs: setHook,
  fault: (name, text) => new Error(text), attr: () => null, isHtml: () => false, shadows: new Set(),
  isQuirky: () => host.isLoose === true,
  // `@supports selector(...)` asks this way whether a selector can be read.
  matches: (e, text) => { if (host.selectorText(text) === null) throw new Error("not a selector"); return false; },
});
window.EventTarget = class {}; window.Event = class {};
window.document = { documentElement: {}, baseURI: "about:blank" };
})
