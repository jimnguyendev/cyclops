// Optional read-only transports for a trusted single-origin report. Page JS
// never supplies an executable, trust store, certificate or private key.
import {execFile} from 'node:child_process'
import {lookup} from 'node:dns/promises'
import {get} from 'node:https'

const limit=16*1024*1024
const invalid=()=>{throw Error('Unsupported option for native Cyclops report transport')}
const pem=v=>Buffer.isBuffer(v) && v.length>0 && v.length<=1024*1024
export function transportFor(options) {
  const {http3,clientCertificates,url,timeout=15000}=options
  if(http3===undefined && clientCertificates===undefined) return
  if(!url || (http3!==undefined && clientCertificates!==undefined)) invalid()
  const site=new URL(url)
  if(site.protocol!=='https:' || site.username || site.password) invalid()
  let fetch
  if(http3!==undefined){
    if(typeof http3?.bin!=='string' || !http3.bin.startsWith('/') ||
       http3.caFile!==undefined && typeof http3.caFile!=='string' ||
       Object.keys(http3).some(k=>!['bin','caFile'].includes(k))) invalid()
    const {bin,caFile=''}=http3
    fetch=(u,signal)=>overQuic(u,signal,timeout,bin,caFile)
  }else{
    if(!Array.isArray(clientCertificates) || clientCertificates.length!==1) invalid()
    const credentials=clientCertificates[0]
    if(credentials?.origin!==site.origin || !pem(credentials.cert) || !pem(credentials.key) ||
       credentials.ca!==undefined && !pem(credentials.ca) ||
       Object.keys(credentials).some(k=>!['origin','cert','key','ca'].includes(k))) invalid()
    const {cert,key,ca}=credentials
    fetch=(u,signal)=>overTls(u,signal,timeout,{cert,key,ca})
  }
  return async (request,signal)=>{
    const u=new URL(request.url)
    if(u.origin!==site.origin || u.username || u.password || request.method!=='GET' || request.hasPostData)
      throw Error('Expected a same-origin report GET')
    const result=await fetch(u,signal)
    if(result.status<200 || result.status>=300 ||
        result.headers.some(([k,v])=>k==='content-encoding' && v!=='identity'))
      throw Error('Expected uncompressed successful response')
    return result
  }
}

function overTls(u,signal,timeout,credentials) {
  return new Promise((resolve,reject)=>{
    const request=get(u,{...credentials,signal,agent:false,rejectUnauthorized:true,
      headers:{'Accept-Encoding':'identity'}},res=>{
      const parts=[]
      let length=0
      res.on('error',reject)
      res.on('data',data=>{
        length+=data.length
        if(length>limit) return res.destroy(Error('Report response too large'))
        parts.push(data)
      })
      res.on('end',()=>{
        const headers=[]
        for(let i=0;i<res.rawHeaders.length;i+=2) headers.push([res.rawHeaders[i].toLowerCase(),res.rawHeaders[i+1]])
        resolve({status:res.statusCode,protocol:'http/'+res.httpVersion,headers,body:Buffer.concat(parts)})
      })
    })
    const timer=setTimeout(()=>request.destroy(Error('TLS report timeout')),timeout)
    request.once('close',()=>clearTimeout(timer))
    request.once('error',reject)
  })
}

async function overQuic(u,signal,timeout,bin,caFile) {
  const {address}=await lookup(u.hostname,{family:4})
  signal.throwIfAborted()
  const raw=await new Promise((resolve,reject)=>{
    const child=execFile(bin,[u.hostname,u.port||'443',address,caFile],
      {timeout,signal,maxBuffer:limit+65536,encoding:'buffer',env:{}},
      (err,out)=>err?reject(Error('HTTP/3 request failed')):resolve(out))
    child.stdin.on('error',reject)
    child.stdin.end(u.pathname+u.search)
  })
  const split=raw.indexOf('\n\n')
  if(split<3 || split>65536 || raw.length-split-2>limit) throw Error('Invalid HTTP/3 response')
  const [status,...lines]=raw.subarray(0,split).toString('latin1').split('\n')
  if(!/^\d{3}$/.test(status)) throw Error('Invalid HTTP/3 status')
  const headers=lines.map(line=>{
    const i=line.indexOf(':')
    if(i<1) throw Error('Invalid HTTP/3 header')
    return [line.slice(0,i).toLowerCase(),line.slice(i+1)]
  })
  return {status:Number(status),protocol:'h3',headers,body:raw.subarray(split+2)}
}

export function interceptReads(transport,send,signal) {
  let active=0
  const pending=new Set()
  let failed=false
  let protocol
  async function fulfill({requestId,request,resourceType}){
    try {
      if(++active>8) throw Error('Too many concurrent report resources')
      const result=await transport(request,signal)
      if(resourceType==='Document') protocol=result.protocol
      const responseHeaders=result.headers.filter(([k])=>!['transfer-encoding','connection','set-cookie','keep-alive'].includes(k))
        .map(([name,value])=>({name,value}))
      await send('Fetch.fulfillRequest',{requestId,responseCode:result.status,responseHeaders,body:result.body.toString('base64')})
    } catch {
      failed=true
      await send('Fetch.failRequest',{requestId,errorReason:'Failed'}).catch(()=>{})
    } finally {active--}
  }
  return {
    pause(event){
      const running=fulfill(event)
      pending.add(running)
      running.finally(()=>pending.delete(running))
    },
    async verify(){
      await Promise.all(pending)
      if(failed || !protocol) throw Error('Native report transport failed')
      return protocol
    },
  }
}
