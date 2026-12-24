// Writes src/js/prelude/19_zones.js: how every time zone keeps its clocks from now on.
//   node tools/zones.mjs [/usr/share/zoneinfo]
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
const root = process.argv[2] ?? "/usr/share/zoneinfo", rules = new Map();
const walk = (dir) => { for (const e of readdirSync(root + "/" + dir, { withFileTypes: true })) { const name = dir ? `${dir}/${e.name}` : e.name; if (e.isDirectory()) { if (!/^(posix|right)$/.test(name)) walk(name); continue; } if (!/^[A-Z]/.test(name)) continue; const b = readFileSync(`${root}/${name}`); if (b.subarray(0, 4).toString() !== "TZif") continue; const rule = b.toString("latin1").trimEnd().split("\n").pop(); if (/^[<A-Za-z]/.test(rule)) rules.set(rule, [...(rules.get(rule) ?? []), name]); } };
walk("");
const lines = [...rules].sort((a, b) => a[0] < b[0] ? -1 : 1).map(([rule, names]) => `${rule} ${names.sort().join(" ")}`);
writeFileSync(new URL("../src/js/prelude/19_zones.js", import.meta.url), `// Made by tools/zones.mjs from the time zone database, which is in the public domain.
(function (host) {
/** Each line is a rule as POSIX writes it for \`TZ\`, and the zones that follow it. The past is not in here. */
host.zoneRules = \`${lines.join("\n")}\`;
})
`);
console.log(lines.length, "rules,", [...rules.values()].flat().length, "zones,", lines.join("\n").length, "bytes");
