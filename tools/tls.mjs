// Servers that speak TLS in all kinds of ways: what can be read must be read, and what is not safe must be refused.
//
//   CYCLOPS=./cyclops node tools/tls.mjs
import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:https";
import { connect as dial, createServer as listen } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, connect, same, start, until } from "./client.mjs";

const dir = mkdtempSync(join(tmpdir(), "cyclops-tls-")), at = (name) => join(dir, name), openssl = (...args) => execFileSync("openssl", args, { stdio: ["ignore", "pipe", "pipe"] });
const EC = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-pkeyopt", "ec_param_enc:named_curve"], EC384 = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-384", "-pkeyopt", "ec_param_enc:named_curve"], RSA = ["-newkey", "rsa:2048"];
writeFileSync(at("ca.cnf"), "[req]\nprompt=no\ndistinguished_name=who\nx509_extensions=ca\n[who]\nCN=test\n[ca]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign\n");
const authority = (name) => openssl("req", "-x509", ...EC, "-nodes", "-keyout", at(`${name}.key`), "-out", at(`${name}.pem`), "-days", "2", "-config", at("ca.cnf"));
/** A key and a certificate for `host`, signed by `by`. */
const identity = (name, kind, host = "localhost", by = "ours") => {
  openssl("req", "-new", ...kind, "-nodes", "-keyout", at(`${name}.key`), "-out", at(`${name}.csr`), "-subj", "/CN=x"); writeFileSync(at(`${name}.ext`), `subjectAltName=DNS:${host}\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\n`);
  openssl("x509", "-req", "-sha256", "-in", at(`${name}.csr`), "-CA", at(`${by}.pem`), "-CAkey", at(`${by}.key`), "-CAcreateserial", "-days", "2", "-extfile", at(`${name}.ext`), "-out", at(`${name}.pem`)); return { key: readFileSync(at(`${name}.key`)), cert: readFileSync(at(`${name}.pem`)) };
};
authority("ours"); authority("theirs");
const ec = identity("ec", EC), ec384 = identity("ec384", EC384), rsa = identity("rsa", RSA), stranger = identity("stranger", EC, "localhost", "theirs"), other = identity("other", EC, "other.example");

const OLD = { minVersion: "TLSv1.2", maxVersion: "TLSv1.2" }, body = Buffer.from(Array.from({ length: 300_000 }, (_, i) => (i * 7) & 255)), seen = [], servers = [];
/** A server of that kind, and where it is. */
const serve = async (options) => {
  const s = createServer(options, (q, r) => {
    seen.push(`${q.socket.getProtocol()} ${q.socket.getCipher().name}`);
    if (q.url === "/bytes") return r.end(body);
    if (q.method === "POST") { const got = []; q.on("data", (x) => got.push(x)); return q.on("end", () => r.end(String(Buffer.concat(got).equals(body)))); }
    r.setHeader("content-type", "text/html"); r.end(`<title>${q.url}</title><p>${q.socket.getProtocol()}, ${q.headers.host.split(":")[0]}`);
  });
  s.on("tlsClientError", () => {}); await new Promise((d) => s.listen(0, "127.0.0.1", d)); servers.push(s); return `https://localhost:${s.address().port}`;
};
/** A server in between that may change what goes by. `change(bytes, isAnswer, number)` answers the bytes to pass on, or null to hang up. */
const between = async (to, change) => {
  const s = listen((a) => { const b = dial(Number(new URL(to).port), "127.0.0.1"), n = [0, 0]; const pass = (x, y, k) => { x.on("data", (d) => { const out = change(d, k === 1, n[k]++); if (out === null) { x.destroy(); y.destroy(); } else y.write(out); }); x.on("close", () => y.destroy()); x.on("error", () => {}); }; pass(a, b, 0); pass(b, a, 1); });
  await new Promise((d) => s.listen(0, "127.0.0.1", d)); servers.push(s); return `https://localhost:${s.address().port}`;
};
const fetched = (url, ...more) => new Promise((d) => execFile(process.env.CYCLOPS ?? "./cyclops", ["fetch", url, "--text", "--wait", "50", "--ca-file", at("ours.pem"), ...more], { timeout: 15_000 }, (_, out, err) => d((out + err).trim())));
const refused = async (url, why, what) => { const said = await fetched(url); check(said.includes(why), `${what}: got ${said}, want ${why}`); };

const cases = {
  async "every cipher, curve and kind of key"() {
    const ways = [["ECDHE-ECDSA-AES128-GCM-SHA256", ec], ["ECDHE-ECDSA-AES256-GCM-SHA384", ec], ["ECDHE-ECDSA-AES256-GCM-SHA384", ec384], ["ECDHE-RSA-AES128-GCM-SHA256", rsa], ["ECDHE-RSA-AES256-GCM-SHA384", rsa]];
    await Promise.all(ways.flatMap(([ciphers, who]) => ["X25519", "P-256", "P-384"].map(async (ecdhCurve) => { const url = await serve({ ...OLD, ...who, ciphers, ecdhCurve }); same(await fetched(url), "TLSv1.2, localhost", `${ciphers} with ${ecdhCurve}`); })));
    for (const [cipher] of ways) check(seen.includes(`TLSv1.2 ${cipher}`), `nobody has used ${cipher}`);
    // The older signatures of RSA, and a server that asks who we are.
    same(await fetched(await serve({ ...OLD, ...rsa, sigalgs: "RSA+SHA256" })), "TLSv1.2, localhost", "RSA as it was"); same(await fetched(await serve({ ...OLD, ...ec, requestCert: true, rejectUnauthorized: false })), "TLSv1.2, localhost", "a question for a certificate");
    same(await fetched(await serve(ec)), "TLSv1.3, localhost", "a newer server");
  },
  async "much in both directions, and a connection that is used again"() {
    const url = await serve({ ...OLD, ...ec }), b = await start("--ca-file", at("ours.pem")), c = await connect(b.url);
    try {
      const p = await c.page(url + "/"); await until(() => p.run("document.title === '/'"), "the page");
      const sums = await p.run(`(async () => { const out = []; for (let i = 0; i < 5; i++) { const b = new Uint8Array(await (await fetch("/bytes")).arrayBuffer()); out.push(b.length, b.every((x, i) => x === (i * 7 & 255)), await (await fetch("/", { method: "POST", body: b })).text()); } return out.join(); })()`);
      same(sums, Array(5).fill("300000,true,true").join(), "what came and went");
      const lots = await p.run(`Promise.all(Array.from({ length: 30 }, () => fetch("/bytes").then((r) => r.arrayBuffer()).then((b) => b.byteLength))).then((all) => all.every((n) => n === 300000))`); same(lots, true, "many at once");
    } finally { c.raw("Browser.close"); await b.ended; }
  },
  async "what is not safe is refused"() {
    await refused(await serve({ ...OLD, ...stranger }), "ERR_CERT_AUTHORITY_INVALID", "somebody else's certificate"); await refused(await serve({ ...OLD, ...other }), "ERR_CERT_AUTHORITY_INVALID", "a certificate for another name");
    await refused(await serve({ ...OLD, ...rsa, ciphers: "AES128-GCM-SHA256" }), "ERR_SSL_VERSION_OR_CIPHER_MISMATCH", "no fresh keys"); await refused(await serve({ ...OLD, ...ec, ciphers: "ECDHE-ECDSA-AES128-SHA256" }), "ERR_SSL_VERSION_OR_CIPHER_MISMATCH", "CBC");
    // Somebody in between lets no greeting of TLS 1.3 through, so that a good server uses the older one.
    const is13 = (d) => d.includes(Buffer.from([0, 43, 0, 3, 2, 3, 4])) || d.includes(Buffer.from([0, 43, 0, 5, 4, 3, 4, 3, 3])), good = await serve(ec);
    await refused(await between(good, (d, isAnswer, n) => (!isAnswer && n === 0 && is13(d) ? null : d)), "ERR_SSL_VERSION_INTERFERENCE", "a server that was made to look old");
  },
  async "a changed byte ends the connection"() {
    const url = await serve({ ...OLD, ...ec }), flip = (d, i) => { const out = Buffer.from(d); out[i < 0 ? out.length + i : i] ^= 1; return out; };
    // In 40 places of the server's first answer. It is not always as long, so a place is a part of the whole. Which 1.x a
    // record claims to be, in its third byte, says nothing, and nobody looks at it.
    const idle = (d) => { const out = []; for (let i = 0; i + 5 <= d.length; i += 5 + d.readUInt16BE(i + 3)) out.push(i + 2); return out; };
    const at = (d, part) => { const i = Math.floor(part * (d.length - 1)); return idle(d).includes(i) ? i + 1 : i; };
    let read = 0, changed = 0;
    for (let i = 0; i < 40; i += 8) await Promise.all(Array.from({ length: 8 }, async (_, k) => {
      const said = await fetched(await between(url, (d, isAnswer) => { if (!isAnswer || d.length < 500) return d; changed++; return flip(d, at(d, (i + k) / 39)); }), "--timeout", "10000");
      if (!said.includes("net::")) { read++; console.log(`part ${(i + k) / 39}: ${said}`); }
    }));
    check(changed >= 20, `only ${changed} answers were changed`);
    same(read, 0, "changed answers that were believed");
    for (const n of [1, 2]) await refused(await between(url, (d, isAnswer, i) => (isAnswer && i === n ? flip(d, -3) : d)), "net::", `what came as number ${n}`);
  },
};

let bad = 0;
await Promise.all(Object.entries(cases).map(async ([name, run]) => { try { await run(); console.log(`ok   ${name}`); } catch (e) { bad++; console.log(`BAD  ${name}: ${e.message.slice(0, 400)}`); } }));
for (const s of servers) { s.closeAllConnections?.(); s.close(); } rmSync(dir, { recursive: true }); process.exit(bad ? 1 : 0);
