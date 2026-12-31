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
  assert.deepEqual(await page.evaluate(()=>{
    const gl=document.createElement('canvas').getContext('webgl2')
    const b=gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER,b)
    gl.bufferData(gl.ARRAY_BUFFER,new Uint16Array([1,21,31,4]),gl.STATIC_DRAW,1,2)
    const out=new Uint16Array([7,7,7,7])
    gl.getBufferSubData(gl.ARRAY_BUFFER,0,out,1,2)
    const s=gl.createSampler()
    gl.samplerParameteri(s,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
    const f=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)
    const q=gl.createQuery()
    gl.beginQuery(gl.ANY_SAMPLES_PASSED,q)
    gl.endQuery(gl.ANY_SAMPLES_PASSED)
    return [[...out],gl.getSamplerParameter(s,gl.TEXTURE_MIN_FILTER),gl.clientWaitSync(f,0,0),
      gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE),gl.getQueryParameter(q,gl.QUERY_RESULT),gl.getError()]
  }),[[7,21,31,7],9728,37146,true,false,0])
  console.log('ok   WebGL2 buffer offsets, sampler, fence and query')
  assert.deepEqual(await page.evaluate(()=>{
    const when=Temporal.Instant.from('2024-03-10T06:59:59.123456789Z')
    return [when.toZonedDateTimeISO('America/New_York').toString(),
      when.add({seconds:1}).toZonedDateTimeISO('America/New_York').toString(),
      Temporal.Instant.from('2026-12-31T19:00:00Z').toZonedDateTimeISO('Asia/Ho_Chi_Minh').toString(),
      new Temporal.Instant(-1n).toString(),Temporal.PlainTime.from('16:15:00.123').toString()]
  }),['2024-03-10T01:59:59.123456789-05:00[America/New_York]',
      '2024-03-10T03:00:00.123456789-04:00[America/New_York]',
      '2027-01-01T02:00:00+07:00[Asia/Ho_Chi_Minh]','1969-12-31T23:59:59.999999999Z','16:15:00.123'])
  console.log('ok   named zones, DST transition and nanosecond timestamps')
  assert.deepEqual(await page.evaluate(async()=>{
    const audio=new OfflineAudioContext(1,4,8000)
    const decode=async s=>[...(await audio.decodeAudioData(Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer)).getChannelData(0)]
    let bad
    try{await audio.decodeAudioData(new ArrayBuffer(16))}catch(e){bad=e.name}
    return [await decode('UklGRiwAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQgAAAAAAABAAMAAAA=='),await decode('ZkxhQ4AAACICQAJAAAANAAANAfQA8AAAAAShwsqBRk8ZXZqvvMBg5Qr6//hkCAAD6gMABHCO6A=='),bad]
  }),[[0,0.5,-0.5,0],[0,0.5,-0.5,0],'EncodingError'])
  console.log('ok   WAV and FLAC integer PCM decode and malformed input')
  const vp8=await page.evaluate(async()=>{
    const data=Uint8Array.from(atob('8AIAnQEqEAAQAABHCIWFiJmEiAICAnWqA/gD+gINTe4A/v1u8//kb+PnRv/I4//8Sp7jieP//EaA'),c=>c.charCodeAt(0))
    let frame
    const decoder=new VideoDecoder({output:f=>frame=f,error:e=>{throw e}})
    decoder.configure({codec:'vp8'})
    decoder.decode(new EncodedVideoChunk({data,type:'key',timestamp:300}))
    await decoder.flush()
    const out=document.createElement('canvas').getContext('2d')
    out.drawImage(frame,0,0)
    const copy=frame.clone()
    frame.close()
    const bytes=new Uint8Array(copy.allocationSize())
    await copy.copyTo(bytes)
    const result=[copy.displayWidth,copy.displayHeight,copy.timestamp,...out.getImageData(8,8,1,1).data,...bytes.slice(0,4)]
    copy.close()
    decoder.close()
    return result
  })
  assert.deepEqual(vp8.slice(0,3),[16,16,300])
  assert.deepEqual(vp8.slice(3,7),vp8.slice(7))
  assert.ok(vp8[3]>245 && vp8[4]<8 && vp8[5]<8 && vp8[6]===255)
  console.log('ok   VP8 keyframe, VideoFrame, canvas output and RGBA readback')
  // Rotated translucent 16x12 swatch from the Blood Browser AVIF tests.
  const avif=await page.evaluate(async s=>{
    const bytes=Uint8Array.from(atob(s),c=>c.charCodeAt(0))
    const img=await createImageBitmap(new Blob([bytes],{type:'image/avif'}))
    const ctx=document.createElement('canvas').getContext('2d')
    ctx.drawImage(img,0,0)
    return [img.width,img.height,...ctx.getImageData(4,4,1,1).data]
  },'AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUEAAAHKbWV0YQAAAAAAAAAoaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAGxpYmF2aWYAAAAADnBpdG0AAAAAAAEAAAAsaWxvYwAAAABEAAACAAEAAAABAAACAAAAAB4AAgAAAAEAAAHyAAAADgAAAEJpaW5mAAAAAAACAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAAAaaW5mZQIAAAAAAgAAYXYwMUFscGhhAAAAABppcmVmAAAAAAAAAA5hdXhsAAIAAQABAAABAGlwcnAAAADXaXBjbwAAABRpc3BlAAAAAAAAABAAAAAMAAAAEHBpeGkAAAAAAwgICAAAAAxhdjFDgSAAAAAAABNjb2xybmNseAABAAIAAIAAAAAoY2xhcAAAAAwAAAABAAAABgAAAAEAAAAAAAAAAf////8AAAABAAAACWlyb3QBAAAACWltaXIBAAAADnBpeGkAAAAAAQgAAAAMYXYxQ4EAHAAAAAA4YXV4QwAAAAB1cm46bXBlZzptcGVnQjpjaWNwOnN5c3RlbXM6YXV4aWxpYXJ5OmFscGhhAAAAACFpcG1hAAAAAAAAAAIAAQcBAoMEhYaHAAIEAQiJCgAAADRtZGF0EgAKBRgM/thUMgMQABMSAAoIOAz+2EBAgCQyEBAAAAAUubjA4xdzJ7F+lsA=')
  // The shared canvas stores premultiplied 8-bit channels. Compare to a
  // PNG round trip at the same alpha rather than straight source bytes.
  const png=await page.evaluate(async()=>{
    const c=document.createElement('canvas')
    const ctx=c.getContext('2d')
    ctx.fillStyle='rgba(255,0,128,0.502)'
    ctx.fillRect(0,0,8,8)
    const bitmap=await createImageBitmap(await new Promise(resolve=>c.toBlob(resolve)))
    ctx.clearRect(0,0,8,8)
    ctx.drawImage(bitmap,0,0)
    return [...ctx.getImageData(4,4,1,1).data]
  })
  assert.deepEqual(png,[255,0,127,128])
  assert.deepEqual(avif,[12,16,...png])
  console.log('ok   rotated AVIF, alpha and image bitmap')
  assert.deepEqual(await page.evaluate(()=>{
    const c=document.createElement('canvas')
    c.width=c.height=2
    const ctx=c.getContext('2d')
    ctx.fillStyle='#36ab71'
    ctx.fillRect(0,0,2,2)
    const g=document.createElement('canvas').getContext('webgl2')
    const texture=g.createTexture()
    g.bindTexture(g.TEXTURE_2D,texture)
    g.texImage2D(g.TEXTURE_2D,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,c)
    g.bindFramebuffer(g.FRAMEBUFFER,g.createFramebuffer())
    g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,texture,0)
    const pixel=new Uint8Array(4)
    g.readPixels(0,0,1,1,g.RGBA,g.UNSIGNED_BYTE,pixel)
    return [...pixel,g.getError()]
  }),[54,171,113,255,0])
  console.log('ok   canvas texture upload and framebuffer readback')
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
