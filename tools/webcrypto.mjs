// Runs a few hundred uses of `crypto.subtle` in cyclops and in Node and prints the ones that differ:
// what comes out, what a changed message does, what keys look like, and which mistakes are refused.
//
//   CYCLOPS=./cyclops node tools/webcrypto.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Goes to both as text. Gives one line for each case, `name: answer`. */
const cases = async () => {
  const S = crypto.subtle, lines = [], SHA = ["SHA-1", "SHA-256", "SHA-384", "SHA-512"];
  const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join(""), end = (b) => hex(b).slice(-64);
  const bytes = (n, from = 3) => new Uint8Array(n).map((_, i) => i * 7 + from);
  const same = (a, b) => hex(a) === hex(b);
  const run = async (name, f) => { let r; try { r = await f(); if (r instanceof ArrayBuffer) r = hex(r); } catch (e) { r = "!" + e.name; } lines.push(`${name}: ${typeof r === "string" ? r : JSON.stringify(r)}`); };
  const both = ["encrypt", "decrypt"], key = (n, name, usages = both, extractable = false) => S.importKey("raw", bytes(n), name, extractable, usages);

  for (const k of [16, 24, 32]) for (const size of [0, 1, 15, 16, 17, 100, 1000]) {
    for (const iv of [1, 8, 12, 16, 60]) for (const tagLength of [128, 96]) await run(`gcm ${k * 8} bits, ${size} bytes, iv ${iv}, tag ${tagLength}`, async () => {
      const how = { name: "aes-gcm", iv: bytes(iv), tagLength, additionalData: bytes(size % 37) }, secret = await key(k, how), sealed = await S.encrypt(how, secret, bytes(size));
      const changed = new Uint8Array(sealed); changed[0] ^= 1;
      return [end(sealed), same(await S.decrypt(how, secret, sealed), bytes(size)), await S.decrypt(how, secret, changed).then(() => "opened", (e) => e.name)];
    });
    await run(`cbc ${k * 8} bits, ${size} bytes`, async () => { const how = { name: "AES-CBC", iv: bytes(16) }, secret = await key(k, how), sealed = await S.encrypt(how, secret, bytes(size)); return [end(sealed), same(await S.decrypt(how, secret, sealed), bytes(size))]; });
    // A counter of ones only: the next block has to begin at zero again, in as many bits as it has.
    for (const length of [1, 7, 8, 20, 64, 128]) await run(`ctr ${k * 8} bits, ${size} bytes, counts in ${length}`, async () => end(await S.encrypt({ name: "AES-CTR", counter: new Uint8Array(16).fill(255), length }, await key(k, "AES-CTR"), bytes(size))));
  }
  for (const hash of SHA) {
    await run(`hmac ${hash}`, async () => {
      const secret = await key(200, { name: "HMAC", hash }, ["sign", "verify"], true), signed = await S.sign("HMAC", secret, bytes(77));
      return [hex(signed), await S.verify("HMAC", secret, signed, bytes(77)), await S.verify("HMAC", secret, signed, bytes(78)), await S.exportKey("jwk", secret), secret.algorithm];
    });
    for (const n of [0, 8, 160, 256, 1000, 1024]) await run(`pbkdf2 ${hash}, ${n} bits`, async () => S.deriveBits({ name: "PBKDF2", salt: bytes(9), iterations: 77, hash }, await key(20, "PBKDF2", ["deriveBits"]), n));
    for (const n of [256, 1000, 1024]) await run(`hkdf ${hash}, ${n} bits`, async () => S.deriveBits({ name: "HKDF", salt: bytes(n === 256 ? 0 : 9), info: bytes(5), hash }, await key(20, "HKDF", ["deriveBits"]), n));
    const how = { name: "PBKDF2", salt: bytes(9), iterations: 7, hash: { name: hash } };
    await run(`an AES key from pbkdf2 ${hash}`, async () => { const made = await S.deriveKey(how, await key(20, "PBKDF2", ["deriveKey"]), { name: "AES-GCM", length: 256 }, true, ["decrypt", "encrypt"]); return [hex(await S.exportKey("raw", made)), made.usages, made.type, made.extractable, made.algorithm, String(made)]; });
    await run(`an HMAC key from pbkdf2 ${hash}`, async () => (await S.exportKey("raw", await S.deriveKey(how, await key(20, "PBKDF2", ["deriveKey"]), { name: "HMAC", hash }, true, ["sign"]))).byteLength);
  }
  for (const name of ["AES-KW", "AES-GCM", "AES-CBC"]) for (const format of ["raw", "jwk"]) await run(`a key wrapped with ${name} as ${format}`, async () => {
    const how = { name, iv: bytes(name === "AES-CBC" ? 16 : 12) }, by = await key(32, name, ["wrapKey", "unwrapKey"]), wrapped = await S.wrapKey(format, await key(24, "AES-CBC", ["encrypt"], true), by, how);
    return [format === "raw" ? hex(wrapped) : "", hex(await S.exportKey("raw", await S.unwrapKey(format, wrapped, by, how, "AES-CBC", true, ["encrypt"])))];
  });

  const make = async (name, algorithm, usages = ["encrypt"], extractable = true) => run(`making ${name}`, async () => { const made = await S.generateKey(algorithm, extractable, usages); return [made.algorithm, made.usages, (await S.exportKey("raw", made)).byteLength]; });
  await make("an AES key", { name: "AES-GCM", length: 128 }); await make("an HMAC key", { name: "HMAC", hash: "SHA-512" }, ["sign", "verify"]); await make("one of 100 bits", { name: "AES-GCM", length: 100 });
  await make("one without use", { name: "AES-GCM", length: 128 }, []); await make("one for the wrong use", { name: "AES-GCM", length: 128 }, ["sign"]); await make("one for no known use", { name: "AES-GCM", length: 128 }, ["fly"]); await make("one that stays inside", { name: "AES-GCM", length: 128 }, ["encrypt"], false);
  const take = async (name, data, algorithm = "AES-GCM", usages = ["encrypt"], format = "raw", extractable = false) => run(`taking ${name}`, async () => (await S.importKey(format, data, algorithm, extractable, usages)).algorithm);
  await take("five bytes", bytes(5)); await take("an unknown kind", bytes(16), "NOPE"); await take("a key without use", bytes(16), "AES-GCM", []); await take("text", "text"); await take("an HMAC key without a hash", bytes(16), { name: "HMAC" }, ["sign"]); await take("a password that may leave", bytes(16), "PBKDF2", ["deriveBits"], "raw", true);
  await take("a jwk", { kty: "oct", k: "AAECAwQFBgcICQoLDA0ODw", alg: "A128GCM" }, "AES-GCM", ["encrypt"], "jwk"); await take("a jwk of another kind", { kty: "RSA" }, "AES-GCM", ["encrypt"], "jwk"); await take("a jwk that is too short", { kty: "oct", k: "AAEC", alg: "A128GCM" }, "AES-GCM", ["encrypt"], "jwk");
  const secret = await key(16, "AES-GCM", ["encrypt"]), how = { name: "AES-GCM", iv: bytes(12) }, password = await key(1, "PBKDF2", ["deriveBits"]);
  await run("a use that was not asked for", () => S.decrypt(how, secret, bytes(20))); await run("another algorithm than the key's", () => S.encrypt({ name: "AES-CBC", iv: bytes(16) }, secret, bytes(20))); await run("no iv", () => S.encrypt("AES-GCM", secret, bytes(20)));
  await run("a tag of 100 bits", () => S.encrypt({ ...how, tagLength: 100 }, secret, bytes(20))); await run("no key", () => S.encrypt(how, {}, bytes(20))); await run("a key that must stay inside", () => S.exportKey("raw", secret));
  await run("seven bits", () => S.deriveBits({ name: "PBKDF2", salt: bytes(1), iterations: 1, hash: "SHA-256" }, password, 7)); await run("no turns", () => S.deriveBits({ name: "PBKDF2", salt: bytes(1), iterations: 0, hash: "SHA-256" }, password, 8));
  await run("a copy of a key", async () => S.encrypt(how, structuredClone({ secret }).secret, bytes(3)));
  return lines;
};

const dir = mkdtempSync(join(tmpdir(), "cyclops-crypto-")), file = join(dir, "cases.js");
writeFileSync(file, `(${cases})().then((lines) => console.log(lines.join("\\n")))`);
const said = execFileSync(process.env.CYCLOPS ?? "./cyclops", ["js", "--console", file], { encoding: "utf8", timeout: 60_000 }).split("\n").filter((l) => !l.startsWith("=> "));
rmSync(dir, { recursive: true });
const wanted = await cases(); let bad = 0;
wanted.forEach((line, i) => { if (said[i] !== line) { bad++; console.log(`BAD ${line}\n    got ${said[i]}`); } });
console.log(`${wanted.length - bad}/${wanted.length} the same as Node`);
process.exitCode = bad ? 1 : 0;
