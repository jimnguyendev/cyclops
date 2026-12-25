// Values that leave the machine: to another page, or to a database.
//
// `freeze` says what each object is, in a list, and lists the arrays with all the bytes, which nobody
// has copied yet. In JSON a list
// stands for an object by its place, an object for a value that JSON does not have.
(function (host, window) {
"use strict";
const { JSON } = host; // not the page's
const { isObject } = host;
const { defineProperty } = Object;
const freeze = host.freeze = (value, ports = []) => {
  const items = [], places = new Map(), parts = []; let size = 0;
  const store = (bytes) => { const at = size; parts.push(bytes); size += bytes.length; return [at, bytes.length]; };
  const put = (v) => {
    switch (typeof v) {
      case "undefined": return { u: 1 };
      case "number": return Number.isFinite(v) && !Object.is(v, -0) ? v : { n: Object.is(v, -0) ? "-0" : String(v) };
      case "bigint": return { b: String(v) };
      case "object": break;
      default: host.canClone(v); return v;
    }
    if (v === null) return null;
    let at = places.get(v); if (at !== undefined) return [at];
    at = items.length; places.set(v, at); items.push(null); items[at] = describe(v); return [at];
  };
  const describe = (v) => {
    if (ports.includes(v)) return ["port", ports.indexOf(v)];
    const typed = host.viewInfo(v); if (typed !== undefined) return ["view", typed[4], put(typed[0]), typed[1], typed[2]];
    if (host.isBlob(v)) return ["blob", v.type, ...store(host.blobBytes(v)), v instanceof window.File ? v.name : null, v.lastModified ?? 0];
    host.canClone(v);
    if (host.isClass(v, "ArrayBuffer")) return ["buffer", ...store(new Uint8Array(v))];
    if (host.isClass(v, "Date")) return ["date", put(host.dateValue(v))];
    if (host.isClass(v, "RegExp")) return ["regexp", host.regexSource(v), host.regexFlags(v)];
    if (host.isClass(v, "Boxed")) return ["boxed", put(v.valueOf())];
    if (host.isClass(v, "Map")) return ["map", [...v].map(([k, x]) => [put(k), put(x)])];
    if (host.isClass(v, "Set")) return ["set", [...v].map(put)];
    if (host.isClass(v, "Error")) return ["error", v.name, v.message, v.stack, Object.hasOwn(v, "cause") ? put(v.cause) : null];
    if (host.isClass(v, "Module")) return ["module", ...store(new Uint8Array(host.moduleBytes(v)))];
    if (host.isKey(v)) return ["key", ...host.keyParts(v)];
    const image = host.imageParts?.(v); if (image !== undefined) return ["image", ...image.map(put)];
    const known = host.knownParts?.(v); if (known !== undefined) return ["known", ...known];
    return [Array.isArray(v) ? "array" : "object", v.length ?? 0, Object.keys(v).map((k) => [k, put(v[k])])];
  };
  const root = put(value); return { root, items, parts, size };
};
/** The canvas is built when a script first asks for one of its names. */
host.imageFrom = (...parts) => window.ImageData && host.makeImage(...parts);
const thaw = host.thaw = ({ root, items }, bytes, ports = []) => {
  // Often a message is about one large buffer. Then these are its bytes, and nobody else needs them.
  const made = new Map(), cut = (at, n) => n > 0 && n === bytes.buffer.byteLength ? bytes : bytes.slice(at, at + n);
  const get = (v) => { if (!isObject(v)) return v; if (Array.isArray(v)) return made.has(v[0]) ? made.get(v[0]) : make(v[0]); return v.u ? undefined : v.n !== undefined ? Number(v.n) : BigInt(v.b); };
  const make = (at) => {
    const [what, a, b, c, d, e] = items[at], keep = (o) => { made.set(at, o); return o; };
    switch (what) {
      case "port": return keep(ports[a]);
      case "view": return keep(new window[a](get(b), c, d));
      case "blob": return keep(d === null ? new window.Blob([cut(b, c)], { type: a }) : new window.File([cut(b, c)], d, { type: a, lastModified: e }));
      case "known": return keep(new window[a](...b));
      case "image": return keep(host.imageFrom(...[a, b, c, d].map(get)));
      case "key": return keep(host.keyFrom([a, b, c, d, e]));
      case "module": return keep(host.moduleFrom(cut(a, b)));
      case "buffer": return keep(cut(a, b).buffer);
      case "date": return keep(new Date(get(a)));
      case "regexp": return keep(new RegExp(a, b));
      case "boxed": return keep(Object(get(a)));
      case "map": { const o = keep(new Map()); for (const [k, v] of a) o.set(get(k), get(v)); return o; }
      case "set": { const o = keep(new Set()); for (const v of a) o.add(get(v)); return o; }
      case "error": { const C = { EvalError, RangeError, ReferenceError, SyntaxError, TypeError, URIError }[a] ?? Error, o = keep(new C(b)); defineProperty(o, "stack", { value: c, writable: true, configurable: true }); if (d !== null) defineProperty(o, "cause", { value: get(d), writable: true, configurable: true }); return o; }
      default: { const o = keep(what === "array" ? new Array(a) : {}); for (const [k, v] of b) defineProperty(o, k, { value: get(v), writable: true, enumerable: true, configurable: true }); return o; }
    }
  };
  return get(root);
};

/** The same as one piece of bytes: the length of the JSON, the JSON, the bytes. */
host.toBytes = (value) => {
  const { root, items, parts, size } = freeze(value), json = new Uint8Array(host.encodeText(JSON.stringify({ root, items })));
  const out = new Uint8Array(4 + json.length + size); let at = 4 + json.length;
  new DataView(out.buffer).setUint32(0, json.length, true); out.set(json, 4);
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
host.fromBytes = (packed) => {
  const end = 4 + new DataView(packed.buffer, packed.byteOffset).getUint32(0, true);
  return thaw(JSON.parse(host.decodeText(packed.buffer, packed.byteOffset + 4, end - 4, false)), packed.subarray(end));
};
})
