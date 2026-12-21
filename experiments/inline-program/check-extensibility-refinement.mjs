import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {defineData} from './check-data-descriptor-transition.mjs'
import {orderedKeyModel} from './check-finite-own-key-order.mjs'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {validateAndApplyOwnedDataDescriptor}=await import(new URL('owned-data-descriptor.mjs',dir))

let checks=0
// Independent normalized data descriptor relation vs native, then actual target helper.
for(const mode of ['none','preventExtensions','seal','freeze'])for(const hasOwn of [false,true])
for(const update of [{},{value:7},{value:9},{writable:false},{writable:true},{enumerable:false},{configurable:true}]){
  const parent={inherited:11}, o=Object.create(parent)
  const own=hasOwn?{value:7,writable:true,enumerable:true,configurable:true}:undefined
  if(own)Object.defineProperty(o,'own',own)
  o['2']=2
  if(mode!=='none') Object[mode](o)
  const current=own&&(mode==='seal'||mode==='freeze')?{...own,configurable:false,writable:mode==='seal'}:own
  const expected=defineData(current,update,mode==='none')
  const next=validateAndApplyOwnedDataDescriptor(current,update,mode==='none')
  assert.deepEqual(next,expected.ok?expected.descriptor:null)
  assert.equal(Reflect.defineProperty(o,'own',update),expected.ok)
  assert.deepEqual(Object.getOwnPropertyDescriptor(o,'own'),expected.descriptor)
  assert.deepEqual(Reflect.ownKeys(o),orderedKeyModel([...(expected.descriptor?[['set','own']]:[]),['set',2]]))
  assert.deepEqual(Object.getOwnPropertyDescriptor(parent,'inherited'),
    {value:11,writable:true,enumerable:true,configurable:true})
  checks++
}

const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const source=n=>readFileSync(new URL('lexical-callable-fixtures/owned-record/integrity/'+n+'.mjs',dir),'utf8')
const entry='./entry.mjs',read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const runs={}
for(const mode of ['success','new-own','inherited-set','define-new','freeze-write','freeze-redefine','seal-delete','readd']){
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:source(mode)},entry,{ownedRecords:'integrity'}))
  const m=createLinkedModuleStepper(envelope,read),prefix=[]
  for(let s;(s=m.step());)prefix.push(s)
  const result=m.result(), snap=m.snapshot(), sig=prefix.flatMap(x=>x.signals)
  const fields=name=>snap.cells.find(c=>c.id===entry+':'+name).contents
  assert.equal(fields('o').extensible,false)
  assert.equal(fields('parent').extensible,true)
  assert.deepEqual(fields('parent').fields.map(([k,v])=>[k,v.value]),[['inherited',mode==='success'?9:6]])
  const tape=[['set','own']]
  if(mode==='readd')tape.push(['delete','own'])
  assert.deepEqual(fields('o').fields.map(([k])=>k),orderedKeyModel(tape))
  assert.deepEqual(result.trace.map(([,v])=>v),mode==='success'?[true,false,true,false,false,false,true,9,true,false,true,false,7]:[4])
  assert.equal(result.output?.value,mode==='success'?4:undefined)
  if(mode==='success'){
    const seal=fields('sealed')
    assert.equal(seal.extensible,false)
    assert.deepEqual(seal.fields[0][1].attributes,{writable:true,configurable:false,enumerable:true})
    assert.deepEqual(fields('o').fields[0][1].attributes,{writable:false,configurable:false,enumerable:true})
  }else{
    assert.equal(result.status,'SourceThrow')
    assert.equal(sig.find(x=>x.kind==='owned-data-descriptor-error').error,'TypeError')
    if(mode==='readd')assert(sig.some(x=>x.kind==='owned-data-delete'&&x.present))
  }
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,read).result,result)
  runs[mode]={result,witness}
}
const a=runs['new-own'],b=runs['inherited-set'],c=runs.readd
assert.deepEqual(a.result,b.result)
assert.deepEqual(a.witness.prefix,b.witness.prefix)
assert.deepEqual(replayLinkedModulePrefix(b.witness.envelope,{...b.witness,prefix:a.witness.prefix},read).result,b.result)
assert.throws(()=>replayLinkedModulePrefix(c.witness.envelope,{...c.witness,prefix:a.witness.prefix},read),/prefix mismatch/)
console.log(checks+' finite composed descriptor/native/helper rows; 8 actual linked integrity projections')
