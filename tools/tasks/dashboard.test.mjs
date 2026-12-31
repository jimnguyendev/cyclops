import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { exportDashboard } from '../../packaging/session.mjs'
import { learningReport } from './learning.mjs'

const data = JSON.parse(readFileSync(new URL('../../docs/demo/learning.json',import.meta.url)))
const url = 'https://example.org/report'
const expected = ['Lớp B1.02','Tuần 5']
const view = expected.join('\n')+'\n85%'
const png = Buffer.alloc(35)
png.writeUInt32BE(0x89504e47)
const pdf = Buffer.from('%PDF-1.7\n%%EOF\n')

function browser(views) {
  const captures = []
  const send = async method => {
    if (method === 'Cyclops.act') {
      const next = views.shift()
      return typeof next === 'object' ? next : {url,page:{text:next}}
    }
    captures.push(method)
    return {data:(method === 'Page.printToPDF' ? pdf : png).toString('base64')}
  }
  return {send,captures}
}

test('wait for the exact cohort and week, then take both formats on the same tab', async () => {
  const {send,captures} = browser(['Lớp B1.020\nTuần 5',view,view,view])
  assert.deepEqual(await exportDashboard(send,{url,expected}),{png,pdf})
  assert.deepEqual(captures,['Page.captureScreenshot','Page.printToPDF'])
  const single = browser([view,view])
  assert.deepEqual(await exportDashboard(single.send,{url,expected,formats:['pdf']}),{pdf})
  assert.deepEqual(single.captures,['Page.printToPDF'])
})

test('discard partial exports on changes, redirects, clipped reads or a missing report', async () => {
  for (const views of [[view,view+'!'], [view,view,view.replace('85','86')],
    [{url:url+'-other',page:{text:view}}], [view+'\n(more: from=34)'], [{url,isLate:true,page:{text:view}}]]) {
    await assert.rejects(exportDashboard(browser(views).send,{url,expected}),/changed|Incomplete/)
  }
  const wrong = browser(Array(4).fill('Lớp B1.020\nTuần 5'))
  await assert.rejects(exportDashboard(wrong.send,{url,expected,timeout:1}),/requested state/)
  assert.equal(wrong.captures.length,0)
  for (const patch of [{url:'file:///private'}, {expected:[]}, {vector:'false'}, {formats:['png','png']}, {formats:['doc']}])
    await assert.rejects(exportDashboard(assert.fail,{url,expected,...patch}),/Invalid/)
})

test('weekly report computes rates, escapes input, handles zero assignments and year boundaries', () => {
  const {html,expected} = learningReport(data)
  assert.ok(expected.includes('21/12/2026 – 27/12/2026'))
  for (const value of ['85%','91% sĩ số','24 bài tập chưa hoàn thành','Nói · 68/100']) assert.ok(html.includes(value))
  const zero = learningReport({...data,course:'<script>x</script>',assigned:0,completed:0,weekOf:'2026-12-28'})
  assert.ok(zero.html.includes('&lt;script&gt;') && !zero.html.includes('<script>'))
  assert.ok(zero.expected.includes('28/12/2026 – 03/01/2027'))
  assert.ok(!zero.html.includes('NaN') && zero.html.includes('—'))
})

test('reject impossible weekly totals, missing skills and invalid dates', () => {
  for (const patch of [{active:33}, {active:1}, {dailyActive:Array(7).fill(1)}, {completed:161},
    {skills:data.skills.slice(1)}, {weekOf:'2026-12-22'}, {weekOf:'2026-02-30'}])
    assert.throws(()=>learningReport({...data,...patch}),/Invalid/)
})

test('one revision at a time on a warm dashboard, with a post-print revision check', async () => {
  const {createDashboardPrinter} = await import('../../packaging/session.mjs')
  const options = {url, vector:true, rasterDpi:144}
  const job = {id:22, version:'RUN-0022'}
  let prints = 0, checks = 0
  const print = createDashboardPrinter(async (method, params) => {
    if (method === 'Runtime.evaluate') {
      checks++
      assert.ok(params.expression.includes(url))
      assert.ok(params.expression.includes(job.version))
      return {result:{value:checks !== 4}}
    }
    assert.equal(method,'Page.printToPDF')
    assert.equal(params.rasterDpi,144)
    assert.equal(params.vector,true)
    prints++
    return {data:pdf.toString('base64')}
  }, options)
  const first = print(job)
  await assert.rejects(print(job), /busy/)
  assert.deepEqual((await first).pdf,pdf)
  await assert.rejects(print(job), /changed/)
  await assert.rejects(print(job), /retired/)
  assert.equal(prints,2)
  assert.equal(checks,4)
})

test('reject stale updates, invalid DPI and untrusted revision IDs before printing', async () => {
  const {createDashboardPrinter} = await import('../../packaging/session.mjs')
  assert.throws(()=>createDashboardPrinter(assert.fail,{url,rasterDpi:0}),/Invalid/)
  await assert.rejects(exportDashboard(assert.fail,{url,expected,rasterDpi:72}),/Invalid/)
  const print = createDashboardPrinter(async method => {
    assert.equal(method,'Runtime.evaluate')
    return {result:{value:false}}
  },{url})
  await assert.rejects(print({id:'alert(1)',version:'v'}), /Invalid/)
  await assert.rejects(print({id:1,version:'v'}), /Unexpected/)
  await assert.rejects(print({id:2,version:'v2'}), /retired/)
})

test('a batch rotates tabs at its limit, closes on failure and never replays a job', async () => {
  const {openDashboardWorker} = await import('../../packaging/session.mjs')
  let opens = 0, closes = 0, prints = 0
  const open = async () => {
    opens++
    return {
      close: async () => { closes++ },
      send: async method => {
        if (method === 'Runtime.evaluate') return {result:{value:true}}
        if (++prints === 4) throw Error('print failed')
        return {data:pdf.toString('base64')}
      },
    }
  }
  await assert.rejects(openDashboardWorker(open,{url,maxReports:0}), /lifetime/)
  const worker = await openDashboardWorker(open,{url,maxReports:2})
  for (let id=1; id<=3; id++) {
    const result = await worker.print({id,version:'v'+id})
    assert.deepEqual(result.pdf,pdf)
  }
  assert.deepEqual([opens,closes,prints],[2,1,3])
  await assert.rejects(worker.print({id:4,version:'v4'}),/print failed/)
  await assert.rejects(worker.print({id:5,version:'v5'}),/closed/)
  await worker.close()
  assert.deepEqual([opens,closes,prints],[2,2,4])
})

test('reject duplicate origins and non-HTTP process assignments before opening sites',async()=>{
  const {openDashboardSites}=await import('../../packaging/session.mjs')
  await assert.rejects(openDashboardSites([{url},{url:url+'/second'}]),/distinct/)
  await assert.rejects(openDashboardSites([{url:'file:///report'}]),/distinct/)
  await assert.rejects(openDashboardSites([]),/1 to 8/)
})
