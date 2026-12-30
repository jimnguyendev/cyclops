import test from 'node:test'
import assert from 'node:assert/strict'
import { answerPage } from '../../packaging/session.mjs'

const url = 'https://example.org/track', question = 'Where is the parcel?'
const source = {line:99, text:'Arrived in Hà Nội'}
const view = {passages:[source], next:1}
const page = {text:JSON.stringify(view)}
const read = async () => ({url,page})

test('reads the requested scope, returns a literal quote and leaves expansion to the caller', async () => {
  const result = await answerPage(async (method, params) => {
    assert.equal(method, 'Cyclops.act')
    assert.deepEqual(params, {do:'read',as:'semantic',query:question,target:'main',maxTokens:13500,from:0,at:url})
    return read()
  }, {url,question,target:'main'}, async prompt => {
    assert.ok(prompt.includes(question) && prompt.includes(source.text))
    return 'Hà Nội'
  })
  assert.deepEqual(result, {url,quote:'Hà Nội',source,next:1})
  for (const invalid of ['Hanoi','',42,'NONE']) assert.equal(await answerPage(read,{url,question},async()=>invalid),null)
})
test('rejects stale, interrupted, malformed and unsupported reads before inference', async () => {
  for (const patch of [{url:url+'#changed'},{isLate:true},{status:404},{page:{...page,said:['dialog']}},
    {page:{text:'old browser'}},{page:{text:'null'}},{page:{text:JSON.stringify({...view,next:0})}},
    {page:{text:JSON.stringify({passages:[],next:null})}}])
    assert.equal(await answerPage(async()=>({url,page,...patch}),{url,question},assert.fail),null)
  for (const patch of [{url:'file:///tmp/'},{question:''},{maxTokens:0},{from:-1}])
    await assert.rejects(answerPage(assert.fail,{url,question,...patch},assert.fail))
})
