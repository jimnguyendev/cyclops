// Launched only by compat-network.py. No system trust store changes.
import {createServer} from 'node:https'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash, X509Certificate} from 'node:crypto'
import assert from 'node:assert/strict'
import {printVectorReport} from '../packaging/session.mjs'

const {chromium} = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core')
const [directory,port]=process.argv.slice(2)
const read = file=>readFileSync(join(directory,file))
const executablePath=process.env.CHROME || undefined
const server=createServer({cert:read('localhost.crt'),key:read('localhost.key'),ca:read('test-ca.crt'),
  requestCert:true,rejectUnauthorized:true},(req,res)=>{
  if (!req.socket.authorized || req.socket.getPeerCertificate().subject.CN!=='client')
    return res.writeHead(403).end()
  res.setHeader('Content-Type','text/html')
  res.end('<b>verified</b><script>window.ready="verified"</script>')
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
try {
  const origin='https://localhost:'+server.address().port
  const report = await printVectorReport(chromium,{url:origin+'/',ready:'b',version:'verified',executablePath,
    clientCertificates:[{origin,cert:read('client.crt'),key:read('client.key')}]})
  assert.ok(report.pdf.length>1000)
  console.log('ok   server verified client certificate')
} finally {
  server.close()
}
// A UDP-only server has no TCP Alt-Svc bootstrap. Pin only this ephemeral
// test key and send this one localhost origin directly over QUIC.
const spki=new X509Certificate(read('localhost.crt')).publicKey.export({type:'spki',format:'der'})
const pin=createHash('sha256').update(spki).digest('base64')
const local={launch:opts=>chromium.launch({...opts,args:[...opts.args,
  '--ignore-certificate-errors-spki-list='+pin,'--origin-to-force-quic-on=localhost:'+port,
  '--host-resolver-rules=MAP localhost 127.0.0.1']})}
const result=await printVectorReport(local,{url:'https://localhost:'+port+'/',ready:'b',version:'h3',executablePath,http3:true})
assert.equal(result.protocol,'h3')
console.log('ok   HTTP/3 document over QUIC')
