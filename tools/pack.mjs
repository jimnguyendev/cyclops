// Makes the packages for Homebrew and npm out of a published version. Publishes nothing.
//
//   node tools/pack.mjs 0.16.0 [--from DIR] [--to DIR]
//
// DIR of --from has the three archives and SHA256SUMS; without it they come from the release.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2), option = (name, otherwise) => { const i = args.indexOf(name); return i < 0 ? otherwise : args.splice(i, 2)[1]; };
const here = fileURLToPath(new URL("..", import.meta.url)), given = option("--from"), to = resolve(option("--to", join(here, "tmp/pack"))), version = (args[0] ?? "").replace(/^v/, "");
if (!/^\d+\.\d+\.\d+$/.test(version)) { console.error("usage: node tools/pack.mjs VERSION [--from DIR] [--to DIR]"); process.exit(2); }
const RELEASE = `https://github.com/jimnguyendev/cyclops/releases/download/v${version}`, SITE = "https://jimnguyendev.github.io/cyclops/", ABOUT = "Headless browser for AI agents, built in Blood with V8";
const MACHINES = [["macos-arm64", "darwin", "arm64"], ["linux-x86_64", "linux", "x64"], ["linux-arm64", "linux", "arm64"]];

const from = given ? resolve(given) : mkdtempSync(join(tmpdir(), "cyclops-pack-")), files = [...MACHINES.map(([m]) => `cyclops-${m}.tar.gz`), "SHA256SUMS"];
if (!given) await Promise.all(files.map(async (f) => { const r = await fetch(`${RELEASE}/${f}`); if (!r.ok) throw new Error(`${RELEASE}/${f}: ${r.status}`); writeFileSync(join(from, f), Buffer.from(await r.arrayBuffer())); }));
const said = new Map(readFileSync(join(from, "SHA256SUMS"), "utf8").trim().split("\n").map((l) => l.split(/\s+\*?/)).map(([sum, f]) => [f, sum]));
for (const f of files.slice(0, 3)) { const sum = createHash("sha256").update(readFileSync(join(from, f))).digest("hex"); if (said.get(f) !== sum) throw new Error(`the checksum of ${f} is wrong`); }
for (const part of ["homebrew", "npm"]) rmSync(join(to, part), { recursive: true, force: true });

mkdirSync(join(to, "homebrew"), { recursive: true });
const place = (m, indent) => `${indent}url "${RELEASE}/cyclops-${m}.tar.gz"\n${indent}sha256 "${said.get(`cyclops-${m}.tar.gz`)}"`;
writeFileSync(join(to, "homebrew/cyclops.rb"), `class Cyclops < Formula
  desc "${ABOUT}"
  homepage "${SITE}"
  version "${version}"
  license "MIT"

  on_macos do
    on_arm do
${place("macos-arm64", "      ")}
    end
  end

  on_linux do
    on_arm do
${place("linux-arm64", "      ")}
    end
    on_intel do
${place("linux-x86_64", "      ")}
    end
  end

  def install
    bin.install "cyclops"
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/cyclops --version")
    assert_match "words", shell_output("#{bin}/cyclops fetch 'data:text/html,<p>words' --text")
  end
end
`);

const about = { version, license: "MIT", homepage: SITE, repository: { type: "git", url: "git+https://github.com/jimnguyendev/cyclops.git" } };
const pack = (name, more, fill) => { const dir = join(to, "npm", name); mkdirSync(dir, { recursive: true }); fill(dir); writeFileSync(join(dir, "package.json"), `${JSON.stringify({ name, ...about, ...more }, null, 2)}\n`); };
for (const [machine, os, cpu] of MACHINES) pack(`cyclops-browser-${os}-${cpu}`, { description: `The program of cyclops-browser for ${os} on ${cpu}`, os: [os], cpu: [cpu], ...(os === "linux" && { libc: ["glibc"] }), files: ["cyclops", "LICENSE", "LICENSES-V8", "LICENSES-BLOOD-BROWSER", "LICENSES-NATIVE"], preferUnplugged: true }, (dir) => {
  execFileSync("tar", ["-xzf", join(from, `cyclops-${machine}.tar.gz`), "-C", dir, "--strip-components", "1"]); chmodSync(join(dir, "cyclops"), 0o755); if (!existsSync(join(dir, "LICENSES-NATIVE")) || !existsSync(join(dir, "LICENSES-V8")) || !existsSync(join(dir, "LICENSES-BLOOD-BROWSER"))) throw new Error(`the archive of ${machine} lacks the licenses`);
});
pack("cyclops-browser", { description: ABOUT, keywords: ["headless", "browser", "mcp", "agent", "screenshot", "puppeteer", "playwright"], bin: { cyclops: "launch.js", "cyclops-browser": "launch.js" }, exports: "./packaging/session.mjs", files: ["launch.js", "tools", "packaging", "docs/demo/learning.json"], engines: { node: ">=22" }, optionalDependencies: Object.fromEntries(MACHINES.map(([, os, cpu]) => [`cyclops-browser-${os}-${cpu}`, version])) }, (dir) => {
  mkdirSync(join(dir, "docs/demo"), { recursive: true });
  mkdirSync(join(dir, "tools/tasks"), { recursive: true });
  mkdirSync(join(dir, "packaging"), { recursive: true });
  for (const f of ["tools/export-learning.mjs", "tools/print-vector.mjs", "tools/client.mjs", "tools/tasks/learning.mjs", "docs/demo/learning.json", "packaging/session.mjs", "packaging/planner.mjs", "packaging/go.mjs", "packaging/binding.mjs", "packaging/dashboard.mjs", "packaging/webdriver.mjs", "packaging/transport.mjs", "packaging/browser.mjs"]) copyFileSync(join(here, f), join(dir, f));
  copyFileSync(join(here, "packaging/launch.js"), join(dir, "launch.js")); chmodSync(join(dir, "launch.js"), 0o755); for (const f of ["README.md", "LICENSE"]) copyFileSync(join(here, f), join(dir, f));
});
if (!given) rmSync(from, { recursive: true });
console.log(`${to}: homebrew/cyclops.rb and ${MACHINES.length + 1} npm packages of ${version}`);
