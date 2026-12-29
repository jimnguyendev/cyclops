import assert from 'node:assert/strict'
import test from 'node:test'
import { goUsage, goPlanner } from '../../packaging/go.mjs'
import { planTogether, semanticJob } from '../../packaging/planner.mjs'

const result = {model:'flash',choices:[{message:{content:' OK '},finish_reason:'stop'}],
  usage:{prompt_tokens:91,completion_tokens:12,total_tokens:103,cost:0,
    prompt_tokens_details:{cached_tokens:22},completion_tokens_details:{reasoning_tokens:5},
    opencode:{billing_source:'go',list_cost:0.00001,allowance:0.000006}}}
test('Go token totals already include cache and reasoning', () => {
  const row = goUsage(result,'flash')
  assert.deepEqual([row.input,row.output,row.read,row.reasoning,row.cost,row.answer],[91,12,22,5,0,'OK'])
  for (const patch of [{total_tokens:90},{completion_tokens_details:{reasoning_tokens:13}},
    {prompt_tokens_details:{cached_tokens:92}}]) {
    assert.throws(() => goUsage({...result,usage:{...result.usage,...patch}},'flash'))
  }
  assert.throws(() => goUsage(result,'wrong'))
  const partial = goUsage({...result,choices:[{...result.choices[0],finish_reason:'length'}]},'flash')
  assert.equal(partial.answer,'')
  assert.equal(partial.output,12)
})
test('direct transport sends one prompt only, refuses redirects, and keeps a session across decisions', async t => {
  const requests = []
  t.mock.method(globalThis,'fetch',async (url,init) => {
    assert.equal(url,'https://opencode.ai/inference/go/openai/v1/chat/completions')
    assert.equal(init.redirect,'error')
    requests.push(init)
    return Response.json(result)
  })
  const ask = goPlanner({key:'test-only',model:'flash'})
  await ask('one')
  await ask('two')
  assert.equal(requests.length,2)
  assert.deepEqual(JSON.parse(requests[1].body).messages,[{role:'user',content:'two'}])
  assert.ok(requests[0].headers['x-opencode-session'])
  assert.equal(requests[0].headers['x-opencode-session'],requests[1].headers['x-opencode-session'])
})
const job = semanticJob('https://shop.example/','Find ZX-82 and follow Details.',
  'field [Code: ]{e1} button [Find]{e2}')
const cdp = {url:job.url,goal:'Add two, then click Pay.',observation:'Add Pay\nCLICK e1 Add',
  controls:[{target:'e1',kind:'click'}]}
const compact = async reply => planTogether([job,cdp],async () => JSON.stringify(reply),{compact:true})
test('compact actions preserve job identity, bind exact text and allow later controls', async () => {
  const [find,pay] = await compact([[2,'A','A','B'],[1,'A','B','C']])
  assert.deepEqual(find.steps,[{target:'e1',text:'ZX-82'},{target:'e2'},{label:'Details'}])
  assert.deepEqual(pay.steps,[{target:'e1'},{target:'e1'},{label:'Pay'}])
  for (const invalid of [[1],[1,'D'],[1,'abc'],[1,'CLICK e1'],[1,...Array(9).fill('A')]])
    assert.equal((await compact([invalid,[2,'A']]))[0],null)
  await assert.rejects(compact([[1,'A'],[1,'B']]))
  await assert.rejects(compact([[1,'A'],[3,'C']]))
})
test('ambiguous values use full instructions and never bind an arbitrary value', async () => {
  const [p] = await planTogether([{...job,goal:'Compare ZX-23 with ZX-82'}], async prompt => {
    assert.match(prompt,/TYPE e1 literal text/)
    return '[{"id":1,"commands":[]}]'
  },{compact:true})
  assert.equal(p,null)
})
