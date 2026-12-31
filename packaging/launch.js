#!/usr/bin/env node
// Finds the program for this machine, which npm has installed as a package of its own, and becomes it.
"use strict";
const { spawn } = require("node:child_process");
const name = `cyclops-browser-${process.platform}-${process.arch}`;
let program;
try { program = require.resolve(`${name}/cyclops`); } catch {
  console.error(`cyclops: there is no ${name}. There are programs for macOS on Apple silicon and for Linux on x64 and arm64. If this is one of them, npm was told to leave out optional packages.`);
  process.exit(1);
}
const args = process.argv.slice(2);
if (args[0] === "demo") {
  process.env.CYCLOPS = program;
  args.splice(0, 1, require.resolve("./tools/export-learning.mjs"));
  program = process.execPath;
}
// Newer versions of Node can hand over the process, and then nothing of Node stays in memory.
if (typeof process.execve === "function") { try { process.removeAllListeners("warning"); process.on("warning", () => {}); process.execve(program, [program, ...args], process.env); } catch {} }
const child = spawn(program, args, { stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => child.kill(signal));
child.on("error", (e) => { console.error(`cyclops: ${e.message}`); process.exit(1); });
child.on("exit", (code, signal) => { if (signal) { process.removeAllListeners(signal); process.kill(process.pid, signal); } else process.exit(code); });
