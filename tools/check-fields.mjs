import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { start, connect, until } from './client.mjs'
import { planFields } from '../packaging/session.mjs'

const server = createServer((req,res) => {
  res.setHeader('Content-Type','text/html; charset=utf-8')
  res.end('<form><label for="a">Town</label><input id="a"><label for="b">Name</label><input id="b"><input type=password aria-label="Password"><input hidden aria-label="Invisible"></form>')
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const url = 'http://127.0.0.1:' + server.address().port + '/'
const browser = await start()
try {
  const c = await connect(browser.url)
  const tab = await c.page(url)
  await until(()=>tab.run('document.readyState==="complete" && !!document.querySelector("#b")'),'form')
  const record = {name:'Thu Hà',city:'Hà Nội'}
  const plan = () => planFields(tab.send,{url,record},async ()=>'[2,1]')
  const p = await plan()
  assert.deepEqual(p?.schema.map(r=>r.label),['Town','Name'])
  await tab.send('Cyclops.act',p)
  assert.equal(await tab.run('document.querySelector("#a").value'), record.city)
  assert.equal(await tab.run('document.querySelector("#b").value'), record.name)
  assert.equal(await plan(),null)
  await tab.run('document.querySelectorAll("input").forEach(e=>e.value="")')
  const pending = await plan()
  await tab.run('document.querySelector("#a").setAttribute("aria-label","Other")')
  await assert.rejects(tab.send('Cyclops.act',pending))
  assert.equal(await tab.run('document.querySelector("#b").value'),'')
  await tab.run('document.querySelector("#a").removeAttribute("aria-label");document.querySelector("#b").oninput=()=>document.querySelector("#a").value="changed"')
  await assert.rejects(tab.send('Cyclops.act',await plan()))
  assert.equal(await tab.run('document.querySelector("#a").value'),'changed')
  c.close()
  console.log('Passed native field mapping and stale form checks')
} finally {
  browser.child.kill()
  server.close()
}
