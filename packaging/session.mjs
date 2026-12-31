import {openBrowserJob,checkOptions} from './browser.mjs'
export {openBrowserJob}

function address(url,ready) {
  const start=new URL(url)
  if (!['http:','https:'].includes(start.protocol) || start.username || start.password ||
      typeof ready!=='string' || !ready.trim()) throw Error('Expected an HTTP(S) URL and a readiness selector')
  return start
}

// One navigation per process. The readiness contract belongs to the application.
export async function withVerifiedPage(options,work) {
  const {url,ready,onAttempt=()=>{}}=options
  const start=address(url,ready)
  checkOptions(options)
  let job,response
  const began=performance.now()
  try {
    job=await openBrowserJob(options)
    response=await job.page.goto(start.href)
    if (!response || response.status>=400 || new URL(job.page.url()).origin!==start.origin)
      throw Error('Unexpected report response')
    await job.page.waitFor(()=>job.page.visible(ready))
  } catch(error) {
    await job?.close()
    await onAttempt({engine:'cyclops',ready:false,ms:performance.now()-began})
    throw error
  }
  try {
    await onAttempt({engine:'cyclops',ready:true,ms:performance.now()-began})
    return await work(job.page,{engine:job.engine,recover:job.newPage,protocol:response.protocol})
  } finally {
    await job.close()
  }
}

export async function printVectorReport(options) {
  const {url,ready,version,rasterDpi=144}=options
  const start=address(url,ready)
  if (typeof version!=='string' || !version.trim() || ![96,144,192].includes(rasterDpi))
    throw Error('Invalid report revision or resolution')
  return withVerifiedPage(options,async(page,{protocol,engine})=>{
    const current=()=>page.evaluate(([url,v])=>location.href===url && window.ready===v && document.fonts.status==='loaded',[start.href,version])
    await page.waitFor(current)
    const verify=async()=>{
      if(!await page.visible(ready) || !await current()) throw Error('Report changed during print')
    }
    await verify()
    const pdf=await page.pdf({vector:true,rasterDpi,printBackground:true,preferCSSPageSize:true,
      marginTop:0,marginBottom:0,marginLeft:0,marginRight:0})
    await verify()
    if(pdf.toString('ascii',0,5)!=='%PDF-' || !pdf.subarray(-1024).includes('%%EOF')) throw Error('Incomplete PDF')
    return {pdf,protocol,engine}
  })
}

// Download a small, same-origin export with the active session. The caller
// chooses where to save it. Never use a server-supplied path on the host.
export async function downloadExport(page, href, { maxBytes = 1024 * 1024, timeout = 10000 } = {}) {
  const url = new URL(href, page.url())
  if (!['https:', 'http:'].includes(url.protocol) || url.origin !== new URL(page.url()).origin ||
      url.username || url.password) throw Error('Expected a same-origin export')
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0 || maxBytes > 8 * 1024 * 1024)
    throw Error('Expected a limit of 1 byte to 8 MiB')
  const encoded = await page.evaluate(async ({ url, maxBytes, timeout }) => {
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), timeout)
    try {
      if (new URL(url).origin !== location.origin) throw Error('Page changed origin')
      const r = await fetch(url, { redirect: 'error', signal: abort.signal, mode: 'same-origin' })
      if (!r.ok || r.redirected || r.url !== url) throw Error('Unexpected export response')
      if (Number(r.headers.get('content-length')) > maxBytes) throw Error('Export too large')
      const reader = r.body.getReader()
      let bytes = 0, binary = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) return btoa(binary)
        bytes += value.length
        if (bytes > maxBytes) { await reader.cancel(); throw Error('Export too large') }
        for (let i = 0; i < value.length; i += 8192) binary += String.fromCharCode(...value.subarray(i, i + 8192))
      }
    } finally { clearTimeout(timer) }
  }, { url: url.href, maxBytes, timeout })
  if (typeof encoded !== 'string' || encoded.length > Math.ceil(maxBytes / 3) * 4) throw Error('Invalid export')
  const data = Buffer.from(encoded, 'base64')
  if (data.length > maxBytes) throw Error('Export too large')
  return data
}

export { planTogether, semanticJob, rememberVerified, planFields, planPage, answerPage } from './planner.mjs'
export { goPlanner } from './go.mjs'
export { bindForm, bindCounter } from './binding.mjs'
export { exportDashboard, createDashboardPrinter, openDashboardWorker, openDashboardSites } from './dashboard.mjs'
export { startWebDriver } from './webdriver.mjs'
