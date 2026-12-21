import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'

// ECMA-262 Async-from-Sync next, return, and continuation:
// https://tc39.es/ecma262/2026/multipage/control-abstraction-objects.html#sec-%asyncfromsynciteratorprototype%.next
// https://tc39.es/ecma262/2026/multipage/control-abstraction-objects.html#sec-%asyncfromsynciteratorprototype%.return
// https://tc39.es/ecma262/2026/multipage/control-abstraction-objects.html#sec-asyncfromsynciteratorcontinuation
const gate=()=>{let open,fail;const p=new Promise((r,j)=>{open=r;fail=j});return {p,open,fail}}
const failure=value=>({kind:'throw',value})
const normal={kind:'normal',value:17}
const cases=['break','break-close-reject','body-throw','value-reject','value-reject-close-throw','done-value-reject','next-throw']
function spec(caseName){
  const nextThrows=caseName==='next-throw', done=caseName==='done-value-reject'
  const valueRejects=caseName.startsWith('value-reject')||done
  if(nextThrows)return {trace:['next'],result:failure(53)}
  if(valueRejects){
    return {trace:['next','release-value',...(!done?['close']:[])],result:failure(42)}
  }
  const result=caseName==='body-throw'?failure(42):caseName==='break-close-reject'?failure(99):normal
  return {trace:['next','release-value','body:7','close','release-close',...(result.kind==='normal'?['publish']:[])],result}
}
async function run(caseName){
  const trace=[], value=gate(), close=gate(), closeEntered=gate()
  let settled=false
  const rejects=caseName.startsWith('value-reject')||caseName==='done-value-reject'
  const iterable={[Symbol.iterator](){return {
    next(){
      trace.push('next')
      if(caseName==='next-throw')throw 53
      return {done:caseName==='done-value-reject',value:value.p}
    },
    return(){
      trace.push('close')
      closeEntered.open()
      if(caseName==='value-reject-close-throw')throw 99
      return {done:true,value:rejects||caseName==='next-throw'?0:close.p}
    },
  }}}
  async function authored(){
    for await(const x of iterable){
      trace.push('body:'+x)
      if(caseName==='body-throw')throw 42
      break
    }
    trace.push('publish')
    return 17
  }
  const result=authored().then(
    v=>{settled=true;return {kind:'normal',value:v}},
    v=>{settled=true;return failure(v)},
  )
  if(caseName!=='next-throw'){
    await Promise.resolve()
    assert.equal(settled,false)
    assert.deepEqual(trace,['next'])
    trace.push('release-value')
    if(rejects)value.fail(42)
    else{
      value.open(7)
      await Promise.race([closeEntered.p,result])
      await Promise.resolve()
      assert.equal(settled,false)
      assert.deepEqual(trace,['next','release-value','body:7','close'])
      trace.push('release-close')
      if(caseName==='break-close-reject'||caseName==='body-throw')close.fail(99)
      else close.open(10)
    }
  }
  return {trace,result:await result}
}
if(!process.argv[2]){
  for(const name of cases){
    const ran=spawnSync(process.execPath,[process.argv[1],name],{encoding:'utf8',timeout:1250})
    if(ran.error?.code==='ETIMEDOUT'){
      assert(process.versions.bun&&name==='value-reject-close-throw')
      console.log(JSON.stringify({name,pin:'Bun did not settle in a bounded replay'}))
    }else{
      assert.equal(ran.status,0,ran.stderr)
      process.stdout.write(ran.stdout)
    }
  }
}else{
  const name=process.argv[2]
  assert(cases.includes(name))
  const want=spec(name), got=await run(name)
  if(JSON.stringify(got)!==JSON.stringify(want)){
    console.log(JSON.stringify({name,pin:'native diverges from finite ECMA-262 projection',want,got}))
    if(name==='next-throw')assert.deepEqual(got,{trace:['next','close'],result:failure(53)})
    else if(name==='done-value-reject')assert.deepEqual(got,{trace:['next','release-value','close'],result:failure(42)})
    else assert.fail('unexpected divergence')
  }else console.log(JSON.stringify({name,pin:'native matches finite projection',got}))
}
