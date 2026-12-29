// node tools/demo-steps.mjs /path/to/cyclops [output-parent]
// A local MCP client. The fixture and the actions are fixed. No credentials or model.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { serve } from './tasks/pages.mjs'

const server = serve(null, false, { proofOnly: true })
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const browser = spawn(process.argv[2] ?? process.env.CYCLOPS ?? './cyclops', ['mcp'], {
  stdio: ['pipe', 'pipe', 'inherit'], timeout: 30000,
})
const replies = createInterface({ input: browser.stdout })[Symbol.asyncIterator]()
let id = 0
async function call(name, args) {
  const params = { name, arguments: args, _meta: {
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientCapabilities': {},
  } }
  browser.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params }) + '\n')
  const line = await replies.next()
  if (line.done) throw Error('MCP server stopped')
  const { result, error } = JSON.parse(line.value)
  if (error || result.isError) throw Error(error?.message ?? result.content[0].text)
  return result.content
}

try {
  await once(browser, 'spawn')
  const url = 'http://127.0.0.1:' + server.address().port + '/proof'
  const [form] = await call('open', { url, maxTokens: 256 })
  const page = form.text.split(':')[0]
  const [verified] = await call('steps', {
    page, at: url, saveAs: 'pickup',
    steps: [{ field: 'Order number', param: 'order' }, { label: 'Search' }, { label: 'Track parcel' }],
    values: { order: 'AB-421' }, expect: 'Parcel K74',
  })
  if (!verified.text.includes('Order AB-421')) throw Error('Incorrect first order')
  console.log('Verified AB-421. Reusing the same workflow with a new value.')
  await call('open', { page, url, maxTokens: 256 })
  const [answer, png, pdf] = await call('steps', {
    page, workflow: 'pickup', values: { order: 'AB-420' }, expect: 'Parcel K73', evidence: true,
  })
  if (!['Parcel K73', 'Order AB-420', 'West Dock', 'Friday'].every(s => answer.text.includes(s)) ||
      png?.mimeType !== 'image/png' || pdf?.resource?.mimeType !== 'application/pdf') throw Error('Incomplete proof')
  const dir = mkdtempSync(join(process.argv[3] ?? tmpdir(), 'cyclops-order-'))
  writeFileSync(join(dir, 'parcel.png'), Buffer.from(png.data, 'base64'))
  writeFileSync(join(dir, 'parcel.pdf'), Buffer.from(pdf.resource.blob, 'base64'))
  console.log(answer.text)
  console.log(dir)
} finally {
  browser.stdin.end()
  server.close()
}
