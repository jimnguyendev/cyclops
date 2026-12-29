import test from 'node:test'
import assert from 'node:assert/strict'
import { bindForm, bindCounter } from '../../packaging/session.mjs'
import { totals } from './decisions.mjs'

const url = 'https://app.example/records'
const calls = []
async function send(method, request) {
  assert.equal(method,'Cyclops.act')
  assert.equal(request.do,'read')
  calls.push(request)
  return {url,page:{binding:{field:'e7',button:'e12'},counter:{count:2,add:'e6',finish:'e14'}}}
}
test('binds literal inputs and explicit controls, without dispatch', async () => {
  const p = await bindForm(send,{url,field:'Comment',value:'Đã nhận',button:'Publish'})
  assert.deepEqual(p.steps,[{target:'e7',text:'Đã nhận'},{target:'e12'}])
  assert.deepEqual(p.binding,{field:'Comment',button:'Publish'})
  assert.ok(!JSON.stringify(calls.at(-1)).includes('Đã nhận'))
  const q = await bindForm(send,{url,field:'case id',value:'CL-72',button:'Check',follow:'View status'})
  assert.equal(q.steps[2].label,'View status')
  assert.equal(q.steps[0].text,'CL-72')
})
test('counter starts at the observed value and stops at the approved total',async () => {
  const p = await bindCounter(send,{url,suffix:'tickets reserved',increment:'Add ticket',submit:'Next',to:4})
  assert.deepEqual(p.steps,[{target:'e6'},{target:'e6'},{target:'e14'}])
  assert.equal(p.counter.from,2)
  assert.equal(p.counter.to,4)
  const q = await bindCounter(send,{url,suffix:'units',increment:'More',submit:'Apply',to:10})
  assert.equal(q,null)
})
test('rejects stale, missing and ambiguous fields without side effects',async () => {
  const spec={url,value:'hello',field:'Comments',button:'Send'}
  for (const patch of [{url:url+'?other'},{isLate:true},{page:{}},{page:{binding:{field:'e1',button:'e1'}}}]) {
    assert.equal(await bindForm(async()=>({...await send('Cyclops.act',{do:'read'}),...patch}),spec),null)
  }
  await assert.rejects(bindForm(assert.fail,{...spec,url:'https://secret@app.example/'}))
})
test('account for local CPU even when no model is needed',() => {
  const rows = [{ok:true,ms:80,input:0,output:0,calls:0,more:0,retries:0,cpu:2,trace:[]}]
  const prices = {input:1,output:1,cache:0,cpu:0.01}
  const free = {ms:90,pages:[]}
  const result = totals(rows,prices,free)
  assert.equal(result.calls,0)
  assert.equal(result.scenarioUsdPerSuccess,0.02)
  assert.equal(result.msPerSuccess,90)
  assert.throws(()=>totals(rows,prices,{pages:['missing']}))
  const mixed = totals(rows,prices,[free,{pages:['x'],ms:80,usage:{input:15,output:3,read:0,write:0,cost:0}}])
  assert.equal(mixed.calls,1)
  assert.equal(mixed.tokensPerSuccess,18)
})
