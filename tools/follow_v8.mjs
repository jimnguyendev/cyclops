// Is there a newer V8, what would it change for us, and does everything still work with it?
//
//   node tools/follow_v8.mjs              says what there is; exits with 1 if ours is not the newest
//   node tools/follow_v8.mjs VERSION      takes that one into tools/v8.sh, builds, and runs every check
//        [--checks quick] [--keep]        fewer checks; leave the version in place even if they fail
//
// Holes in V8 become public every few weeks, and soon after somebody uses them. We take the library
// that Deno publishes (see tools/v8.sh). Its functions are plain C to us: if one of them gets another
// argument no compiler notices, so their definitions in both versions are compared here.
import { execFileSync, spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL("..", import.meta.url)), script = join(here, "tools/v8.sh"), REPO = "denoland/rusty_v8", args = process.argv.slice(2);
const option = (name, otherwise) => { const i = args.indexOf(name); return i < 0 ? otherwise : args.splice(i, 2)[1]; }, checks = option("--checks", "full"), keeps = args.includes("--keep"), wanted = args.find((a) => !a.startsWith("--"));
const get = async (url) => { const r = await fetch(url, { headers: { "user-agent": "cyclops-tools" } }); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r; }, api = async (path) => (await get(`https://api.github.com/repos/${REPO}/${path}`)).json();
const parts = (v) => v.replace(/^v/, "").split(".").map(Number), newer = (a, b) => { const [x, y] = [parts(a), parts(b)]; for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };

/** The functions of ours, by name: how each is defined in that version, without what it does. */
const used = new Set(readdirSync(join(here, "src/v8")).filter((f) => /\.[ch]$/.test(f)).flatMap((f) => readFileSync(join(here, "src/v8", f), "utf8").match(/\b(?:v8|simdutf|cppgc|std)__\w+(?=\s*\()/g) ?? []));
const definitions = async (version) => {
  const { tree } = await api(`git/trees/${version}?recursive=1`), files = tree.filter((f) => /^src\/[^/]+\.(cc|h|hpp)$/.test(f.path)), found = new Map();
  for (const text of await Promise.all(files.map(async (f) => (await get(`https://raw.githubusercontent.com/${REPO}/${version}/${f.path}`)).text())))
    for (const m of text.matchAll(/(?:^|\n)([\w:<>*&\s]+?)\b((?:v8|simdutf|cppgc|std)__\w+)\(([^{};]*)\)\s*\{/g)) if (used.has(m[2])) found.set(m[2], `${m[1]} (${m[3]})`.replace(/\s+/g, " ").trim());
  return found;
};

const text = readFileSync(script, "utf8"), ours = /^version=(\S+)/m.exec(text)[1], releases = (await api("releases?per_page=50")).filter((r) => !r.prerelease && !r.draft), newest = releases.map((r) => r.tag_name).sort(newer).at(-1);
const to = wanted === undefined ? newest : `v${wanted.replace(/^v/, "")}`, release = releases.find((r) => r.tag_name === to); if (!release) { console.error(`${REPO} has no ${to}`); process.exit(2); }
console.log(`ours ${ours}, newest ${newest} of ${releases.find((r) => r.tag_name === newest).published_at.slice(0, 10)}`);
if (to === ours) process.exit(0);

const [before, after] = await Promise.all([definitions(ours), definitions(to)]); let odd = 0;
for (const name of [...used].sort()) { const [a, b] = [before.get(name), after.get(name)]; if (a === undefined) continue; if (b === undefined) { odd++; console.log(`gone     ${name}`); } else if (a !== b) { odd++; console.log(`changed  ${name}\n  was ${a}\n  is  ${b}`); } }
console.log(`${odd} of the ${before.size} functions that we use are defined in another way${odd ? ": look at each in src/v8" : ""}`);
if (wanted === undefined) process.exit(1);

let next = text.replace(/^version=\S+/m, `version=${to}`);
next = next.replace(/name=(\S+) digest=[0-9a-f]{64}/g, (_, name) => { const asset = release.assets.find((a) => a.name === `librusty_v8_release_${name}.a.gz`), digest = /^sha256:([0-9a-f]{64})$/.exec(asset?.digest ?? "")?.[1]; if (!digest) throw new Error(`${to} has nothing for ${name}`); return `name=${name} digest=${digest}`; });
writeFileSync(script, next);
const run = (file, ...rest) => { console.log(`$ ${file} ${rest.join(" ")}`); return spawnSync(file, rest, { cwd: here, stdio: ["ignore", "inherit", "inherit"] }).status === 0; };
const built = () => { try { return execFileSync("sh", ["tools/dev.sh", "release"], { cwd: here, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim().split("\n").at(-1); } catch (e) { console.log(String(e.stdout ?? "").trim().split("\n").slice(-20).join("\n")); return undefined; } };
console.log("$ tools/dev.sh release"); const bin = built(), good = bin !== undefined && run("sh", "tools/dev.sh", "test") && run("node", "tools/check.mjs", checks, "--bin", bin);
if (!good && !keeps) writeFileSync(script, text);
console.log(good ? `everything works with ${to}. It is in tools/v8.sh now: check it on Linux as well, then commit` : `something is wrong with ${to}${keeps ? ", which is still in tools/v8.sh" : `, so tools/v8.sh has ${ours} again`}`); process.exit(good ? 0 : 1);
