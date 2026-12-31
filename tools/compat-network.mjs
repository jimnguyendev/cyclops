// Launched only by compat-network.py. No system trust store changes.
import {createServer} from 'node:https'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {printVectorReport} from '../packaging/session.mjs'

const [directory,port]=process.argv.slice(2)
const read = file=>readFileSync(join(directory,file))
let hits=0
const server=createServer({cert:read('localhost.crt'),key:read('localhost.key'),ca:read('test-ca.crt'),
  requestCert:true,rejectUnauthorized:true},(req,res)=>{
  if (!req.socket.authorized || req.socket.getPeerCertificate().subject.CN!=='client')
    return res.writeHead(403).end()
  hits++
  if(req.url==='/report.js') return res.writeHead(200,{'Content-Type':'text/javascript'}).end('window.ready="verified"')
  res.setHeader('Content-Type','text/html')
  res.end('<b>verified</b><script src="/report.js"></script>')
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
try {
  const origin='https://localhost:'+server.address().port
  const creds={origin,ca:read("test-ca.crt"),cert:read("client.crt"),key:read("client.key")}
  const base={url:origin+"/",ready:"b",version:"verified",timeout:4000}
  const report=await printVectorReport({...base,clientCertificates:[creds]})
  assert.equal(hits,2)
  await assert.rejects(printVectorReport({...base,clientCertificates:[{...creds,origin:"https://example.org"}]}),/Unsupported/)
  await assert.rejects(printVectorReport({...base,clientCertificates:[{...creds,cert:read("localhost.crt"),key:read("localhost.key")}]}))
  assert.equal(hits,2)
  assert.ok(report.pdf.length>1000)
  console.log('ok   server verified client certificate')
} finally {
  server.close()
}
const http3={bin:process.env.CYCLOPS_H3_BIN,caFile:join(directory,'test-ca.crt')}
const result=await printVectorReport({url:'https://localhost:'+port+'/',ready:'b',version:'h3',http3})
assert.equal(result.protocol,'h3')
assert.ok(result.pdf.length>1000)
await assert.rejects(printVectorReport({url:'https://localhost:'+port+'/',ready:'b',version:'h3',
  http3:{...http3,caFile:join(directory,'client.crt')},timeout:4000}))
console.log('ok   native HTTP/3 over QUIC and untrusted CA rejection')
