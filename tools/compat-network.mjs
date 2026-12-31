// Launched only by compat-network.py. No system trust store changes.
import {promisify} from 'node:util'
import {execFile} from 'node:child_process'
import {createServer} from 'node:https'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {printVectorReport} from '../packaging/session.mjs'

const [directory,port,securePort]=process.argv.slice(2)
const read = file=>readFileSync(join(directory,file))
const cli=promisify(execFile)
const native=(url,flags,output=['--eval','window.ready'],root='test-ca.crt')=>
  cli(process.env.CYCLOPS_BIN,['fetch',url,'--proxy','direct','--timeout','4500',
    '--ca-file',join(directory,root),...flags,...output],{timeout:10000})
const identity=['--client-cert',join(directory,'client.crt'),'--client-key',join(directory,'client.key')]
const pdf=join(directory,'report.pdf')
let hits=0, foreignHits=0
const other=createServer({cert:read('localhost.crt'),key:read('localhost.key'),ca:read('test-ca.crt'),
  requestCert:true,rejectUnauthorized:false},(req,res)=>{
  foreignHits++
  res.setHeader('Content-Type','text/javascript')
  res.end('window.leak=true')
})
await new Promise(resolve=>other.listen(0,'127.0.0.1',resolve))
const server=createServer({cert:read('localhost.crt'),key:read('localhost.key'),ca:read('test-ca.crt'),
  requestCert:true,rejectUnauthorized:true},(req,res)=>{
  if (!req.socket.authorized || req.socket.getPeerCertificate().subject.CN!=='client')
    return res.writeHead(403).end()
  hits++
  if(req.url==='/redirect') return res.writeHead(302,{Location:'/report.js'}).end()
  if(req.url==='/foreign') return res.writeHead(200,{'Content-Type':'text/html'}).end(
    '<script src="https://localhost:'+other.address().port+'/private.js"></script><script>window.ready=window.leak?"loaded":"blocked"</script>')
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
  const start=hits
  assert.match((await native(origin+'/',identity)).stdout,/verified/)
  assert.equal(hits,start+2)
  await native(origin+'/',identity,['--pdf',pdf])
  assert.ok(read('report.pdf').subarray(0,5).equals(Buffer.from('%PDF-')))
  assert.equal(hits,start+4)
  await assert.rejects(native(origin+'/',identity.concat('--block-private-networks')))
  await assert.rejects(native(origin+'/',identity.slice(0,2)))
  await assert.rejects(native(origin+'/',identity,undefined,'client.crt'))
  await assert.rejects(native(origin+'/',identity.concat('--http3')))
  assert.equal(hits,start+4)
  await assert.rejects(native(origin+'/redirect',identity))
  assert.equal(hits,start+5)
  assert.match((await native(origin+'/foreign',identity)).stdout,/blocked/)
  assert.equal(foreignHits,0)
  assert.equal(hits,start+6)
  console.log('ok   client credentials restricted to one origin and no redirect replay')
  console.log('ok   in-process mTLS document, script, PDF, private address filtering and no downgrade')
} finally {
  server.close()
  other.close()
}
const http3={bin:process.env.CYCLOPS_H3_BIN,caFile:join(directory,'test-ca.crt')}
const result=await printVectorReport({url:'https://localhost:'+port+'/',ready:'b',version:'h3',http3})
assert.equal(result.protocol,'h3')
assert.ok(result.pdf.length>1000)
await assert.rejects(printVectorReport({url:'https://localhost:'+port+'/',ready:'b',version:'h3',
  http3:{...http3,caFile:join(directory,'client.crt')},timeout:4000}))
console.log('ok   native HTTP/3 over QUIC and untrusted CA rejection')
const origin='https://localhost:'+port+'/'
assert.match((await native(origin,['--http3'])).stdout,/h3/)
await native(origin,['--http3'],['--pdf',join(directory,'quic.pdf')])
assert.equal(read('quic.pdf').subarray(0,5).toString(),'%PDF-')
await assert.rejects(native(origin,['--http3'],undefined,'client.crt'))
await assert.rejects(native(origin,['--http3','--block-private-networks']))
console.log('ok   in-process HTTP/3, PDF, CA verification and private address filtering')
const protectedOrigin='https://localhost:'+securePort+'/'
assert.match((await native(protectedOrigin,['--http3',...identity])).stdout,/h3/)
await assert.rejects(native(protectedOrigin,['--http3']))
console.log('ok   HTTP/3 client certificate accepted, anonymous QUIC request rejected')
