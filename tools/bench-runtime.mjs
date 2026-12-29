// Browser discovery, isolated process groups and CDP transport for both benchmark suites.
import { spawn, execFile } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

const argv = process.argv.slice(2)
const flag = (name) => argv.includes(name)
const option = (name, fallback) => {
  const at = argv.indexOf(name)
  return at >= 0 && argv[at + 1] ? argv[at + 1] : fallback
}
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

async function startServer(name, extra = []) {
  const dir = freshDir()
  const port = await freePort()
  const started = process.hrtime.bigint()
  const child = spawn(paths[name], [...BROWSERS[name].serve(port, dir), ...extra], { cwd: dir, env: childEnv(dir), detached: true, stdio: 'ignore' })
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

async function versionOf(name) {
  if (name === 'cyclops' || name === 'lightpanda') return (await run(paths[name], ['version'])).trim()
  if (name === 'obscura') {
    const v = (await run(paths[name], ['--version'])).trim()
    return v || 'unknown'
  }
  return (await run(paths[name], ['--version'])).trim().split('\n')[0]
}

export { flag, option, paths, BROWSERS, freshDir, removeDir, groups, killGroup, childEnv, sleep, run, tree, footprint, startServer, versionOf }
