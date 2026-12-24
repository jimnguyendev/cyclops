// Runs each snippet in cyclops and in Node and prints the ones that differ.
// node tools/compare_js.mjs
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import vm from 'node:vm'

const snippets = String.raw`
["", "a", "ab", "\xff\x00\x80z"].map((t) => [btoa(t), atob(btoa(t)) === t]).join()
[" YQ = =", "YQ", "Y", "YQ===", "Y*==", "\u0100", "YWI\n", "="].map((t) => { try { return atob(t); } catch (e) { return e.name; } }).join()
1 + '2' * 3
0.1 + 0.2
1e21 + 1
1 / 3
-0
[-0].join()
5 % -3
-5 % 3
2 ** 10
2 ** -1
7 >> 1
-7 >>> 28
1 << 31
~5
5 & 3 | 8 ^ 2
'b' > 'a'
'10' < '9'
10 < '9'
null == undefined
null == 0
null >= 0
NaN != NaN
'' == 0
[] + []
[] + {}
[1,[2,3]] + ''
typeof null
typeof (() => 1)
void 0 ?? 'd'
0 || null || 'x'
1 && 0
let a = 1; a += 2; a *= 3; a
let a = null; a ??= 5; a
let a = {b: {c: 3}}; a?.b?.c
let a; a?.b.c.d
let a = {f() { return this.x }, x: 4}; a.f()
const f = (a, b = a + 1, ...r) => a + b + r.length; f(1) + f(1, 1, 1, 1)
function F(x) { this.x = x } F.prototype.g = function () { return this.x }; new F(9).g()
function F() {} new F() instanceof F
function f() { return typeof arguments } f()
var s = 0; for (var i = 0; i < 5; i++) { if (i == 2) continue; if (i == 4) break; s += i } s
const f = []; for (let i = 0; i < 3; i++) f.push(() => i); f.map(g => g()).join()
let s = ''; for (const k in {b: 1, a: 2}) s += k; s
let s = ''; for (const c of 'héy😀') s += c + '|'; s
let i = 0; do { i++ } while (i < 3); i
switch (3) { case 1: 'a'; break; case 3: 'c'; default: 'd' }
try { null.x } catch (e) { e.name }
try { throw new Error('m') } catch (e) { e.message } 
let s = ''; try { s += 'a'; throw 1 } catch { s += 'b' } finally { s += 'c' } s
(function () { try { return 1 } finally { 2 } })()
(() => { let c = 0; return () => ++c })()()
[3, 1, 2].sort().join()
[10, 9, 1].sort().join()
[10, 9, 1].sort((a, b) => a - b).join()
[1, 2, 3, 4].splice(1, 2).join()
[1, 2, 3].reduce((a, b) => a + b)
[1, 2, 3].indexOf(4)
[1, [2, [3]]].flat().length
[1, 2, 3].slice(-2).join()
[1, null, undefined, 2].join('-')
[1, 2].concat([3], 4).join()
[, 1].length
[1, 2, 3].reverse().join()
let a = [1]; a[3] = 4; a.length
let a = [1, 2, 3]; a.length = 1; a.join()
let a = [1, 2]; try { a.length = -1 } catch (e) { e.name }
'abc'.slice(-2)
'abc'.substring(2, 0)
'a,b,c'.split(',').length
'abc'.split('').join('-')
'abcabc'.replace('b', 'x')
'abcabc'.replaceAll('b', 'x')
'abc'.replace('b', x => x + x)
'abc'.replace('b', '[$&]')
'abc'.charCodeAt(1)
'😀'.length
'abc'[1]
'abc'.at(-1)
'  x '.trim() + '|'
'5'.padStart(3, '0')
'x'.repeat(3)
'İ'.toLowerCase().length
'straße'.toUpperCase()
'abc'.lastIndexOf('c')
(1.005).toFixed(2)
(1.45).toFixed(1)
(255).toString(16)
(0.5).toString(2)
1e-7
123456789012345680000
parseInt('0x1f')
parseInt('12px')
parseInt('101', 2)
parseFloat('3.14abc')
Number('')
Number(' 12 ')
Number('1x')
Number([5])
Number(null)
Number(undefined)
Number(true)
Math.round(-0.5)
Math.round(2.5)
Math.max()
Math.min(1, '0')
JSON.stringify({a: [1, undefined, () => 1], b: undefined, c: null, d: NaN})
JSON.stringify('a"\n\u2028')
JSON.stringify({a: 1, b: [1, 2]}, null, 2)
JSON.stringify([])
JSON.parse('{"a": [1, 2, {"b": null}]}').a[2].b
try { JSON.parse('{a}') } catch (e) { e.name }
JSON.stringify(JSON.parse('"\\u00e9\\n"'))
Object.keys({b: 1, 2: 1, a: 1, 1: 1}).join()
Object.entries({a: 1}).join()
JSON.stringify(Object.assign({a: 1}, {b: 2}))
JSON.stringify({...{a: 1}, b: 2})
[...'ab', ...[1]].join()
Array.isArray([])
Array.from('abc').join()
Array.from({length: 3}, (_, i) => i * 2).join()
String.fromCharCode(97, 98)
({}).toString()
({a: 1}).hasOwnProperty('a')
'a' in {a: 1}
delete ({a: 1}).a
let o = {a: 1}; delete o.a; o.a
(() => {}).name
let foo = () => {}; foo.name
function g(a, b) {} g.length
g(); function g() {} typeof g
typeof missing
x = 5; x
(1, 2)
let a = 1; { let a = 2 } a
let n = 0; const o = {get: 1}; o.get
isNaN('x')
\`a\${1 + 1}b\`
\`\${\`x\`}\`
if (0) 1; else 2
var a = 1
a: 1
const c = 1; try { c = 2 } catch (e) { e.name }
try { tdz; let tdz = 1 } catch (e) { e.name }
/a+/.test('caat')
let {a, b: [c]} = {a: 1, b: [2]}; a + c
class A { constructor() { this.x = 1 } get y() { return 2 } } new A().x
({get a() { return 7 }}).a
[...new Set([1, 1, 2])].length
new Map([[1, 2]]).get(1)
typeof Symbol
typeof Promise
(function () { return this.x }).bind({x: 3})()
let i = 1; i++ + ++i
!'' + !!'a'
1 < 2 < 3
3 > 2 > 1
'x' + -1
+'3' + +true
0x10 + 0b11 + 0o7
'\x41\u0042\u{43}'
a = 1
b = 2; b
let y = 1
++y
return1 = 1; return1
var k; for (k in {a: 1, b: 2}); k
for (var c of 'xy') {} c
(function () { if (0) { var a } a = 1 })(); typeof a
var fs = []; for (var i = 0; i < 3; i++) fs.push(() => i); fs.map(f => f()).join()
function f(a) { var a; return a } f(3)
var f = 1; function f() {} typeof f
(() => { x1 = 1; var x1; return x1 })()
(() => { let a = 1; const b = 2; eval('a += b'); return a })()
(function () { eval('var x = 5'); return x })()
(function () { let x = 1; try { eval('var x = 5') } catch (e) { return e.name } })()
(function () { eval('let x = 5'); return typeof x })()
(function () { 'use strict'; eval('var x = 5'); return typeof x })()
(function (p) { return eval('arguments.length + p') })(4)
(() => { class A { #p = 7; get() { return eval('this.#p') } } return new A().get() })()
(() => { class A { m() { return 1 } } class B extends A { m() { return eval('super.m() + 1') } } return new B().m() })()
(() => { const fs = []; for (let i = 0; i < 3; i++) eval('fs.push(() => i)'); return fs.map(f => f()).join() })()
(function () { eval('function g() { return typeof this }'); return g() })()
(function () { eval('var q = 1'); return [delete q, typeof q].join() })()
(function () { const e = eval; let hidden = 1; return e('typeof hidden') })()
(function () { const inner = () => { eval('var v = 1'); return v }; return inner() + typeof v })()
(function () { return eval(...['1+1']) + eval('eval("2+2")') })()
(function () { try { throw 1 } catch (e) { eval('var e = 2'); var r = e } return r + typeof e })()
(function () { { function h() { return 1 } } return h() })()
(function () { const before = typeof h; if (1) function h() {} return before + typeof h })()
(function () { { let h = 1; { function h() {} } } return typeof h })()
(function (h) { { function h() {} } return typeof h })()
(function () { switch (1) { case 1: function k() { return 2 } } return k() })()
(function () { var arguments; return arguments.length })(1, 2)
(function () { const o = { x: 1 }; with (o) { eval('x = 2; var x = 3') } return o.x + typeof x })()
g1 = 1; [delete g1, typeof g1].join()
var g2 = 1; [delete g2, typeof g2].join()
eval('var g3 = 1'); [delete g3, typeof g3].join()
(function n() { n = 1; return typeof n })()
`.replaceAll('\\`', '`').replaceAll('\\$', '$').split('\n').filter(Boolean)

const dir = mkdtempSync(join(tmpdir(), 'cyclops-'))
const files = snippets.map((s, i) => { const file = join(dir, `${i}.js`); writeFileSync(file, s); return file })
const command = process.env.CYCLOPS ? [process.env.CYCLOPS] : ['./cyclops', 'js']
const run = promisify(execFile)
/** Each file runs in a machine of its own; `\x1e` ends the output of one. */
const cyclops = async (files) => {
  try { return (await run(command[0], [...command.slice(1), '--records', ...files], { timeout: 20_000, maxBuffer: 1 << 28 })).stdout.split('\x1e').slice(0, files.length) }
  catch (e) { if (files.length > 1) { const out = []; for (const f of files) out.push(...await cyclops([f])); return out } return [`CRASH ${e.signal ?? e.code}`] }
}
const node = (s) => { try { return String(vm.runInNewContext(s, { atob, btoa }, { timeout: 2000 })) } catch (e) { return `Uncaught ${e}` } }
const chunks = []
for (let i = 0; i < files.length; i += 40) chunks.push(files.slice(i, i + 40))
const answers = (await Promise.all(chunks.map(cyclops))).flat()
rmSync(dir, { recursive: true })
// Only the first line of an error is compared, stacks differ.
const first = (t) => t.startsWith('Uncaught') ? t.split('\n')[0] : t.replace(/\n$/, '')
const results = snippets.map((s, i) => [s, first(answers[i] ?? ''), first(node(s))])
const different = results.filter(([, a, b]) => a !== b)
for (const [s, a, b] of different) console.log(`${s}\n    cyclops: ${a}\n    node: ${b}`)
console.log(`${results.length - different.length}/${results.length} like Node`)
process.exitCode = different.length ? 1 : 0
