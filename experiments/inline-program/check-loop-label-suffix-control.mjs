import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const dir=resolve(process.argv[2],'experiments/durable-follow-up')
const load=name=>import(pathToFileURL(resolve(dir,name)))
const {compileNamespaceSourceMapping}=await load('linked-source-manifest.mjs')
const {createLinkedModuleStepper}=await load('linked-module-envelope.mjs')
const entry='./entry.mjs'
const sources=Object.fromEntries(['entry','side'].map(name=>['./'+name+'.mjs',
  readFileSync(resolve(dir,`lexical-callable-fixtures/for-label/${name}.mjs`),'utf8')]))
const base=sources[entry].replace(/\bouter\b/g,'again').replace('return total','return g(0 + 0)')
const outcomes=[]
const laterArmSupported=process.argv.includes('--later-arm')
for(const alternate of [false,true]){
 const source=alternate?base.replace('continue again','break').replace('g(total + 2); break','g(total + 2); continue again'):base
 const trace=[9],g=n=>{trace.push(n);return n+5}
 const f=n=>{
  let total=0
  again:for(let i=0;i<n&&i<3;i++){
   switch(i){
    case 0:total=g(total+1);if(!alternate)continue again;break
    case 1:total=g(total+2);if(alternate)continue again;break
    default:total=g(total+3)
   }
   total=g(total+10)
  }
  return g(0)
 }
 trace.push(f(0));trace.push(f(1))
 const latest=f(3)
 if(alternate&&!laterArmSupported){
  assert.throws(()=>compileNamespaceSourceMapping({...sources,[entry]:source},entry),/Invalid bounded loop continue target or switch arm/)
  outcomes.push({trace,latest})
  continue
 }
 const {envelope}=compileNamespaceSourceMapping({...sources,[entry]:source},entry)
 const m=createLinkedModuleStepper(envelope,{exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}})
 const consumes=[]
 for(let i=0;i<64;i++){
  const row=m.step()
  if(!row)break
  for(const s of row.signals)if(s.kind==='bounded-ordinary-call')
    consumes.push(...s.events.filter(([op])=>op==='consume-loop-target').map(e=>e.slice(2)))
 }
 assert.deepEqual(m.result().trace.map(([,v])=>v),trace)
 assert.deepEqual(consumes,alternate?[['again',1,'continue']]:[['again',0,'continue'],['again',0,'continue']])
 assert.equal(m.result().output.value,latest)
 outcomes.push({trace,latest})
 assert.throws(()=>compileNamespaceSourceMapping({...sources,[entry]:source.replace('continue again','continue nowhere')},entry),/Invalid bounded loop continue target/)
}
assert.equal(outcomes[0].latest,outcomes[1].latest)
assert.notDeepEqual(outcomes[0].trace,outcomes[1].trace)
console.log(laterArmSupported?'Both case positions preserve the exact owner and native suffix with equal aggregate':'Earlier profile refuses native-valid later arm')
