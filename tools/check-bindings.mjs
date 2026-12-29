// Audit the fixed comparison offline. A skipped model call needs a complete
// binding for every omitted page. Missing usage must never count as free.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { totals } from './tasks/decisions.mjs'

const records = path => readFileSync(new URL('../docs/trials/'+path,import.meta.url),'utf8').trim().split('\n').map(JSON.parse)
const runs = records('bindings/paired.jsonl')
const previous = records('direct/paired.jsonl')
const { prices, cpu, cases, model } = previous[0].meta
// The released browser gets the same SDK and goals. It must fall back to
// inference rather than treating an unknown read mode as a local success.
const stock = JSON.parse(readFileSync(new URL('../docs/trials/bindings/stock.json',import.meta.url)))
assert.equal(stock.meta.versions.cyclops,'cyclops 0.13.0')
assert.ok(stock.meta.bindings && stock.meta.compact && stock.meta.together && !stock.meta.variant)
assert.equal(stock.meta.model,model)
assert.equal(stock.meta.transport,'direct')
assert.deepEqual(stock.meta.prices,prices)
assert.deepEqual(stock.plan.pages,cases)
assert.deepEqual(stock.attempts.map(a=>a.page),cases)
assert.deepEqual(stock.attempts.map(a=>a.goal),runs[1].attempts.map(a=>a.goal))
assert.ok(stock.attempts.every(a=>a.name==='cyclops' && a.ok && !a.binding && !a.replay && !a.calls))
assert.equal(stock.plan.usage.input,169)
assert.equal(stock.plan.usage.output,29)
const names = ['moli','cyclops']
assert.equal(runs.length,8)
for (const [i,{round,name,meta,attempts,plan}] of runs.entries()) {
  assert.equal(round,1+Math.floor(i/2))
  assert.equal(name,names[[0,1,1,0][i%4]])
  assert.ok(!i || Date.parse(meta.date)>Date.parse(runs[i-1].meta.date))
  assert.deepEqual(meta.prices,prices)
  assert.equal(meta.cpu,cpu)
  assert.equal(meta.model,model)
  assert.equal(meta.provider,'opencode-go')
  assert.equal(meta.transport,'direct')
  assert.equal(meta.versions[name],name==='moli'?'moli 1.1.37':'cyclops 0.13.0')
  assert.equal(meta.limit,1)
  assert.ok(meta.together && meta.compact && !meta.smoke)
  assert.equal(meta.variant,round>2)
  assert.equal(!!meta.bindings,name==='cyclops')
  assert.deepEqual(attempts.map(a=>a.page),cases)
  const original = previous.find(r=>r.method===(meta.variant?'variant':'compact')).attempts.filter(a=>a.name===name)
  assert.deepEqual(attempts.map(a=>a.goal),original.map(a=>a.goal))
  assert.equal(plan.name,name)
  assert.deepEqual(plan.pages,attempts.filter(a=>!a.binding).map(a=>a.page))
  assert.equal(!!plan.usage,plan.pages.length>0)
  assert.deepEqual(plan.pages,name==='moli' ? cases : [])
  if (plan.usage) {
    const u = plan.usage
    assert.ok(u.billing==='go' && u.input>0 && u.output>0 && u.read===0)
    assert.ok(Math.abs(u.listCost-(prices.input*u.input+prices.output*u.output)/1e6)<1e-12)
  }
  for (const [j,r] of attempts.entries()) {
    assert.ok(r.name===name && !r.replay && typeof r.ok==='boolean' && Number.isFinite(r.cpu) && r.cpu>0)
    assert.ok(r.calls===0 && !r.trace.length && r.input===0 && r.output===0)
    if (r.binding) {
      assert.equal(r.binding,r.page==='cart'?'counter':'form')
      assert.equal(r.shared.observation,'')
    }
    if (r.ok) {
      assert.ok(!r.error && r.dispatches>0)
      // Compare the entered text and number of actions with the original recording.
      assert.deepEqual(r.shared.steps.map(s=>s.text),original[j].shared.steps.map(s=>s.text))
    }
  }
}
const score = (name,round) => {
  const selected = runs.filter(r=>r.name===name && (!round || r.round===round))
  const rows = selected.flatMap(r=>r.attempts)
  const {ok,attempts,calls,input,output,scenarioUsdPerSuccess:usd} = totals(rows,prices,selected.map(r=>r.plan))
  return {name,ok,attempts,calls,input,output,cpuSeconds:rows.reduce((n,r)=>n+r.cpu,0),usd}
}
const [moli,cyclops] = names.map(n=>score(n))
assert.deepEqual([moli.calls,moli.input,moli.output],[4,674,124])
assert.deepEqual([cyclops.calls,cyclops.input,cyclops.output],[0,0,0])
console.table([moli,cyclops])
const saving = (a,b) => a.usd>0 && b.usd!==null ? 1-b.usd/a.usd : null
const reductions = [1,2,3,4].map(i=>saving(score('moli',i),score('cyclops',i)))
const reduction = saving(moli,cyclops)
const passed = [moli,cyclops].every(r=>r.ok===r.attempts) && reduction>=0.30 && reductions.every(v=>v>=0.30)
console.log({reduction,reductions,passed})
if (process.argv.includes('--require-target') && !passed) process.exitCode=1
