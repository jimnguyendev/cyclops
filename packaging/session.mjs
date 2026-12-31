// Playwright adapter. A browser process belongs to a single job, never a pool.
// Retry only the initial, explicitly repeatable navigation. No callback runs in this loop.
import {startCyclops, dispose, browserEnv, openBrowserJob} from './browser.mjs'
export {openBrowserJob}

// Trusted, versioned dashboards only. Return the actual protocol negotiated
// for the main document, including when the server declines HTTP/3.
export async function printVectorReport(chromium, {url, ready, version, ...options}) {
  const start = new URL(url)
  if (!['http:', 'https:'].includes(start.protocol) || start.username || start.password ||
      typeof ready !== 'string' || !ready.trim() || typeof version !== 'string' || !version.trim() ||
      options.engine && options.engine !== 'chromium')
    throw Error('Expected an HTTP(S) report, readiness selector and version')
  const job = await openBrowserJob(chromium, {...options, engine:'chromium'})
  try {
    const {page} = job
    const cdp = await page.context().newCDPSession(page)
    const {frameTree} = await cdp.send('Page.getFrameTree')
    let protocol
    cdp.on('Network.responseReceived', ({type, frameId, response}) => {
      if (frameId === frameTree.frame.id && type === 'Document' && response.url === start.href.split('#')[0]) protocol = response.protocol
    })
    await cdp.send('Network.enable')
    const response = await page.goto(start.href, {waitUntil:'domcontentloaded'})
    if (!response?.ok() || page.url() !== start.href) throw Error('Unexpected report response')
    const marker = page.locator(ready)
    await marker.waitFor({state:'visible'})
    await page.waitForFunction(v => window.ready === v, version)
    await page.waitForFunction(() => document.fonts.status === 'loaded')
    const verify = async () => {
      if (page.url() !== start.href || !await marker.isVisible() ||
          !await page.evaluate(v => window.ready === v, version))
        throw Error('Report changed during print')
    }
    await verify()
    const pdf = await page.pdf({printBackground:true, preferCSSPageSize:true, tagged:true})
    await verify()
    return {pdf, protocol, engine:job.engine}
  } finally {
    await job.close()
  }
}

export async function withVerifiedPage(chromium, options, work) {
  const { url, ready, repeatable = false, chrome, timeout = 5000,
    bin = process.env.CYCLOPS_BIN || 'cyclops', onAttempt = () => {} } = options
  const start = new URL(url)
  if (!['https:', 'http:'].includes(start.protocol) || start.username || start.password ||
      typeof ready !== 'string' || !ready.trim()) throw Error('Expected an HTTP(S) URL and a readiness selector')
  if (chrome && repeatable !== true) throw Error('Chrome requires repeatable: true')
  const env = browserEnv()
  const engines = chrome ? ['cyclops', 'chrome'] : ['cyclops']
  const failures = []
  for (const engine of engines) {
    let session, page
    const began = performance.now()
    try {
      session = engine === 'cyclops'
        ? await startCyclops(chromium, bin, timeout, env)
        : { browser: await chromium.launch({ executablePath: chrome, chromiumSandbox: true, env, timeout }) }
      const context = await session.browser.newContext()
      page = await context.newPage()
      page.setDefaultTimeout(timeout)
      const response = await page.goto(start.href, { waitUntil: 'domcontentloaded', timeout })
      if (response && !response.ok()) throw Error('Navigation HTTP ' + response.status())
      await page.locator(ready).first().waitFor({ state: 'visible', timeout })
      if (new URL(page.url()).origin !== start.origin) throw Error('Unexpected origin')
    } catch (error) {
      await dispose(session)
      failures.push(error)
      await onAttempt({ engine, ready: false, ms: performance.now() - began })
      continue
    }
    // Even an exception immediately after a submit must escape without a second submission.
    try {
      await onAttempt({ engine, ready: true, ms: performance.now() - began })
      const recover = () => page.context().newPage() // fresh blank tab, same job's cookies
      return await work(page, { engine, recover })
    } finally {
      await dispose(session)
    }
  }
  throw new AggregateError(failures, 'No browser reached the requested page state')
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
export { exportDashboard, createDashboardPrinter, openDashboardWorker } from './dashboard.mjs'
export { startWebDriver } from './webdriver.mjs'
