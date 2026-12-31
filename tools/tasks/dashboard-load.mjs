// Sustained closed-loop workload. One app instance per lane, one new revision
// per export. Browser startup and bootstrapping are reported separately.
import { appendFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { openDashboardWorker } from '../../packaging/dashboard.mjs'
import { paper, reportData } from './dashboard.mjs'
import { startServer, tree, sleep } from '../bench-runtime.mjs'

const now = () => performance.now()
const ms = x => Math.round(x*10)/10

async function mount(cdp, url) {
  const {targetId} = await cdp.send('Target.createTarget', {url:'about:blank'})
  const {sessionId} = await cdp.send('Target.attachToTarget', {targetId, flatten:true})
  const send = (method, params = {}) => cdp.send(method, params, sessionId)
  await send('Page.enable')
  await send('Emulation.setDeviceMetricsOverride', {...paper, deviceScaleFactor:1, mobile:false})
  await send('Page.navigate', {url})
  const deadline = now()+30000
  while (now()<deadline) {
    const state = await send('Runtime.evaluate', {expression:'window.problem || window.ready', returnByValue:true})
    if (state.result?.value === reportData(0).version) return {send, close: () => cdp.send('Target.closeTarget', {targetId})}
    if (state.result?.value) throw Error(String(state.result.value))
    await sleep(10)
  }
  throw Error('Timed out mounting dashboard')
}

export async function sustain({engine, url, seconds, n, out, rasterDpi, vector = false, recycle}) {
  const browser = await startServer(engine)
  const startup = ms(Number(process.hrtime.bigint()-browser.started)/1e6)
  const start = now()
  const record = (name, row) => appendFileSync(resolve(out, name+'.jsonl'), JSON.stringify(row)+'\n')
  let stopped = false
  try {
    const workers = await Promise.all(Array.from({length:n}, () => openDashboardWorker(
      () => mount(browser.cdp, url), {url, rasterDpi, vector: engine === 'cyclops' && vector, maxReports:recycle || Number.MAX_SAFE_INTEGER})))
    const from = now()
    const monitor = (async () => {
      while (!stopped) {
        const rows = await tree(browser.child.pid)
        record('memory', {engine, at:ms(now()-from), rss:rows.reduce((s,p)=>s+p.rss,0),
          cpu:rows.reduce((s,p)=>s+p.cpu,0)})
        await sleep(250)
      }
    })()
    let failed = 0, count = 0
    await Promise.all(workers.map(async (worker, lane) => {
      let id = lane+1
      while (now()-from < seconds*1000) {
        const before = now()
        const row = {engine, lane, id, at:ms(before-from)}
        try {
          const {pdf, loadMs, printMs} = await worker.print({id, version:reportData(id).version})
          writeFileSync(resolve(out, engine+'-'+id+'.pdf'), pdf)
          record('jobs', {...row, total:ms(now()-before), load:ms(loadMs), pdfMs:ms(printMs),
            bytes:pdf.length, sha256:createHash('sha256').update(pdf).digest('hex')})
          count++
        } catch (e) {
          record('jobs', {...row, error:String(e)})
          console.error(engine, lane, id, String(e))
          failed++
          break
        }
        id += n
      }
    }))
    const wall = ms(now()-from)
    stopped = true
    await monitor
    await Promise.all(workers.map(worker => worker.close()))
    const result = {engine, n, startup, mount:ms(from-start), wall, count, failed}
    record('duration', result)
    console.log(result)
    if (failed) process.exitCode = 1
  } finally {
    stopped = true
    browser.cdp.close()
    await browser.stop()
  }
}
