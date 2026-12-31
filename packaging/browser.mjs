// A job owns a single Cyclops process. No alternate executable or replay.
import {transportFor,interceptReads} from './transport.mjs'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {setTimeout as pause} from 'node:timers/promises'

export function checkOptions(options) {
  const {engine='cyclops',timeout=15000}=options
  if (engine!=='cyclops' || ['chrome','executablePath'].some(k=>options[k]!==undefined))
    throw Error('Unsupported option for native Cyclops')
  if (!Number.isSafeInteger(timeout) || timeout<1 || timeout>2**31-1) throw Error('Invalid timeout')
  return transportFor(options)
}

function connect(endpoint,timeout) {
  return new Promise((resolve,reject)=>{
    const socket=new WebSocket(endpoint)
    const pending=new Map(), listeners=new Map()
    const close=()=>socket.close()
    let next=0
    const timer=setTimeout(()=>{reject(Error('Cyclops connection timeout'));close()},timeout)
    function send(method,params={},sessionId) {
      return new Promise((yes,no)=>{
        if (socket.readyState!==WebSocket.OPEN) return no(Error('Cyclops disconnected'))
        const id=++next
        const json=JSON.stringify({id,method,params,sessionId})
        const timer=setTimeout(()=>{pending.delete(id); no(Error('Timed out waiting for '+method))},timeout)
        pending.set(id,{yes,no,timer})
        socket.send(json)
      })
    }
    socket.onmessage=({data})=>{
      let message
      try {message=JSON.parse(data)} catch {close();return}
      const {id,method,params,sessionId,error,result}=message
      if (id===undefined) return listeners.get(sessionId)?.(method,params)
      const waiter=pending.get(id)
      if (!waiter) return
      clearTimeout(waiter.timer)
      pending.delete(id)
      if (error) waiter.no(Error(error.message))
      else waiter.yes(result)
    }
    socket.onopen=()=>{clearTimeout(timer);resolve({send,listeners,close})}
    socket.onerror=socket.onclose=()=>{
      clearTimeout(timer)
      const error=Error('Cyclops disconnected')
      reject(error)
      for(const w of pending.values()){clearTimeout(w.timer);w.no(error)}
      pending.clear()
    }
  })
}

async function openPage(client,timeout,transport,signal) {
  const {targetId}=await client.send('Target.createTarget',{url:'about:blank'})
  const {sessionId}=await client.send('Target.attachToTarget',{targetId,flatten:true})
  const send=(method,args)=>client.send(method,args,sessionId)
  const reads=transport && interceptReads(transport,send,signal)
  let current='about:blank',response,loaded=false
  client.listeners.set(sessionId,(method,p)=>{
    if (method==='Fetch.requestPaused' && reads) return reads.pause(p)
    if (method==='Page.frameNavigated' && !p.frame.parentId) current=p.frame.url
    if (method==='Page.navigatedWithinDocument') {current=p.url;loaded=true}
    if (method==='Network.responseReceived' && p.type==='Document') response=p.response
    if (method==='Page.loadEventFired') loaded=true
  })
  await send('Page.enable')
  await send('Network.enable')
  if(reads) await send('Fetch.enable')
  async function evaluate(fn,arg) {
    const expression=typeof fn==='function'? '('+fn+')('+JSON.stringify(arg)+')' : fn
    const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true})
    if(r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'Evaluation failed')
    return r.result.value
  }
  async function waitFor(test) {
    const deadline=performance.now()+timeout
    while(!await test()) {
      if (performance.now()>=deadline) throw Object.assign(Error('Cyclops readiness timeout'),{name:'TimeoutError'})
      await pause(15)
    }
  }
  const visible=selector=>evaluate(s=>{
    const e=document.querySelector(s)
    if (!e) return false
    const rect=e.getBoundingClientRect(),style=getComputedStyle(e)
    return rect.width>0 && rect.height>0 && style.visibility==='visible'
  },selector)
  async function element(selector) {
    const {result,exceptionDetails}=await send('Runtime.evaluate',{expression:'document.querySelector('+JSON.stringify(selector)+')'})
    if (exceptionDetails) throw Error('Invalid selector')
    if (!result.objectId) return null
    const call=async fn=>{
      const reply=await send('Runtime.callFunctionOn',{objectId:result.objectId,functionDeclaration:'function(){return ('+fn+')(this)}',returnByValue:true})
      if (reply.exceptionDetails) throw Error('Element unavailable')
      return reply.result.value
    }
    return {evaluate:call,innerText:()=>call(e=>e.innerText),async click(){
      const pos=await call(e=>{
        e.scrollIntoView({block:'center'})
        const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2
        return r.width && r.height && e.contains(document.elementFromPoint(x,y)) ? {x,y}:null
      })
      if(!pos) throw Error('Element not interactable')
      for (const type of ['mousePressed','mouseReleased'])
        await send('Input.dispatchMouseEvent',{type,...pos,button:'left',clickCount:1})
    }}
  }
  return {
    send,evaluate,waitFor,visible,element,url:()=>current,
    async goto(url){
      loaded=false
      response=undefined
      const nav=await send('Page.navigate',{url})
      if (nav.errorText) throw Error(nav.errorText)
      await waitFor(()=>loaded)
      current=await evaluate(()=>location.href)
      if(reads) return {...response,protocol:await reads.verify()}
      return response
    },
    title:()=>evaluate(()=>document.title),content:()=>evaluate(()=>document.documentElement.outerHTML),
    async screenshot(){return Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64')},
    async pdf(options){
      if(reads) await reads.verify()
      const result=await send('Page.printToPDF',options)
      if(reads) await reads.verify()
      return Buffer.from(result.data,'base64')
    },
    async close(){client.listeners.delete(sessionId);await client.send('Target.closeTarget',{targetId})},
  }
}

export async function openBrowserJob(options={}) {
  const transport=checkOptions(options)
  const controller=new AbortController()
  const {bin=process.env.CYCLOPS_BIN || 'cyclops',timeout=15000}=options
  const env=Object.fromEntries(['PATH','HOME','LANG','TMPDIR','XDG_RUNTIME_DIR'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
  const child=spawn(bin,['serve','--port','0'],{stdio:['ignore','ignore','pipe'],env})
  let client,closing
  const close=()=>closing??=(async()=>{
    controller.abort()
    client?.close()
    if (child.pid && child.exitCode===null && child.signalCode===null) {
      const exited=new Promise(resolve=>child.once('exit',resolve))
      child.kill()
      const timer=setTimeout(()=>child.kill('SIGKILL'),2000)
      await exited
      clearTimeout(timer)
    }
  })()
  try {
    const endpoint=await new Promise((resolve,reject)=>{
      const lines=createInterface({input:child.stderr})
      const timer=setTimeout(()=>reject(Error('Cyclops startup timeout')),timeout)
      child.once('error',error=>{clearTimeout(timer);reject(error)})
      lines.on('line',line=>{
        const m=line.match(/ws:\/\/127\.0\.0\.1:\d+\/\S+/)
        if(m){clearTimeout(timer);resolve(m[0])}
      })
      lines.once('close',()=>{clearTimeout(timer);reject(Error('Cyclops exited before connecting'))})
    })
    client=await connect(endpoint,timeout)
    const {product}=await client.send('Browser.getVersion')
    const version=product.match(/Cyclops\/(\S+)/)?.[1]
    if(!version) throw Error('Expected a native Cyclops server')
    const newPage=()=>openPage(client,timeout,transport,controller.signal)
    return {engine:'cyclops',pid:child.pid,version,endpoint,page:await newPage(),newPage,close}
  } catch(error) {
    await close()
    throw error
  }
}
