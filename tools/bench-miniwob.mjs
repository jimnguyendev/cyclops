// The local MiniWoB page generates the instruction, owns transitions and grades
// the result. The planner sees the instruction and rendered controls only.
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { appendFileSync,readFileSync,writeFileSync,existsSync } from 'node:fs'
import { resolve,extname } from 'node:path'
import { option,flag,paths,startServer,sleep,tree,versionOf } from './bench-runtime.mjs'
import { planPage,planTogether,goPlanner } from '../packaging/session.mjs'
import { activeGoKey } from './tasks/credentials.mjs'
import { observe } from './tasks/agent.mjs'
import { revision,cases,model,cap,seed,browsers,order } from './tasks/miniwob.mjs'

const dev = flag('--dev')
const tasks = dev ? ['click-button'] : cases
const root = option('--html'), out = option('--out')
const max = tasks.length*cap*2
if (!root || !out || Number(option('--max-calls'))!==max) throw Error('Supply --html DIR --out FILE --max-calls '+max)
const binaries = {}
const hash = content => createHash('sha256').update(content).digest('hex')
for (const n of browsers) binaries[n] = {version:await versionOf(n),hash:hash(readFileSync(paths[n]))}
for (const task of tasks) if (!existsSync(resolve(root,'miniwob',task+'.html'))) throw Error('Missing '+task)
const key = await activeGoKey()
const mime = {'.js':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png','.gif':'image/gif','.jpg':'image/jpeg'}
const server = createServer((req,res)=>{
  const file = new URL(req.url,'http://localhost').pathname
  const type = mime[extname(file)]
  if (!type || !/^\/(core|common|miniwob)\/[a-zA-Z0-9_.\/-]+$/.test(file) || file.includes('..')) return res.writeHead(404).end()
  let content
  try { content=readFileSync(resolve(root,'.'+file)) } catch { return res.writeHead(404).end() }
  res.writeHead(200,{'Content-Type':type,'Content-Security-Policy':"default-src 'self' 'unsafe-inline' 'unsafe-eval' data:; form-action 'self'"})
  res.end(content)
})
const expr = '('+observe+')'
const score = '[WOB_DONE_GLOBAL,WOB_RAW_REWARD_GLOBAL]'
let spent = 0
async function episode(browser,row) {
  const {cdp} = browser
  const {targetId} = await cdp.send('Target.createTarget',{url:'about:blank'})
  const {sessionId} = await cdp.send('Target.attachToTarget',{targetId,flatten:true})
  const send = (method,params)=>cdp.send(method,params,sessionId)
  async function evaluate(expression) {
    const r = await send('Runtime.evaluate',{expression,returnByValue:true})
    if (r.exceptionDetails) throw Error('Page evaluation failed')
    return r.result.value
  }
  const url = 'http://127.0.0.1:'+server.address().port+'/miniwob/'+row.task+'.html'
  await send('Page.enable')
  await send('Page.navigate',{url})
  const ready = 'document.readyState==="complete" && !!window.core && WOB_TASK_READY && !!core.cover_div'
  const deadline = Date.now()+5000
  while (!await evaluate(ready).catch(()=>false)) {
    if (Date.now()>deadline) throw Error('Load timed out')
    await sleep(15)
  }
  // Hide only the runner HUD and duplicate instruction. Preserve layout.
  await evaluate('Math.seedrandom('+JSON.stringify(seed)+'); core.EPISODE_MAX_TIME=120000; core.startEpisodeReal(); true')
  await sleep(100)
  row.goal = await evaluate('core.getUtterance()')
  if (typeof row.goal!=='string' || !row.goal.trim()) throw Error('Missing instruction')
  await evaluate('for (const id of ["query","reward-display"]) document.getElementById(id).style.visibility="hidden"; true')
  const state = () => evaluate('document.body.innerText.replace(/\\s+/g," ").trim()')
  row.initial = await state()
  for (let i=0;i<cap;i++) {
    const turn = {}
    row.turns.push(turn)
    const ask = async prompt=>{
      if (turn.prompt || spent>=max) throw Error('Call cap')
      if (dev) console.log(row.name,prompt)
      turn.prompt = prompt
      spent++
      turn.usage = await goPlanner({key,model})(prompt)
      return turn.usage.answer
    }
    let proposal
    const goal = row.goal
    if (row.name==='cyclops') {
      proposal = await planPage(async (method,params)=>{
        const r = await send(method,params)
        turn.view = {actions:r.page.actions,text:r.page.text}
        return r
      },{url,goal},ask)
    } else {
      const shown = await evaluate(expr+'(null,'+(i===0)+',true)')
      turn.view = shown
      const controls = shown.controls.map((_,j)=>({target:'e'+(j+1),kind:shown.fields[j]?'field':'click'}))
      const observation = shown.text+'\n'+shown.controls.map((c,j)=>(shown.fields[j]?'TYPE ':'CLICK ')+controls[j].target+' '+c).join('\n')
      if (controls.length) [proposal] = await planTogether([{url,goal,observation,controls}],ask,{compact:true})
    }
    if (!proposal) { row.error = 'No plan'; break }
    turn.steps = proposal.steps
    if (row.name==='cyclops') {
      await send('Cyclops.act',proposal)
    } else {
      for (const step of proposal.steps) {
        const view = await evaluate(expr+'(null,false,true)')
        const ref = step.label ? view.controls.indexOf(step.label) : Number(step.target.slice(1))-1
        if (ref<0 || (step.label ? view.controls.lastIndexOf(step.label)!==ref : view.controls[ref]!==turn.view.controls[ref]))
          throw Error('Missing, ambiguous or replaced control')
        const type = step.text===undefined?'click':'focus'
        await evaluate(expr+'('+JSON.stringify({type,ref})+',false,true)')
        if (step.text!==undefined) await send('Input.insertText',{text:step.text})
        if ((await evaluate(score))[0]) break
      }
    }
    await sleep(100)
    row.result = await evaluate(score)
    if (row.result[0]) break
  }
}
writeFileSync(out,'',{flag:'wx'})
server.listen(0,'127.0.0.1')
await once(server,'listening')
try {
  for (const [i,task] of tasks.entries()) for (const name of order(i)) {
    const row = {task,name,binary:binaries[name],date:new Date(),model,revision,seed,
      html:hash(readFileSync(resolve(root,'miniwob',task+'.html'))),turns:[]}
    const browser = await startServer(name)
    try {
      await episode(browser,row)
    } catch (e) {
      if (row.turns.some(t=>t.prompt && !t.usage)) throw e
      row.error=e.message
    } finally {
      row.cpu = (await tree(browser.child.pid)).reduce((n,p)=>n+p.cpu,0)
      await browser.stop()
    }
    row.ok = !row.error && row.result?.[0]===true && row.result[1]===1
    appendFileSync(out,JSON.stringify(row)+'\n')
    console.log(task,name,row.ok,row.turns.map(t=>[t.usage?.input,t.usage?.answer]),row.error??'')
  }
} finally { server.close() }
