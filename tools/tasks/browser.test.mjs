import {test} from 'node:test'
import assert from 'node:assert/strict'
import {openBrowserJob, printVectorReport, startWebDriver} from '../../packaging/session.mjs'

test('unsupported backends and TLS options fail before launch',async()=>{
  for(const options of [{engine:'chromium'},{chrome:'/missing'},{http3:true},{clientCertificates:[]},{executablePath:'/missing'}]) {
    await assert.rejects(openBrowserJob(options),/Unsupported/)
    await assert.rejects(startWebDriver(options),/Unsupported/)
  }
  await assert.rejects(printVectorReport({url:'https://school.example',ready:'main',version:''}),/revision/)
})

test('one missing native binary, one failed attempt and no replay',async()=>{
  const attempts=[]
  await assert.rejects(printVectorReport({bin:'/missing/cyclops',url:'https://school.example',
    ready:'main',version:'seven',onAttempt:e=>attempts.push(e.engine)}),/ENOENT/)
  assert.deepEqual(attempts,['cyclops'])
})

test('invalid startup deadlines fail before launch',async()=>{
  for(const timeout of [Infinity,-1,0,2**31]) await assert.rejects(openBrowserJob({timeout}),/timeout/)
})

test('WebDriver rejects unsupported capabilities and unknown paths',async()=>{
  const driver=await startWebDriver({})
  try {
    const check=async(path,body,status,error)=>{
      const response=await fetch(driver.url+path,{method:'POST',body:JSON.stringify(body)})
      assert.equal(response.status,status)
      assert.equal((await response.json()).value.error,error)
    }
    await check('/session',{capabilities:{alwaysMatch:{acceptInsecureCerts:true}}},500,'session not created')
    await check('/session',{capabilities:{firstMatch:[]}},400,'invalid argument')
    await check('/session',{capabilities:{alwaysMatch:{browserName:'chrome'}}},500,'session not created')
    await check('/session/invalid/url',{},404,'invalid session id')
    await check('/unknown',{},404,'unknown command')
  } finally { await driver.close() }
})

test('report transports pin one HTTPS origin and reject writes before connecting', async()=>{
  const {transportFor,interceptReads}=await import('../../packaging/transport.mjs')
  const url='https://reports.example/course'
  const cert={origin:new URL(url).origin,cert:Buffer.from('fixture'),key:Buffer.from('fixture')}
  const clientCertificates=[cert]
  for (const change of [{url:'http://reports.example/course'},{url:'https://other.example/course'},
    {clientCertificates:[cert,cert]},{http3:{bin:'/nonexistent'}},{clientCertificates:[{...cert,key:null}]}])
    assert.throws(()=>transportFor({url,clientCertificates,...change}),/Unsupported/)
  for(const opts of [{clientCertificates},{http3:{bin:'/nonexistent'}}]){
    const get=transportFor({url,...opts})
    for(const request of [{url,method:'POST'},{url,method:'GET',hasPostData:true},
      {url:'https://reports.example:8443/course',method:'GET'},{url:'https://other.example/',method:'GET'}]){
      await assert.rejects(get(request),/same-origin/)
    }
  }
  const calls=[]
  // Test the actual rejection path separately from the network client.
  const pinned=interceptReads(transportFor({url,clientCertificates}),async(method,params)=>calls.push([method,params.requestId]))
  pinned.pause({requestId:'blocked',request:{url:'https://other.example/',method:'GET'}})
  await assert.rejects(pinned.verify(),/transport failed/)
  assert.deepEqual(calls,[['Fetch.failRequest','blocked']])
})
