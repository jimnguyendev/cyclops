// node tools/bench-context.mjs --ours FILE
// Local diagnostics. Count returned body bytes and actual layout passes separately.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { startServer } from './bench-runtime.mjs'
import { serve } from './tasks/pages.mjs'

const server = serve(null, false)
server.listen(0, '127.0.0.1')
await once(server, 'listening')
let browser
try {
  browser = await startServer('cyclops')
  const { cdp } = browser
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
  const send = (method, params) => cdp.send(method, params, sessionId)
  const layouts = async () => (await send('Performance.getMetrics')).metrics.find(m => m.name === 'LayoutCount').value
  const report = []
  let count = 0
  async function measure(stage, params) {
    const { page } = await send('Cyclops.act', params)
    assert.ok(!page.isBad)
    const now = await layouts()
    report.push({ stage, bytes: Buffer.byteLength(page.text ?? ''), layouts: now - count })
    count = now
    return page
  }
  await send('Page.enable')
  const url = 'http://127.0.0.1:' + server.address().port + '/catalog'
  const scan = await measure('open semantic', { do: 'open', url, maxTokens: 512 })
  assert.ok(Buffer.byteLength(scan.text) <= 512)
  const button = /\[Show desks\]\{(e\d+)\}/.exec(scan.text)?.[1]
  assert.ok(button)
  const full = await measure('read Markdown', { do: 'read' })
  assert.ok(full.text.includes('PO-4179'))
  const filtered = await measure('interactive', { do: 'steps', steps: [{ target: button }], brief: true })
  assert.ok(filtered.text.includes('Desks') && !filtered.text.includes('Lamps'))
  const one = await measure('select records', { do: 'read', as: 'records', target: 'main p', match: 'PO-4001', maxTokens: 256 })
  const parsed = JSON.parse(one.text)
  assert.equal(parsed.records.length, 1)
  assert.equal(parsed.next, null)
  assert.ok(parsed.records[0].text.includes('Desks'))
  const { clip } = await measure('locate visual region', { do: 'look', target: 'main p' })
  const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { ...clip, scale: 1 } })
  const png = Buffer.from(data, 'base64')
  assert.equal(png.subarray(1, 4).toString(), 'PNG')
  assert.ok(png.readUInt32BE(20) < 720)
  report.push({ stage: 'render PNG region', bytes: png.length, layouts: await layouts() - count })
  console.log(JSON.stringify(report, null, 2))
} finally {
  await browser?.stop()
  server.close()
}
