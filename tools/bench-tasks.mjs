// node tools/bench-tasks.mjs --ours PATH --editors DIR --runs 7 --out DIR
// Uses the binary flags and environment variables of bench.mjs. See docs/tasks.md.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { paths, startServer, versionOf, sleep, tree, run, option, flag } from './bench-runtime.mjs'
import { serve, documents } from './tasks/pages.mjs'
import { tasks, act } from './tasks/agent.mjs'

if (flag('--help')) {
  console.log('node tools/bench-tasks.mjs --ours FILE [--only cyclops,chrome,...] [--runs 7] [--out DIR] [--editors DIR] [--kinds agent,png,pdf,proof | --batch 10] [--brief] [--python FILE | --raw]')
  process.exit(0)
}
const out = path.resolve(option('--out', path.join(os.tmpdir(), 'cyclops-tasks')))
const folder = option('--editors', path.join(process.env.CYCLOPS_DEV ?? path.join(os.homedir(), 'Library/Caches/cyclops-dev'), 'editors'))
const brief = flag('--brief')
const rounds = Number(option('--runs', 7))
const tabs = Number(option('--batch', 1))
if (tabs > 1 && flag('--kinds')) throw Error('--batch runs concurrent order lookups only')
if (!Number.isInteger(tabs) || tabs < 1 || tabs > 100) throw Error('--batch takes 1 to 100 tabs')
const kinds = tabs > 1 ? ['agent'] : option('--kinds', 'agent,png,pdf').split(',')
const requested = option('--only', '').split(',').filter(Boolean)
const names = Object.keys(paths).filter(n => requested.length ? requested.includes(n) : paths[n] && fs.existsSync(paths[n]))
if (!names.length || requested.some(n => !names.includes(n)) || !Number.isInteger(rounds) || rounds < 1 ||
    kinds.some(k => !['agent', 'png', 'pdf', 'proof'].includes(k))) throw Error('Check --only, --runs and --kinds')
for (const n of names) paths[n] = fs.realpathSync(paths[n])
if (kinds.some(k => k !== 'agent') && !names.includes('chrome')) throw Error('Include chrome as the reference for rendering')
const jobs = kinds.flatMap(kind => {
  if (tabs > 1) return [{ kind, page: 'order' }]
  if (kind === 'proof') return [{ kind, page: 'proof' }]
  return Object.keys(kind === 'agent' ? tasks : documents).map(page => ({ kind, page }))
})
fs.mkdirSync(out, { recursive: true })
const meta = {
  date: new Date(), platform: os.platform(), arch: os.arch(), cpu: os.cpus()[0].model,
  node: process.version, rounds, kinds, tabs, brief, load: os.loadavg(), versions: {}, documents: { ...documents, proof: [['Parcel K73', 'West Dock', 'Friday', 'AB-420']] },
}
for (const name of names) meta.versions[name] = await versionOf(name)
meta.jobs = jobs
const server = serve(folder, kinds.includes('agent') || kinds.includes('proof'))
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port
const elapsed = from => Math.round((performance.now() - from) * 10) / 10

// One snapshot for the entire process tree. Sampling a PID at a time takes
// long enough for a browser to evict idle tabs between two measurements.
async function footprint(pids) {
  const table = await run('/usr/bin/top', ['-l', '1', '-stats', 'pid,mem'])
  const memory = new Map()
  for (const line of table.split('\n')) {
    const match = line.match(/^\s*(\d+)\s+([\d.]+)([BKMG])/)
    if (match) memory.set(Number(match[1]), Number(match[2]) * 1024 ** 'BKMG'.indexOf(match[3]))
  }
  if (pids.every(pid => memory.has(pid))) return pids.reduce((sum, pid) => sum + memory.get(pid), 0)
}

async function runTab(cdp, row, start, index = 0) {
  const { kind, page, name, round } = row
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
  const send = (method, params) => cdp.send(method, params, sessionId)
  const evaluate = async expression => {
    const answer = await send('Runtime.evaluate', { expression, returnByValue: true })
    if (answer.exceptionDetails) throw Error(answer.exceptionDetails.exception?.description ?? 'script error')
    return answer.result.value
  }
  const wait = async (expr, label) => {
    const end = Date.now() + 2500
    let last
    do {
      try { if (await evaluate(expr)) return } catch (error) { last = error.message }
      await sleep(8)
    } while (Date.now() < end)
    throw Error('waiting for ' + label + (last ? ': ' + last : ''))
  }
  await send('Page.enable')
  if (kind !== 'agent') {
    await send('Emulation.setDeviceMetricsOverride', { width: 900, height: 570, deviceScaleFactor: 1, mobile: false })
  }
  row.setupMs = elapsed(start)
  await send('Page.navigate', { url: base + '/' + page })
  await wait('location.pathname === "/' + page + '" && document.readyState === "complete" && !!document.body', 'page load')
  if (kind === 'agent') {
    await act(page, { evaluate, wait, send }, row, index, brief)
    return
  }
  if (kind === 'proof') {
    await act('order', { evaluate, wait, send }, row)
    await wait('document.readyState === "complete"', 'collection slip')
  }
  const from = performance.now()
  const files = {}
  for (const format of kind === 'proof' ? ['png', 'pdf'] : [kind]) {
    const answer = format === 'png' ? await send('Page.captureScreenshot', { format: 'png' }) :
      await send('Page.printToPDF', { printBackground: true, paperWidth: 900/96, paperHeight: 570/96,
        marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0 })
    if (!answer?.data) throw Error('no ' + format)
    files[format] = answer.data
  }
  row.renderMs = elapsed(from)
  row.ms = elapsed(start)
  row.bytes = 0
  row.files = {}
  for (const [format, content] of Object.entries(files)) {
    const file = [name, page, round, format].join('.')
    const data = Buffer.from(content, 'base64')
    row.bytes += data.length
    row.files[format] = file
    fs.writeFileSync(path.join(out, file), data)
  }
}

async function attempt(name, job, round) {
  const { kind, page } = job
  const row = { name, kind, page, round, actions: [], observations: [] }
  const extra = { moli: kind === 'agent' ? [] : [kind === 'proof' ? '--realtime' : '--lazy', '--image', '--font'], lightpanda: ['--load-resources', 'image'] }
  const start = performance.now()
  let browser
  try {
    browser = await startServer(name, extra[name] ?? [])
    const { cdp } = browser
    if (tabs === 1) await runTab(cdp, row, start)
    else {
      row.tabs = await Promise.all(Array.from({ length: tabs }, async (_, index) => {
        const tab = { ...row, actions: [], observations: [] }
        try { await runTab(cdp, tab, start, index) }
        catch (error) { tab.error = error.message.slice(0, 180) }
        tab.ms = elapsed(start)
        return tab
      }))
      row.ms = elapsed(start)
      row.completed = row.tabs.filter(tab => !tab.error).length
      if (row.completed < tabs) row.error = row.tabs.find(tab => tab.error).error
    }
  } catch (error) {
    row.error = error.message.slice(0, 180)
  } finally {
    row.ms ??= elapsed(start)
    if (browser) {
      try {
        const processes = await tree(browser.child.pid)
        if (processes.length) {
          row.cpuMs = Math.round(processes.reduce((s, p) => s + p.cpu, 0) * 1000)
          if (tabs > 1) {
            // Let short-lived helpers exit. The clock and CPU sample above exclude this delay.
            await sleep(300)
            const settled = await tree(browser.child.pid)
            const bytes = await footprint(settled.map(p => p.pid))
            if (bytes) row.footprintMB = Math.round(bytes / 1e5) / 10
          }
          row.rssMB = Math.round(processes.reduce((s, p) => s + p.rss, 0) / 1e5) / 10
        }
      } finally {
        browser.cdp.close()
        await browser.stop()
      }
    }
  }
  return row
}

const rows = []
try {
  console.log(meta.versions)
  // One untimed round, then rotate first browser for every task and round.
  for (let round = flag('--no-warmup') ? 1 : 0; round <= rounds; round++) {
    for (const [i, job] of jobs.entries()) {
      for (let j = 0; j < names.length; j++) {
        const name = names[(i + j + round) % names.length]
        const row = await attempt(name, job, round)
        console.log(round, name, job.kind, job.page, row.ms, row.error ?? row.bytes ?? 'done')
        if (round) rows.push(row)
      }
      fs.writeFileSync(path.join(out, 'attempts.json'), JSON.stringify({ meta, rows }))
    }
  }
} finally { server.close() }
if (!flag('--raw')) execFileSync(option('--python', 'python3'), [fileURLToPath(new URL('tasks/score.py', import.meta.url)), out], { stdio: 'inherit' })
