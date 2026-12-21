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
  readFileSync(resolve(dir,`lexical-callable-fixtures/var-hoist/${name}.mjs`),'utf8')]))
for(const hoisted of [true,false]){
 const text=sources[entry].replace('observe(f(0))','observe(11)\nobserve(f(0))')
   .replace('var value;',hoisted?'var value;':'let value;')
 const {envelope}=compileNamespaceSourceMapping({...sources,[entry]:text},entry)
 const m=createLinkedModuleStepper(envelope,{exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}})
 for(let i=0;i<64;i++)if(!m.step())break
 const trace=[9],g=n=>{trace.push(n);return n+5}
 const vf=n=>{let prior=0;{if(value===undefined)prior=g(n+1);var value;value=g(n+2);prior=prior+value}return prior}
 const lf=n=>{let prior=0;{if(value===undefined)prior=g(n+1);let value;value=g(n+2);prior=prior+value}return prior}
 const f=hoisted?vf:lf
 let latest,error='ok'
 try{trace.push(11);trace.push(f(0));latest=f(3)}catch(err){error=err.name}
 const result=m.result()
 assert.deepEqual(result.trace.map(([,v])=>v),trace)
 assert.deepEqual(trace.slice(0,2),[9,11])
 assert.equal(result.status,error)
 assert.equal(result.output?.value,latest)
 assert.equal(Object.hasOwn(result,'output'),hoisted)
}
console.log('The same braced source keeps preceding output, then distinguishes hoisted undefined from TDZ')
