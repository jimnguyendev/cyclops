// What V8 made of a large script is kept for the next page that runs it (src/v8/code.c). It must be used,
// the page must not notice, and nothing that is damaged or meant for somebody else may ever be used.
//
//   CYCLOPS=./cyclops node tools/code.mjs [part of a name]
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, connect, pause, same, start, until } from "./client.mjs";

const only = process.argv[2] ?? "";
/** Scripts of the same length that say something else. `late` is not called while the page loads. */
const text = (word, more = "") => `function early() { return "${word}"; }\nfunction late(x) { return "${word}" + x; }\nfunction bad() { return null.x; }\nvar first = early();${more}\n${"// Nothing is said here.\n".repeat(6000)}`;
const module = (word) => `${text(word)}\nexport const said = early(); globalThis.first = said; globalThis.late = late; globalThis.bad = bad;`;
/** Much that V8 has to read and compile at once. */
const heavy = `var sum = 0;\n${Array.from({ length: 25000 }, (_, i) => `(function () { var a = ${i}, b = [a, a + 1, "k${i}"]; if (a < 0) { sum += b.length; } else sum += a % 7; })();`).join("\n")}`;
const SCRIPTS = { "/one.js": text("one"), "/two.js": text("two"), "/wide.js": text("số"), "/m.js": module("one"), "/m2.js": module("two"), "/throws.js": text("one", " null.secret();"), "/small.js": "var first = 1;", "/heavy.js": heavy };
const server = createServer((q, r) => {
  const path = q.url.split("?")[0];
  if (SCRIPTS[path]) { r.setHeader("content-type", "text/javascript; charset=utf-8"); return r.end(SCRIPTS[path]); }
  r.setHeader("content-type", "text/html"); const [kind, src] = decodeURI(q.url.slice(2)).split("|");
  r.end(`<!doctype html><title>x</title><script>var errors = [], before = performance.now(); onerror = (m) => errors.push(String(m))</script><script ${kind} src="${src}"></script><script ${kind}>window.took = performance.now() - before; window.isDone = true</script>`);
}).listen(0, "127.0.0.1");
await new Promise((d) => server.on("listening", d));
const { port } = server.address(), site = `http://127.0.0.1:${port}/`, other = `http://localhost:${port}/`;

/** Opens a page with a script, asks it something, and closes it, which is when code is written at the latest. */
const visit = async (c, src, ask = "first", { at = site, kind = "", more, first } = {}) => {
  const p = await c.page("about:blank", more); await first?.(p); await p.send("Page.navigate", { url: `${at}?${kind}|${src}` }); await until(() => p.run("window.isDone"), "the page");
  const said = await p.run(ask); await c.send("Target.closeTarget", { targetId: p.targetId }); return said;
};
const browse = async (dir, f) => { const b = await start(...(dir ? ["--profile-dir", dir] : [])), c = await connect(b.url); const fell = b.ended.then((how) => { throw new Error(`the browser fell: ${how}`); }); fell.catch(() => {}); try { return await Promise.race([f(c), fell]); } finally { c.raw("Browser.close"); await b.ended; } };
const files = (dir) => readdirSync(join(dir, "cache")).filter((x) => x.includes(".code")).map((x) => join(dir, "cache", x));
/** The file that a visit makes. */
const made = async (dir, c, ...how) => { const old = files(dir); await visit(c, ...how); const [file, ...rest] = files(dir).filter((x) => !old.includes(x)); check(file && !rest.length, "there should be one more file"); return file; };

// What a file looks like: seven numbers, for whom it is, the text, and the code.
const HEAD = 56 + 288, number = (b, i) => Number(b.readBigUInt64LE(i * 8)), codeAt = (b) => HEAD + number(b, 4);
const sumOf = (b) => {
  const K = 0x9e3779b97f4a7c15n, all = (1n << 64n) - 1n; let sum = BigInt(b.length), i = 0; const mix = (w) => { sum = ((sum ^ w) * K) & all; sum ^= sum >> 32n; };
  for (; i + 8 <= b.length; i += 8) mix(b.readBigUInt64LE(i)); mix(Buffer.concat([b.subarray(i), Buffer.alloc(8)]).readBigUInt64LE(0)); return sum;
};
/** The file `to` with other code in it, and everything else in order. */
const withCode = (to, code) => { const b = Buffer.concat([to.subarray(0, codeAt(to)), code]); b.writeBigUInt64LE(BigInt(code.length), 40); b.writeBigUInt64LE(sumOf(code), 48); return b; };
/** Puts the code of `from` into `to`: a page that uses it says something else than its script. */
const swap = (to, from) => { const b = readFileSync(from); writeFileSync(to, withCode(readFileSync(to), b.subarray(codeAt(b)))); };

const cases = {
  async "code is used after a restart"(dir) {
    const [one, two] = await browse(dir, async (c) => [await made(dir, c, "/one.js"), await made(dir, c, "/two.js")]), before = readFileSync(one);
    same(statSync(one).mode & 0o777, 0o600, "who may read it");
    const all = "[first, late(7), String(late), (() => { try { bad(); } catch (e) { return e.stack.match(/one.js:\\d+:\\d+/)[0]; } })()]", want = ["one", "one7", 'function late(x) { return "one" + x; }', "one.js:3:30"];
    same(await browse(dir, (c) => visit(c, "/one.js", all)), want, "with the code"); check(readFileSync(one).equals(before), "it was written again");
    swap(one, two); same(await browse(dir, (c) => visit(c, "/one.js")), "two", "the code of the other script");
  },
  async "modules and letters that are not Latin"(dir) {
    await browse(dir, async (c) => {
      const [one, two] = [await made(dir, c, "/m.js", "first", { kind: "type=module" }), await made(dir, c, "/m2.js", "first", { kind: "type=module" })];
      for (let i = 0; i < 2; i++) same(await visit(c, "/m.js", "[first, late(1)]", { kind: "type=module" }), ["one", "one1"], "a module");
      swap(one, two); same(await visit(c, "/m.js", "first", { kind: "type=module" }), "two", "the code of the other module");
      await made(dir, c, "/wide.js"); same(await visit(c, "/wide.js", "[first, late(1)]"), ["số", "số1"], "a wide text");
      // The same text as a script and as a module is not the same.
      await made(dir, c, "/one.js", "1", { kind: "type=module" }); same(await visit(c, "/one.js"), "one", "as a script");
    });
  },
  async "damaged files are not used"(dir) {
    await browse(dir, async (c) => {
      const one = await made(dir, c, "/one.js"), two = await made(dir, c, "/two.js"), good = readFileSync(one), foreign = readFileSync(two), code = codeAt(good);
      const flip = (at) => { const b = Buffer.from(good); b[at] ^= 1; return b; };
      // V8 looks at the first numbers of the code itself, and refuses what another V8 has made.
      const old = Buffer.from(good.subarray(code)); old[4] ^= 1;
      const wrong = { "a bit of the code": flip(code + 200), "the last byte": flip(good.length - 1), "a letter": flip(HEAD + 30), "another program": flip(8), "another V8": flip(16), "another kind": flip(24), "another site": flip(58), "the size": flip(40), "the sum": flip(48),
        "half a file": good.subarray(0, code + 100), "no code": good.subarray(0, code), "half a head": good.subarray(0, 50), "nothing": Buffer.alloc(0), "code of another V8": withCode(good, old), "the other file": foreign };
      for (const [what, bytes] of Object.entries(wrong)) {
        writeFileSync(one, bytes); same(await visit(c, "/one.js", "[first, late(1)]"), ["one", "one1"], what); const now = readFileSync(one);
        check(number(now, 5) === now.length - codeAt(now) && now.subarray(0, 40).equals(good.subarray(0, 40)) && now.readBigUInt64LE(48) === sumOf(now.subarray(codeAt(now))), `${what}: the file was not made anew`);
      }
    });
  },
  async "files that others can write are not used"(dir) {
    await browse(dir, async (c) => {
      const one = await made(dir, c, "/one.js"), two = await made(dir, c, "/two.js"); swap(one, two); same(await visit(c, "/one.js"), "two", "the code of the other script");
      const foreign = readFileSync(one); chmodSync(one, 0o622); same(await visit(c, "/one.js"), "one", "a file for everybody"); same(statSync(one).mode & 0o777, 0o600, "the new file");
      writeFileSync(join(dir, "elsewhere"), foreign, { mode: 0o600 }); rmSync(one); symlinkSync(join(dir, "elsewhere"), one); same(await visit(c, "/one.js"), "one", "a link");
    });
  },
  async "each site and context has its own"(dir) {
    await browse(dir, async (c) => {
      const one = await made(dir, c, "/one.js"), two = await made(dir, c, "/two.js"); swap(one, two); same(await visit(c, "/one.js"), "two", "here");
      await made(dir, c, "/one.js", "first", { at: other }); same(await visit(c, "/one.js", "first", { at: other }), "one", "another site");
      const { browserContextId } = await c.send("Target.createBrowserContext"), n = files(dir).length; for (let i = 0; i < 3; i++) same(await visit(c, "/one.js", "first", { more: { browserContextId } }), "one", "another context");
      same(files(dir).length, n, "files of a context that does not stay"); await visit(c, "/small.js"); same(files(dir).length, n, "files of small scripts");
      const off = async (p) => { await p.send("Network.enable"); await p.send("Network.setCacheDisabled", { cacheDisabled: true }); }; same(await visit(c, "/one.js", "first", { first: off }), "one", "without a cache");
      const p = await c.page(site); await p.send("Network.clearBrowserCache"); same(files(dir).length, 0, "files after clearing"); await visit(c, "/one.js"); same(files(dir).length, 1, "files after that");
    });
  },
  async "scripts of other sites stay closed"(dir) {
    await browse(dir, async (c) => {
      const src = `${other}throws.js`, said = []; for (let i = 0; i < 3; i++) said.push(await visit(c, src, "[errors[0], first]"));
      same(said, Array(3).fill(["Script error.", "one"]), "what the page hears"); same(files(dir).length, 1, "files");
    });
  },
  async "code is written while the page is open"(dir) {
    await browse(dir, async (c) => { const p = await c.page(`${site}?|/one.js`); await until(() => p.run("window.isDone"), "the page"); same(files(dir).length, 0, "files at first"); await until(() => files(dir).length === 1, "the file", 8000); same(await p.run("late(1)"), "one1", "afterwards"); });
  },
  // Only the time tells whether it was used.
  async "without a profile the third time is faster"() {
    await browse("", async (c) => {
      const round = async (more) => { const took = []; for (let i = 0; i < 5; i++) took.push(await visit(c, "/heavy.js", "took", { more })); return took; };
      const { browserContextId } = await c.send("Target.createBrowserContext"), all = [await round(), await round({ browserContextId })];
      for (const took of all) check(Math.min(...took.slice(2)) < Math.min(...took.slice(0, 2)) * 0.7, `it took ${took.map(Math.round)} ms`);
      await c.send("Target.disposeBrowserContext", { browserContextId }); await pause(50); same(await visit(c, "/one.js"), "one", "afterwards");
    });
  },
};

let bad = 0;
for (const [name, run] of Object.entries(cases)) {
  if (!name.includes(only)) continue;
  const dir = mkdtempSync(join(tmpdir(), "cyclops-code-"));
  try { await run(dir); console.log(`ok   ${name}`); } catch (e) { bad++; console.log(`BAD  ${name}: ${e.message.slice(0, 300)}`); }
  rmSync(dir, { recursive: true });
}
server.close(); process.exit(bad ? 1 : 0);
