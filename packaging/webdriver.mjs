// A local WebDriver Classic subset for trusted report clients. The host
// chooses the engine, never the network client. Each session owns its job.
import {createServer} from 'node:http'
import {randomUUID} from 'node:crypto'
import {openBrowserJob} from './browser.mjs'

const fail = (status,error,message) => { throw Object.assign(Error(message), {status,error}) }
const invalid = message => fail(400,'invalid argument',message)
const elementKey = 'element-6066-11e4-a52e-4f735466cecf'
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v)

async function payload(req) {
  const chunks = []
  let bytes = 0
  for await (const chunk of req) {
    bytes += chunk.length
    if (bytes > 65536) invalid('Request too large')
    chunks.push(chunk)
  }
  let params
  try { params = JSON.parse(Buffer.concat(chunks).toString()) } catch {}
  if (!object(params)) invalid('Expected a JSON object')
  return params
}

async function command(session,method,path,params) {
  const {page} = session.job
  if (method === 'GET') {
    if (path === 'title') return page.title()
    if (path === 'url') return page.url()
    if (path === 'source') return page.content()
    if (path === 'screenshot') return (await page.screenshot()).toString('base64')
  }
  if (method === 'POST') {
    if (path === 'url') {
      let url
      try { url = new URL(params.url) } catch { invalid('Invalid URL') }
      if (!['https:','http:'].includes(url.protocol) || url.username || url.password)
        invalid('Expected an HTTP(S) URL without credentials')
      session.elements.clear()
      await page.goto(url.href,{waitUntil:'load'})
      return null
    }
    if (path === 'print') {
      if (Object.keys(params).some(k=>!['background','orientation'].includes(k)) ||
          'background' in params && typeof params.background !== 'boolean' ||
          'orientation' in params && !['portrait','landscape'].includes(params.orientation))
        invalid('Unsupported print option')
      return (await page.pdf({printBackground:params.background,landscape:params.orientation==='landscape'})).toString('base64')
    }
    if (path === 'element') {
      if (params.using !== 'css selector' || typeof params.value !== 'string') invalid('Expected CSS selector')
      if (session.elements.size >= 1024) fail(500,'unknown error','Element limit exceeded')
      let handle
      try { handle = await page.evaluateHandle(s=>document.querySelector(s),params.value) }
      catch { fail(400,'invalid selector','Invalid CSS selector') }
      if (!handle.asElement()) {
        await handle.dispose()
        fail(404,'no such element','Element not found')
      }
      const id = randomUUID()
      session.elements.set(id,handle)
      return {[elementKey]:id}
    }
  }
  const target = /^element\/([^/]+)\/(text|click)$/.exec(path)
  if (target && (method==='GET' && target[2]==='text' || method==='POST' && target[2]==='click')) {
    const handle = session.elements.get(target[1])
    if (!handle || !await handle.evaluate(el=>el.isConnected).catch(()=>false))
      fail(404,'stale element reference','Detached element')
    if (target[2]==='text') return handle.innerText()
    await handle.click()
    return null
  }
  fail(404,'unknown command','Unsupported WebDriver command')
}

export async function startWebDriver(chromium, {maxSessions=2, ...options}={}) {
  if (!Number.isSafeInteger(maxSessions) || maxSessions<1) invalid('Invalid session limit')
  if (options.clientCertificates?.length) invalid('Certificates are restricted to direct jobs')
  const sessions = new Map()
  const browserName = options.engine === 'chromium' ? 'chrome' : 'cyclops'
  let closing = false
  async function dispatch(req) {
    if (req.headers.host !== server.address()?.address+':'+server.address()?.port ||
        req.headers.origin !== undefined || req.headers['sec-fetch-site'] !== undefined)
      fail(403,'unknown error','Only local automation clients may connect')
    if (closing) fail(503,'unknown error','Driver stopping')
    const {method,url} = req
    if (method==='GET' && url==='/status') return {ready:sessions.size<maxSessions,message:browserName}
    const params = method==='POST' ? await payload(req) : {}
    if (method==='POST' && url==='/session') {
      const caps = params.capabilities ?? {}
      const always = caps.alwaysMatch ?? {}
      const candidates = caps.firstMatch ?? [{}]
      if (!object(caps) || !object(always) || !Array.isArray(candidates) || !candidates.length ||
          !candidates.every(c=>object(c) && !Object.keys(c).some(k=>k in always))) invalid('Invalid capabilities')
      const matches = candidates.some(c=>Object.entries({...always,...c}).every(([k,v])=>
        k==='browserName' && v===browserName || k==='acceptInsecureCerts' && v===false ||
        k==='pageLoadStrategy' && v==='normal' || k==='platformName' && v==='any'))
      if (!matches || sessions.size>=maxSessions) fail(500,'session not created','No matching slot')
      const sessionId = randomUUID()
      const s = {elements:new Map(),tail:Promise.resolve()}
      sessions.set(sessionId,s)
      try {
        s.job = await openBrowserJob(chromium,options)
        return {sessionId,capabilities:{browserName,browserVersion:s.job.page.context().browser().version(),
          acceptInsecureCerts:false,pageLoadStrategy:'normal'}}
      } catch {
        sessions.delete(sessionId)
        fail(500,'session not created','Could not launch browser')
      }
    }
    const route = /^\/session\/([^/]+)(?:\/(.+))?$/.exec(url)
    if (!route) fail(404,'unknown command','Unknown path')
    const [,id,path] = route
    const s = sessions.get(id)
    if (!s?.job || s.deleting) fail(404,'invalid session id','Unknown session')
    if (method==='DELETE' && !path) s.deleting=true
    const done = s.tail.then(async()=>{
      if (method==='DELETE' && !path) {
        try { await s.job.close() } finally { sessions.delete(id) }
        return null
      }
      return command(s,method,path,params)
    })
    s.tail = done.catch(()=>{})
    return done
  }
  const server = createServer(async (req,res)=>{
    res.setHeader('Content-Type','application/json; charset=utf-8')
    res.setHeader('Cache-Control','no-store')
    try { res.end(JSON.stringify({value:await dispatch(req)})) }
    catch(e) {
      res.statusCode=e.status || 500
      const error=e.error || (e.name==='TimeoutError' ? 'timeout' : 'unknown error')
      res.end(JSON.stringify({value:{error,message:e.error ? e.message : 'Browser command failed',stacktrace:''}}))
    }
  })
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve))
  return {url:'http://127.0.0.1:'+server.address().port, async close() {
    closing=true
    await new Promise(resolve=>server.close(resolve))
    await Promise.all([...sessions.values()].map(s=>s.job?.close()))
    sessions.clear()
  }}
}
