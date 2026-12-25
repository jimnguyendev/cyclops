// What a page must not get at even if it breaks out of V8, see src/v8/fence.c. `cyclops try` puts the
// fence up and does what such a page would do: r reads, w writes, x starts a program, u talks to a socket
// file. The other letters are explained at `cyv8_try`.
//
//   CYCLOPS=./cyclops node tools/sandbox.mjs
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer as listen } from "node:net";
import { homedir, tmpdir, userInfo } from "node:os";
import { join, resolve } from "node:path";
import { check, connect, same, start, until } from "./client.mjs";

const BIN = resolve(process.env.CYCLOPS ?? "./cyclops"), dir = realpathSync(mkdtempSync(join(tmpdir(), "cy-fence-"))), at = (name) => join(dir, name);
mkdirSync(at("files")); mkdirSync(at("quote\"d")); writeFileSync(at("files/a.txt"), "inside"); writeFileSync(at("secret.txt"), "outside");
const door = listen().listen(at("door")); await new Promise((d) => door.on("listening", d));
const program = ["/usr/bin/true", "/bin/true"].find(existsSync);
/** Does the steps behind the fence, and answers what was possible. */
const could = (more, steps) => {
  const r = spawnSync(BIN, ["try", ...more, ...steps], { encoding: "utf8", cwd: dir }); same(r.stderr, "", "a complaint");
  return r.stdout.trim().split("\n").map((l) => l.endsWith(" yes"));
};
const fetched = (...args) => spawnSync(BIN, ["fetch", ...args], { encoding: "utf8", cwd: dir, timeout: 20_000 });
const PAGE = "data:text/html,<title>t</title><input type=file><p>words";

const cases = {
  "the steps are possible without a fence"() {
    same(could(["--no-sandbox"], [`r:${at("secret.txt")}`, `w:${at("new.txt")}`, `x:${program}`, `u:${at("door")}`]), [true, true, true, true], "without");
    rmSync(at("new.txt"));
  },
  "nothing is written, started or talked to outside"() {
    same(could([], [`w:${at("new.txt")}`, `w:${at("secret.txt")}`, `w:${homedir()}/.cyclops-fence`, "w:/tmp/../tmp/x/../../etc/hosts", `x:${program}`, `x:${process.execPath}`, `u:${at("door")}`]), Array(7).fill(false), "outside");
    check(!existsSync(at("new.txt")), "a file was made");
    // What is there is not emptied or marked, and other processes are out of reach, also those that were started with ours.
    const steps = [`e:${at("secret.txt")}`, `E:${at("secret.txt")}`, `t:${at("secret.txt")}`, `m:${at("secret.txt")}`, "f:-", `k:${process.pid}`, "s:/cyclops-fence"]; if (process.platform === "linux") steps.push(`p:${at("secret.txt")}`, `r:/proc/${process.pid}/cmdline`);
    same(could([], steps), steps.map(() => false), "in other ways"); same(readFileSync(at("secret.txt"), "utf8"), "outside", "the file"); if (process.platform === "darwin") same(could([], ["p:org.cyclops.fence"]), [false], "a setting");
    same(could(["--no-sandbox"], steps.slice(3)), steps.slice(3).map(() => true), "the same without");
    // A folder of this user's own in /tmp takes what does not fit into memory.
    same(could([], [`w:/tmp/cyclops-${process.getuid()}/x`, "w:/tmp/cyclops-fence"]), [true, false], "in /tmp"); rmSync(`/tmp/cyclops-${process.getuid()}/x`);
    // The profile is ours, whatever its name, and then nothing is needed in /tmp.
    for (const name of ["profile", 'quote"d', "./near"]) same(could(["--profile-dir", name], [`w:${at(name)}/x`, `w:${at("new.txt")}`, `w:/tmp/cyclops-${process.getuid()}/x`]), [true, false, false], name);
  },
  "hidden files and what other programs keep stay closed"() {
    // A home of our own, since nobody knows what is in the real one.
    const home = at("home"), put = (name) => { mkdirSync(join(home, name, ".."), { recursive: true }); writeFileSync(join(home, name), "x"); return `r:${join(home, name)}`; };
    const closed = [".ssh/id", ".npmrc", ...(process.platform === "darwin" ? ["Library/Cookies/a", "Library/Application Support/Browser/Cookies"] : [])].map(put), open = ["words.txt", "work/deep/.env", "Library/Fonts/a.ttf"].map(put);
    symlinkSync(join(home, ".ssh"), join(home, "way")); closed.push(`r:${join(home, "way/id")}`); mkdirSync(join(home, ".work")); writeFileSync(join(home, ".work/page.html"), "<p>beside");
    const seen = (steps, cwd = dir, more = []) => { const r = spawnSync(BIN, ["try", ...more, ...steps], { encoding: "utf8", cwd, env: { ...process.env, HOME: home } }); same(r.stderr, "", "a complaint"); return r.stdout.trim().split("\n").map((l) => l.endsWith(" yes")); };
    if (process.platform === "linux") closed.push("r:/etc/shadow", "r:/etc/ssh");
    same(seen([...closed, ...open, `r:${at("secret.txt")}`, "r:/etc/hosts"]), [...closed.map(() => false), ...open.map(() => true), true, true], "from elsewhere");
    // `HOME` may name another place than the list of users does, or none. Then both are closed.
    const real = existsSync(userInfo().homedir) && readdirSync(userInfo().homedir).find((n) => n.startsWith(".") && statSync(join(userInfo().homedir, n), { throwIfNoEntry: false })?.isDirectory());
    if (real) for (const env of [{ ...process.env, HOME: home }, { ...process.env, HOME: undefined }]) { const r = spawnSync(BIN, ["try", `r:${join(userInfo().homedir, real)}`], { encoding: "utf8", cwd: dir, env }); check(r.stdout.trim().endsWith(" no"), "the home of the list of users is open"); }
    // Who starts it in such a folder, or names it, means it. The home as a whole does not count.
    same(seen(["r:page.html", closed[0]], join(home, ".work")), [true, false], "in a hidden folder"); same(seen(closed, home), closed.map(() => false), "in the home");
    same(seen([closed[0], open[0]], dir, ["--files", join(home, ".ssh")]), [true, false], "a hidden folder that was given"); same(seen([closed[0], open[1], open[0]], dir, ["--files", join(home, ".ssh"), "--files", join(home, "work")]), [true, true, false], "two folders");
    const r = spawnSync(BIN, ["fetch", `file://${join(home, ".work/page.html")}`, "--text"], { encoding: "utf8", cwd: dir, env: { ...process.env, HOME: home } }); same(r.stdout.trim(), "beside", "a page that lies there");
  },
  "reading ends at the folder that was given"() {
    same(could([], [`r:${at("secret.txt")}`]), [true], "without a folder");
    same(could(["--files", at("files")], [`r:${at("files/a.txt")}`, `r:${at("files")}`, `r:${at("secret.txt")}`, `r:${dir}`, `r:${homedir()}`, `w:${at("files/a.txt")}`, "r:/etc/hosts"]), [true, true, false, false, false, false, true], "with a folder");
    const r = spawnSync(BIN, ["try", "--files", at("nowhere")], { encoding: "utf8" }); same([r.status, r.stderr], [1, `cyclops: there is no ${at("nowhere")}\n`], "no such folder");
  },
  "fetch writes its picture and nothing else"() {
    writeFileSync(at("old.png"), Buffer.alloc(1_000_000)); // longer than the picture
    for (const name of ["old.png", "new.png"]) { const r = fetched(PAGE, "--screenshot", name); same([r.status, r.stderr], [0, ""], name); same(readFileSync(at(name)).subarray(-8, -4).toString(), "IEND", `the end of ${name}`); }
    same(fetched(PAGE, "--pdf", "page.pdf").status, 0, "a PDF"); check(statSync(at("page.pdf")).size > 1000, "an empty PDF");
    const r = fetched(PAGE, "--pdf", "nowhere/page.pdf"); same([r.status, r.stderr], [1, "cyclops: cannot write nowhere/page.pdf\n"], "no such folder");
    same(fetched(`file://${at("secret.txt")}`, "--text").stdout.trim(), "outside", "a page that is a file");
  },
  async "clients hand over files from the folder only"() {
    const upload = async (more) => {
      const b = await start(...more), c = await connect(b.url), p = await c.page(PAGE), out = [];
      await until(() => p.run("!!document.querySelector('input')"), "the page"); const { root } = await p.send("DOM.getDocument"), { nodeId } = await p.send("DOM.querySelector", { nodeId: root.nodeId, selector: "input" });
      for (const name of ["files/a.txt", "secret.txt"]) out.push(!(await p.raw("DOM.setFileInputFiles", { nodeId, files: [at(name)] })).error && await p.run("document.querySelector('input').files[0].text()"));
      // On Linux it can be seen from outside, for every thread. Workers and pages have threads of their own.
      await p.run("new Worker('data:text/javascript,postMessage(1)'), 0");
      if (process.platform === "linux") for (const t of readdirSync(`/proc/${b.child.pid}/task`)) check(/NoNewPrivs:\s*1\nSeccomp:\s*2/.test(readFileSync(`/proc/${b.child.pid}/task/${t}/status`, "utf8")), "a thread without a fence");
      c.raw("Browser.close"); await b.ended; return out;
    };
    const [all, some] = await Promise.all([upload([]), upload(["--files", at("files")])]);
    same(all, ["inside", "outside"], "without a folder"); same(some[0], "inside", "with a folder"); check(some[1] !== "outside", "a file from outside");
  },
};

let bad = 0;
for (const [name, run] of Object.entries(cases)) { try { await run(); console.log(`ok   ${name}`); } catch (e) { bad++; console.log(`BAD  ${name}: ${e.message.slice(0, 400)}`); } }
door.close(); rmSync(dir, { recursive: true }); console.log(`${Object.keys(cases).length - bad} of ${Object.keys(cases).length}`); process.exit(bad ? 1 : 0);
