// No provider call without --max-calls 20. --dev checks one development page offline.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { flag,option,paths,startServer,tree,sleep } from './bench-runtime.mjs'
import { observe } from './tasks/agent.mjs'
import { activeGoKey } from './tasks/credentials.mjs'
import { hash,sample,order,model,budget,squash,verified,binaries } from './tasks/passages.mjs'
import { answerPage,goPlanner } from '../packaging/session.mjs'
import { quotePrompt } from '../packaging/planner.mjs'

const dev = flag('--dev'), out = option('--out')
if (!dev && (!out || option('--max-calls')!=='20')) throw Error('Expected --out FILE --max-calls 20')
const docs = sample(option('--data'),dev)
const hashes = {}
for (const name of order(0)) {
  hashes[name] = hash(readFileSync(paths[name]))
  if (name==='moli') assert.equal(hashes[name],binaries[name])
}
const key = dev ? null : await activeGoKey()
if (!dev) writeFileSync(out,'',{flag:'wx'})
const server = createServer((req,res)=>{
  const doc = docs.find(d=>req.url==='/'+d.id)
  if (!doc) return res.writeHead(404).end()
  res.writeHead(200,{'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'none'"})
  res.end(doc.html)
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
let calls = 0
async function run(browser,doc,row) {
  const url = 'http://127.0.0.1:'+server.address().port+'/'+doc.id
  const cdp = browser.cdp
  const {targetId} = await cdp.send('Target.createTarget',{url:'about:blank'})
  const {sessionId} = await cdp.send('Target.attachToTarget',{targetId,flatten:true})
  const send = (method,params)=>cdp.send(method,params,sessionId)
  const evaluate = async expression=>(await send('Runtime.evaluate',{expression,returnByValue:true})).result?.value
  await send('Page.enable')
  await send('Page.navigate',{url})
  const deadline = Date.now()+5000
  while (!await evaluate('document.readyState==="complete" && !!document.querySelector("main")')) {
    if (Date.now()>deadline) throw Error('Load timed out')
    await sleep(10)
  }
  const initial = squash(await evaluate('document.body.innerText'))
  row.initial = hash(initial)
  assert.ok(initial===doc.lines.join(' '),'Unexpected initial text')
  const ask = async prompt=>{
    assert.ok(!row.prompt && ++calls<=20)
    row.prompt = hash(prompt)
    row.bytes = Buffer.byteLength(prompt)
    if (dev) return 'NONE'
    row.usage = await goPlanner({key,model})(prompt)
    return row.usage.answer
  }
  if (row.name==='cyclops') {
    const result = await answerPage(async (method,params)=>{
      const r = await send(method,params)
      const {passages} = JSON.parse(r.page.text)
      row.lines = passages.map(p=>p.line)
      for (const p of passages) assert.ok(doc.lines[p.line-1]===p.text,'Source differs')
      return r
    },{url,question:doc.question,maxTokens:budget},ask)
    row.source = result?.source.line ?? null
  } else {
    const view = await evaluate('('+observe+')(null,false,true)')
    assert.ok(view.text===initial && view.controls.length===0,'Observer differs')
    await ask(quotePrompt(doc.question,view.text))
    row.source = doc.lines.findIndex(s=>s.includes(row.usage?.answer))+1 || null
  }
  const shown = row.lines ? row.lines.map(i=>doc.lines[i-1]) : doc.lines
  row.ok = !!row.source && verified(row.usage?.answer,shown,doc.gold)
}
try {
  for (const [i,doc] of docs.entries()) for (const name of order(i)) {
    const row = {id:doc.id,name,binary:hashes[name],model,date:new Date(),html:hash(doc.html),ok:false}
    let browser
    try {
      browser = await startServer(name)
      await run(browser,doc,row)
    } catch (e) { row.error=e.message.slice(0,160) }
    finally {
      if (browser) {
        const processes = await tree(browser.child.pid)
        row.cpu = processes.reduce((s,p)=>s+p.cpu,0)
        row.rss = processes.reduce((s,p)=>s+p.rss,0)
        await browser.stop()
      }
    }
    if (!dev) appendFileSync(out,JSON.stringify(row)+'\n')
    console.log(i+1,name,row.bytes,row.usage?.input,row.ok,row.error??'')
    if (row.prompt && !row.usage && !dev) throw Error('Missing usage. Stop without retrying.')
    if (dev) assert.ok(row.prompt && !row.error)
  }
} finally { server.close() }
