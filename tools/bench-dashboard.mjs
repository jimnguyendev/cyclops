// Run independent report tabs in one fresh browser per wave. See docs/trials/dashboard.md.
import { createServer } from 'node:http'
import { mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { flag, option, paths, startServer, sleep, tree, versionOf } from './bench-runtime.mjs'
import { sustain } from './tasks/dashboard-load.mjs'
import { paper, dashboardHTML, reportData } from './tasks/dashboard.mjs'

const out = resolve(option('--out', 'tmp/dashboard-' + Date.now()))
const ui = resolve(option('--ui', '.'))
const recycle = Number(option('--recycle', 0))
if (!Number.isSafeInteger(recycle) || recycle < 0) throw Error('Invalid recycle count')
const seconds = Number(option('--seconds', 0))
const vector = flag('--vector')
const rasterDpi = Number(option('--dpi', 192))
if (!Number.isSafeInteger(seconds) || seconds < 0 || ![96,144,192].includes(rasterDpi))
  throw Error('Invalid duration or resolution')
const rounds = Number(option('--rounds', 3))
const levels = option('--levels', seconds ? '4' : '1,4,8').split(',').map(Number)
const old = option('--old')
const pdfOnly = !!seconds || flag('--pdf-only')
if (seconds && (levels.length !== 1 || old)) throw Error('Use one level and two browsers with --seconds')
const current = paths.cyclops
const engines = old ? ['old', 'cyclops', 'headlessshell'] : ['cyclops', 'headlessshell']
if (![rounds, ...levels].every(n => Number.isSafeInteger(n) && n > 0) || Math.max(...levels) > 8 || new Set(levels).size !== levels.length)
  throw Error('Expected positive integers and distinct levels up to 8 tabs')
const prefetch = !flag('--serial')
const assets = new Map([
  ['/charts.js', ['text/javascript', readFileSync(resolve(ui, 'charts.js'))]],
  ['/charts.css', ['text/css', readFileSync(resolve(ui, 'charts.css'))]],
  ['/', ['text/html', dashboardHTML(prefetch)]],
])
const server = createServer((req, res) => {
  const path = req.url.split('?')[0]
  const match = path.match(/^\/data\/(\d+)$/)
  res.setHeader('Cache-Control', 'no-store')
  if (match) {
    res.setHeader('Content-Type', 'application/json')
    return setTimeout(() => res.end(JSON.stringify(reportData(Number(match[1])))), 15)
  }
  if (!assets.has(path)) return res.writeHead(404).end()
  const [type, data] = assets.get(path)
  res.setHeader('Content-Type', type + '; charset=utf-8')
  res.end(data)
})

const now = () => performance.now()
const ms = elapsed => Math.round(elapsed * 10) / 10
const sha = data => createHash('sha256').update(data).digest('hex')
async function report(cdp, id, engine) {
  const expected = reportData(id).version
  const start = now()
  const { targetId } = await cdp.send('Target.createTarget', {url: 'about:blank'})
  const { sessionId } = await cdp.send('Target.attachToTarget', {targetId, flatten: true})
  const send = (method, params = {}) => cdp.send(method, params, sessionId)
  await send('Page.enable')
  await send('Emulation.setDeviceMetricsOverride', {...paper, deviceScaleFactor: 1, mobile: false})
  await send('Page.navigate', {url: 'http://127.0.0.1:' + server.address().port + '/?' + id})
  for (;;) {
    const state = await send('Runtime.evaluate', {
      expression: 'JSON.stringify([window.ready, window.problem])', returnByValue: true,
    })
    const [ready, problem] = JSON.parse(state.result?.value || '[]')
    if (problem) throw Error(problem)
    if (ready === expected) break
    if (now() - start > 30000) throw Error('Dashboard timeout')
    await sleep(10)
  }
  const loaded = now()
  const png = pdfOnly ? null : (await send('Page.captureScreenshot', {format: 'png'})).data
  const captured = pdfOnly ? loaded : now()
  const pdf = (await send('Page.printToPDF', {
    ...(engine === 'cyclops' ? {rasterDpi, vector} :
      engine === 'old' && vector ? {rasterDpi} : {}),
    printBackground: true, preferCSSPageSize: true, marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0,
  })).data
  const end = now()
  return {id, load: ms(loaded-start), pngMs: ms(captured-loaded), pdfMs: ms(end-captured), total: ms(end-start), png, pdf}
}

async function wave(engine, n, round) {
  const name = engine === 'old' ? 'cyclops' : engine
  paths.cyclops = engine === 'old' ? old : current
  const browser = await startServer(name)
  const startup = ms(Number(process.hrtime.bigint() - browser.started) / 1e6)
  let peak = 0, cpu = 0, done = false
  async function sample() {
    const procs = await tree(browser.child.pid)
    peak = Math.max(peak, procs.reduce((sum, p) => sum + p.rss, 0))
    cpu = Math.max(cpu, procs.reduce((sum, p) => sum + p.cpu, 0))
  }
  const sampling = (async () => {
    while (!done) {
      await sample()
      if (!done) await sleep(50)
    }
    await sample()
  })()
  try {
    const start = now()
    const results = await Promise.allSettled(Array.from({length: n}, (_, i) => report(browser.cdp, i+1, engine)))
    const wall = ms(now()-start)
    done = true
    await sampling
    const jobs = results.map(({value, reason}, i) => {
      if (reason) return {id: i+1, error: String(reason)}
      const {png, pdf, ...job} = value
      for (const [ext, data] of Object.entries(pdfOnly ? {pdf} : {png, pdf})) {
        const file = engine + '-' + n + '-' + round + '-' + job.id + '.' + ext
        const bytes = Buffer.from(data, 'base64')
        writeFileSync(resolve(out, file), bytes)
        job[ext] = {file, bytes: bytes.length, sha256: sha(bytes)}
      }
      return job
    })
    const row = {engine, n, round, startup, wall, peakMiB: ms(peak/1048576), cpuMs: ms(cpu*1000), jobs}
    appendFileSync(resolve(out, 'runs.jsonl'), JSON.stringify(row) + '\n')
    console.log(engine, n, round, wall, row.peakMiB, jobs.find(j => j.error)?.error || 'ok')
    if (jobs.some(j => j.error)) process.exitCode = 1
  } finally {
    done = true
    browser.cdp.close()
    await browser.stop()
  }
}

mkdirSync(dirname(out), {recursive: true})
mkdirSync(out)
const meta = {rounds: seconds ? 1 : rounds, levels, pdfOnly, seconds, rasterDpi, vector, recycle, prefetch, assets: Object.fromEntries([...assets].map(([k, [,data]]) => [k, sha(data)]))}
for (const engine of engines) {
  const name = engine === 'old' ? 'cyclops' : engine
  paths.cyclops = engine === 'old' ? old : current
  meta[engine] = {version: await versionOf(name), sha256: sha(readFileSync(paths[name]))}
}
writeFileSync(resolve(out, 'meta.json'), JSON.stringify(meta, null, 2))
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
try {
  if (seconds) {
    const url = 'http://127.0.0.1:' + server.address().port + '/'
    for (const engine of engines) await sustain({engine, url, seconds, n:levels[0], out, rasterDpi, vector, recycle})
  } else for (const n of levels) for (let round = 1; round <= rounds; round++)
    for (let i = 0; i < engines.length; i++) await wave(engines[(i+round-1)%engines.length], n, round)
} finally {
  server.close()
}
