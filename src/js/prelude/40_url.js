// URL and URLSearchParams, after https://url.spec.whatwg.org.
(function (host, window) {
"use strict";
const { platform, isObject, iteratorClass, call, needFunction: need } = host;
const SPECIAL = { "http": "80", "https": "443", "ws": "80", "wss": "443", "ftp": "21", "file": "" };
const isSpecial = (s) => Object.hasOwn(SPECIAL, s);

const encoder = (extra) => {
  const cache = new Map();
  /** Percent-encodes what may not stand at this place in an address. */
  return (text) => {
    if (/^[A-Za-z0-9\-._~!$&()*+,;=:@/]*$/.test(text)) return text;
    let out = "";
    for (const c of text) {
      let v = cache.get(c);
      if (v === undefined) {
        const n = c.codePointAt(0);
        if (n > 0x20 && n < 0x7f && !extra.includes(c)) v = c;
        else { v = ""; for (const b of new Uint8Array(host.encodeText(c))) v += "%" + (b < 16 ? "0" : "") + b.toString(16).toUpperCase(); }
        cache.set(c, v);
      }
      out += v;
    }
    return out;
  };
};
const C0 = encoder(""), encodeFragment = encoder(" \"<>`"), encodeQuery = encoder(" \"#<>"), encodeSpecialQuery = encoder(" \"#<>'"), encodePath = encoder(" \"#<>?^`{}"), encodeUser = encoder(" \"#<>?^`{}/:;=@[\\]|");
/** In a path without slashes a space stays; only control characters are encoded. */
const encodeOpaque = (text) => { if (/^[\x20-\x7e]*$/.test(text)) return text; let out = ""; for (const c of text) out += c === " " ? " " : C0(c); return out; };
const decode = (text) => { if (!text.includes("%")) return new Uint8Array(host.encodeText(text)); const bytes = new Uint8Array(host.encodeText(text)), out = []; for (let i = 0; i < bytes.length; i++) { if (bytes[i] === 37 && i + 2 < bytes.length) { const h = String.fromCharCode(bytes[i + 1], bytes[i + 2]); if (/^[0-9a-fA-F]{2}$/.test(h)) { out.push(parseInt(h, 16)); i += 2; continue; } } out.push(bytes[i]); } return new Uint8Array(out); };
const textOf = (bytes) => host.decodeText(bytes.buffer, bytes.byteOffset, bytes.length, false);

// Names of hosts

const punycode = (label) => {
  const points = [...label].map((c) => c.codePointAt(0)), plain = points.filter((n) => n < 128);
  let out = String.fromCharCode(...plain), n = 128, delta = 0, bias = 72, done = plain.length;
  const b = done;
  if (b) out += "-";
  const digit = (d) => String.fromCharCode(d < 26 ? d + 97 : d + 22);
  while (done < points.length) {
    const m = Math.min(...points.filter((p) => p >= n));
    delta += (m - n) * (done + 1); n = m;
    for (const p of points) {
      if (p < n) delta++;
      if (p !== n) continue;
      let q = delta;
      for (let k = 36; ; k += 36) { const t = k <= bias ? 1 : k >= bias + 26 ? 26 : k - bias; if (q < t) break; out += digit(t + (q - t) % (36 - t)); q = Math.floor((q - t) / (36 - t)); }
      out += digit(q);
      let d = done === b ? Math.floor(delta / 700) : delta >> 1, k = 0;
      d += Math.floor(d / (done + 1));
      while (d > 455) { d = Math.floor(d / 35); k += 36; }
      bias = k + Math.floor(36 * d / (d + 38));
      delta = 0; done++;
    }
    delta++; n++;
  }
  return "xn--" + out;
};
const parseV4 = (text) => {
  const parts = text.split(".");
  if (parts.length > 1 && parts[parts.length - 1] === "") parts.pop();
  const last = parts[parts.length - 1];
  if (!/^(\d+|0[xX][0-9a-fA-F]*)$/.test(last)) return undefined; // a name, not a number
  if (parts.length > 4) return null;
  const numbers = [];
  for (const p of parts) { if (p === "") return null; const n = /^0[xX]/.test(p) ? (/^0[xX][0-9a-fA-F]*$/.test(p) ? parseInt(p.slice(2) || "0", 16) : NaN) : p.length > 1 && p[0] === "0" ? (/^[0-7]+$/.test(p) ? parseInt(p, 8) : NaN) : /^\d+$/.test(p) ? +p : NaN; if (n !== n) return null; numbers.push(n); }
  for (let i = 0; i < numbers.length - 1; i++) if (numbers[i] > 255) return null;
  if (numbers[numbers.length - 1] >= 256 ** (5 - numbers.length)) return null;
  let v = numbers[numbers.length - 1];
  for (let i = 0; i < numbers.length - 1; i++) v += numbers[i] * 256 ** (3 - i);
  return [Math.floor(v / 16777216) % 256, Math.floor(v / 65536) % 256, Math.floor(v / 256) % 256, v % 256].join(".");
};
const parseV6 = (text) => {
  let tail = [];
  const v4 = /^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (v4) { const n = v4.slice(2).map(Number); if (n.some((x, i) => x > 255 || String(x) !== v4[i + 2])) return null; tail = [n[0] * 256 + n[1], n[2] * 256 + n[3]]; text = v4[1]; if (text.endsWith("::")) ; else text = text.slice(0, -1); }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const read = (t) => t === "" ? [] : t.split(":").map((p) => /^[0-9a-fA-F]{1,4}$/.test(p) ? parseInt(p, 16) : NaN);
  const a = read(halves[0]), b = halves.length === 2 ? [...read(halves[1]), ...tail] : [];
  const all = halves.length === 2 ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill(0), ...b] : [...a, ...tail];
  if (all.length !== 8 || all.some((n) => n !== n) || (halves.length === 2 && a.length + b.length > 7)) return null;
  let best = -1, size = 1;
  for (let i = 0; i < 8; i++) { let j = i; while (j < 8 && all[j] === 0) j++; if (j - i > size) { best = i; size = j - i; } if (j > i) i = j; }
  let out = "";
  for (let i = 0; i < 8; i++) { if (i === best) { out += i === 0 ? "::" : ":"; i += size - 1; continue; } out += all[i].toString(16) + (i < 7 ? ":" : ""); }
  return out;
};
const parseHost = (text, special) => {
  if (text[0] === "[") { if (!text.endsWith("]")) return null; const v = parseV6(text.slice(1, -1)); return v === null ? null : `[${v}]`; }
  if (!special) return /[\0\t\n\r #/:<>?@[\\\]^|]/.test(text) ? null : C0(text);
  let name = textOf(decode(text)).normalize("NFKC").toLowerCase().replace(/[\u3002\uff0e\uff61]/g, ".").replace(/[\u00ad\u200b\u2060\ufeff]/g, "");
  if (/[^\0-\x7f]/.test(name)) name = name.split(".").map((l) => /[^\0-\x7f]/.test(l) ? punycode(l) : l).join(".");
  if (name === "" || /[\0-\x20"#%/:<>?@[\\\]^`{|}\x7f]/.test(name)) return null;
  const v4 = parseV4(name);
  return v4 === undefined ? name : v4;
};

// Addresses

/** Pages in old encodings send the query of a link in theirs. Characters it does not have come as `%26%23` and a number. */
const queryIn = (text, charset) => { let out = ""; for (const b of new Uint8Array(host.encodeAs(host.outputOf(charset), text, true))) out += b > 0x20 && b < 0x7f && !(b === 0x22 || b === 0x23 || b === 0x27 || b === 0x3c || b === 0x3e) ? String.fromCharCode(b) : "%" + (b < 16 ? "0" : "") + b.toString(16).toUpperCase(); return out; };

const isDrive = (s) => /^[A-Za-z][:|]$/.test(s), one = (s) => /^(\.|%2e)$/i.test(s), two = (s) => /^(\.|%2e){2}$/i.test(s);
/** The parts of an address, or `null`. `base` is a parsed one. */
const parse = host.parseUrl = (input, base, charset = "UTF-8") => {
  input = input.replace(/^[\0-\x20]+|[\0-\x20]+$/g, "").replace(/[\t\n\r]/g, "");
  let fragment = null, query = null;
  const u = { scheme: "", user: "", password: "", host: null, port: "", path: [], opaque: null, query: null, fragment: null };
  const hash = input.indexOf("#");
  if (hash >= 0) { fragment = encodeFragment(input.slice(hash + 1)); input = input.slice(0, hash); }
  const m = /^([A-Za-z][A-Za-z0-9+\-.]*):/.exec(input);
  let rest = input;
  const cut = () => { const q = rest.indexOf("?"); if (q >= 0) { query = rest.slice(q + 1); rest = rest.slice(0, q); } };
  const finish = () => { if (query !== null) u.query = !isSpecial(u.scheme) ? encodeQuery(query) : charset === "UTF-8" || /^wss?$/.test(u.scheme) || (charset === "ISO-2022-JP" ? /^[\t -~]*$/ : /^[\0-\x7f]*$/).test(query) ? encodeSpecialQuery(query) : queryIn(query, charset); u.fragment = fragment; return u; };
  const copy = (withPath) => { u.scheme = base.scheme; u.user = base.user; u.password = base.password; u.host = base.host; u.port = base.port; if (withPath) u.path = base.path.slice(); };
  const walk = (text) => {
    const special = isSpecial(u.scheme), parts = (special ? text.replace(/\\/g, "/") : text).split("/");
    parts.forEach((p, i) => {
      const isLast = i === parts.length - 1;
      if (two(p)) { if (!(u.scheme === "file" && u.path.length === 1 && /^[A-Za-z]:$/.test(u.path[0]))) u.path.pop(); if (isLast) u.path.push(""); }
      else if (one(p)) { if (isLast) u.path.push(""); }
      else { if (u.scheme === "file" && u.path.length === 0 && isDrive(p)) p = p[0] + ":"; u.path.push(encodePath(p)); }
    });
  };
  const authority = (text) => {
    const special = isSpecial(u.scheme), end = text.search(special ? /[/\\?]/ : /[/?]/), all = end < 0 ? text : text.slice(0, end);
    rest = end < 0 ? "" : text.slice(end);
    const at = all.lastIndexOf("@");
    let place = all;
    if (at >= 0) { const who = all.slice(0, at), colon = who.indexOf(":"); u.user = encodeUser(colon < 0 ? who : who.slice(0, colon)); u.password = colon < 0 ? "" : encodeUser(who.slice(colon + 1)); place = all.slice(at + 1); if (place === "") return false; }
    const port = /:([^\]:]*)$/.exec(place);
    if (port && !/\[[^\]]*$/.test(place.slice(0, port.index))) { if (!/^\d*$/.test(port[1]) || +port[1] > 65535) return false; u.port = port[1] === "" || String(+port[1]) === SPECIAL[u.scheme] ? "" : String(+port[1]); place = place.slice(0, port.index); if (place === "") return false; }
    if (place === "" && special) return false;
    u.host = place === "" ? "" : parseHost(place, special);
    return u.host !== null;
  };
  const relative = () => { // `rest` against `base`, same scheme
    const special = isSpecial(base.scheme);
    if (/^\/\//.test(rest) || (special && /^[/\\]{2}/.test(rest))) { u.scheme = base.scheme; return special && u.scheme !== "file" ? authority(rest.replace(/^[/\\]+/, "")) && after() : authority(rest.slice(2)) && after(); }
    cut();
    if (rest === "") { copy(true); if (query === null) { u.query = base.query; u.fragment = fragment; return u; } return finish(); }
    if (rest[0] === "/" || (special && rest[0] === "\\")) { copy(false); walk(rest.slice(1)); return finish(); }
    copy(true); u.path.pop(); walk(rest); return finish();
  };
  const after = () => { cut(); if (rest === "") { if (isSpecial(u.scheme)) u.path = [""]; } else walk(rest.slice(1)); return finish(); };
  if (m) {
    u.scheme = m[1].toLowerCase(); rest = input.slice(m[0].length);
    if (u.scheme === "file") {
      if (/^[/\\]{2}/.test(rest)) {
        rest = rest.slice(2);
        const end = rest.search(/[/\\?]/), name = end < 0 ? rest : rest.slice(0, end);
        if (isDrive(name)) { u.host = ""; cut(); walk(rest); return finish(); }
        u.host = name === "" ? "" : parseHost(name, true);
        if (u.host === null) return null;
        if (u.host === "localhost") u.host = "";
        rest = end < 0 ? "" : rest.slice(end);
        return after();
      }
      u.host = "";
      if (base && base.scheme === "file" && !/^[/\\]/.test(rest)) { const kept = rest; rest = kept; return relative() || null; }
      cut(); walk(/^[/\\]/.test(rest) ? rest.slice(1) : rest); return finish();
    }
    if (isSpecial(u.scheme)) {
      if (base && base.scheme === u.scheme && !/^[/\\]/.test(rest)) return relative() || null;
      return authority(rest.replace(/^[/\\]+/, "")) ? after() : null;
    }
    if (rest.startsWith("//")) return authority(rest.slice(2)) ? after() : null;
    cut();
    if (rest[0] === "/") { walk(rest.slice(1)); return finish(); }
    u.opaque = encodeOpaque(rest); return finish();
  }
  if (!base) return null;
  if (base.opaque !== null) { if (input !== "" || fragment === null) return null; Object.assign(u, base); u.fragment = fragment; return u; }
  if (base.scheme === "file" && !/^[/\\]{2}/.test(rest) && isDrive(rest.slice(0, 2)) && /^(?:$|[/\\?])/.test(rest.slice(2))) { u.scheme = "file"; u.host = ""; cut(); walk(rest); return finish(); }
  return relative() || null;
};
const pathOf = (u) => u.opaque !== null ? u.opaque : u.path.map((p) => "/" + p).join("");
const write = host.writeUrl = (u, withFragment = true) => {
  let out = u.scheme + ":";
  if (u.host !== null) { out += "//"; if (u.user !== "" || u.password !== "") out += u.user + (u.password === "" ? "" : ":" + u.password) + "@"; out += u.host + (u.port === "" ? "" : ":" + u.port); }
  else if (u.opaque === null && u.path.length > 1 && u.path[0] === "") out += "/.";
  return out + pathOf(u) + (u.query === null ? "" : "?" + u.query) + (withFragment && u.fragment !== null ? "#" + u.fragment : "");
};
const originOf = host.originOf = (u) => u.scheme === "blob" ? (() => { const inner = parse(u.opaque ?? ""); return inner && /^https?$/.test(inner.scheme) ? originOf(inner) : "null"; })() : isSpecial(u.scheme) && u.scheme !== "file" ? `${u.scheme}://${u.host}${u.port === "" ? "" : ":" + u.port}` : "null";

// The query as a list

const formEncode = host.formEncode = (text) => { let out = ""; for (const b of typeof text === "string" ? new Uint8Array(host.encodeText(text)) : text) { const c = String.fromCharCode(b); out += /[A-Za-z0-9*\-._]/.test(c) ? c : c === " " ? "+" : "%" + (b < 16 ? "0" : "") + b.toString(16).toUpperCase(); } return out; };
const readQuery = host.readQuery = (text) => text.split("&").filter((p) => p !== "").map((p) => { const i = p.indexOf("="), get = (s) => textOf(decode(s.replace(/\+/g, " "))); return i < 0 ? [get(p), ""] : [get(p.slice(0, i)), get(p.slice(i + 1))]; });
class URLSearchParams {
  #list = []; #owner = null;
  constructor(init = "") {
    if (init !== null && typeof init === "object" || typeof init === "function") {
      const method = init[Symbol.iterator];
      if (method !== undefined && method !== null) for (const pair of init) { const p = [...pair]; if (p.length !== 2) throw new TypeError("Failed to construct 'URLSearchParams': Sequence initializer must only contain pair elements"); this.#list.push([String(p[0]).toWellFormed(), String(p[1]).toWellFormed()]); }
      else for (const k of Reflect.ownKeys(init)) { if (Object.getOwnPropertyDescriptor(init, k)?.enumerable) this.#list.push([String(k).toWellFormed(), String(init[k]).toWellFormed()]); }
    } else { init = String(init); this.#list = readQuery((init[0] === "?" ? init.slice(1) : init).toWellFormed()); }
  }
  static tie(p, owner, list) { p.#owner = owner; if (list) p.#list = list; }
  #changed() { if (this.#owner) this.#owner(this.toString()); }
  get size() { return this.#list.length; }
  append(k, v) { this.#list.push([String(k), String(v)]); this.#changed(); }
  delete(k, v = undefined) { k = String(k); this.#list = this.#list.filter((p) => p[0] !== k || (v !== undefined && p[1] !== String(v))); this.#changed(); }
  get(k) { k = String(k); return this.#list.find((p) => p[0] === k)?.[1] ?? null; }
  getAll(k) { k = String(k); return this.#list.filter((p) => p[0] === k).map((p) => p[1]); }
  has(k, v = undefined) { k = String(k); return this.#list.some((p) => p[0] === k && (v === undefined || p[1] === String(v))); }
  set(k, v) { k = String(k); v = String(v); const i = this.#list.findIndex((p) => p[0] === k); if (i < 0) this.#list.push([k, v]); else { this.#list[i][1] = v; this.#list = this.#list.filter((p, j) => j <= i || p[0] !== k); } this.#changed(); }
  sort() { this.#list.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0); this.#changed(); }
  forEach(f, self = undefined) { need(f); for (let i = 0; i < this.#list.length; i++) call(f, self, this.#list[i][1], this.#list[i][0], this); }
  toString() { return this.#list.map(([k, v]) => `${formEncode(k)}=${formEncode(v)}`).join("&"); }
  static at(p, i) { return p.#list[i]; }
}
const { tie, at } = URLSearchParams;
delete URLSearchParams.tie; delete URLSearchParams.at;
const PairIterator = iteratorClass(class { #o; #at; #i = 0; #kind; constructor(o, at, kind) { this.#o = o; this.#at = at; this.#kind = kind; } next() { const p = this.#at(this.#o, this.#i++); return p === undefined ? { value: undefined, done: true } : { value: this.#kind === 2 ? [p[0], p[1]] : p[this.#kind], done: false }; } }, "Iterator");
/** `keys`, `values` and `entries` for a class that is a list of pairs. */
const pairs = host.pairs = (C, at) => { host.def(C.prototype, { keys() { return new PairIterator(this, at, 0); }, values() { return new PairIterator(this, at, 1); }, entries() { return new PairIterator(this, at, 2); } }); host.alias(C.prototype, Symbol.iterator, "entries"); };
pairs(URLSearchParams, at);
platform(URLSearchParams);


class URL {
  #u; #params = null;
  constructor(url, base = undefined) {
    const from = base === undefined ? null : parse(String(base).toWellFormed());
    this.#u = base !== undefined && from === null ? null : parse(String(url).toWellFormed(), from);
    if (this.#u === null) { const e = new TypeError("Failed to construct 'URL': Invalid URL"); e.code = "ERR_INVALID_URL"; throw e; }
  }
  static canParse(url, base = undefined) { try { new URL(url, base); return true; } catch { return false; } }
  static parse(url, base = undefined) { try { return new URL(url, base); } catch { return null; } }
  static createObjectURL(blob) { if (arguments.length === 0) throw new TypeError("Failed to execute 'createObjectURL' on 'URL': 1 argument required, but only 0 present."); if (!host.isBlob?.(blob)) throw new TypeError("Failed to execute 'createObjectURL' on 'URL': parameter 1 is not of type 'Blob'."); const url = `blob:${window.location?.origin ?? "null"}/${window.crypto.randomUUID()}`; host.blobs.set(url, blob); return url; }
  static revokeObjectURL(url) { host.blobs.delete(String(url)); }
  #sync() { if (this.#params) tie(this.#params, this.#listen, readQuery(this.#u.query ?? "")); }
  #listen = (text) => { this.#u.query = text === "" ? null : text; };
  get href() { return write(this.#u); }
  set href(v) { const u = parse(String(v)); if (u === null) throw new TypeError("Failed to set the 'href' property on 'URL': Invalid URL"); this.#u = u; this.#sync(); }
  get origin() { return originOf(this.#u); }
  get protocol() { return this.#u.scheme + ":"; }
  set protocol(v) { const m = /^([A-Za-z][A-Za-z0-9+\-.]*)/.exec(String(v)); if (!m) return; const s = m[1].toLowerCase(), u = this.#u; if (isSpecial(s) !== isSpecial(u.scheme) || (s === "file" && (u.user || u.password || u.port)) || (u.scheme === "file" && u.host === "")) return; u.scheme = s; if (u.port === SPECIAL[s]) u.port = ""; }
  get username() { return this.#u.user; } set username(v) { if (this.#u.host) this.#u.user = encodeUser(String(v)); }
  get password() { return this.#u.password; } set password(v) { if (this.#u.host) this.#u.password = encodeUser(String(v)); }
  get host() { const u = this.#u; return u.host === null ? "" : u.host + (u.port === "" ? "" : ":" + u.port); }
  set host(v) { const u = this.#u; if (u.opaque !== null) return; const t = parse(`${isSpecial(u.scheme) ? u.scheme : "x"}://${String(v).replace(/[/?#].*$/s, "")}/`); if (t && t.host !== "" && !t.user) { u.host = t.host; if (/:\d+/.test(String(v))) u.port = t.port; } }
  get hostname() { return this.#u.host ?? ""; }
  set hostname(v) { const u = this.#u; if (u.opaque !== null) return; const h = parseHost(String(v).replace(/[/?#:].*$/s, ""), isSpecial(u.scheme)); if (h) u.host = h; }
  get port() { return this.#u.port; }
  set port(v) { const u = this.#u; if (!u.host || u.scheme === "file") return; v = String(v); const m = /^\d+/.exec(v); if (v === "") u.port = ""; else if (m && +m[0] <= 65535) u.port = String(+m[0]) === SPECIAL[u.scheme] ? "" : String(+m[0]); }
  get pathname() { return pathOf(this.#u); }
  set pathname(v) { const u = this.#u; if (u.opaque !== null) return; const t = parse(`${isSpecial(u.scheme) ? "http" : "x"}://h/${String(v).replace(isSpecial(u.scheme) ? /^[/\\]/ : /^\//, "").replace(/\?/g, "%3F").replace(/#/g, "%23")}`); if (t) u.path = t.path; }
  get search() { return this.#u.query ? "?" + this.#u.query : ""; }
  set search(v) { v = String(v); const q = v[0] === "?" ? v.slice(1) : v; this.#u.query = q === "" ? null : (isSpecial(this.#u.scheme) ? encodeSpecialQuery : encodeQuery)(q.replace(/[\t\n\r]/g, "")); this.#sync(); }
  get searchParams() { if (!this.#params) { this.#params = new URLSearchParams(); this.#sync(); } return this.#params; }
  get hash() { return this.#u.fragment ? "#" + this.#u.fragment : ""; }
  set hash(v) { v = String(v); const h = v[0] === "#" ? v.slice(1) : v; this.#u.fragment = h === "" ? null : encodeFragment(h.replace(/[\t\n\r]/g, "")); }
  toString() { return this.href; }
  toJSON() { return this.href; }
}
platform(URL);
host.blobs = new Map();
window.webkitURL = URL;
Object.defineProperty(window, "webkitURL", { enumerable: false });
})
