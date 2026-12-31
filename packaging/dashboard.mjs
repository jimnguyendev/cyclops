// Capture an already open, trusted report tab. The caller owns navigation,
// tenant isolation and storage. Never return a partial pair on a stale view.
import {openBrowserJob} from './browser.mjs'
import { setTimeout as pause } from 'node:timers/promises'

export async function exportDashboard(send, {url, expected, formats = ['png','pdf'], vector = false, rasterDpi = 192, timeout = 5000}) {
  const start = new URL(url)
  if (!['https:','http:'].includes(start.protocol) || start.username || start.password ||
      !Array.isArray(expected) || !expected.length || expected.length > 100 ||
      !expected.every(s => typeof s === 'string' && s.trim() && s.length <= 512 && !/[\r\n]/.test(s)) ||
      !Array.isArray(formats) || !formats.length || new Set(formats).size !== formats.length ||
      !formats.every(f => f === 'pdf' || f === 'png') ||
      typeof vector !== 'boolean' || ![96,144,192].includes(rasterDpi) || !Number.isInteger(timeout) || timeout < 1 || timeout > 60000)
    throw Error('Invalid dashboard request')
  const deadline = performance.now() + timeout
  async function snapshot() {
    const r = await send('Cyclops.act', {do:'read',as:'semantic',at:start.href,maxTokens:20000})
    const text = r.page?.text
    if (r.url !== start.href || r.isLate || r.status >= 400 || r.page?.said?.length ||
        r.page?.isBad || typeof text !== 'string' || text.includes('(more: from='))
      throw Error('Incomplete dashboard or unexpected page')
    return text
  }
  // Match whole lines, including a report-specific version supplied by the app.
  let view = await snapshot()
  while (true) {
    const lines = new Set(view.split('\n'))
    if (expected.every(line => lines.has(line))) break
    if (performance.now() >= deadline) throw Error('Dashboard did not reach the requested state')
    await pause(50)
    view = await snapshot()
  }
  const files = {}
  for (const format of formats) {
    const reply = format === 'png'
      ? await send('Page.captureScreenshot', {format:'png',captureBeyondViewport:true})
      : await send('Page.printToPDF', {...(vector && {vector}), rasterDpi,printBackground:true,preferCSSPageSize:true,
          marginTop:0,marginBottom:0,marginLeft:0,marginRight:0})
    const bytes = Buffer.from(reply.data, 'base64')
    if (format === 'png' ? bytes.length < 32 || bytes.readUInt32BE(0) !== 0x89504e47 :
        bytes.toString('ascii',0,5) !== '%PDF-' || !bytes.subarray(-1024).includes('%%EOF'))
      throw Error('Invalid dashboard capture')
    if (await snapshot() !== view) throw Error('Dashboard changed during export')
    files[format] = bytes
  }
  return files
}

// One trusted, already mounted report application per tab and tenant. The host
// fetches by ID, resolves after the last chart update and publishes window.ready.
// Retire the tab on an ambiguous result. Never reissue a failed request.
export function createDashboardPrinter(send, {url, vector = false, rasterDpi = 192}) {
  const page = new URL(url)
  if (!['https:', 'http:'].includes(page.protocol) || page.username || page.password ||
      typeof vector !== 'boolean' || ![96, 144, 192].includes(rasterDpi)) throw Error('Invalid dashboard configuration')
  let busy = false, failed = false
  async function evaluate(expression) {
    const reply = await send('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true})
    if (reply.exceptionDetails) throw Error('Dashboard update failed')
    return reply.result?.value
  }
  const same = 'location.href === ' + JSON.stringify(page.href)
  return async function print({id, version}) {
    if (busy || failed) throw Error('Dashboard printer is busy or retired')
    if (!Number.isSafeInteger(id) || id < 1 || typeof version !== 'string' || !version.trim())
      throw Error('Invalid dashboard revision')
    busy = true
    try {
      const started = performance.now()
      const matches = same + ' && window.ready === ' + JSON.stringify(version)
      const ready = await evaluate('(async()=>(' + same + ') && await window.renderReport(' + id +
        ') === ' + JSON.stringify(version) + ' && (' + matches + '))()')
      if (!ready) throw Error('Unexpected dashboard revision')
      const loaded = performance.now()
      const {data} = await send('Page.printToPDF', {...(vector && {vector}), rasterDpi, printBackground: true, preferCSSPageSize: true,
        marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0})
      const pdf = Buffer.from(data, 'base64')
      if (pdf.toString('ascii', 0, 5) !== '%PDF-' || !pdf.subarray(-1024).includes('%%EOF') ||
          !await evaluate(matches)) throw Error('Invalid PDF or dashboard changed during export')
      return {pdf, loadMs: loaded-started, printMs: performance.now()-loaded}
    } catch (e) {
      failed = true
      throw e
    } finally {
      busy = false
    }
  }
}

// One serial worker for a batch of reports under a single identity. The caller
// supplies the application bootstrap and owns the browser context.
export async function openDashboardWorker(open, {url, vector = false, rasterDpi = 192, maxReports = 96}) {
  if (!Number.isSafeInteger(maxReports) || maxReports < 1) throw Error('Invalid tab lifetime')
  let tab, printer, busy = false, closed = false, used = 0
  async function retire() {
    const previous = tab
    tab = printer = undefined
    if (previous) await previous.close()
  }
  async function mount() {
    tab = await open()
    try {
      printer = createDashboardPrinter(tab.send, {url, vector, rasterDpi})
      used = 0
    } catch (error) {
      await retire()
      throw error
    }
  }
  await mount()
  return {
    async print(job) {
      if (closed || busy) throw Error('Dashboard worker is busy or closed')
      busy = true
      try {
        if (used >= maxReports) {
          await retire()
          await mount()
        }
        const answer = await printer(job)
        used++
        return answer
      } catch (error) {
        closed = true
        await retire()
        throw error
      } finally {
        busy = false
      }
    },
    async close() {
      if (busy) throw Error('Dashboard worker is busy')
      closed = true
      await retire()
    },
  }
}

// One native process per configured application origin. Retiring a worker
// terminates its whole process, including other targets the app may have opened.
// This is a job boundary. It does not separate iframes in one document.
export async function openDashboardSites(sites, {bin,timeout}={}) {
  if (!Array.isArray(sites) || !sites.length || sites.length>8) throw Error('Expected 1 to 8 report sites')
  const configs=new Map()
  for (const {url,vector=true,rasterDpi=144,maxReports=96} of sites) {
    const target=new URL(url)
    if(!['http:','https:'].includes(target.protocol) || target.username || target.password ||
       configs.has(target.origin)) throw Error('Expected distinct report origins')
    configs.set(target.origin,{url:target.href,vector,rasterDpi,maxReports})
  }
  const workers=new Map(),processes=new Map(),pending=new Set()
  let closed=false
  async function close(){
    closed=true
    await Promise.allSettled([...pending])
    await Promise.all([...workers.values()].map(worker=>worker.close()))
  }
  try {
    for (const [origin,config] of configs) {
      const worker=await openDashboardWorker(async()=>{
        const job=await openBrowserJob({bin,timeout})
        try {
          const response=await job.page.goto(config.url)
          if(!response || response.status>=400 || job.page.url()!==config.url)
            throw Error('Unexpected dashboard navigation')
          await job.page.waitFor(()=>job.page.evaluate(()=>typeof window.renderReport==='function' && !!window.ready))
          processes.set(origin,job.pid)
          return {send:job.page.send,close:async()=>{
            processes.delete(origin)
            await job.close()
          }}
        } catch(error) {
          await job.close()
          throw error
        }
      },config)
      workers.set(origin,worker)
    }
  } catch(error) {
    await close()
    throw error
  }
  return {
    processes:()=>new Map(processes),
    async print(origin,revision){
      if(closed || !workers.has(origin)) throw Error('Unknown or closed report site')
      const job=workers.get(origin).print(revision)
      pending.add(job)
      try{return await job}finally{pending.delete(job)}
    },
    close
  }
}
