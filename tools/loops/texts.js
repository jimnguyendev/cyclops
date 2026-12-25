// Strings read by machine code: compared, measured and taken apart, whatever they are made of.

const long = "0123456789abcdef".repeat(5);
const kinds = () => [
  "", "a", "b", "ab", "abc", "abd", "xbc", "12", "é", "éa", "\u0100", "\u0100b", "\ud83d\ude00",
  ["a", "b"].join(""), ["a", "b", "c"].join(""), "zab".slice(1), "abcq".slice(0, 3), String(12), "".concat(""),
  long, long.slice(0, 40) + long.slice(40), long.slice(0, 79) + "g", long + "", ("\u0100" + long).slice(1), long.slice(0, 79) + "\u0100",
];

function same(a, b) { return a === b; }
function other(a, b) { return a !== b; }
function loose(a, b) { return a == b; }
function known(a) { return a === "abc" ? 1 : a === "" ? 2 : a === "\u0100" ? 3 : a === "12" ? 4 : a === long ? 5 : 0; }
function size(a) { return a.length; }
function filled(a) { return a ? 1 : 0; }
function letter(a, i) { return a[i]; }
function unit(a, i) { return a.charCodeAt(i); }

function compare() {
  let out = "";
  const a = kinds(), b = kinds();
  for (const x of a) {
    let line = "";
    for (const y of b) line += same(x, y) ? (other(x, y) || !loose(x, y) ? "?" : "=") : other(x, y) && !loose(x, y) ? "." : "!";
    out += line + known(x) + size(x) + filled(x) + "\n";
  }
  return out;
}
const first = compare();
let alike = 0;
for (let i = 0; i < 60; i++) if (compare() === first) alike++;
console.log(first, alike);

// Beside the text, and between its characters.
let seen = "";
for (let turn = 0; turn < 60; turn++) {
  seen = "";
  for (const s of kinds()) for (const i of [0, 1, 2, 39, 40, 79, 80, -1, 0.5, NaN]) seen += letter(s, i) + "," + unit(s, i) + ";";
}
console.log(seen);

// Two that are joined stay in pieces until somebody looks.
let sum = 0;
for (let i = 0; i < 3000; i++) {
  const x = long + i, y = long + i;
  if (x === y) sum++;
  if (x !== long + (i + 1)) sum++;
  sum += x.charCodeAt(80 + i % 1) + x.length + (y[3] === "3" ? 1 : 0);
}
console.log(sum);

// Words that are cut out of a text have no name yet.
const words = {};
let line = "";
for (let i = 0; i < 400; i++) line += ["one", "two", "six", "three", "seven"][i % 5] + " ";
for (let turn = 0; turn < 20; turn++) {
  let from = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] !== " ") continue;
    const word = line.slice(from, i);
    from = i + 1;
    const key = word === "one" ? "1" : word === "two" ? "2" : word === "six" ? "6" : word.length === 5 && word === "seven" ? "7" : word;
    words[key] = (words[key] || 0) + 1;
  }
}
console.log(JSON.stringify(words));
