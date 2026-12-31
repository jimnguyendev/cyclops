// node tools/export-learning.mjs [weekly.json] [output-parent]
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { exportDashboard } from '../packaging/session.mjs'
import { learningReport } from './tasks/learning.mjs'
import { start, connect } from './client.mjs'

const rasterDpi = Number(process.env.CYCLOPS_PDF_DPI ?? 144)
const input = process.argv[2] ?? new URL('../docs/demo/learning.json',import.meta.url)
const {html,expected} = learningReport(JSON.parse(await readFile(input,'utf8')))
const route = '/'+randomUUID()
const server = createServer((req,res) => {
  if (req.method !== 'GET' || req.url !== route) { res.writeHead(404); return res.end() }
  res.writeHead(200, {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
    'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'"})
  res.end(html)
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
let browser, client
try {
  const url = 'http://127.0.0.1:'+server.address().port+route
  browser = await start('--with-key','--proxy','direct')
  client = await connect(browser.url)
  const tab = await client.page()
  await tab.send('Emulation.setDeviceMetricsOverride',{width:1240,height:876,deviceScaleFactor:1,mobile:false})
  await tab.send('Cyclops.act',{do:'open',url,maxTokens:256})
  const fits = await tab.run(`Array.from(document.querySelectorAll('main,header,.row,section,.skill,footer')).every(e =>
    e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1)`)
  if (!fits) throw Error('Report content exceeds the template')
  const {png,pdf} = await exportDashboard(tab.send,{url,expected,rasterDpi})
  if (png.readUInt32BE(16) !== 1240 || png.readUInt32BE(20) !== 876) throw Error('Dashboard overflow')
  const parent = process.argv[3] ?? tmpdir()
  await mkdir(parent,{recursive:true})
  const dir = await mkdtemp(join(parent,'learning-'))
  for (const [name,data] of Object.entries({'report.html':html,'dashboard.png':png,'report.pdf':pdf}))
    await writeFile(join(dir,name),data,{mode:0o600})
  console.log(dir)
} finally {
  client?.close()
  browser?.child.kill()
  server.close()
}
