// Answers the page's `host.foreign(...)` about style sheets of other sites, see `src/js/foreign.blood`.
// What is answered here the page can get to know, so it is no more than it could find out in Chrome.
(function (host, window) {
"use strict";
const { JSON, view, sheets: { make, RULE, handOver, importsIn, addressOf, declaredBy, ruleOf } } = host, known = [], LOOSE = new WeakMap();
/** From here on things are read as in the document that the sheet belongs to: old pages forgive more. */
const readAs = (sheet) => { host.isLoose = LOOSE.get(sheet) === true; return sheet; };
const DOES = {
  /** A new sheet: its number, and the addresses of those that it imports. */
  read(text, href, isLoose) { const s = make(text.replace(/^\ufeff/, ""), null, href); LOOSE.set(s, isLoose); readAs(s); return JSON.stringify({ key: known.push(s) - 1, imports: importsIn(s).map((r) => addressOf(r)) }); },
  import(key, i, child) { RULE.get(importsIn(known[key])[i]).child = known[child]; },
  /** Hands the rules over to the layout that is being given its index. */
  index(key, id, seen, layer, when) {
    Object.assign(view, JSON.parse(seen)); host.asksContainers = false;
    const about = { id, size: undefined, mark: `of ${key}, `, order: 0, faces: [], papers: [], generated: { selectors: [], names: new Set() } };
    handOver(about, readAs(known[key]), layer, when);
    return JSON.stringify({ containers: host.asksContainers, names: [...about.generated.names], papers: about.papers, faces: about.faces.map(([r, base]) => [RULE.get(r).body, base]) });
  },
  block(n) { readAs(ruleOf(n)?.parentStyleSheet); host.setBlock(n, declaredBy(n)); return true; },
};
host.answerAs("foreign", (what, ...args) => DOES[what](...args));
})
