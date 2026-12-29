// A new workload using the pinned CDP observer, planner and action protocol.
// One isolated process and at most one model call per form and configuration.
import { createServer } from 'node:http'
import { once } from 'node:events'
import { appendFileSync,writeFileSync,readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { option,paths,startServer,sleep,tree,versionOf } from './bench-runtime.mjs'
import { planFields,planTogether,semanticJob,goPlanner } from '../packaging/session.mjs'
import { activeGoKey } from './tasks/credentials.mjs'
import { observe } from './tasks/agent.mjs'
import { cases,fixture,verdict,order,model } from './tasks/fields.mjs'

const out = option('--out')
if (!out || Number(option('--max-calls')) !== cases.length*3) throw Error('Set --out NEW_FILE --max-calls '+cases.length*3)
const key = await activeGoKey()
const binaries = {}
for (const name of ['cyclops','moli']) binaries[name] = {
  version:await versionOf(name), sha256:createHash('sha256').update(readFileSync(paths[name])).digest('hex')
}
writeFileSync(out,'',{flag:'wx'})
let html
const server = createServer((req,res)=>{
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; form-action 'none'"})
  res.end(html)
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const url = 'http://127.0.0.1:'+server.address().port+'/'
const expr = '('+observe+')'
async function attempt(browser,mode,data,row) {
  const {cdp} = browser
  const {targetId} = await cdp.send('Target.createTarget',{url:'about:blank'})
  const {sessionId} = await cdp.send('Target.attachToTarget',{targetId,flatten:true})
  const send = (method,params)=>cdp.send(method,params,sessionId)
  async function evaluate(expression) {
    const r = await send('Runtime.evaluate',{expression,returnByValue:true})
    if (r.exceptionDetails) throw Error('Page evaluation failed')
    return r.result.value
  }
  await send('Page.enable')
  await send('Page.navigate',{url})
  const ready = 'location.href==='+JSON.stringify(url)+' && document.readyState==="complete" && document.querySelectorAll("input").length==='+data.expected.length
  const deadline = Date.now()+3000
  while (!await evaluate(ready).catch(()=>false)) {
    if (Date.now()>deadline) throw Error('Load timed out')
    await sleep(10)
  }
  const values = () => evaluate('Array.from(document.querySelectorAll("input"),e=>e.value)')
  const ask = async prompt=>{
    if (row.prompt) throw Error('Second model call')
    row.prompt = prompt
    row.usage = await goPlanner({key,model})(prompt)
    return row.usage.answer
  }
  try {
    let p
    if (mode==='fields') {
      p = await planFields(send,{url,record:data.record},ask)
    } else {
      let job
      const goal = data.goal
      if (mode==='semantic') {
        const r = await send('Cyclops.act',{do:'read',as:'semantic',maxTokens:512})
        job = semanticJob(url,goal,r.page.text)
      } else {
        const shown = await evaluate(expr+'(null,true,true)')
        const controls = shown.controls.map((_,i)=>({target:'e'+(i+1),kind:shown.fields[i]?'field':'click'}))
        const observation = shown.text+'\n'+shown.controls.map((c,i)=>(shown.fields[i]?'TYPE ':'CLICK ')+controls[i].target+' '+c).join('\n')
        job = {url,goal,observation,controls}
      }
      ;[p] = await planTogether([job],ask,{compact:true})
    }
    if (!p) return
    row.steps = p.steps
    if (p.steps.some(s=>!s.target || !s.text || !data.goal.includes(s.text))) throw Error('Unexpected action')
    if (mode!=='moli') await send('Cyclops.act',p)
    else for (const step of p.steps) {
      const ref = Number(step.target.slice(1))-1
      await evaluate(expr+'('+JSON.stringify({type:'focus',ref})+',false,true)')
      await send('Input.insertText',{text:step.text})
    }
  } catch (e) {
    if (row.prompt && !row.usage) throw e
    row.error = e.message
  } finally { row.actual = await values() }
}
try {
  for (const [i,test] of cases.entries()) {
    const data = fixture(test)
    html = data.html
    for (const mode of order(i)) {
      const name = mode==='moli'?'moli':'cyclops'
      const row = {site:test.site,mode,model,binary:binaries[name],date:new Date()}
      if (test.fields.length) {
        const browser = await startServer(name)
        try {
          await attempt(browser,mode,data,row)
          row.cpu = (await tree(browser.child.pid)).reduce((n,p)=>n+p.cpu,0)
          row.verdict = verdict(row.actual,data.expected)
        } finally { await browser.stop() }
      } else row.verdict='unsupported'
      appendFileSync(out,JSON.stringify(row)+'\n')
      console.log(row.site,mode,row.verdict,row.usage?.input,row.usage?.output,row.error??'')
    }
  }
} finally { server.close() }
