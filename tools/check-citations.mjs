// Offline CDP integration. The model callback is scripted and can change the page mid-read.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { start, connect, until } from './client.mjs'
import { answerPage } from '../packaging/session.mjs'

const server = createServer((req,res)=>{
  res.writeHead(200,{'content-type':'text/html; charset=utf-8'})
  res.end('<aside>Secret tracking note</aside><main><p>Departed from Hà Nội</p><p hidden>Private</p>' +
    '<p id="arrival">Arrived in Hà Nội</p><p>Tracking number K73</p></main>')
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const url = 'http://127.0.0.1:'+server.address().port+'/'
const browser = await start()
try {
  const c = await connect(browser.url)
  const tab = await c.page(url)
  await until(()=>tab.run('document.readyState==="complete" && !!document.querySelector("#arrival")'),'tracking page')
  const ask = (question, callback) => answerPage(tab.send,{url,question,target:'main',cite:true},callback)
  const question = 'Arrived in Hà Nội'
  const result = await ask(question, async prompt=>{
    assert.ok(!prompt.includes('Private') && !prompt.includes('Secret'))
    assert.ok(prompt.includes('Departed from Hà Nội'))
    return '[2,"Hà Nội"]'
  })
  assert.deepEqual(result.source,{line:2,text:'Arrived in Hà Nội'})
  assert.equal(await ask(question,async()=>'[1,"Arrived"]'),null)
  assert.equal(await ask('missingword',assert.fail),null)
  assert.equal(await ask('Tracking number',async()=>'NONE'),null)
  assert.equal(await ask(question,async()=>{
    await tab.run('document.querySelector("#arrival").textContent="Delayed in Hà Nội"')
    return '[2,"Hà Nội"]'
  }),null)
  assert.equal(await ask('Delayed',async()=>{
    await tab.run('location.hash="changed"')
    return '[2,"Hà Nội"]'
  }),null)
  c.close()
  console.log('Verified scoped citations, repeated quotes, missing evidence, mutation and URL changes.')
} finally {
  browser.child.kill()
  server.close()
}
