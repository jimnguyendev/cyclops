// Playwright adapter. A browser process belongs to a single job, never a pool.
// Retry only the initial, explicitly repeatable navigation. No callback runs in this loop.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

async function startCyclops(chromium, bin, timeout, env) {
  const child = spawn(bin, ['serve', '--port', '0'], { stdio: ['ignore', 'ignore', 'pipe'], env })
  const lines = createInterface({ input: child.stderr })
  try {
    const endpoint = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Cyclops startup timeout')), timeout)
      child.once('error', reject)
      lines.on('line', line => {
        const ws = line.match(/ws:\/\/127\.0\.0\.1:\d+\/\S+/)
        if (ws) { clearTimeout(timer); resolve(ws[0]) }
      })
      lines.once('close', () => { clearTimeout(timer); reject(Error('Cyclops exited before connecting')) })
    })
    const browser = await chromium.connectOverCDP(endpoint, { timeout })
    return { browser, child }
  } catch (e) {
    child.kill()
    throw e
  }
}

async function dispose(session) {
  if (!session) return
  try { await session.browser.close().catch(() => {}) } finally { session.child?.kill() }
}

export async function withVerifiedPage(chromium, options, work) {
  const { url, ready, repeatable = false, chrome, timeout = 5000,
    bin = process.env.CYCLOPS_BIN || 'cyclops', onAttempt = () => {} } = options
  const start = new URL(url)
  if (!['https:', 'http:'].includes(start.protocol) || start.username || start.password ||
      typeof ready !== 'string' || !ready.trim()) throw Error('Expected an HTTP(S) URL and a readiness selector')
  if (chrome && repeatable !== true) throw Error('Chrome requires repeatable: true')
  const env = Object.fromEntries(['PATH','HOME','LANG','TMPDIR','SystemRoot','XDG_RUNTIME_DIR']
    .filter(key => process.env[key]).map(key => [key, process.env[key]]))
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
