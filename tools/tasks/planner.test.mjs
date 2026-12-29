import assert from 'node:assert/strict'
import test from 'node:test'
import { planTogether, semanticJob, rememberVerified } from '../../packaging/session.mjs'
import { totals } from './decisions.mjs'

const order = semanticJob('https://shop.example/find', 'Find R-11 then follow More info',
  'field [Reference: ]{e1} button [Go]{e2}')
const note = semanticJob('https://shop.example/write', 'Type "Huế" then Save',
  'field [Message: ]{e2} button [Save]{e1}')
const good = ['TYPE e1 R-11','CLICK e2','CLICK_LABEL More info']
const answer = (commands = good) => async () => JSON.stringify([
  { id: 2, commands: ['TYPE e2 Huế','CLICK e1'] }, { id: 1, commands },
])
test('one request, job-local references even for reordered output', async () => {
  let calls = 0
  const [first, second] = await planTogether([order,note], prompt => {
    calls++
    assert.doesNotMatch(prompt, /shop.example/)
    return answer()()
  })
  assert.equal(calls, 1)
  assert.deepEqual(first.steps, [{ target: 'e1', text: 'R-11' }, { target: 'e2' }, { label: 'More info' }])
  assert.equal(second.at, note.url)
  assert.equal(second.steps[0].text, 'Huế')
})
test('reject mixed origins, credentials, duplicate marks and oversized inputs before asking', async () => {
  let calls = 0
  for (const update of [{url:'https://shop.example:8443/find'}, {url:'https://key@shop.example/'},
    {observation:'x'.repeat(4097)}, {controls:[...note.controls,...note.controls]}]) {
    await assert.rejects(planTogether([order,{...note,...update}], () => calls++))
  }
  assert.equal(calls, 0)
})
test('reject ambiguous envelopes and discard unsafe or mixed plans without dispatch', async () => {
  for (const reply of ['not JSON','[]','[{"id":1},{"id":1}]','[{"id":1},{"id":7}]']) {
    await assert.rejects(planTogether([order,note], async () => reply))
  }
  for (const invalid of [['CLICK e3'],['CLICK e1'],['TYPE e2 R-11'],['CLICK_LABEL Save'],
    ['TYPE e1 Huế'],['CLICK e2\nCLICK e2'], ['RUN script'],[],Array(9).fill('CLICK e2')]) {
    const [bad,ok] = await planTogether([order,note],answer(invalid))
    assert.equal(bad,null)
    assert.ok(ok)
  }
})
test('only verified plans can bind a new value to an unchanged workflow', async () => {
  const [p] = await planTogether([order,note], answer())
  assert.throws(() => rememberVerified(order,p,{value:'R-11'}))
  assert.throws(() => rememberVerified(order,p,{verified:true}))
  const reuse = rememberVerified(order,p,{verified:true,value:'R-11'})
  p.steps[0].text = 'modified'
  const next = {...order, goal:order.goal.replace('R-11','R-22')}
  assert.deepEqual(reuse(next,'R-22').steps[0],{target:'e1',text:'R-22'})
  for (const patch of [{goal:'Find another value'}, {url:order.url+'?a=b'}, {observation:'changed'}, {controls:[]}])
    assert.equal(reuse({...next,...patch},'R-22'), null)
  assert.equal(reuse(next,'R-23'),null)
})
test('an observed planning call is charged once including failed jobs', () => {
  const prices = {input:1,cache:0.5,output:2,cpu:0.1}
  const batch = {ms:500,usage:{input:100,read:40,write:0,output:20,cost:0}}
  const row = {calls:0, retries:0, more:0, trace:[], input:0, output:0, ok:true, cpu:1}
  const result = totals([row,row,{...row,ok:false}],prices,batch)
  assert.equal(result.calls,1)
  assert.equal(result.tokensPerSuccess,60)
  assert.equal(result.msPerSuccess,250)
  assert.ok(Math.abs(result.scenarioUsdPerSuccess - 0.15006)<1e-10)
  assert.equal(totals([{...row,ok:false}],prices,batch).scenarioUsdPerSuccess,null)
})
test('a disabled field cannot change the role of a later mark', () => {
  const job = semanticJob(order.url, order.goal, 'field [Old](off) button [Go]{e2}')
  assert.deepEqual(job.controls, [{target:'e2',kind:'click'}])
})
test('verified templates reject mixed steps, invalid controls and nonliteral values', () => {
  const make = (step, value) => rememberVerified(order, {do:'steps', at:order.url, steps:[step]}, {verified:true, value})
  for (const step of [{target:'e1'}, {target:'e2',label:'More info'}, {target:'e3'}, {label:'R-11',text:'R-11'}])
    assert.throws(() => make(step))
  assert.throws(() => make({target:'e2', text:'R-11'}, 'R-11'))
  const reuse = make({target:'e1', text:'R-11'}, 'R-11')
  for (const value of [' ', '', '\n']) assert.equal(reuse({...order,goal:order.goal.replace('R-11',value)},value),null)
})
