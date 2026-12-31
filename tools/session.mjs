// CYCLOPS_BIN=./cyclops node tools/session.mjs
import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import { downloadExport, withVerifiedPage } from '../packaging/session.mjs'
const attempts = []
let writes = 0
const server = http.createServer((req, res) => {
  if (req.url === '/receipt') return res.end(req.headers.cookie === 'job=one' ? 'parcel,K73' : 'unauthorized')
  if (req.url === '/save' && req.method === 'POST') writes++
  res.setHeader('Content-Type','text/html')
  res.end('<main>Ready</main><button onclick="document.cookie=\'job=one; path=/\'">Sign in</button>')
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = { url: 'http://127.0.0.1:' + server.address().port, ready: 'main', timeout: 3000,
  onAttempt: event => attempts.push([event.engine,event.ready]) }
try {
  await assert.rejects(withVerifiedPage({ ...base, chrome: 'unused' }, () => {}), /Unsupported/)
  await withVerifiedPage(base, async (page, { recover }) => {
    await (await page.element('button')).click()
    assert.equal((await downloadExport(page, '/receipt')).toString(), 'parcel,K73')
    await assert.rejects(downloadExport(page, '/receipt', { maxBytes: 2 }), /too large/)
    await assert.rejects(downloadExport(page, 'https://example.org/receipt'), /same-origin/)
    await page.close()
    const next = await recover()
    assert.equal(next.url(), 'about:blank')
    await next.goto(base.url)
    assert.equal(await next.evaluate(() => document.cookie), 'job=one')
  })
  await assert.rejects(withVerifiedPage(base, async page => {
    assert.equal(await page.evaluate(() => document.cookie), '')
    await page.evaluate(() => fetch('/save', { method: 'POST' }).then(r => r.text()))
    throw Error('lost acknowledgement')
  }), /lost acknowledgement/)
  assert.equal(writes, 1)
  assert.deepEqual(attempts, [['cyclops',true],['cyclops',true]])
  await assert.rejects(withVerifiedPage({ ...base, bin: '/missing/cyclops' }, () => {}), /ENOENT/)
  console.log('Session checks passed', attempts)
} catch (e) {
  console.error(e, e.errors)
  process.exitCode = 1
} finally { server.closeAllConnections(); server.close() }
