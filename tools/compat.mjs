// Native reports and WebDriver. Only Node and the Cyclops binary are needed.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {execFileSync} from 'node:child_process'
import {readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {openBrowserJob, openDashboardSites, printVectorReport, startWebDriver} from '../packaging/session.mjs'
import {dashboardHTML, reportData} from './tasks/dashboard.mjs'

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
        // Keep the backing store at 540 px for sampling. Match the dashboard's
        // displayed height so print layout keeps the chart on the cover.
        c.style.cssText='display:block;width:1080px;height:270px'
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
  const engine='cyclops'
  const mirror=createServer(server.listeners('request')[0])
  await new Promise(resolve=>mirror.listen(0,'127.0.0.1',resolve))
  const other='http://127.0.0.1:'+mirror.address().port
  try {
    const jobs=await openDashboardSites([{url,maxReports:1},{url:other}])
    try {
      const initial=jobs.processes()
      assert.equal(initial.size,2)
      assert.notEqual(initial.get(url),initial.get(other))
      const revision=id=>({id,version:reportData(id).version})
      const reports=await Promise.all([jobs.print(url,revision(1)),jobs.print(other,revision(2))])
      assert.ok(reports.every(r=>r.pdf.includes('/Subtype /Form')))
      await jobs.print(url,revision(3))
      assert.notEqual(initial.get(url),jobs.processes().get(url))
      assert.equal(initial.get(other),jobs.processes().get(other))
      await assert.rejects(jobs.print(other,{id:4,version:'stale'}),/revision/)
      assert.equal(jobs.processes().has(other),false)
      await jobs.print(url,revision(5))
    } finally {await jobs.close()}
    assert.equal(jobs.processes().size,0)
    console.log('ok   distinct site processes, rotation and failure isolation')
  } finally {mirror.close()}

  await assert.rejects(openBrowserJob({engine:'chromium'}),/Unsupported/)
  {
    const driver=await startWebDriver({maxSessions:1})
    try {
      const call = async (method,path,body,status=200) => {
        const res=await fetch(driver.url+path,{method,headers:{'content-type':'application/json'},body:JSON.stringify(body)})
        const {value}=await res.json()
        assert.equal(res.status,status,path+' '+JSON.stringify(value).slice(0,180))
        return value
      }
      assert.equal((await call('GET','/status')).ready,true)
      assert.equal((await fetch(driver.url+'/status',{headers:{Origin:url}})).status,403)
      const {sessionId}=await call('POST','/session',{capabilities:{alwaysMatch:{browserName:engine}}})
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
  const job=await openBrowserJob()
  try {
    const {page}=job
    await page.evaluate(()=>{
      document.body.innerHTML='<div style="padding:20px;background:blue;color:white">Native PDF</div>'
    })
    const vector=await page.pdf({vector:true,printBackground:true})
    assert.ok(vector.includes('/Subtype /Form') && !vector.includes('/Subtype /Image'))
    const normal=await page.pdf({printBackground:true})
    assert.ok(normal.includes('/Subtype /Image') && !normal.includes('/Subtype /Form'))
    await page.evaluate(()=>document.querySelector('div').style.boxShadow='2px 2px 10px red')
    const shadow=await page.pdf({vector:true,printBackground:true})
    assert.ok(shadow.includes('/Subtype /Image') && !shadow.includes('/Subtype /Form'))
    console.log('ok   vector glyphs, default raster and native raster for shadows')
  } finally {await job.close()}
  await assert.rejects(printVectorReport({url:url+'/stale',ready:'b',version:'current'}),/changed during print/)
  assert.equal(staleLoads,1)
  console.log('ok   rejected a changed version without replay')
  await Promise.all([7,8].map(async id=>{
    const {pdf,protocol}=await printVectorReport({url:url+'/?'+id,ready:'#revision',
      version:reportData(id).version})
    assert.match(protocol,/http\/1.1/i)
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
      const images=run('pdfimages',['-list','-']).split('\n').slice(2).filter(s=>s.trim())
      assert.ok(pdf.includes('/Subtype /Form'),'expected visible vector glyphs')
      assert.ok(images.every(line=>Number(line.trim().split(/\s+/)[0])===1),'detail pages must stay vector')
      console.log('ok  ',data.version,'40 rows, vector glyphs and tables')
    }
    if (process.env.REPORT_DIR) writeFileSync(join(process.env.REPORT_DIR,id+'.pdf'),pdf)
    console.log('ok   report',id,pdf.length,'bytes, three pages',ui?'with application charts':'with fixture')
  }))
} finally {
  server.close()
}
