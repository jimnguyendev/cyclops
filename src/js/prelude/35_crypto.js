// Random numbers, hashes, ciphers and keys: `crypto`.
(function (host, window) {
"use strict";
const { JSON } = host; // not the page's
const { fault, isObject, expose, platform, bytesOf, STATE } = host;
const illegal = () => { throw new TypeError("Illegal constructor"); };

const hex = (b) => (b < 16 ? "0" : "") + b.toString(16);
class Crypto {
  #subtle = new SubtleCrypto(STATE);
  constructor(key) { if (key !== STATE) illegal(); }
  get subtle() { return this.#subtle; }
  getRandomValues(array) {
    const info = host.typedInfo(array);
    if (info === undefined || info[4].startsWith("Float")) throw fault("TypeMismatchError", "The provided value is not an integer typed array");
    if (array.byteLength > 65536) throw fault("QuotaExceededError", `The ArrayBufferView's byte length (${array.byteLength}) exceeds the number of bytes of entropy available via this API (65536).`);
    new Uint8Array(array.buffer, array.byteOffset, array.byteLength).set(new Uint8Array(host.randomBytes(array.byteLength)));
    return array;
  }
  randomUUID() { const b = new Uint8Array(host.randomBytes(16)); b[6] = b[6] & 15 | 64; b[8] = b[8] & 63 | 128; const s = Array.from(b, hex).join(""); return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`; }
}

// Keys

const USAGES = ["encrypt", "decrypt", "sign", "verify", "deriveKey", "deriveBits", "wrapKey", "unwrapKey"];
class CryptoKey {
  #type; #extractable; #algorithm; #usages; #bytes;
  constructor(key, type, extractable, algorithm, usages, bytes) { if (key !== STATE) illegal(); this.#type = type; this.#extractable = extractable; this.#algorithm = algorithm; this.#usages = USAGES.filter((u) => usages.includes(u)); this.#bytes = bytes; }
  get type() { return this.#type; } get extractable() { return this.#extractable; } get algorithm() { return this.#algorithm; } get usages() { return this.#usages; }
  static bytes = (k) => k.#bytes; static is = (k) => isObject(k) && #bytes in k;
}
const secretOf = CryptoKey.bytes, isKey = CryptoKey.is; delete CryptoKey.bytes; delete CryptoKey.is;
/** What makes the same key in another machine, see `freeze`. */
host.keyParts = (v) => [v.type, v.extractable, v.algorithm, v.usages, host.base64Of(secretOf(v), 0, secretOf(v).byteLength)];
host.isKey = isKey; host.keyFrom = ([type, extractable, algorithm, usages, text]) => new CryptoKey(STATE, type, extractable, algorithm, usages, host.bytesOfBase64(text));

const HASHES = { "SHA-1": 20, "SHA-256": 32, "SHA-384": 48, "SHA-512": 64 }, CIPHERS = ["encrypt", "decrypt", "wrapKey", "unwrapKey"];
/** What each algorithm can be used for. */
const KNOWN = { "AES-GCM": CIPHERS, "AES-CBC": CIPHERS, "AES-CTR": CIPHERS, "AES-KW": ["wrapKey", "unwrapKey"], HMAC: ["sign", "verify"], PBKDF2: ["deriveKey", "deriveBits"], HKDF: ["deriveKey", "deriveBits"] };
const isAes = (name) => name.startsWith("AES-");

/** Algorithms come by name, or as an object with a name and more. Upper and lower case do not matter. */
const named = (algorithm, known) => {
  if (isObject(algorithm) && algorithm.name === undefined) throw new TypeError("Algorithm: name: Missing or not a string");
  const said = String(isObject(algorithm) ? algorithm.name : algorithm), name = Object.keys(known).find((k) => k.toLowerCase() === said.toLowerCase());
  if (name === undefined) throw fault("NotSupportedError", "Algorithm: Unrecognized name"); return name;
};
const hashIn = (algorithm, who) => { if (algorithm?.hash === undefined) throw new TypeError(`${who}: hash: Missing required property`); return named(algorithm.hash, HASHES); };
/** A copy, because the page may change its bytes while it waits. */
const copied = (v, what) => { const bytes = bytesOf(v); if (bytes === undefined) throw new TypeError(`${what}: Not a BufferSource`); return bytes.slice().buffer; };
const needKey = (k, name, usage) => {
  if (!isKey(k)) throw new TypeError("parameter 2 is not of type 'CryptoKey'.");
  if (k.algorithm.name !== name) throw fault("InvalidAccessError", "key.algorithm does not match that of operation");
  if (!k.usages.includes(usage)) throw fault("InvalidAccessError", `key.usages does not permit this operation`);
  return secretOf(k);
};
const whole = (v, what, least, most) => { const n = Number(v); if (!(n >= least && n <= most)) throw fault("OperationError", what); return Math.trunc(n); };

// Encrypting

const TAGS = [32, 64, 96, 104, 112, 120, 128];
const cipher = (name, algorithm, key, data, isBack) => {
  let out;
  if (name === "AES-GCM") {
    const iv = copied(algorithm.iv, "AesGcmParams: iv"), more = algorithm.additionalData === undefined ? undefined : copied(algorithm.additionalData, "AesGcmParams: additionalData"), tag = algorithm.tagLength === undefined ? 128 : Number(algorithm.tagLength);
    if (!TAGS.includes(tag)) throw fault("OperationError", "The tag length is invalid: Must be 32, 64, 96, 104, 112, 120, or 128 bits");
    if (iv.byteLength === 0) throw fault("OperationError", "The iv must not be empty");
    out = host.cipher(isBack ? "open" : "seal", key, data, iv, more, tag / 8);
  } else if (name === "AES-CBC") {
    const iv = copied(algorithm.iv, "AesCbcParams: iv"); if (iv.byteLength !== 16) throw fault("OperationError", "algorithm.iv must be 16 bytes");
    out = host.cipher(isBack ? "cbc back" : "cbc", key, data, iv);
  } else if (name === "AES-CTR") {
    const start = copied(algorithm.counter, "AesCtrParams: counter"); if (start.byteLength !== 16) throw fault("OperationError", "algorithm.counter must be 16 bytes");
    const bits = whole(algorithm.length, "algorithm.length must be between 1 and 128", 1, 128);
    if (bits < 48 && Math.ceil(data.byteLength / 16) > 2 ** bits) throw fault("OperationError", "The counter would repeat");
    out = host.cipher("ctr", key, data, start, undefined, bits);
  } else throw fault("NotSupportedError", "Algorithm: Unrecognized name");
  if (out === undefined) throw fault("OperationError", ""); return out;
};

// Making keys

const lengthOf = (algorithm) => { const n = Number(algorithm.length); if (n !== 128 && n !== 192 && n !== 256) throw fault("OperationError", "AES key length must be 128, 192, or 256 bits"); return n; };
const checked = (name, usages, mayBeEmpty = false) => {
  const all = [...usages].map(String); for (const u of all) if (!USAGES.includes(u)) throw new TypeError(`The provided value '${u}' is not a valid enum value of type KeyUsage.`);
  if (all.some((u) => !KNOWN[name].includes(u))) throw fault("SyntaxError", "Cannot create a key using the specified key usages.");
  if (all.length === 0 && !mayBeEmpty) throw fault("SyntaxError", "Usages cannot be empty when creating a key."); return all;
};
const keyFrom = (name, algorithm, bytes, extractable, usages) => {
  const n = bytes.byteLength * 8, all = checked(name, usages); let about;
  if (isAes(name)) { if (n !== 128 && n !== 192 && n !== 256) throw fault("DataError", "AES key data must be 128 or 256 bits"); about = { name, length: n }; }
  else if (name === "HMAC") {
    const hash = hashIn(algorithm, "HmacImportParams"), length = algorithm.length === undefined ? n : Number(algorithm.length);
    if (n === 0 || length > n || length <= n - 8) throw fault("DataError", n === 0 ? "HMAC key data must not be empty" : "The length does not fit the key data");
    about = { name, length, hash: { name: hash } };
  } else { if (extractable) throw fault("SyntaxError", "KDF keys must set extractable=false"); about = { name }; }
  return new CryptoKey(STATE, "secret", !!extractable, about, all, bytes);
};
const jwkName = (algorithm) => (isAes(algorithm.name) ? `A${algorithm.length}${algorithm.name.slice(4)}` : `HS${algorithm.hash.name.slice(4)}`);
const plain = (buffer) => host.base64Of(buffer, 0, buffer.byteLength).replace(/=+$/, "").replaceAll("+", "-").replaceAll("/", "_");
const fromJwk = (jwk, name, algorithm, extractable, usages) => {
  if (!isObject(jwk)) throw new TypeError("Key data must be an object for JWK import");
  if (jwk.kty !== "oct") throw fault("DataError", "The JWK \"kty\" member was not \"oct\"");
  const bytes = typeof jwk.k === "string" ? host.bytesOfBase64(jwk.k.replaceAll("-", "+").replaceAll("_", "/")) : undefined; if (bytes === undefined) throw fault("DataError", "The JWK member \"k\" could not be base64url decoded or contained padding");
  if (jwk.ext === false && extractable) throw fault("DataError", "The JWK \"ext\" member was inconsistent with that specified by the Web Crypto call");
  if (Array.isArray(jwk.key_ops) && [...usages].some((u) => !jwk.key_ops.includes(u))) throw fault("DataError", "The JWK \"key_ops\" member was inconsistent with that specified by the Web Crypto call. The JWK usage must be a superset of those requested");
  const key = keyFrom(name, algorithm, bytes, extractable, usages);
  if (jwk.alg !== undefined && jwk.alg !== jwkName(key.algorithm)) throw fault("DataError", "The JWK \"alg\" member was inconsistent with that specified by the Web Crypto call"); return key;
};
const importKey = (format, data, algorithm, extractable, usages) => {
  const name = named(algorithm, KNOWN); if (format === "jwk") return fromJwk(data, name, algorithm, extractable, usages);
  if (format !== "raw") throw fault("NotSupportedError", "Unsupported import key format for algorithm");
  return keyFrom(name, algorithm, copied(data, "Key data"), extractable, usages);
};
const exportKey = (format, key) => {
  if (!isKey(key)) throw new TypeError("parameter 2 is not of type 'CryptoKey'.");
  if (!key.extractable) throw fault("InvalidAccessError", "key is not extractable");
  if (format === "raw") return secretOf(key).slice(0);
  if (format !== "jwk") throw fault("NotSupportedError", "Unsupported export key format for algorithm");
  return { key_ops: [...key.usages], ext: true, alg: jwkName(key.algorithm), kty: "oct", k: plain(secretOf(key)) };
};
/** How many bits a key for this algorithm has when it is made from something else. */
const bitsFor = (name, algorithm) => (isAes(name) ? lengthOf(algorithm) : name === "HMAC" ? (algorithm.length === undefined ? (HASHES[hashIn(algorithm, "HmacKeyGenParams")] > 32 ? 1024 : 512) : whole(algorithm.length, "HMAC key length must not be zero", 1, 2 ** 31)) : null);
const deriveBits = (algorithm, key, bits, usage) => {
  const name = named(algorithm, { PBKDF2: 1, HKDF: 1 }), secret = needKey(key, name, usage), hash = hashIn(algorithm, `${name === "HKDF" ? "Hkdf" : "Pbkdf2"}Params`), salt = copied(algorithm.salt, "salt");
  if (bits === null || bits === undefined || bits % 8 !== 0) throw fault("OperationError", "The length provided for the derived bits must be a multiple of 8"); const n = bits / 8;
  if (name === "PBKDF2") { const times = whole(algorithm.iterations, "PBKDF2 requires iterations > 0", 1, 2 ** 32 - 1); return n === 0 ? new ArrayBuffer(0) : host.derive(hash, secret, salt, times, n); }
  const info = new Uint8Array(copied(algorithm.info, "info")); if (n > 255 * HASHES[hash]) throw fault("OperationError", "The length provided for HKDF is too large");
  // One keyed hash makes a key out of the secret, and more of them with that key as many bytes as wanted.
  const first = host.derive(hash, salt.byteLength ? salt : new ArrayBuffer(HASHES[hash]), secret), out = new Uint8Array(n); let last = new Uint8Array(0);
  for (let at = 0, i = 1; at < n; at += last.length, i++) { const part = new Uint8Array(last.length + info.length + 1); part.set(last); part.set(info, last.length); part[part.length - 1] = i; last = new Uint8Array(host.derive(hash, first, part.buffer)); out.set(last.subarray(0, n - at), at); }
  return out.buffer;
};

const FOR_ENCRYPTING = { "AES-GCM": 1, "AES-CBC": 1, "AES-CTR": 1 };
class SubtleCrypto {
  constructor(key) { if (key !== STATE) illegal(); }
  async digest(algorithm, data) { const name = named(algorithm, HASHES); return host.digest(name, copied(data, "data")); }
  async encrypt(algorithm, key, data) { const name = named(algorithm, FOR_ENCRYPTING), bytes = copied(data, "data"); return cipher(name, algorithm, needKey(key, name, "encrypt"), bytes, false); }
  async decrypt(algorithm, key, data) { const name = named(algorithm, FOR_ENCRYPTING), bytes = copied(data, "data"); return cipher(name, algorithm, needKey(key, name, "decrypt"), bytes, true); }
  async sign(algorithm, key, data) { const name = named(algorithm, { HMAC: 1 }), bytes = copied(data, "data"); return host.derive(key?.algorithm?.hash?.name, needKey(key, name, "sign"), bytes); }
  async verify(algorithm, key, signature, data) {
    const name = named(algorithm, { HMAC: 1 }), said = new Uint8Array(copied(signature, "signature")), bytes = copied(data, "data"), right = new Uint8Array(host.derive(key?.algorithm?.hash?.name, needKey(key, name, "verify"), bytes));
    let wrong = said.length ^ right.length; for (let i = 0; i < right.length; i++) wrong |= right[i] ^ said[i]; return wrong === 0;
  }
  async importKey(format, data, algorithm, extractable, usages) { return importKey(format, data, algorithm, extractable, usages); }
  async exportKey(format, key) { return exportKey(format, key); }
  async generateKey(algorithm, extractable, usages) {
    const name = named(algorithm, { "AES-GCM": 1, "AES-CBC": 1, "AES-CTR": 1, "AES-KW": 1, HMAC: 1 }), bits = bitsFor(name, algorithm), all = checked(name, usages);
    return keyFrom(name, algorithm, host.randomBytes(Math.ceil(bits / 8)), extractable, all);
  }
  async deriveBits(algorithm, key, length = null) { return deriveBits(algorithm, key, length, "deriveBits"); }
  async deriveKey(algorithm, key, wanted, extractable, usages) {
    const name = named(wanted, KNOWN), bits = bitsFor(name, wanted); checked(name, usages);
    return keyFrom(name, wanted, deriveBits(algorithm, key, bits, "deriveKey"), extractable, usages);
  }
  async wrapKey(format, key, wrapping, algorithm) {
    const name = named(algorithm, { ...FOR_ENCRYPTING, "AES-KW": 1 }), secret = needKey(wrapping, name, "wrapKey"), out = exportKey(format, key), text = format === "jwk" ? JSON.stringify(out) : "";
    // AES-KW wraps whole blocks of 8 bytes. Spaces at the end do no harm to JSON.
    const bytes = format === "jwk" ? host.encodeText(name === "AES-KW" ? text.padEnd(Math.ceil(text.length / 8) * 8) : text) : out;
    if (name !== "AES-KW") return cipher(name, algorithm, secret, bytes, false);
    const wrapped = host.cipher("wrap", secret, bytes); if (wrapped === undefined) throw fault("OperationError", "The AES-KW input data length is invalid: not a multiple of 8 bytes"); return wrapped;
  }
  async unwrapKey(format, wrapped, unwrapping, algorithm, wanted, extractable, usages) {
    const name = named(algorithm, { ...FOR_ENCRYPTING, "AES-KW": 1 }), bytes = copied(wrapped, "wrappedKey"), secret = needKey(unwrapping, name, "unwrapKey"), out = name === "AES-KW" ? host.cipher("unwrap", secret, bytes) : cipher(name, algorithm, secret, bytes, true);
    if (out === undefined) throw fault("OperationError", ""); return importKey(format, format === "jwk" ? JSON.parse(host.decodeText(out, 0, out.byteLength, false)) : out, wanted, extractable, usages);
  }
}
platform(SubtleCrypto); platform(CryptoKey); platform(Crypto);
expose({ crypto: new Crypto(STATE) });
})
