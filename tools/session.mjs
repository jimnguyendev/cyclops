// CYCLOPS_BIN=./cyclops node tools/session.mjs [playwright-core directory] [Chrome executable]
import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { downloadExport, withVerifiedPage } from '../packaging/session.mjs'
const { chromium } = createRequire(import.meta.url)(process.argv[2] || 'playwright-core')
const chrome = process.argv[3]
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
  await assert.rejects(withVerifiedPage(chromium, { ...base, chrome: 'unused' }, () => {}), /repeatable/)
  await withVerifiedPage(chromium, base, async (page, { recover }) => {
    await page.locator('button').click()
    assert.equal((await downloadExport(page, '/receipt')).toString(), 'parcel,K73')
    await assert.rejects(downloadExport(page, '/receipt', { maxBytes: 2 }), /too large/)
    await assert.rejects(downloadExport(page, 'https://example.org/receipt'), /same-origin/)
    await page.close()
    const next = await recover()
    assert.equal(next.url(), 'about:blank')
    await next.goto(base.url)
    assert.equal(await next.evaluate(() => document.cookie), 'job=one')
  })
  await assert.rejects(withVerifiedPage(chromium, { ...base, repeatable: true, chrome: chrome || 'unused' }, async page => {
    assert.equal(await page.evaluate(() => document.cookie), '')
    await page.evaluate(() => fetch('/save', { method: 'POST' }).then(r => r.text()))
    throw Error('lost acknowledgement')
  }), /lost acknowledgement/)
  assert.equal(writes, 1)
  assert.deepEqual(attempts, [['cyclops',true],['cyclops',true]])
  await assert.rejects(withVerifiedPage(chromium, { ...base, bin: '/missing/cyclops' }, () => {}), AggregateError)
  if (chrome) {
    await withVerifiedPage(chromium, { ...base, bin: '/missing/cyclops', repeatable: true, chrome }, async (page, { engine }) => {
      assert.equal(engine, 'chrome')
      assert.equal(await page.locator('main').innerText(), 'Ready')
    })
    assert.deepEqual(attempts.slice(-2), [['cyclops',false],['chrome',true]])
  }
  console.log('Session checks passed', attempts)
} catch (e) {
  console.error(e, e.errors)
  process.exitCode = 1
} finally { server.closeAllConnections(); server.close() }
