import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const src=readFileSync(new URL('lexical-callable-fixtures/owned-record/array-binding/entry.mjs',dir),'utf8')
const changed=src.replace('const short = [0]','const short = [0,undefined]').replace('observe(short.length)','observe(1)')
const entry='./entry.mjs',read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const u={kind:'undefined'}, tag=x=>x===undefined?u:x
function initialize(input,pattern){
  const out={}, defaults=[], steps=[]
  let cursor=0,done=false
  const pull=()=>{
    if(done)return {done:true}
    if(cursor===input.length){done=true;return {done:true}}
    const index=cursor++
    steps.push(index)
    return {done:false,value:input[index]}
  }
  for(const spec of pattern){
    if(spec==='skip'){pull();continue}
    const [name,opt]=spec
    if(opt==='rest'){
      out[name]=[]
      for(let r;(r=pull())&&!r.done;)out[name].push(r.value)
    }else{
      const value=pull()
      if(value.value!==undefined)out[name]=value.value
      else{
        out[name]=typeof opt==='number'?opt:out[opt[0]]+opt[1]
        defaults.push([name,value.done,out[name]])
      }
    }
  }
  return {out,defaults,steps}
}
const nativeLong=input=>{const[first=7,,zero=9,next=first+2,...rest]=input;return{first,zero,next,rest}}
const nativeShort=input=>{const[kept=8,absent=kept+6,...empty]=input;return{kept,absent,empty}}
const original=[,99,0,undefined,,12]
const lp=initialize(original,[['first',7],'skip',['zero',9],['next',['first',2]],['rest','rest']])
assert.deepEqual(nativeLong(original),lp.out)
assert.deepEqual(lp.steps,[0,1,2,3,4,5])
const runs=[]
for(const [text,short] of [[src,[0]],[changed,[0,undefined]]]){
  const sp=initialize(short,[['kept',8],['absent',['kept',6]],['empty','rest']])
  assert.deepEqual(nativeShort(short),sp.out)
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:text},entry,{ownedRecords:'array-binding'}))
  const m=createLinkedModuleStepper(envelope,read),prefix=[]
  for(let r;(r=m.step());)prefix.push(r)
  const out=m.result(), signals=prefix.flatMap(r=>r.signals)
  const expected=[lp.out.first,lp.out.zero,lp.out.next,...lp.out.rest.map(tag),Object.hasOwn(lp.out.rest,0),
    Object.keys(original)[0]==='1',original.length,sp.out.kept,sp.out.absent,sp.out.empty.length,1]
  assert.deepEqual(out.trace.map(([,v])=>v),expected)
  assert.equal(out.output.value,sp.out.absent)
  assert.deepEqual(signals.filter(x=>x.kind==='owned-array-binding-default').map(s=>[s.cell,s.exhausted,s.value.value]),
    [...lp.defaults,...sp.defaults].map(([name,exhaust,value])=>[entry+':'+name,exhaust,value]))
  const fields=name=>m.snapshot().cells.find(s=>s.id===entry+':'+name).contents.fields
  assert.deepEqual(fields('original').map(([k])=>k),['length','1','2','3','5'])
  assert.deepEqual(fields('short').map(([k])=>k),['length',...Object.keys(short)])
  assert.deepEqual(fields('rest').map(([k,v])=>[k,v.kind]),[['length','number'],['0','undefined'],['1','number']])
  assert.deepEqual(fields('empty').map(([k,v])=>[k,v.value]),[['length',0]])
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,read).result,out)
  runs.push({out,witness})
}
assert.deepEqual(runs[0].out,runs[1].out)
assert.throws(()=>replayLinkedModulePrefix(runs[1].witness.envelope,{...runs[1].witness,prefix:runs[0].witness.prefix},read),/prefix mismatch/)
console.log('2 exact linked array binding projections, 3 native ordinary-array controls; exhausted-vs-present undefined witness refused')
