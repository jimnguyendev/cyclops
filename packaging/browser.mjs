import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

export async function startCyclops(chromium, bin, timeout, env) {
  const child = spawn(bin, ['serve', '--port', '0'], { stdio: ['ignore', 'ignore', 'pipe'], env })
  const lines = createInterface({ input: child.stderr })
  try {
    const endpoint = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Cyclops startup timeout')), timeout)
      child.once('error', error => { clearTimeout(timer); reject(error) })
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

export async function dispose(session) {
  if (!session) return
  try { await session.browser.close().catch(() => {}) } finally { session.child?.kill() }
}

export const browserEnv = () => Object.fromEntries(['PATH','HOME','LANG','TMPDIR','SystemRoot','SYSTEMROOT','TEMP','TMP','USERPROFILE','LOCALAPPDATA','APPDATA','ProgramFiles','ProgramFiles(x86)','XDG_RUNTIME_DIR']
    .filter(key => process.env[key]).map(key => [key, process.env[key]]))

// Select the engine before navigation. Each job owns its process and context.
// Only trusted application code may supply a certificate or a browser path.
export async function openBrowserJob(chromium, {
  engine = 'cyclops', bin = process.env.CYCLOPS_BIN || 'cyclops', executablePath,
  clientCertificates = [], timeout = 15000, http3 = false,
} = {}) {
  if (!['cyclops','chromium'].includes(engine) || !Number.isSafeInteger(timeout) || timeout < 1 ||
      !Array.isArray(clientCertificates) || typeof http3 !== 'boolean')
    throw Error('Invalid browser job')
  if (engine === 'cyclops' && (executablePath || clientCertificates.length || http3))
    throw Error('Choose Chromium explicitly for Chromium options')
  if (http3 && clientCertificates.length) throw Error('Client certificate proxy cannot carry QUIC')
  const origins = new Set()
  for (const {origin} of clientCertificates) {
    if (new URL(origin).origin !== origin || !origin.startsWith('https://') || origins.has(origin))
      throw Error('Expected a unique HTTPS origin for each certificate')
    origins.add(origin)
  }
  const env = browserEnv()
  const session = engine === 'cyclops'
    ? await startCyclops(chromium, bin, timeout, env)
    : { browser: await chromium.launch({executablePath, chromiumSandbox:true, env, timeout,
        args:['--site-per-process', ...(http3 ? ['--enable-quic'] : [])]}) }
  try {
    const context = await session.browser.newContext(clientCertificates.length ? {clientCertificates} : {})
    context.setDefaultTimeout(timeout)
    const page = await context.newPage()
    let closing
    return {engine, page, close: () => closing ??= dispose(session)}
  } catch (error) {
    await dispose(session)
    throw error
  }
}
