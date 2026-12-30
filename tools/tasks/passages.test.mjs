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

test('cited answers bind a repeated quote to an observed line and recheck it after inference', async () => {
  const passages = [{line:7, text:'Sent from Hà Nội'}, source]
  const snapshot = {url,page:{text:JSON.stringify({passages,next:5})}}
  const reads = []
  let calls = 0
  const result = await answerPage(async (method,params) => {
    reads.push([method,params])
    return snapshot
  }, {url,question,cite:true,from:3,target:'main',maxTokens:512}, async prompt => {
    calls++
    assert.ok(prompt.includes(JSON.stringify(passages)))
    return '[99,"Hà Nội"]'
  })
  assert.equal(calls,1)
  assert.equal(reads.length,2)
  assert.deepEqual(reads[0],reads[1])
  assert.deepEqual(result,{url,quote:'Hà Nội',source,next:5})
})

test('citation mode rejects ungrounded answers before a second read', async () => {
  for (const answer of ['NONE','Hà Nội','[1,"Hà Nội"]','[99,"Hanoi"]','[99," "]',
    '[99,123]','["99","Hà Nội"]','[99,"Hà Nội",42]','[99,"Hà Nội"] extra','null']) {
    let calls = 0
    assert.equal(await answerPage(async()=>{calls++;return read()},
      {url,question,cite:true},async()=>answer),null,answer)
    assert.equal(calls,1)
  }
  await assert.rejects(answerPage(assert.fail,{url,question,cite:'yes'},assert.fail),/Invalid passage/)
})

test('a changed view, interruption or navigation invalidates a citation without repeating inference', async () => {
  const changed = {passages:[{line:99,text:'Departed from Hà Nội'}],next:1}
  for (const patch of [{url:url+'#new'},{isLate:true},{status:500},{page:{...page,said:['Hi']}},
    {page:{text:JSON.stringify(changed)}},{page:{text:'bad'}}]) {
    let reads = 0, calls = 0
    const answer = await answerPage(async()=> ++reads===1 ? read() : {url,page,...patch},
      {url,question,cite:true},async()=>{calls++;return '[99,"Hà Nội"]'})
    assert.equal(answer,null)
    assert.deepEqual([reads,calls],[2,1])
  }
})
