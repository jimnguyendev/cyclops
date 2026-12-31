import {test} from 'node:test'
import assert from 'node:assert/strict'
import {openBrowserJob, printVectorReport, startWebDriver} from '../../packaging/session.mjs'

test('browser selection and invalid TLS options fail before launch',async()=>{
  let launches=0
  const chromium={launch(){launches++}}
  const origin='https://school.example'
  for (const options of [
    {engine:'other'},{engine:'cyclops',http3:true},{engine:'cyclops',clientCertificates:[{origin}]},
    {engine:'chromium',clientCertificates:[{origin:origin+'/path'}]},
    {engine:'chromium',clientCertificates:[{origin},{origin}]},
    {engine:'chromium',clientCertificates:[{origin}],http3:true},
  ]) await assert.rejects(openBrowserJob(chromium,options))
  await assert.rejects(startWebDriver(chromium,{clientCertificates:[{origin}]}))
  await assert.rejects(printVectorReport(chromium,{url:origin,version:'',ready:'main'}))
  assert.equal(launches,0)
})

test('a failed context is disposed once without retrying in the other engine',async()=>{
  let closed=0,launched=0
  const chromium={async launch(options){
    launched++
    assert.equal(options.chromiumSandbox,true)
    assert.ok(options.args.includes('--site-per-process'))
    assert.ok(!options.args.includes('--no-sandbox'))
    return {async newContext(){throw Error('context failed')},async close(){closed++}}
  }}
  await assert.rejects(openBrowserJob(chromium,{engine:'chromium'}),/context failed/)
  assert.equal(launched,1)
  assert.equal(closed,1)
})

test('client credentials reach only the job context, close is idempotent',async()=>{
  const clientCertificates=[{origin:'https://school.example',cert:Buffer.of(1),key:Buffer.of(2)}]
  let closed=0
  const chromium={async launch(opts){
    assert.equal(opts.clientCertificates,undefined)
    return {
      async newContext(context){
        assert.deepEqual(context,{clientCertificates})
        return {setDefaultTimeout(){},async newPage(){return {}}}
      },
      async close(){closed++},
    }
  }}
  const job=await openBrowserJob(chromium,{engine:'chromium',clientCertificates})
  await Promise.all([job.close(),job.close()])
  assert.equal(closed,1)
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
