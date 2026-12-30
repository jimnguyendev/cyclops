import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planPage } from '../../packaging/session.mjs'

const url = 'https://example.org/start'
const goal = 'Search for Bogotá, then open the first result'
const actions = [
  {target:'e91',kind:'field',label:'Search'},
  {target:'e19',kind:'click',label:'Find'},
  {target:'e20',kind:'click',label:'Clear'},
]
const page = {actions,text:'[1]input Search [2]Find [3]Clear'}
const send = async () => ({url,page})

test('uses browser IDs, exact user literals and a guarded proposal',async () => {
  const plan = await planPage(send,{url,goal}, async prompt=>{
    assert.ok(prompt.includes(goal) && prompt.includes(page.text))
    return '1=Bogotá\n2'
  })
  assert.deepEqual(plan,{do:'steps',at:url,actions:actions.slice(0,2),
    steps:[{target:'e91',text:'Bogotá'},{target:'e19'}]})
})
test('refuses invented actions, mixed roles, overlong plans and invented input',async () => {
  for (const answer of ['999','2 4','2=Find','1','1=Tokyo','1=Bogotá\n1=Bogotá','[2','2]','2 '.repeat(9),'1=Bogotá\nalert(1)',''])
    assert.equal(await planPage(send,{url,goal},async()=>answer),null)
})
test('refuses clipped, stale, unsupported and ambiguous inventories before inference',async () => {
  for (const change of [{url:url+'#x'},{isLate:true},{page:{}},{page:{...page,text:'(more: from=120)'}},
    {page:{...page,actions:[actions[0],actions[0]]}}])
    assert.equal(await planPage(async()=>({url,page,...change}),{url,goal},assert.fail),null)
  await assert.rejects(planPage(send,{url:'file:///tmp/',goal},assert.fail))
})
test('optional per-task guard skips repeated observations before charging another call',async () => {
  const seen = new Set()
  const attempt = async (read,ask)=>planPage(read,{url,goal,seen},ask)
  assert.ok(await attempt(send,async()=>'2'))
  assert.equal(await attempt(send,assert.fail),null)
  assert.ok(await attempt(async()=>({url,page:{...page,text:'Changed '+page.text}}),async()=>'3'))
})
