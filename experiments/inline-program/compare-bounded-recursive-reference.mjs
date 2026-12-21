import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'

// Only exact fixture shape, with identifiers matched back to definition.
function declaration(line){
 const match=/^const ([a-z]+) = \(([a-z]+)\) => \2 === 0 \? ([0-9]{1,4}) : (?:(?:([0-9]{1,4}) \+ \1\(\2 - 1\))|(?:\1\(\2 - 1\) \+ ([0-9]{1,4})))$/.exec(line)
 if(!match)throw Error('Outside bounded source recursion declaration')
 return {name:match[1],base:Number(match[3]),literal:Number(match[4]??match[5]),before:match[4]!==undefined}
}
function evaluate(def,n,events=[]){
 if(!Number.isInteger(n)||n<0||n>3)throw Error('Outside bounded recursive input')
 events.push(['enter',n])
 const literal=()=>{events.push(['literal',n,def.literal]);return def.literal}
 // Source structural reduction with left-to-right expression semantics;
 // no explicit frames or loop from target implementation.
 const value=n===0?def.base:def.before?literal()+evaluate(def,n-1,events):evaluate(def,n-1,events)+literal()
 events.push(['return',n,value])
 return value
}
const root=join(resolve(process.argv[2]??''),'experiments/durable-follow-up')
const load=file=>import(pathToFileURL(join(root,file)).href)
const {compileNamespaceSourceMapping}=await load('linked-source-manifest.mjs')
const {createLinkedModuleStepper}=await load('linked-module-envelope.mjs')
const dir=join(root,'lexical-callable-fixtures/recursive'),entry='./entry.mjs'
const base=Object.fromEntries([entry,'./side.mjs'].map(file=>[file,readFileSync(join(dir,file),'utf8')]))
for(const alt of [false,true]){
 const sources={...base,[entry]:alt?base[entry].replace('left(3)','left(0)').replace('right(1)','right(2)'):base[entry]}
 const lines=sources[entry].trimEnd().split('\n')
 assert.equal(lines.length,6)
 assert.equal(lines[0],"import './side.mjs'")
 const definitions=new Map(lines.slice(1,3).map(line=>{const d=declaration(line);return [d.name,d]}))
 assert.equal(definitions.size,2)
 const callLines=lines.slice(3).map(line=>/^(?:observe\(([a-z]+)\(([0-9]+)\)\)|export const latest = ([a-z]+)\(([0-9]+)\))$/.exec(line))
 const sourceCalls=callLines.map(match=>{
  assert(match)
  const name=match[1]??match[3],events=[]
  return {closure:entry+':'+name, value:evaluate(definitions.get(name),Number(match[2]??match[4]),events), events}
 })
 const machine=createLinkedModuleStepper(compileNamespaceSourceMapping(sources,entry).envelope,{
  exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'},
 })
 const seen=[]
 for(let i=0;i<32;i++){
  const r=machine.step()
  if(!r)break
  assert(i<31)
  seen.push(...r.signals.filter(x=>x.kind==='bounded-recursive-call'))
 }
 assert.deepEqual(seen.map(x=>[x.closure,x.events]),sourceCalls.map(x=>[x.closure,x.events]))
 const result=machine.result(), sourceSide=/^observe\(([0-9]+)\)\s*$/.exec(sources['./side.mjs'])
 assert(sourceSide)
 const projection={trace:[Number(sourceSide[1]),...sourceCalls.slice(0,2).map(x=>x.value)],latest:sourceCalls[2].value}
 assert.deepEqual({trace:result.trace.map(([,x])=>x),latest:result.output.value},projection)
 if(!alt){
  const native=JSON.parse(execFileSync('node',['--max-old-space-size=32',join(dir,'native.mjs')],
   {timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
  assert.deepEqual(native,projection)
 }
 assert.throws(()=>declaration(lines[1].replace(' - 1',' - 0')),/Outside bounded source/)
 assert.throws(()=>evaluate(definitions.get('left'),4),/Outside bounded recursive input/)
}
console.log('6 independent recursive call reductions matched target audit; native compared only external trace/result')
