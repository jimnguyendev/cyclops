// Native renderer and engine checks. No network, user accounts or GPU.
import assert from 'node:assert/strict'
import {openBrowserJob} from '../packaging/browser.mjs'

const job=await openBrowserJob({bin:process.env.CYCLOPS ?? process.env.CYCLOPS_BIN})
try {
  const {page}=job
  const result=await page.evaluate(async()=>{
    const c=document.createElement('canvas')
    c.width=c.height=32
    const g=c.getContext('webgl2')
    if(!g || c.getContext('2d')) throw Error('Unexpected context')
    g.clearColor(1,0,0,1)
    g.clear(g.COLOR_BUFFER_BIT)
    const pixel=(x,y)=>{
      const bytes=new Uint8Array(4)
      g.readPixels(x,y,1,1,g.RGBA,g.UNSIGNED_BYTE,bytes)
      return [...bytes]
    }
    const before=pixel(16,16)
    const program=g.createProgram()
    for (const [type,body] of [
      [g.VERTEX_SHADER,'in vec2 pt; void main(){gl_Position=vec4(pt,0.,1.);}'],
      [g.FRAGMENT_SHADER,'precision highp float; out vec4 color; void main(){color=vec4(0.,1.,0.,1.);}']
    ]){
      const shader=g.createShader(type)
      g.shaderSource(shader,'#version 300 es\n'+body)
      g.compileShader(shader)
      if(!g.getShaderParameter(shader,g.COMPILE_STATUS)) throw Error(g.getShaderInfoLog(shader))
      g.attachShader(program,shader)
    }
    g.linkProgram(program)
    if(!g.getProgramParameter(program,g.LINK_STATUS)) throw Error(g.getProgramInfoLog(program))
    g.useProgram(program)
    const loc=g.getAttribLocation(program,'pt')
    g.bindBuffer(g.ARRAY_BUFFER,g.createBuffer())
    g.bufferData(g.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,0,1]),g.STATIC_DRAW)
    g.enableVertexAttribArray(loc)
    g.vertexAttribPointer(loc,2,g.FLOAT,false,0,0)
    g.drawArrays(g.TRIANGLES,0,3)
    return [before,pixel(16,16),pixel(0,31),g.getError()]
  })
  assert.deepEqual(result,[[255,0,0,255],[0,255,0,255],[255,0,0,255],0])
  console.log('ok   software WebGL compiled GLSL, rasterized and read back the triangle')
  assert.deepEqual(await page.evaluate(()=>{
    const c=document.createElement('canvas')
    const gl=c.getContext('webgl')
    const buffer=gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
    const wasBuffer=gl.isBuffer(buffer)
    c.width=100
    const bound=gl.getParameter(gl.ARRAY_BUFFER_BINDING)
    return [wasBuffer,gl.isBuffer(buffer),bound===buffer,gl.drawingBufferWidth,gl.getError()]
  }),[true,true,true,100,0])
  console.log('ok   kept WebGL resources and bindings across resize')
  assert.deepEqual(await page.evaluate(()=>{
    const d=Temporal.PlainDate.from('2024-02-28')
    return [d.add({days:1}).toString(),d.subtract({months:2}).toString(),d.dayOfWeek,d.daysInMonth]
  }),['2024-02-29','2023-12-28',3,29])
  console.log('ok   ISO PlainDate')
  const signal=await page.evaluate(async()=>{
    const audio=new OfflineAudioContext(1,16,8000)
    const buf=audio.createBuffer(2,4,8000)
    buf.getChannelData(0).set([0,1,0,-1])
    const source=audio.createBufferSource()
    source.buffer=buf
    source.connect(audio.destination)
    source.start(2/8000)
    return Array.from((await audio.startRendering()).getChannelData(0).slice(0,7))
  })
  assert.deepEqual(signal,[0,0,0,.5,0,-.5,0])
  console.log('ok   offline PCM start offset and stereo downmix')
  const frame=await page.evaluate(async()=>{
    const v=document.createElement('video')
    const c=document.createElement('canvas')
    c.width=c.height=8
    const ctx=c.getContext('2d')
    ctx.fillStyle='#007fff'
    ctx.fillRect(0,0,8,8)
    v.srcObject=c.captureStream(20)
    const shown=new Promise(resolve=>v.requestVideoFrameCallback((now,meta)=>resolve(meta)))
    await v.play()
    const meta=await shown
    const out=document.createElement('canvas').getContext('2d')
    out.drawImage(v,0,0)
    v.srcObject.getTracks()[0].stop()
    return [meta.width,meta.height,...out.getImageData(2,2,1,1).data]
  })
  assert.deepEqual(frame,[8,8,0,127,255,255])
  console.log('ok   canvas stream to video and 2D readback')
  const tabs=[page,await job.newPage()]
  await Promise.all(tabs.map(async tab=>{
    await tab.evaluate(async()=>{
      const bytes=new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,127,2,7,1,1,109,1,102,0,0,3,2,1,0,7,7,1,3,114,117,110,0,1,10,6,1,4,0,16,0,11])
      const {instance}=await WebAssembly.instantiate(bytes,{m:{f:new WebAssembly.Suspending(()=>new Promise(resolve=>setTimeout(()=>resolve(23),40)))}})
      globalThis.batch=Promise.all(Array.from({length:10},WebAssembly.promising(instance.exports.run)))
    })
    await tab.send('HeapProfiler.collectGarbage')
    assert.deepEqual(await tab.evaluate(()=>batch),Array(10).fill(23))
  }))
  console.log('ok   20 suspended Wasm calls across two tabs')
} finally {await job.close()}
