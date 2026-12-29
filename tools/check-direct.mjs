// Offline audit of the direct API pilot. No API key, network or browser needed.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { totals } from './tasks/decisions.mjs'
import { semanticJob, planTogether } from '../packaging/planner.mjs'

const read = name => readFileSync(new URL('../docs/trials/direct/' + name + '.jsonl',import.meta.url),'utf8')
  .trim().split('\n').map(JSON.parse)
const paired = read('paired')
const development = read('development')
const names = ['moli','cyclops']
const { prices } = paired[0].meta
assert.deepEqual(paired.map(r=>r.method),['full','full','compact','compact','variant','variant'])
for (const [i,{method,meta,plans,attempts}] of paired.entries()) {
  assert.deepEqual(plans.map(p=>p.name),i%2 ? [...names].reverse() : names)
  assert.deepEqual(meta.prices,prices)
  assert.equal(meta.transport,'direct')
  assert.equal(meta.provider,'opencode-go')
  assert.equal(meta.model,'deepseek-v4.1-flash')
  assert.equal(meta.cpu,paired[0].meta.cpu)
  assert.equal(!!meta.compact, method !== 'full')
  assert.equal(!!meta.variant, method === 'variant')
  assert.equal(meta.limit,2)
  assert.deepEqual(meta.versions,{cyclops:'cyclops 0.13.0',moli:'moli 1.1.37'})
  assert.deepEqual(meta.cases,['order','cart','editor'])
  assert.equal(attempts.length,6)
  for (const {name,pages,usage} of plans) {
    const rows = attempts.filter(a=>a.name === name)
    assert.deepEqual(pages,meta.cases)
    assert.deepEqual(rows.map(r=>r.page),pages)
    assert.deepEqual(rows.map(r=>r.goal),paired[method==='variant'?4:0].attempts.slice(0,3).map(r=>r.goal))
    const jobs = rows.map(r => {
      assert.ok(!r.replay && r.calls===0 && r.trace.length===0 && !r.input && !r.output && r.cpu>0 && typeof r.ok==='boolean')
      const url = 'http://localhost/' + r.page
      const {observation} = r.shared
      if (name === 'cyclops') return semanticJob(url,r.goal,observation)
      const controls = [...observation.matchAll(/^(TYPE|CLICK) (e\d+) /gm)]
        .map(([,verb,target])=>({target,kind:verb==='TYPE'?'field':'click'}))
      return {url,goal:r.goal,observation,controls}
    })
    const proposals = await planTogether(jobs,async () => usage.answer,{compact:meta.compact})
    assert.deepEqual(proposals.map(p=>p?.steps ?? null),rows.map(r=>r.shared.steps))
    assert.equal(usage.billing,'go')
    assert.equal(usage.read,0)
    assert.ok(usage.input>0 && usage.output>0)
    assert.ok(Math.abs(usage.listCost - (usage.input * prices.input + usage.output * prices.output)/1e6) < 1e-12)
  }
}
function score(method, name) {
  const runs = method === 'development' ? development : paired.filter(r=>r.method===method)
  const rows = runs.flatMap(r=>r.attempts).filter(a=>a.name===name)
  const plans = runs.flatMap(r=>r.plans).filter(p=>p.name===name)
  const {ok,attempts,input,output,scenarioUsdPerSuccess:usd} = totals(rows, prices, plans)
  return {method,name,ok,attempts,input,output,usd}
}
const results = ['full','compact','variant','development'].flatMap(m=>names.map(n=>score(m,n)))
console.table(results)
const [,,moli,cyclops] = results
const passed = results.slice(0,6).every(r=>r.ok===r.attempts) && cyclops.usd <= moli.usd * 0.7
console.log('30% vs equally optimized moli on the original tasks:', passed ? 'met' : 'not met')
if (!passed && process.argv.includes('--require-target')) process.exitCode = 1
