// Audit the frozen first run offline. Follow-up runs never change this result.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { planPage,planTogether } from '../packaging/planner.mjs'
import { revision,cases,model,cap,seed,browsers,order,rates } from './tasks/miniwob.mjs'
const read = name => readFileSync(new URL('../docs/trials/miniwob/'+name+'.jsonl',import.meta.url),'utf8').trim().split('\n').map(JSON.parse)
const rows = read('attempts')
const binaries = {
  moli:'062110eb37bc0e6efd65306077c104a774269b31e414183e2939f3511fb8f357',
  cyclops:'f2f03e46ae3ce230a4e3b27a70950e5e5711a3038304b82594e76f837cd0c3c2',
}
const url = 'http://127.0.0.1/'
const billed = r => r.turns.flatMap(t=>t.usage?[t.usage]:[])
const price = (u,cached) => (u.input*rates.input + u.output*rates.output +
  (cached?u.read*(rates.cache-rates.input):0))/1e6
function checkUsage(t) {
  assert.equal(!!t.prompt,!!t.usage)
  if (!t.usage) return
  const u = t.usage
  assert.ok(u.input>0 && u.output>0 && u.read>=0 && u.read<=u.input && u.write===0)
  // The provider's responses priced both directions at twice the predeclared
  // rates. Preserve the original scenario and independently audit the quote.
  assert.equal(u.read,0)
  assert.ok(Math.abs((0.30*u.input+1.20*u.output)/1e6-u.listCost)<1e-12)
  assert.ok(u.cost===0 && u.billing==='go' && u.finish==='stop')
}
async function replay(row,t) {
  const {view} = t
  let sent = false
  const ask = async prompt=>{
    assert.equal(prompt,t.prompt)
    assert.ok(!sent)
    sent=true
    return t.usage.answer
  }
  let proposal
  if (row.name==='cyclops') {
    proposal = await planPage(async()=>({url,page:view}),{url,goal:row.goal},ask)
  } else if (view.controls.length) {
    const controls = view.controls.map((_,i)=>({target:'e'+(i+1),kind:view.fields[i]?'field':'click'}))
    const observation = view.text+'\n'+view.controls.map((c,i)=>(view.fields[i]?'TYPE ':'CLICK ')+controls[i].target+' '+c).join('\n')
    try {
      ;[proposal] = await planTogether([{url,goal:row.goal,observation,controls}],ask,{compact:true})
    } catch (e) {
      // Keep the charge for malformed JSON.
      assert.ok(e instanceof SyntaxError && !row.ok && row.error)
    }
  }
  assert.equal(sent,!!t.usage)
  assert.deepEqual(proposal?.steps,t.steps)
}
assert.equal(rows.length,cases.length*2)
const shared = new Set()
for (const [i,r] of rows.entries()) {
  const j = Math.floor(i/2)
  assert.equal(r.task,cases[j])
  assert.equal(r.name,order(j)[i%2])
  assert.equal(r.binary.hash,binaries[r.name])
  assert.ok(!r.followup && r.revision===revision && r.seed===seed && r.model===model)
  assert.ok(!i || Date.parse(r.date)>Date.parse(rows[i-1].date))
  assert.ok(r.goal && r.initial && r.cpu>0 && Number.isFinite(r.cpu))
  assert.ok(r.turns.length>0 && r.turns.length<=cap)
  assert.equal(r.ok,!r.error && r.result?.[0]===true && r.result[1]===1)
  if (r.ok) assert.ok(r.turns.every(t=>t.steps?.length && t.usage))
  for (const turn of r.turns) { checkUsage(turn); await replay(r,turn) }
  if (i%2) {
    const other = rows[i-1]
    for (const key of ['goal','initial','html']) assert.equal(r[key],other[key])
    if (r.ok && other.ok) shared.add(r.task)
  }
}
function score(name,both,basis) {
  const attempts = rows.filter(r=>r.name===name && (!both || shared.has(r.task)))
  const calls = attempts.flatMap(billed)
  const ok = attempts.filter(r=>r.ok).length
  const sum = k => calls.reduce((s,u)=>s+u[k],0)
  const cpu = attempts.reduce((s,r)=>s+r.cpu,0)
  const usd = calls.reduce((s,u)=>s+(basis==="quoted"?u.listCost:price(u,basis==="cache")),0)+cpu*rates.cpu
  return {name,tasks:attempts.length,ok,calls:calls.length,input:sum('input'),output:sum('output'),read:sum('read'),cpu,per1000:ok?1000*usd/ok:null}
}
let passed = shared.size>0
for (const both of [false,true]) {
  for (const basis of ["cache","fresh","quoted"]) {
    const [a,b] = browsers.map(name=>score(name,both,basis))
    const saving = a.per1000 && b.per1000 ? 1-b.per1000/a.per1000 : null
    if (basis!=="fresh") console.table([a,b])
    console.log({both,basis,saving})
    passed &&= shared.size===a.ok && saving>=0.30
  }
}
console.log({passed,shared:[...shared]})
if (process.argv.includes('--require-target') && !passed) process.exitCode=1

// Isolate experiments on opened cases, including the unsuccessful iterations.
const later = read('development')
const misses = rows.filter(r=>r.name==='cyclops' && !r.ok)
assert.equal(later.length,3*misses.length)
for (const [i,r] of later.entries()) {
  const original = misses[i%misses.length]
  assert.equal(r.experiment,['followup','staged','recheck'][Math.floor(i/misses.length)])
  assert.ok(r.followup && r.name==='cyclops' && r.turns.length<=cap)
  for (const k of ['task','seed','goal','initial','html','model']) assert.equal(r[k],original[k])
  for (const t of r.turns) checkUsage(t)
  assert.equal(r.ok,!r.error && r.result?.[0]===true && r.result[1]===1)
}
console.log('Separate development attempts:',later.length,'successes:',later.filter(r=>r.ok).length)
// A new optional loop guard is tested by replay only. No credit in the score.
let avoided = 0
for (const r of rows.filter(r=>r.name==='cyclops')) {
  const seen = new Set()
  for (const t of r.turns) {
    let called = false
    await planPage(async()=>({url,page:t.view}),{url,goal:r.goal,seen},async()=>{
      called=true
      return t.usage.answer
    })
    if (!called && t.usage) { assert.ok(!r.ok); avoided++ }
  }
}
assert.equal(avoided,2)
console.log('Repeated requests identified offline:',avoided)
