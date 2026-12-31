// Native regression cases. All fixtures are local, no production accounts.
import {createServer} from 'node:http'
import {strict as assert} from 'node:assert'
import {start,connect,until,pause} from './client.mjs'

const styles = createServer((req,res) => {
  res.setHeader('content-type','text/css')
  res.end('@media screen { #box { color: rgb(25, 70, 93) } } @media print { #box { color:red } }')
})
await new Promise(resolve=>styles.listen(0,'127.0.0.1',resolve))
let effects = 0
const server = createServer((req,res) => {
  if (req.url === '/effect') effects++
  res.setHeader('content-type',req.url === '/reach.js' ? 'text/javascript' : 'text/html')
  res.end(({
    '/dynamic-host':'<body><iframe src="/dynamic-child"></iframe>',
    '/dynamic-child':'<script>fetch("/effect");setTimeout(()=>window["par"+"ent"].dynamicReady=1,5)</script>',
    '/host':'<body><iframe src="/child"></iframe>',
    '/child':'<script>fetch("/effect")</script><script src="/reach.js"></script>',
    '/reach.js':'parent.loaded = (parent.loaded || 0) + 1',
  })[req.url] || '<!doctype html><body>tab</body>')
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const url='http://127.0.0.1:'+server.address().port
const b=await start()
const c=await connect(b.url)
b.child.once("exit",()=>{if(!b.child.killed) process.exit(1)})
const timer=setTimeout(()=>{console.error('engine check timed out');b.child.kill();process.exit(1)},30000)
try {
  const first=await c.page(url)
  await until(()=>first.run('document.readyState==="complete" && location.pathname==="/"'),'ready')
  await first.send('Tracing.start',{transferMode:'ReportEvents'})
  await first.run('window.retainedTestMarker={value:"heap-proof-197"};1')
  await first.send('Performance.getMetrics')
  await first.send('Tracing.end')
  const events=method=>c.events.filter(e=>e.sessionId===first.sessionId && e.method===method).map(e=>e.params)
  const spans=events('Tracing.dataCollected').flatMap(e=>e.value)
  assert.ok(spans.some(e=>e.name==='Performance.getMetrics' && e.ts>0 && e.dur>=0))
  assert.equal(JSON.stringify(spans).includes('heap-proof-197'),false)
  assert.equal(events('Tracing.tracingComplete').length,1)
  console.log('ok   dispatch trace')
  await first.send('HeapProfiler.enable')
  await first.send('HeapProfiler.takeHeapSnapshot',{reportProgress:true})
  const snapshot=JSON.parse(events('HeapProfiler.addHeapSnapshotChunk').map(e=>e.chunk).join(''))
  assert.ok(snapshot.snapshot.node_count>0 && snapshot.strings.includes('heap-proof-197'))
  assert.ok(events('HeapProfiler.reportHeapSnapshotProgress').at(-1).finished)
  console.log('ok   heap snapshot')
  const second=await c.page(url)
  const open = `new Promise((resolve,reject)=>{
    const op=indexedDB.open('count',1)
    op.onupgradeneeded=()=>op.result.createObjectStore('numbers').put(0,'total')
    op.onsuccess=()=>{window.db=op.result;resolve('opened')}
    op.onerror=()=>reject(op.error)
  })`
  for (const tab of [first,second]) {
    await until(()=>tab.run('document.readyState==="complete" && location.pathname==="/"'),'ready')
    assert.equal(await tab.run(open),'opened')
  }
  const increment = `new Promise(resolve=>{
    const tx=db.transaction("numbers","readwrite"),store=tx.objectStore("numbers"),r=store.get("total")
    r.onsuccess=()=>store.put(r.result+1,'total')
    tx.oncomplete=()=>resolve(r.result+1)
    tx.onabort=()=>resolve('aborted')
  })`
  for(let i=0;i<12;i++){
    const n=await Promise.all([first.run(increment),second.run(increment)])
    assert.deepEqual(n.sort((a,b)=>a-b),[i*2+1,i*2+2])
  }
  assert.equal(await first.run('db.transaction("numbers","readwrite").abort();true'),true)
  assert.equal(await second.run(increment),25)
  console.log('ok   simultaneous IndexedDB increments and abort')
  await first.run(`document.body.innerHTML='<div id="box" style="opacity:0;transition:opacity 2s linear"></div>'
    var eventsSeen=[], link=document.createElement("link")
    link.rel="stylesheet"
    link.href="http://127.0.0.1:${styles.address().port}/external.css"
    document.head.append(link);true`)
  await until(()=>first.run('!!link.sheet'),'foreign sheet')
  assert.deepEqual(await first.run(`[getComputedStyle(box).color,...[()=>link.sheet.cssRules,()=>link.sheet.replaceSync("")].map(f=>{try{f()}catch(e){return e.name}})]`),['rgb(25, 70, 93)','SecurityError','SecurityError'])
  console.log('ok   foreign CSS applied with a closed CSSOM')
  assert.equal(await first.run(`
    for(const type of ['animationstart','animationend']) document.addEventListener(type,e=>eventsSeen.push([type,e.pseudoElement]))
    const style=document.createElement('style')
    style.textContent='@keyframes fade{from{opacity:0}to{opacity:1}}#box::before,#box::after{content:"";animation:fade 120ms linear}'
    document.head.append(style)
    getComputedStyle(box).opacity`),'0')
  await first.run('box.style.opacity=1; getComputedStyle(box).opacity')
  await pause(160)
  const mid=Number(await first.run('getComputedStyle(box).opacity'))
  assert.ok(mid>0 && mid<1, 'mid-transition value '+mid)
  await until(()=>first.run('eventsSeen.length>=4'),'pseudo-element events')
  assert.deepEqual((await first.run('eventsSeen')).sort(),[['animationend','::after'],['animationend','::before'],['animationstart','::after'],['animationstart','::before']])
  console.log('ok   interpolated style and pseudo-element events')
  const sample=await first.run(`(()=>{
    const v=document.createElement("div")
    v.style.cssText="width:20px;height:20px;background-color:red;transform:translateX(0px);opacity:0;transition:width 100s linear -50s,background-color 100s linear -50s,transform 100s linear -50s,opacity 100s steps(4, end) -30s"
    document.body.append(v)
    const left=v.getBoundingClientRect().left
    Object.assign(v.style,{width:'120px',backgroundColor:'blue',transform:'translateX(80px)',opacity:'1'})
    const s=getComputedStyle(v)
    const values=[v.offsetWidth,v.getBoundingClientRect().left-left,s.backgroundColor,s.opacity]
    for(const a of v.getAnimations()) a.finish()
    values.push(v.offsetWidth,v.getBoundingClientRect().left-left)
    return values
  })()`)
  assert.equal(sample[0],70)
  assert.ok(Math.abs(sample[1]-40)<1,JSON.stringify(sample))
  assert.match(sample[2],/^rgb\(12[78], 0, 12[78]\)$/)
  assert.deepEqual(sample.slice(3),["0.25",120,80])
  console.log('ok   color, transform, steps and intermediate layout, then final layout')
  const host=await c.page(url+'/host')
  await until(()=>host.run('window.loaded===1'),'parent access')
  await pause(100)
  assert.equal(effects,1)
  console.log('ok   external frame script, one side effect')
  const dynamic=await c.page(url+'/dynamic-host')
  await until(()=>dynamic.run('window.dynamicReady===1'),'computed parent access')
  assert.equal(await dynamic.run('document.querySelector("iframe").contentDocument.URL'),url+'/dynamic-child')
  await pause(100)
  assert.equal(effects,2)
  console.log('ok   computed parent and contentDocument access without replay')
} finally {
  clearTimeout(timer)
  c.close()
  b.child.kill()
  server.close()
  styles.close()
}
