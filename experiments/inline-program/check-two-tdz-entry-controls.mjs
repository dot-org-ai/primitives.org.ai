import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const dir=resolve(process.argv[2],'experiments/durable-follow-up')
const load=name=>import(pathToFileURL(resolve(dir,name)))
const {compileNamespaceSourceMapping}=await load('linked-source-manifest.mjs')
const {createLinkedModuleStepper}=await load('linked-module-envelope.mjs')
const entry='./entry.mjs'
for(const mode of ['capture','callable']){
 const variant=mode==='capture'?'function-capture-tdz':'function-hoist'
 const basename=mode==='capture'?'entry':'lexical'
 const read=name=>readFileSync(resolve(dir,`lexical-callable-fixtures/${variant}/${name}.mjs`),'utf8')
 const sources={[entry]:read(basename).replace('observe(f(0))','observe(11)\nobserve(f(0))'),'./side.mjs':read('side')}
 const {envelope}=compileNamespaceSourceMapping(sources,entry)
 const m=createLinkedModuleStepper(envelope,{exportRead:{module:entry,export:'latest',cell:entry+':latest',type:'number'}})
 const signals=[]
 for(let i=0;i<64;i++){const row=m.step();if(!row)break;signals.push(...row.signals)}
 const trace=[9,11],obs=n=>trace.push(n)
 const capture=n=>{const first=helper();let value=n;value=n+3;function helper(){obs(value);return value+5}return first+helper()}
 const callable=n=>{const found=helper();const helper=()=>{obs(n);return n+5};return found}
 let error
 try{obs((mode==='capture'?capture:callable)(0))}catch(e){error=e.name}
 const result=m.result()
 assert.deepEqual(result.trace.map(([,v])=>v),trace)
 assert.deepEqual(trace,[9,11])
 assert.equal(result.status,error)
 assert.equal(error,'ReferenceError')
 assert.equal(Object.hasOwn(result,'output'),false)
 const events=signals.filter(s=>s.kind==='bounded-ordinary-call').flatMap(s=>s.events)
 const entries=events.filter(([op,id])=>op==='enter'&&id.endsWith('#helper'))
 assert.equal(entries.length,mode==='capture'?1:0)
 assert(events.some(([op])=>op===(mode==='capture'?'throw-captured-reference-error':'throw-local-call-reference-error')))
}
console.log('Native observable prefixes and errors equal; only the portable journal distinguishes helper entry')
