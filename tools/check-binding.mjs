// Offline acceptance cases against an actual browser. No model or external data.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { start, connect, until } from './client.mjs'
import { serve } from './tasks/pages.mjs'
import { bindForm, bindCounter } from '../packaging/session.mjs'
const server = serve(process.argv[2],true)
server.listen(0,'127.0.0.1')
await once(server,'listening')
const base = 'http://127.0.0.1:' + server.address().port
const browser = await start()
try {
  const c = await connect(browser.url)
  const tab = await c.page(base+'/order')
  const job = {url:base+'/order',field:'Order number',button:'Search',value:'AB-422',follow:'Track parcel'}
  const bind = (patch={}) => bindForm(tab.send,{...job,...patch})
  await until(()=>tab.run('document.readyState==="complete" && !!document.querySelector("input")'),'initial form')
  const first = await bind()
  assert.ok(first)
  assert.equal(await tab.run('document.querySelector("input").value'),'')
  assert.equal(await bind({url:base+'/editor'}),null)
  await tab.send('Cyclops.act',first)
  await until(()=>tab.run('document.body?.innerText.includes("Parcel K75")'),'parcel')
  const editor = await c.page(base+'/editor')
  await until(()=>editor.run('document.readyState==="complete" && !!document.querySelector("[contenteditable=true]")'),'Quill')
  const note = await bindForm(editor.send,{url:base+'/editor',field:'',button:'Save note',value:'Tài liệu'})
  assert.ok(note)
  await editor.send('Cyclops.act',note)
  await until(()=>editor.run('document.body?.innerText.includes("Tài liệu")'),'saved note')
  await tab.send('Page.navigate',{url:job.url})
  await until(()=>tab.run('document.querySelector("input")?.value === ""'),'reopen')
  await assert.rejects(tab.send('Cyclops.act',first),/gone|no e|changed/i)
  const field = '<input aria-label="Order number">'
  const button = '<button>Search</button>'
  const set = html => tab.run('document.body.innerHTML='+JSON.stringify(html))
  for (const html of [
    field+field+button, field+button+button, field+'<button disabled>Search</button>',
    '<input type=password aria-label="Order number">'+button,
    '<input readonly aria-label="Order number">'+button,
    '<input value="present" aria-label="Order number">'+button,
    '<form>'+field+'</form><form>'+button+'</form>',
    '<div style="display:none">'+field+'</div>'+button,
  ]) {
    await set(html)
    assert.equal(await bind(),null,html)
  }
  for (const change of ['b.textContent="Pay"', 'b.replaceWith(b.cloneNode(true))', 'this.value="changed"']) {
    await set(field+button)
    await tab.run('window.calls=0;window.b=document.querySelector("button");document.body.onclick=e=>{if(e.target.tagName==="BUTTON")calls++};document.querySelector("input").oninput=function(){'+change+'}')
    const proposal = await bind()
    assert.ok(proposal)
    await assert.rejects(tab.send('Cyclops.act',proposal),/changed|retain/)
    assert.equal(await tab.run('calls'),0)
  }
  await set('<div id="widget"></div>')
  await tab.run('document.getElementById("widget").attachShadow({mode:"closed"}).innerHTML='+JSON.stringify(field+button))
  assert.equal(await tab.run('document.querySelector("input") === null'),true)
  const closed = await bind({follow:undefined})
  assert.ok(closed,'composed tree binding')
  const cart = await c.page(base+'/cart')
  const count = {url:base+'/cart',increment:'Add seat',submit:'Confirm',suffix:'seats selected',to:3}
  await until(()=>cart.run('!!document.querySelector("button")'),'React')
  const counter = await bindCounter(cart.send,count)
  assert.equal(counter.steps.length,4)
  await cart.send('Cyclops.act',counter)
  assert.equal(await cart.run('document.body.innerText.trim()'),'Receipt for 3 seats at $105')
  for (const diff of [0,2]) {
    await cart.run(`document.body.innerHTML='<p>1 tickets added</p><button>More</button><button>Next</button>';
      window.submits=0;document.querySelector('button').onclick=()=>document.querySelector('p').textContent= (1+${diff})+' tickets added';
      document.querySelectorAll('button')[1].onclick=()=>submits++`)
    const request = {url:count.url,suffix:'tickets added',increment:'More',submit:'Next',to:2}
    assert.equal(await bindCounter(cart.send,{...request,to:9}),null)
    assert.equal(await bindCounter(cart.send,{...request,to:1}),null)
    const plan = await bindCounter(cart.send,request)
    assert.equal(plan.steps.length,2)
    await assert.rejects(cart.send('Cyclops.act',plan),/Counter/)
    assert.equal(await cart.run('submits'),0)
    await cart.run('document.body.append(document.querySelector("p").cloneNode(true))')
    assert.equal(await bindCounter(cart.send,request),null)
  }
  c.close()
  console.log('Verified form, editor, shadow binding, counter, stale controls and stop-before-submit checks.')
} finally {
  browser.child.kill()
  server.close()
}
