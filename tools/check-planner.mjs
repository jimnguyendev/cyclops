// Offline integration check. Only dispatch reviewed fixture actions on loopback.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { start, connect, until } from './client.mjs'
import { serve } from './tasks/pages.mjs'
import { semanticJob, planTogether, rememberVerified } from '../packaging/session.mjs'

const records = name => readFileSync(new URL('../docs/trials/together/first/' + name + '.jsonl', import.meta.url), 'utf8')
  .trim().split('\n').map(line => JSON.parse(line)).filter(r => r.name === 'cyclops')
const rows = records('attempts')
const [plan] = records('plans')
const server = serve(process.argv[2], true)
server.listen(0, '127.0.0.1')
await once(server, 'listening')
let browser, client
try {
  browser = await start()
  client = await connect(browser.url)
  async function fresh({page, goal, shared}) {
    const url = 'http://127.0.0.1:' + server.address().port + '/' + page
    const tab = await client.page(url)
    await until(() => tab.run('document.readyState === "complete" && document.body?.innerText.trim()'), page)
    const read = await tab.send('Cyclops.act', {do:'read', as:'semantic', maxTokens:512})
    assert.equal(read.page.text, shared.observation)
    return {tab, job:semanticJob(url, goal, read.page.text)}
  }
  async function verify({tab, job}, proposal, expected) {
    assert.equal(proposal.at, job.url)
    await tab.send('Cyclops.act', proposal)
    await until(async () => (await tab.run('document.body?.innerText.replace(/\\s+/g, " ").trim()')) === expected, expected)
  }
  assert.deepEqual(rows.map(r => r.page), ['order','cart','editor'])
  const tasks = []
  for (const row of rows) tasks.push(await fresh(row))
  const proposals = await planTogether(tasks.map(t => t.job), async () => plan.usage.answer)
  const expected = ['Parcel K73 Pickup at West Dock on Friday', 'Receipt for 3 seats at $105', 'Saved Release notes for Hà Nội']
  for (const [i, task] of tasks.entries()) {
    assert.deepEqual(proposals[i].steps, rows[i].shared.steps)
    await verify(task, proposals[i], expected[i])
  }
  const reuse = rememberVerified(tasks[0].job, proposals[0], {verified:true, value:'AB-420'})
  const next = await fresh({...rows[0],goal:rows[0].goal.replace('AB-420','AB-421')})
  await verify(next, reuse(next.job,'AB-421'), 'Parcel K74 Pickup at West Dock on Friday')
  console.log('Verified three recorded plans and one new shipment offline.')
} finally {
  client?.close()
  browser?.child.kill()
  server.close()
}
