#!/usr/bin/env node
// Compares Cyclops with other headless browsers and with Chrome on pages served from this process.
//
//   node tools/bench.mjs --ours PATH [--obscura PATH] [--moli PATH] [--lightpanda PATH] [--blood-browser PATH]
//     [--headless-shell PATH] [--chrome PATH]
//                        [--full] [--runs N] [--only a,b] [--out DIR]
//
// The paths can also come from CYCLOPS_BIN, OBSCURA_BIN, MOLI_BIN,
// LIGHTPANDA_BIN, BLOOD_BROWSER_BIN, HEADLESS_SHELL_BIN and CHROME_BIN.
// Needs macOS (/usr/bin/time -l, /usr/bin/top) and Node 22 or newer. No packages.
// A default run takes two to three minutes.

import { spawn, execFile } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

// ---------------------------------------------------------------- options

const argv = process.argv.slice(2)
const flag = (name) => argv.includes(name)
const option = (name, fallback) => {
  const at = argv.indexOf(name)
  return at >= 0 && argv[at + 1] ? argv[at + 1] : fallback
}
if (flag('--help') || flag('-h')) {
  console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 9).join('\n').replace(/^\/\/ ?/gm, ''))
  process.exit(0)
}
const FULL = flag('--full')
const RUNS = Math.max(1, Number(option('--runs', FULL ? 21 : 7)) || 7)
const TREE_RUNS = FULL ? 7 : 3 // extra runs that are sampled for the memory of a whole process tree
const OUT = path.resolve(option('--out', path.join(os.tmpdir(), 'cyclops-bench')))
const TIMEOUT_MS = 60_000

function findMoli() {
  try {
    const root = '/tmp/bench/moli'
    const hit = fs.readdirSync(root).map((d) => path.join(root, d, 'moli')).find((p) => fs.existsSync(p))
    return hit
  } catch {
    return undefined
  }
}

const paths = {
  cyclops: option('--ours', process.env.CYCLOPS_BIN),
  obscura: option('--obscura', process.env.OBSCURA_BIN ?? '/tmp/bench/obscura/obscura'),
  moli: option('--moli', process.env.MOLI_BIN ?? findMoli()),
  lightpanda: option('--lightpanda', process.env.LIGHTPANDA_BIN),
  bloodbrowser: option('--blood-browser', process.env.BLOOD_BROWSER_BIN),
  headlessshell: option('--headless-shell', process.env.HEADLESS_SHELL_BIN),
  chrome: option('--chrome', process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
}

// ---------------------------------------------------------------- pages
//
// Every page ends by putting "DONE:<answer>" in #done. The answer is worked out here in Node from the
// same inputs, so a browser that skips or botches the script is marked as failed.

const words = 'alpha bravo charlie delta echo foxtrot golf hotel india juliett kilo lima'.split(' ')
const sentence = (i, n) => Array.from({ length: n }, (_, k) => words[(i * 7 + k * 3) % words.length]).join(' ')

const smallPage = `<!doctype html><html><head><meta charset="utf-8"><title>small</title>
<style>body{font:16px sans-serif}h1{color:#333}</style></head><body>
<h1>A small page</h1><p>${sentence(1, 40)}</p><ul>${Array.from({ length: 10 }, (_, i) => `<li><a href="/p${i}">${sentence(i, 4)}</a></li>`).join('')}</ul>
<div id="done">DONE:small-ok</div></body></html>`

function makeCss() {
  let css = '.cell{padding:1px 2px;margin:0}.row{display:flex}\n'
  for (let i = 0; css.length < 100 * 1024; i++) {
    css += `.k${i} > .cell:nth-child(${(i % 5) + 1}), div.row[data-k="${i}"] span.v{color:#${(i * 2654435761 >>> 0).toString(16).padStart(8, '0').slice(0, 6)};margin-left:${i % 9}px;border-bottom:1px solid transparent}\n`
  }
  return css
}
const largeCss = makeCss()

function makeLarge() {
  // 1000 rows of 1 div + 4 spans = 5000 elements, about 300 KB of HTML.
  let body = ''
  let sum = 0
  for (let r = 0; r < 1000; r++) {
    body += `<div class="row k${r % 200}" data-k="${r}">`
    for (let c = 0; c < 4; c++) {
      const v = (r * 31 + c * 17) % 997
      sum += v
      body += `<span class="cell v" data-v="${v}" title="row ${r} column ${c}">${sentence(r + c, 2)}</span>`
    }
    body += '</div>\n'
  }
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>large</title><link rel="stylesheet" href="/large.css"></head><body>
${body}<div id="done"></div><script>
var cells = document.querySelectorAll('.row .cell'), sum = 0;
for (var i = 0; i < cells.length; i++) sum += Number(cells[i].getAttribute('data-v'));
document.getElementById('done').textContent = 'DONE:large-' + cells.length + '-' + sum;
</script></body></html>`
  return { html, expected: `large-4000-${sum}` }
}
const large = makeLarge()

const ROWS = 2000
const rows = Array.from({ length: ROWS }, (_, i) => ({ id: i, name: sentence(i, 2), score: (i * 7919) % 1000 }))

// A small framework: a store, keyed elements, and a patch pass after every change.
const appScript = `
var store = { rows: [] }, nodes = new Map(), queued = false, waiting = [];
function h(tag, attrs, kids) {
  var el = document.createElement(tag);
  for (var k in attrs) el.setAttribute(k, attrs[k]);
  (kids || []).forEach(function (kid) { el.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid) });
  return el;
}
function view(row) {
  return h('tr', { 'data-id': row.id, 'class': 'item' }, [h('td', {}, [String(row.id)]), h('td', {}, [row.name]), h('td', { 'class': 'score' }, [String(row.score)])]);
}
function patch() {
  queued = false;
  var body = document.getElementById('rows');
  store.rows.forEach(function (row, at) {
    var node = nodes.get(row.id);
    if (!node) { node = view(row); nodes.set(row.id, node) }
    var cell = node.lastChild;
    if (cell.textContent !== String(row.score)) cell.textContent = String(row.score);
    node.classList.toggle('high', row.score > 500);
    if (body.children[at] !== node) body.insertBefore(node, body.children[at] || null);
  });
  waiting.splice(0).forEach(function (f) { f() });
}
function setState(rows) { store.rows = rows; if (!queued) { queued = true; setTimeout(patch, 0) } }
function painted() { return new Promise(function (r) { waiting.push(r) }) }
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms) }) }
async function main() {
  var data = await (await fetch('/rows.json')).json();
  var first = painted(); setState(data); await first;
  await sleep(5);
  var next = painted();
  setState(store.rows.map(function (r) { return r.id % 3 === 0 ? { id: r.id, name: r.name, score: (r.score + 11) % 1000 } : r }));
  await next;
  var again = painted(); setState(store.rows.slice().reverse()); await again;
  var trs = document.querySelectorAll('#rows tr'), sum = 0;
  for (var i = 0; i < trs.length; i++) sum = (sum + (i + 1) * Number(trs[i].lastChild.textContent)) % 1000000007;
  document.getElementById('done').textContent = 'DONE:app-' + trs.length + '-' + sum + '-' + document.querySelectorAll('tr.high').length;
}
main().catch(function (e) { document.getElementById('done').textContent = 'ERROR:' + e.message });
`
const appPage = `<!doctype html><html><head><meta charset="utf-8"><title>app</title></head><body>
<table><tbody id="rows"></tbody></table><div id="done"></div><script src="/app.js"></script></body></html>`

function appExpected() {
  let list = rows.map((r) => ({ ...r }))
  list = list.map((r) => (r.id % 3 === 0 ? { ...r, score: (r.score + 11) % 1000 } : r))
  list.reverse()
  let sum = 0
  list.forEach((r, i) => { sum = (sum + (i + 1) * r.score) % 1000000007 })
  return `app-${list.length}-${sum}-${list.filter((r) => r.score > 500).length}`
}

// Pure computation. The same source runs here to get the expected answer.
const computeSource = `
function strings(n) {
  var parts = [], s = '';
  for (var i = 0; i < n; i++) { parts.push('item-' + (i * 13 % 101)); s += String.fromCharCode(97 + i % 26) }
  var joined = parts.join(',');
  return joined.split(',').filter(function (p) { return p.indexOf('7') >= 0 }).length + s.toUpperCase().length + joined.replace(/item-/g, '').length;
}
function sorting(n) {
  var a = [], x = 1;
  for (var i = 0; i < n; i++) { x = (x * 48271) % 2147483647; a.push(x % 100000) }
  a.sort(function (p, q) { return p - q });
  return a[0] + a[n >> 1] + a[n - 1];
}
function objects(n) {
  var total = 0, keep = [];
  for (var i = 0; i < n; i++) {
    var o = { id: i, pos: { x: i % 10, y: i % 7 }, tags: ['a', 'b'] };
    total += o.pos.x * o.pos.y + o.tags.length;
    if (i % 100 === 0) keep.push(o);
  }
  return total + keep.length;
}
function fib(n) { return n < 2 ? n : fib(n - 1) + fib(n - 2) }
return 'compute-' + strings(30000) + '-' + sorting(30000) + '-' + objects(100000) + '-' + fib(24);
`
const computePage = `<!doctype html><html><head><meta charset="utf-8"><title>compute</title></head><body>
<div id="done"></div><script>
document.getElementById('done').textContent = 'DONE:' + (function () {${computeSource}})();
</script></body></html>`

const PAGES = {
  small: { path: '/small', html: smallPage, expected: 'small-ok', title: 'small static page' },
  large: { path: '/large', html: large.html, expected: large.expected, title: 'large page (5,000 elements, CSS)' },
  app: { path: '/app', html: appPage, expected: appExpected(), title: 'client-rendered app (2,000 rows)' },
  compute: { path: '/compute', html: computePage, expected: new Function(computeSource)(), title: 'JavaScript compute loops' },
}

let requests = [] // paths asked for during the current run
const server = http.createServer((req, res) => {
  requests.push(req.url)
  const send = (type, body) => {
    res.writeHead(200, { 'content-type': type, 'content-length': Buffer.byteLength(body), 'cache-control': 'no-store' })
    res.end(body)
  }
  const page = Object.values(PAGES).find((p) => p.path === req.url)
  if (page) return send('text/html; charset=utf-8', page.html)
  if (req.url === '/large.css') return send('text/css', largeCss)
  if (req.url === '/app.js') return send('text/javascript', appScript)
  if (req.url === '/rows.json') return send('application/json', JSON.stringify(rows))
  res.writeHead(404, { 'content-length': 0 })
  res.end()
})

// ---------------------------------------------------------------- browsers

const EVAL = "document.getElementById('done').textContent"

// The app page is finished only after a fetch, timers and two more repaints. No browser's default wait
// covers that, so each one is given its own way to wait for it (see docs/benchmarks.md).
const BROWSERS = {
  cyclops: {
    text: (url) => ['fetch', url, '--text'],
    // --wait counts on the page's own clock, which jumps over idle time, so a large value costs nothing.
    page: (url) => ['fetch', url, '--wait', '10000', '--eval', EVAL],
    serve: (port) => ['serve', '--port', String(port)],
  },
  obscura: {
    text: (url, dir) => ['fetch', url, '--dump', 'text', '--quiet', '--allow-private-network', '--storage-dir', dir],
    // With --selector it ignores --eval and dumps the page, so the answer is read from the text dump.
    page: (url, dir, name) => ['fetch', url, ...(name === 'app' ? ['--selector', '#done:not(:empty)', '--dump', 'text'] : ['--eval', EVAL]),
      '--quiet', '--allow-private-network', '--storage-dir', dir],
    serve: (port, dir) => ['serve', '--port', String(port), '--quiet', '--allow-private-network', '--storage-dir', dir],
  },
  moli: {
    // moli has no plain text dump; markdown is the closest one.
    text: (url, dir) => ['fetch', url, '--dump', 'markdown', '--profile-dir', dir],
    page: (url, dir, name) => ['fetch', url, ...(name === 'app' ? ['--wait', 'idle'] : []), '--eval', EVAL, '--profile-dir', dir],
    serve: (port, dir) => ['serve', '--port', String(port), '--profile-dir', dir],
  },
  lightpanda: {
    // Its own wait ends when nothing is left to do. --wait-selector waits for the page's answer.
    // It leaves style sheets out unless told to load them, and the others all load them.
    text: (url) => ['fetch', '--load-resources', 'stylesheet', '--dump', 'markdown', url],
    page: (url, _dir, name) => ['fetch', '--load-resources', 'stylesheet', ...(name === 'app' ? ['--wait-selector', '#done:not(:empty)'] : []), '--dump', 'html', url],
    serve: (port) => ['serve', '--load-resources', 'stylesheet', '--host', '127.0.0.1', '--port', String(port)],
  },
  bloodbrowser: {
    text: (url) => ['text', url],
    // Its eval takes 120 ms and 400 MB more than its other commands, and text needs a layout, so the answer is read from the HTML.
    page: (url, _dir, name) => ['html', url, ...(name === 'app' ? ['--wait-for', '#done:not(:empty)'] : [])],
    serve: (port) => ['serve', '--cdp', `--port=${port}`],
  },
  headlessshell: {
    // Chrome without its window, as Puppeteer and Playwright download it.
    text: (url, dir) => [...chromeFlags(dir, true), '--virtual-time-budget=10000', '--dump-dom', url],
    page: (url, dir) => [...chromeFlags(dir, true), '--virtual-time-budget=10000', '--dump-dom', url],
    serve: (port, dir) => [...chromeFlags(dir, true), `--remote-debugging-port=${port}`, 'about:blank'],
  },
  chrome: {
    // Chrome has no text dump on the command line, so both kinds dump the DOM.
    // The virtual time budget makes it wait for the page's timers.
    text: (url, dir) => [...chromeFlags(dir), '--virtual-time-budget=10000', '--dump-dom', url],
    page: (url, dir) => [...chromeFlags(dir), '--virtual-time-budget=10000', '--dump-dom', url],
    serve: (port, dir) => [...chromeFlags(dir), `--remote-debugging-port=${port}`, 'about:blank'],
  },
}

function chromeFlags(dir, isShell = false) {
  return [...(isShell ? [] : ['--headless=new']), '--no-first-run', '--no-default-browser-check', '--use-mock-keychain', '--password-store=basic',
    '--disable-background-networking', '--disable-component-update', '--disable-crash-reporter', '--disable-breakpad',
    `--user-data-dir=${dir}`]
}

// ---------------------------------------------------------------- processes
//
// Every browser is started in a process group of its own and only that group is ever signalled.
// Nothing is looked up or stopped by name.

const groups = new Set()
const dirs = new Set()

function freshDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cybench-'))
  dirs.add(dir)
  return dir
}
function removeDir(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 }) } catch {}
  dirs.delete(dir)
}
const childEnv = (dir) => ({ HOME: dir, TMPDIR: dir, PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8', LIGHTPANDA_DISABLE_TELEMETRY: 'true' })

function killGroup(pid) {
  try { process.kill(-pid, 'SIGKILL') } catch {}
  groups.delete(pid)
}
function cleanUp() {
  for (const pid of [...groups]) killGroup(pid)
  for (const dir of [...dirs]) removeDir(dir)
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { cleanUp(); process.exit(130) })
process.on('exit', cleanUp)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const run = (cmd, args) => new Promise((resolve) => execFile(cmd, args, { maxBuffer: 16 << 20 }, (_e, out) => resolve(out ?? '')))

const cpuSeconds = (text) => text.split(':').reduce((sum, part) => sum * 60 + Number(part), 0)

/** The processes in a group (and their descendants), with resident size and CPU time so far. */
async function tree(leader) {
  const list = (await run('/bin/ps', ['-axo', 'pid=,ppid=,pgid=,rss=,time='])).trim().split('\n').map((line) => {
    const [pid, ppid, pgid, rss, time] = line.trim().split(/\s+/)
    return { pid: Number(pid), ppid: Number(ppid), pgid: Number(pgid), rss: Number(rss) * 1024, cpu: cpuSeconds(time) }
  })
  const mine = new Set(list.filter((p) => p.pid === leader || p.pgid === leader).map((p) => p.pid))
  for (let grew = true; grew;) {
    grew = false
    for (const p of list) if (!mine.has(p.pid) && mine.has(p.ppid)) { mine.add(p.pid); grew = true }
  }
  return list.filter((p) => mine.has(p.pid))
}

/** What `footprint` says too, but that one can hang for minutes. `top` rounds large numbers to 1 MB. */
async function footprint(pids) {
  let all = 0
  for (const pid of pids) {
    const last = (await run('/usr/bin/top', ['-l', '1', '-pid', String(pid), '-stats', 'mem'])).trim().split('\n').at(-1)
    const size = last.match(/^(\d+)([BKMG])/)
    if (!size) return null
    all += Number(size[1]) * 1024 ** 'BKMG'.indexOf(size[2])
  }
  return all
}

/** One command line run. With `timed`, /usr/bin/time -l wraps it; with `sample`, the tree is watched. */
async function runOnce(bin, args, dir, { timed, sample }) {
  const report = path.join(dir, 'time.txt')
  const [cmd, all] = timed ? ['/usr/bin/time', ['-l', '-o', report, bin, ...args]] : [bin, args]
  requests = []
  const started = process.hrtime.bigint()
  const child = spawn(cmd, all, { cwd: dir, env: childEnv(dir), detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
  groups.add(child.pid)
  let out = ''
  let err = ''
  child.stdout.on('data', (d) => { out += d })
  child.stderr.on('data', (d) => { if (err.length < 4000) err += d })
  let over = false
  const exited = new Promise((resolve) => {
    child.on('error', (e) => { err += e.message; resolve(-1) })
    child.on('exit', (code) => { over = true; resolve(code) })
  })
  const timer = setTimeout(() => killGroup(child.pid), TIMEOUT_MS)
  let peakTree = 0
  const cpu = new Map()
  if (sample) {
    while (!over) {
      const now = await tree(child.pid)
      peakTree = Math.max(peakTree, now.reduce((s, p) => s + p.rss, 0))
      for (const p of now) cpu.set(p.pid, Math.max(cpu.get(p.pid) ?? 0, p.cpu))
      await sleep(20)
    }
  }
  const code = await exited
  const wallMs = Number(process.hrtime.bigint() - started) / 1e6
  await new Promise((resolve) => { child.on('close', resolve); setTimeout(resolve, 500).unref() })
  clearTimeout(timer)
  killGroup(child.pid) // whatever it left behind
  const result = { code, wallMs, out, err, requested: [...new Set(requests)] }
  if (timed) {
    const text = fs.existsSync(report) ? fs.readFileSync(report, 'utf8') : ''
    const times = text.match(/([\d.]+) real\s+([\d.]+) user\s+([\d.]+) sys/)
    const rss = text.match(/(\d+)\s+maximum resident set size/)
    const foot = text.match(/(\d+)\s+peak memory footprint/)
    if (times) result.cpuMs = (Number(times[2]) + Number(times[3])) * 1000
    if (rss) result.rss = Number(rss[1])
    if (foot) result.footprint = Number(foot[1])
  }
  if (sample) {
    result.treeRss = peakTree
    result.treeCpuMs = [...cpu.values()].reduce((s, v) => s + v, 0) * 1000
  }
  return result
}

// ---------------------------------------------------------------- CDP

const freePort = () => new Promise((resolve) => {
  const s = net.createServer()
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)) })
})

const getJson = (port, url) => new Promise((resolve, reject) => {
  const req = http.get({ host: '127.0.0.1', port, path: url, agent: false }, (res) => {
    let body = ''
    res.on('data', (d) => { body += d })
    res.on('end', () => { try { resolve(JSON.parse(body)) } catch (e) { reject(e) } })
  })
  req.on('error', reject)
  req.setTimeout(2000, () => req.destroy(new Error('timeout')))
})

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    const pending = new Map()
    let last = 0
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data)
      const waiter = pending.get(message.id)
      if (!waiter) return
      pending.delete(message.id)
      clearTimeout(waiter.timer)
      if (message.error) waiter.reject(new Error(`${waiter.method}: ${message.error.message}`))
      else waiter.resolve(message.result)
    }
    ws.onerror = () => reject(new Error('websocket failed'))
    ws.onclose = () => { for (const w of pending.values()) { clearTimeout(w.timer); w.reject(new Error('connection closed')) } }
    ws.onopen = () => resolve({
      send(method, params = {}, sessionId) {
        return new Promise((res, rej) => {
          const id = ++last
          const timer = setTimeout(() => { pending.delete(id); rej(new Error(`${method}: no answer`)) }, 20_000)
          pending.set(id, { resolve: res, reject: rej, method, timer })
          ws.send(JSON.stringify({ id, method, params, sessionId }))
        })
      },
      close: () => ws.close(),
    })
  })
}

async function startServer(name) {
  const dir = freshDir()
  const port = await freePort()
  const started = process.hrtime.bigint()
  const child = spawn(paths[name], BROWSERS[name].serve(port, dir), { cwd: dir, env: childEnv(dir), detached: true, stdio: 'ignore' })
  groups.add(child.pid)
  let gone = false
  child.on('exit', () => { gone = true })
  child.on('error', () => { gone = true })
  const stop = async () => {
    killGroup(child.pid)
    for (let i = 0; i < 100 && !gone; i++) await sleep(5)
    removeDir(dir)
  }
  try {
    let version
    while (!version) {
      if (gone) throw new Error('serve exited')
      if (Number(process.hrtime.bigint() - started) / 1e9 > 30) throw new Error('serve did not open its port')
      version = await getJson(port, '/json/version').catch(() => null)
      if (!version) await sleep(2)
    }
    const cdp = await connect(version.webSocketDebuggerUrl)
    return { child, cdp, started, stop }
  } catch (e) {
    await stop()
    throw e
  }
}

async function openPage(cdp, url, expected) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
  await cdp.send('Page.enable', {}, sessionId)
  await cdp.send('Page.navigate', { url }, sessionId)
  const end = Date.now() + 20_000
  for (;;) {
    const answer = await cdp.send('Runtime.evaluate', { expression: "document.getElementById('done') && document.getElementById('done').textContent", returnByValue: true }, sessionId).catch((e) => ({ failed: e.message }))
    const value = answer.result?.value
    if (value === `DONE:${expected}`) return
    if (Date.now() > end) throw new Error(`wrong answer over CDP: ${String(value ?? answer.failed).slice(0, 80)}`)
    await sleep(2)
  }
}

async function cdpStartup(name, base) {
  const browser = await startServer(name)
  try {
    await openPage(browser.cdp, base + PAGES.small.path, PAGES.small.expected)
    return { wallMs: Number(process.hrtime.bigint() - browser.started) / 1e6 }
  } finally {
    browser.cdp.close()
    await browser.stop()
  }
}

async function memoryNow(leader) {
  await sleep(300)
  const now = await tree(leader)
  return { rss: now.reduce((s, p) => s + p.rss, 0), footprint: await footprint(now.map((p) => p.pid)), processes: now.length }
}

/** Memory of a server holding 1 and then 10 copies of the large page. */
async function cdpMemory(name, base) {
  const browser = await startServer(name)
  const result = {}
  try {
    for (let open = 1; open <= 10; open++) {
      await openPage(browser.cdp, base + PAGES.large.path, PAGES.large.expected)
      if (open === 1) result.one = await memoryNow(browser.child.pid)
    }
    result.ten = await memoryNow(browser.child.pid)
  } catch (e) {
    result.error = e.message
  } finally {
    browser.cdp.close()
    await browser.stop()
  }
  return result
}

// ---------------------------------------------------------------- sizes and versions

function sizeOf(target) {
  const stat = fs.lstatSync(target)
  if (stat.isSymbolicLink()) return 0
  if (!stat.isDirectory()) return stat.size
  return fs.readdirSync(target).reduce((s, name) => s + sizeOf(path.join(target, name)), 0)
}

function sizes(name) {
  const bin = fs.realpathSync(paths[name])
  if (name === 'cyclops') return { binary: sizeOf(bin), install: sizeOf(bin) }
  if (name === 'chrome' && bin.includes('.app/')) {
    const app = bin.slice(0, bin.indexOf('.app/') + 4)
    // The executable in Contents/MacOS only loads the framework, which holds the browser.
    const versions = path.join(app, 'Contents/Frameworks/Google Chrome Framework.framework/Versions')
    let framework = null
    try { framework = sizeOf(fs.realpathSync(path.join(versions, 'Current', 'Google Chrome Framework'))) } catch {}
    // An updated Chrome keeps the previous version next to the current one; leave old ones out.
    let old = 0
    try {
      const current = fs.realpathSync(path.join(versions, 'Current'))
      for (const v of fs.readdirSync(versions)) {
        const full = path.join(versions, v)
        if (!fs.lstatSync(full).isSymbolicLink() && fs.realpathSync(full) !== current) old += sizeOf(full)
      }
    } catch {}
    return { binary: framework ?? sizeOf(bin), install: sizeOf(app) - old }
  }
  return { binary: sizeOf(bin), install: sizeOf(path.dirname(bin)) } // the unpacked release directory
}

async function versionOf(name) {
  if (name === 'cyclops') return (await run(paths[name], ['version'])).trim()
  if (name === 'obscura') {
    const v = (await run(paths[name], ['--version'])).trim()
    return v || 'unknown'
  }
  return (await run(paths[name], ['--version'])).trim().split('\n')[0]
}

// ---------------------------------------------------------------- main

const median = (list) => {
  const s = [...list].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}
const stats = (list) => {
  const clean = list.filter((v) => Number.isFinite(v))
  return clean.length ? { median: median(clean), min: Math.min(...clean), n: clean.length } : null
}

const only = option('--only', '')
const names = []
for (const name of Object.keys(BROWSERS)) {
  if (only && !only.split(',').includes(name)) continue
  if (paths[name] && fs.existsSync(paths[name])) {
    paths[name] = path.resolve(paths[name])
    names.push(name)
  } else console.error(`skipping ${name}: no binary (${name === 'cyclops' ? 'use --ours PATH or CYCLOPS_BIN' : paths[name] ?? 'not found'})`)
}
if (!names.length && !flag('--serve-pages')) process.exit(2)

if (flag('--serve-pages')) { // to try a browser on the pages by hand
  server.listen(Number(option('--serve-pages', 8765)) || 8765, '127.0.0.1', () => console.log(`http://127.0.0.1:${server.address().port}/`, Object.values(PAGES).map((p) => p.path).join(' ')))
  await new Promise(() => {})
}

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const base = `http://127.0.0.1:${server.address().port}`

const loads = [os.loadavg()[0]]
const failures = []
const fail = (browser, workload, reason) => {
  const line = reason.replace(/\s+/g, ' ').slice(0, 200)
  const known = failures.find((f) => f.browser === browser && f.workload === workload)
  if (known) known.count++
  else failures.push({ browser, workload, reason: line, count: 1 })
}

const results = {}
for (const name of names) results[name] = { version: await versionOf(name), sizes: sizes(name), runs: {} }
const record = (name, workload, run) => (results[name].runs[workload] ??= []).push(run)

const IS_CHROME = (name) => name === 'chrome' || name === 'headlessshell'
const commandJobs = [
  { id: 'coldText', page: 'small', kind: 'text' },
  { id: 'largeText', page: 'large', kind: 'text' },
  ...Object.keys(PAGES).map((page) => ({ id: page, page, kind: 'page' })),
]

/** Browsers take turns, and the one that goes first changes from round to round. */
const rotate = (round) => names.map((_, i) => names[(i + round) % names.length])

async function commandRun(name, job, sample) {
  const page = PAGES[job.page]
  const dir = freshDir()
  const args = BROWSERS[name][job.kind](base + page.path, dir, job.page)
  const r = await runOnce(paths[name], args, dir, { timed: !sample, sample })
  removeDir(dir)
  const good = r.code === 0 && r.out.includes(`DONE:${page.expected}`)
  if (!good) fail(name, job.id, `exit ${r.code}; expected DONE:${page.expected}; got ${(r.out.match(/(DONE|ERROR):[^<\n"]*/)?.[0] ?? (r.out.slice(-80) || r.err.slice(-160)))}`)
  return { ...r, out: undefined, err: undefined, ok: good }
}

const startedAt = Date.now()
const progress = (text) => process.stderr.write(`\r${text.padEnd(70)}`)

// One untimed round, so that no browser pays for the first read of its files from disk.
for (const name of names) await commandRun(name, commandJobs[0], false)
failures.length = 0

for (let round = 0; round < RUNS; round++) {
  for (const job of commandJobs) {
    for (const name of rotate(round)) {
      progress(`round ${round + 1}/${RUNS}  ${job.id}  ${name}`)
      record(name, job.id, await commandRun(name, job, false))
      if (IS_CHROME(name) && round < TREE_RUNS) record(name, `${job.id}:tree`, await commandRun(name, job, true))
    }
  }
  for (const name of rotate(round)) {
    progress(`round ${round + 1}/${RUNS}  serve  ${name}`)
    try {
      record(name, 'serve', { ...(await cdpStartup(name, base)), ok: true })
    } catch (e) {
      fail(name, 'serve', e.message)
    }
  }
  if (round < TREE_RUNS) {
    for (const name of rotate(round)) {
      progress(`round ${round + 1}/${RUNS}  memory  ${name}`)
      try {
        const m = await cdpMemory(name, base)
        if (m.error) fail(name, 'memory', m.error)
        record(name, 'memory', m)
      } catch (e) {
        fail(name, 'memory', e.message)
      }
    }
  }
  loads.push(os.loadavg()[0])
}
progress('')
process.stderr.write('\r')
server.close()

// ---------------------------------------------------------------- report

for (const name of names) {
  const r = results[name]
  r.summary = {}
  for (const job of commandJobs) {
    const all = r.runs[job.id] ?? []
    const good = all.filter((x) => x.ok)
    const trees = (r.runs[`${job.id}:tree`] ?? []).filter((x) => x.ok)
    r.summary[job.id] = {
      ok: good.length,
      of: all.length,
      wallMs: stats(good.map((x) => x.wallMs)),
      cpuMs: stats(good.map((x) => x.cpuMs)),
      rss: stats(good.map((x) => x.rss)),
      footprint: stats(good.map((x) => x.footprint)),
      treeRss: stats(trees.map((x) => x.treeRss)),
      treeCpuMs: stats(trees.map((x) => x.treeCpuMs)),
      requested: [...new Set(all.flatMap((x) => x.requested))].sort(),
    }
  }
  r.summary.serve = { ok: (r.runs.serve ?? []).length, of: RUNS, wallMs: stats((r.runs.serve ?? []).map((x) => x.wallMs)) }
  for (const key of ['one', 'ten']) {
    const got = (r.runs.memory ?? []).map((m) => m[key]).filter(Boolean)
    r.summary[`memory_${key}`] = {
      ok: got.length,
      of: Math.min(RUNS, TREE_RUNS),
      rss: stats(got.map((x) => x.rss)),
      footprint: stats(got.map((x) => x.footprint)),
      processes: stats(got.map((x) => x.processes)),
    }
  }
}

const cores = os.cpus().length
const peakLoad = Math.max(...loads)
const provisional = peakLoad > cores * 0.3
const sysctl = async (key) => (await run('/usr/sbin/sysctl', ['-n', key])).trim()
const meta = {
  date: new Date().toISOString(),
  machine: { model: await sysctl('hw.model'), cpu: await sysctl('machdep.cpu.brand_string'), cores, memoryGiB: Math.round(os.totalmem() / 2 ** 30) },
  os: `macOS ${(await run('/usr/bin/sw_vers', ['-productVersion'])).trim()} (${os.arch()})`,
  node: process.version,
  runs: RUNS,
  treeRuns: Math.min(RUNS, TREE_RUNS),
  seconds: Math.round((Date.now() - startedAt) / 1000),
  loadAverage: { start: loads[0], end: loads.at(-1), max: peakLoad },
  provisional,
  pages: Object.fromEntries(Object.entries(PAGES).map(([k, p]) => [k, { bytes: Buffer.byteLength(p.html), expected: p.expected }])),
}

const mb = (bytes) => (bytes / 1e6).toFixed(1)
const cell = (stat, format) => (stat ? `${format(stat.median)} (${format(stat.min)})` : 'failed')
const ms = (v) => v.toFixed(v < 100 ? 1 : 0)
const table = (title, rows_) => [`### ${title}`, '', `| | ${names.join(' | ')} |`, `|---|${names.map(() => '---:').join('|')}|`,
  ...rows_.map(([label, fn]) => `| ${label} | ${names.map((n) => fn(results[n], n)).join(' | ')} |`), ''].join('\n')

// A browser that answered wrongly in some runs shows how many it got right.
const marked = (s, text) => (s.ok === s.of ? text : s.ok === 0 ? 'failed' : `${text} [${s.ok}/${s.of} right]`)
const workloadRows = (field, format) => commandJobs.map((job) => [
  job.id === 'coldText' ? 'cold start to text of the small page' : job.id === 'largeText' ? 'text of the large page' : PAGES[job.page].title,
  (r) => marked(r.summary[job.id], cell(r.summary[job.id][field], format)),
])

const memoryRow = (field) => (label, key) => [label, (r) => {
  const s = r.summary[key]
  return s.ok ? marked(s, cell(s[field], mb)) : 'failed'
}]

const markdown = [
  `Runs: ${RUNS} per cell, shown as median (min). Load average ${loads[0].toFixed(1)} at the start, ${loads.at(-1).toFixed(1)} at the end, highest ${peakLoad.toFixed(1)} on ${cores} cores.` +
    (provisional ? ' **The machine was busy, so these numbers are provisional.**' : ''),
  `${meta.machine.cpu}, ${meta.machine.memoryGiB} GB, ${meta.os}, Node ${meta.node}. ${names.map((n) => `${n}: ${results[n].version}`).join('; ')}.`,
  '',
  table('Size (MB)', [
    ['main binary', (r) => mb(r.sizes.binary)],
    ['whole install', (r) => mb(r.sizes.install)],
  ]),
  table('Wall time (ms)', [...workloadRows('wallMs', ms), ['`serve` to first page evaluated over CDP', (r) => marked(r.summary.serve, cell(r.summary.serve.wallMs, ms))]]),
  table('CPU time, user + system (ms, 10 ms steps)', workloadRows('cpuMs', (v) => v.toFixed(0))),
  table('Peak resident memory of the largest process (MB)', workloadRows('rss', mb)),
  names.some(IS_CHROME) ? table('Headless Chrome, all processes (sampled)', commandJobs.map((job) => [
    job.id === 'coldText' ? 'cold start' : job.id === 'largeText' ? 'text of the large page' : PAGES[job.page].title,
    (r, n) => (IS_CHROME(n) && r.summary[job.id].treeRss ? `${mb(r.summary[job.id].treeRss.median)} MB resident, ${r.summary[job.id].treeCpuMs.median.toFixed(0)} ms CPU` : '-'),
  ])) : '',
  table('Memory of `serve` with the large page open (MB, all processes)', [
    memoryRow('footprint')('1 page, physical footprint', 'memory_one'),
    memoryRow('footprint')('10 pages, physical footprint', 'memory_ten'),
    memoryRow('rss')('1 page, sum of resident sizes', 'memory_one'),
    memoryRow('rss')('10 pages, sum of resident sizes', 'memory_ten'),
    ['processes with 10 pages', (r) => (r.summary.memory_ten.processes ? String(r.summary.memory_ten.processes.median) : 'failed')],
  ]),
  '### Files the server was asked for', '',
  ...names.map((n) => `- ${n}: ${[...new Set(commandJobs.flatMap((j) => results[n].summary[j.id].requested))].sort().join(' ')}`),
  '',
  '### Failures', '',
  ...(failures.length ? failures.map((f) => `- ${f.browser}, ${f.workload}: ${f.count} time(s). ${f.reason}`) : ['None.']),
  '',
].join('\n')

fs.mkdirSync(OUT, { recursive: true })
fs.writeFileSync(path.join(OUT, 'bench.json'), JSON.stringify({ meta, results, failures }, null, 1))
fs.writeFileSync(path.join(OUT, 'bench.md'), markdown)
console.log(markdown)
console.error(`took ${meta.seconds} s; wrote ${path.join(OUT, 'bench.json')} and bench.md`)
process.exit(0)
