import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planFields } from '../../packaging/session.mjs'

const url = 'https://example.org/form'
const record = { 'Destination': 'Tromsø', 'Owner': 'Nghi' }
const fields = [{target:'e3',type:'text',label:'Name'},{target:'e8',type:'text',label:'Location'}]
const send = async () => ({url,page:{fields}})

test('maps unseen keys by index without transmitting or generating values',async () => {
  const out = await planFields(send,{url,record},async prompt=>{
    assert.ok(!prompt.includes('Tromsø') && !prompt.includes('Nghi') && !prompt.includes(url))
    return '[2,1]'
  })
  assert.deepEqual(out.steps,[{target:'e8',text:'Tromsø'},{target:'e3',text:'Nghi'}])
  assert.deepEqual(out.schema,fields)
})
test('declines partial, repeated, injected and out-of-range assignments',async () => {
  for (const s of ['[1]', '[]','[1,1]','[2,3]','[1,0]','["2",1]','[2,1,1]', 'CLICK e4','[1.5,2]'])
    assert.equal(await planFields(send,{url,record},async()=>s),null)
})
test('never requests mapping on stale or unusable snapshots',async () => {
  for (const change of [{url:url+'2'}, {isLate:true}, {page:{}}, {page:{fields:[fields[0],fields[0]]}}])
    assert.equal(await planFields(async()=>({...await send(),...change}),{url,record},assert.fail),null)
  await assert.rejects(planFields(send,{url,record:{Name:'bad\ninput'}},assert.fail))
})
