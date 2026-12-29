// Offline audit. Replay the actual model decisions, retain wrong writes and
// compare entire records, never independent fields or successful attempts only.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { cases,fixture,order,model,prices,verdict,modes } from './tasks/fields.mjs'
import { planFields,planTogether,semanticJob } from '../packaging/planner.mjs'

const rows = readFileSync(new URL('../docs/trials/fields/attempts.jsonl',import.meta.url),'utf8').trim().split('\n').map(JSON.parse)
const url = 'http://127.0.0.1/'
assert.deepEqual(cases.map(t=>t.site),'A13 B11 C12 D11 E11 F11 G11 H11'.split(' '))
assert.equal(rows.length,cases.length*modes.length)
for (const [i,row] of rows.entries()) {
  const index = Math.floor(i/3)
  const test = cases[index]
  assert.equal(row.mode,order(index)[i%3])
  assert.equal(row.site,test.site)
  assert.equal(row.model,model)
  assert.equal(row.binary.sha256,row.mode==='moli' ?
    '062110eb37bc0e6efd65306077c104a774269b31e414183e2939f3511fb8f357' :
    '566ddc52f638c06cda8aceb3112006fd7d67f56a942bc4edd9f1950809dd6cea')
  assert.ok(!i || Date.parse(rows[i-1].date)<Date.parse(row.date))
  const {goal,record,expected} = fixture(test)
  const {usage:u} = row
  assert.ok(u.billing==='go' && u.input>0 && u.output>0 && u.read===0 && u.write===0 && u.cost===0)
  assert.ok(Math.abs(u.listCost-(u.input*prices.input+u.output*prices.output)/1e6)<1e-12)
  assert.ok(Number.isFinite(row.cpu) && row.cpu>0)
  const ask = async prompt=>{
    assert.equal(prompt,row.prompt)
    return u.answer
  }
  let p
  const schema = test.fields.map(({label,type},j)=>({label,type,target:'e'+(j+1)}))
  if (row.mode==='fields') {
    assert.ok(expected.every(s=>!row.prompt.includes(s)))
    p = await planFields(async()=>({url,page:{fields:schema}}),{url,record},ask)
  } else {
    // Regenerate the two original planner inputs for the projected HTML.
    const cdp = schema.map(s=>s.label).join(' ')+'\n'+schema.map(s=>'TYPE '+s.target+' '+s.label).join('\n')
    const native = schema.map(s=>s.label+' field ['+s.label+': ]{'+s.target+'}').join('\n')
    const job = row.mode==='moli' ? {url,goal,observation:cdp,controls:schema.map(({target})=>({target,kind:'field'}))} :
      semanticJob(url,goal,native)
    ;[p] = await planTogether([job],ask,{compact:true})
  }
  assert.deepEqual(p?.steps,row.steps)
  assert.equal(row.verdict,verdict(row.actual,expected))
  assert.deepEqual(row.actual,schema.map(r=>p.steps.find(s=>s.target===r.target)?.text??''))
}
function score(mode,site) {
  const selected = rows.filter(r=>r.mode===mode && (!site || r.site===site))
  const ok = selected.filter(r=>r.verdict==='ok').length
  const wrong = selected.filter(r=>r.verdict==='wrong').length
  const sum = fn => selected.reduce((n,r)=>n+fn(r),0)
  const cpu = sum(r=>r.cpu)
  const usd = sum(r=>r.usage.listCost)+cpu*prices.cpu
  return {mode,ok,wrong,calls:selected.length,input:sum(r=>r.usage.input),output:sum(r=>r.usage.output),cpu,per1000:ok?usd*1000/ok:null}
}
const results = modes.map(m=>score(m))
const [base,,candidate] = results
const savings = (a,b) => a.per1000 && b.per1000 ? 100*(1-b.per1000/a.per1000) : null
const reduction = savings(base,candidate)
console.table(results)
console.log('Savings (%)',reduction,'by template',cases.map(t=>savings(score('moli',t.site),score('fields',t.site))))
const passed = reduction>=30 && candidate.ok===cases.length && base.ok===cases.length && !candidate.wrong
if (process.argv.includes('--require-target') && !passed) process.exitCode=1
