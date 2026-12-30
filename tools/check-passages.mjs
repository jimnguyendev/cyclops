// Offline. Reconstruct every prompt and independently rescore both answers.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { option,flag } from './bench-runtime.mjs'
import { hash,sample,order,model,binaries,verified } from './tasks/passages.mjs'
import { answerPage,quotePrompt } from '../packaging/planner.mjs'

const data = option('--data')
if (!data) throw Error('Supply --data train-v1.1.json')
const docs = sample(data)
const ledger = new URL('../docs/trials/passages/attempts.jsonl', import.meta.url)
const rows = readFileSync(ledger,'utf8').trim().split('\n').map(JSON.parse)
assert.equal(rows.length,docs.length*2)
const shared = new Set()
for (const [j,r] of rows.entries()) {
  const i = Math.floor(j/2), d = docs[i]
  assert.equal(r.name, order(i)[j%2])
  assert.equal(r.binary,binaries[r.name])
  assert.equal(r.id,d.id)
  assert.equal(r.html,hash(d.html))
  assert.equal(r.initial,hash(d.lines.join(' ')))
  assert.equal(r.model,model)
  assert.ok(r.cpu>0 && r.rss>0 && !r.error && (!j || Date.parse(r.date)>Date.parse(rows[j-1].date)))
  const ranked = r.name === 'cyclops'
  assert.equal(Array.isArray(r.lines),ranked)
  const ids = ranked ? r.lines : d.lines.map((_,i)=>i+1)
  assert.ok(ids.length && new Set(ids).size===ids.length && ids.every(n=>Number.isInteger(n) && d.lines[n-1]))
  const shown = ids.map(n=>d.lines[n-1])
  const prompt = quotePrompt(d.question,shown.join(ranked?'\n':' '))
  assert.equal(r.prompt,hash(prompt))
  assert.equal(r.bytes,Buffer.byteLength(prompt))
  const u = r.usage
  assert.ok(u.input>0 && u.output>0 && u.read>=0 && u.read<=u.input && u.write===0)
  assert.ok(u.cost===0 && u.billing==='go' && u.finish==='stop')
  assert.ok(u.read===0 && Math.abs(u.listCost-(0.30*u.input+1.20*u.output)/1e6)<1e-10)
  if (ranked) {
    const url = 'https://example.org/'
    const passages = ids.map(line=>({line,text:d.lines[line-1]}))
    const page = {text:JSON.stringify({passages,next:null})}
    assert.ok(ids.includes(d.line),'Annotated paragraph absent in '+d.title)
    const replay = await answerPage(async()=>({url,page}),{url,question:d.question},async request=>{
      assert.equal(hash(request),r.prompt)
      return u.answer
    })
    assert.equal(replay?.source.line ?? null,r.source)
  }
  const source = ids.find(n=>d.lines[n-1].includes(u.answer)) ?? null
  assert.equal(r.source,source)
  assert.equal(r.ok,verified(u.answer,shown,d.gold))
  if (j%2 && r.ok && rows[j-1].ok) shared.add(d.id)
}
function score(name,both) {
  const attempts = rows.filter(r=>r.name===name && (!both || shared.has(r.id)))
  const ok = attempts.filter(r=>r.ok).length
  const sum = f=>attempts.reduce((s,r)=>s+f(r),0)
  const cpu = sum(r=>r.cpu)
  const meanMiB = sum(r=>r.rss)/1048576/attempts.length
  const total = key=>sum(r=>r.usage[key])
  const input = total('input'), output = total('output'), read = total('read')
  const perThousand = tokens=>ok ? (tokens+cpu*0.04/3600)*1000/ok : null
  const price = (input*0.15+output*0.60)/1e6
  return {name,attempts:attempts.length,ok,input,output,read,cpu,meanMiB,extra:total('cost'),
    allowance:total('allowance'),quoted:perThousand(total('listCost')),
    fresh:perThousand(price),cached:perThousand(price-read*0.147/1e6)}
}
let passed = shared.size>0
for (const both of [false,true]) {
  const [a,b] = order(0).map(name=>score(name,both))
  console.table([a,b])
  if (!both) console.log('Estimated spend across ten attempts',a.quoted*a.ok/1000,b.quoted*b.ok/1000,
    'saving with equal completions',1-b.quoted*b.ok/(a.quoted*a.ok))
  for (const basis of ['fresh','cached','quoted']) {
    const saving = a[basis] && b[basis] ? 1-b[basis]/a[basis] : null
    passed &&= a.ok===shared.size && saving>=0.30
    console.log({both,basis,saving,perMillion:saving===null?null:(a[basis]-b[basis])*1000})
  }
}
console.log({shared:shared.size,passed})
if (flag('--require-target') && !passed) process.exitCode=1
