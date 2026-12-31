// Optional integration tests. Requires playwright-core and a sandboxed Chromium.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {execFileSync} from 'node:child_process'
import {readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {openBrowserJob, printVectorReport, startWebDriver} from '../packaging/session.mjs'
import {dashboardHTML, reportData} from './tasks/dashboard.mjs'

const {chromium} = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core')
const executablePath = process.env.CHROME || undefined
const ui = process.env.CHARTS_DIR
let staleLoads=0
const server = createServer((req,res) => {
  const path = req.url.split('?')[0]
  if (/^\/data\/\d+$/.test(path)) return res.end(JSON.stringify(reportData(Number(path.slice(6)))))
  if (path === '/charts.js' || path === '/charts.css') {
    res.setHeader('Content-Type', path.endsWith('js') ? 'text/javascript' : 'text/css')
    return res.end(ui ? readFileSync(join(ui,path.slice(1))) :
      path.endsWith('js') ? `window.charts = async data => {
        const c=document.createElement('canvas')
        c.width=1080
        c.height=540
        document.querySelector('#line').replaceChildren(c)
        const ctx=c.getContext('2d')
        ctx.fillStyle='#3743db'
        data.scores.forEach((score,i)=>ctx.fillRect(78+80*i,Math.round(540-4.8*score)-2,5,5))
      }` : '')
  }
  res.setHeader('Content-Type','text/html; charset=utf-8')
  if (path === '/stale') {
    staleLoads++
    return res.end('<b>Chart</b><script>window.ready="current";onbeforeprint=()=>window.ready="changed"</script>')
  }
  res.end(path === '/' ? dashboardHTML() : '<title>Fixture</title><b onclick="document.title=&quot;clicked&quot;">ready</b>')
})
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve))
const url = 'http://127.0.0.1:'+server.address().port
try {
  await assert.rejects(openBrowserJob(chromium,{http3:true}),/explicitly/)
  await assert.rejects(openBrowserJob(chromium,{engine:'chromium',clientCertificates:[{origin:url}]}),/HTTPS/)
  const engines = process.env.CYCLOPS_BIN ? ['cyclops','chromium'] : ['chromium']
  for (const engine of engines) {
    const job = await openBrowserJob(chromium,engine === 'cyclops' ? {engine} : {engine,executablePath})
    try {
      const {page} = job
      await page.goto(url+'/probe')
      assert.equal(await page.title(),'Fixture')
      console.log('ok   isolated job',engine, page.context().browser().version())
      if (engine !== 'chromium') continue
      const other = url.replace('127.0.0.1','localhost')+'/embedded'
      await page.evaluate(src=>new Promise(resolve=>{
        const frame=document.createElement('iframe')
        frame.onload=()=>resolve()
        frame.src=src
        document.body.append(frame)
      }),other)
      const cdp=await page.context().newCDPSession(page)
      const {targetInfos}=await cdp.send('Target.getTargets')
      assert.ok(targetInfos.some(t=>t.type==='iframe' && t.url===other),'out-of-process frame')
      console.log('ok   cross-site frame has its own target')
      const results = await page.evaluate(async () => {
        const canvas=document.createElement('canvas')
        const gl=canvas.getContext('webgl2')
        const pixel=new Uint8Array(4)
        if (gl) {
          gl.clearColor(1,0,0,1)
          gl.clear(gl.COLOR_BUFFER_BIT)
          gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
        }
        const audio=new OfflineAudioContext(1,256,44100)
        const rendered=await audio.startRendering()
        const video=document.createElement('video')
        video.muted=true
        const source=document.createElement('canvas')
        source.width=8
        source.height=8
        video.srcObject=source.captureStream(10)
        const frame=new Promise(resolve=>video.requestVideoFrameCallback(()=>resolve(video.videoWidth)))
        source.getContext('2d').fillRect(0,0,8,8)
        const width=await Promise.race([video.play().then(()=>frame),new Promise(resolve=>setTimeout(()=>resolve(0),3000))])
        video.srcObject.getTracks().forEach(track=>track.stop())
        // (import "m" "f" (func (result i32))) (func (export "run") (result i32) call 0)
        const bytes=new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,127,2,7,1,1,109,1,102,0,0,3,2,1,0,
          7,7,1,3,114,117,110,0,1,10,6,1,4,0,16,0,11])
        const {instance}=await WebAssembly.instantiate(bytes,{m:{f:new WebAssembly.Suspending(async()=>42)}})
        return {webgl:[...pixel],audio:rendered.length,video:width,jspi:await WebAssembly.promising(instance.exports.run)(),
          temporal:Temporal.PlainDate.from('2024-02-28').add({days:1}).day}
      })
      console.log(results)
      assert.deepEqual(results,{webgl:[255,0,0,255],audio:256,video:8,jspi:42,temporal:29})
    } finally { await job.close() }
  }
  for (const engine of engines) {
    const driver = await startWebDriver(chromium, {maxSessions:1,engine,...(engine==='chromium' && {executablePath})})
    try {
      const call = async (method,path,body,status=200) => {
        const res=await fetch(driver.url+path,{method,headers:{'content-type':'application/json'},body:JSON.stringify(body)})
        const {value}=await res.json()
        assert.equal(res.status,status,path+' '+JSON.stringify(value).slice(0,180))
        return value
      }
      assert.equal((await call('GET','/status')).ready,true)
      assert.equal((await fetch(driver.url+'/status',{headers:{Origin:url}})).status,403)
      const {sessionId}=await call('POST','/session',{capabilities:{alwaysMatch:{browserName:engine==='chromium'?'chrome':'cyclops'}}})
      const path='/session/'+sessionId
      assert.equal((await call('GET','/status')).ready,false)
      await call('POST',path+'/url',{url:'file:///test'},400)
      await call('POST',path+'/url',{url:url+'/probe'})
      assert.equal(await call('GET',path+'/title'),'Fixture')
      const [id]=Object.values(await call('POST',path+'/element',{using:'css selector',value:'b'}))
      assert.equal(await call('GET',path+'/element/'+id+'/text'),'ready')
      await call('POST',path+'/element/'+id+'/click',{})
      assert.equal(await call('GET',path+'/title'),'clicked')
      const pdf=Buffer.from(await call('POST',path+'/print',{}),'base64')
      assert.equal(pdf.subarray(0,5).toString(),'%PDF-')
      assert.equal(Buffer.from(await call('GET',path+'/screenshot'),'base64').readUInt32BE(),0x89504e47)
      await call('DELETE',path)
      await call('GET',path+'/title',undefined,404)
      console.log('ok   WebDriver',engine)
    } finally { await driver.close() }
  }
  await assert.rejects(printVectorReport(chromium,{url:url+'/stale',ready:'b',version:'current',executablePath}),/changed during print/)
  assert.equal(staleLoads,1)
  console.log('ok   rejected a changed version without replay')
  await Promise.all([7,8].map(async id=>{
    const {pdf,protocol}=await printVectorReport(chromium,{url:url+'/?'+id,ready:'#revision',
      version:reportData(id).version,executablePath,http3:true})
    assert.equal(protocol,'http/1.1')
    assert.equal(pdf.subarray(0,5).toString(),'%PDF-')
    assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,3)
    assert.ok(pdf.includes('/Font'))
    if (process.env.VERIFY_PDF === '1') {
      const run = (tool,args)=>execFileSync(tool,args,{input:pdf,encoding:'utf8'})
      const pages=run('pdftotext',['-layout','-','-']).split('\f').filter(s=>s.trim())
      const data=reportData(id)
      assert.equal(pages.length,3)
      assert.ok(pages.every(p=>p.includes(data.version)))
      assert.ok(pages[0].includes('Báo cáo học tập'))
      assert.ok(data.rows.every((row,i)=>pages[1+Math.floor(i/20)].includes(row)))
      const fonts=run('pdffonts',['-']).trim().split('\n').slice(2)
      assert.ok(fonts.length && fonts.every(f=>/yes\s+yes\s+yes/.test(f)))
      console.log('ok  ',data.version,'40 rows and embedded Unicode fonts')
    }
    if (process.env.REPORT_DIR) writeFileSync(join(process.env.REPORT_DIR,id+'.pdf'),pdf)
    console.log('ok   report',id,pdf.length,'bytes, three pages',ui?'with application charts':'with fixture')
  }))
} finally {
  server.close()
}
