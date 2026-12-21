import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const [entry,left,right,external]=['entry','left','right','external'].map(n=>'./'+n+'.mjs')
// Independent lexical extraction of the complete closed fixture import grammar only.
// Nonimport statements are not certified; parse/link authority remains elsewhere.
function imports(s) {
  const rows=[]
  for (const m of s.matchAll(/^\s*import\b[^\n]*/gm)) {
    const t=/^(?:\{ ([a-z]+) \} from )?'(\.\/[a-z]+\.mjs)'\s*;?$/.exec(m[0].trim().slice(7))
    assert(t,'unsupported import')
    rows.push({request:t[2],binding:t[1]??null,start:m.index+m[0].indexOf('import')})
  }
  return rows
}
function make(sources) {
  const events=[], open=new Set(), visited=new Set(), ready=[]
  let ancestor
  function visit(id) {
    visited.add(id); open.add(id); events.push(['enter',id])
    imports(sources[id]).forEach(({request,binding,start},i)=>{
      const t=open.has(request)?'back':visited.has(request)?'seen':'descend'
      events.push(['edge',id,i,request,binding,start,t])
      if(t==='back') ancestor=request
      if(t==='descend') visit(request)
    })
    events.push(['leave',id]); open.delete(id)
    if(/^await /m.test(sources[id])) ready.push(id)
  }
  visit(entry)
  return {events,root:ancestor,ready,cell:left+':value',waiting:ancestor===left}
}
function verify(source,c) {
  const stack=[], done=new Set(), ready=[], backs=[]
  assert.deepEqual(Object.keys(source).sort(),[entry,left,right,external].sort())
  assert.deepEqual(c.events[0],['enter',entry])
  let needed=entry
  for (const [type,id,...fields] of c.events) {
    if(needed!==undefined) {
      assert.deepEqual([type,id,fields],['enter',needed,[]])
      stack.push({id,offset:0,imports:imports(source[id])}); needed=undefined
      continue
    }
    const f=stack.at(-1)
    assert.equal(id,f?.id,'wrong DFS frame')
    if(type==='edge') {
      const [i,req,b,start,kind]=fields
      const e=f.imports[f.offset]
      assert(e,'extra request')
      assert.deepEqual([i,req,b,start],[f.offset++,e.request,e.binding,e.start])
      const ancestor=stack.some(frame=>frame.id===req)
      assert.equal(kind,ancestor?'back':done.has(req)?'seen':'descend')
      if(ancestor) backs.push([id,req])
      else if(!done.has(req)) needed=req
    } else {
      assert.deepEqual([type,fields],['leave',[]])
      assert.equal(f.offset,f.imports.length,'omitted request')
      stack.pop(); done.add(id)
      if(/^await /m.test(source[id])) ready.push(id)
    }
  }
  assert.equal(needed,undefined)
  assert.equal(stack.length,0)
  assert.equal(done.size,4)
  assert.equal(backs.length,1)
  assert.deepEqual(backs[0].slice().sort(),[left,right])
  assert.deepEqual(c.ready,ready)
  assert.deepEqual(ready,[right,external])
  assert.equal(c.root,backs[0][1])
  assert.equal(c.waiting,backs[0][0]===right)
  assert.deepEqual(imports(source[right]).filter(e=>e.binding).map(e=>e.request+':'+e.binding),[c.cell])
  assert.equal(c.cell,left+':value')
  assert.match(source[left],/^export let value = [0-9]+$/m)
}

for(const dir of process.argv.slice(2)) {
  const url=pathToFileURL(resolve(dir.startsWith('@')?dir.slice(1):resolve(dir,'experiments/durable-follow-up'))+'/')
  const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',url))
  const {lowerLinkedModuleEnvelope,describeLinkedModuleCapability,createLinkedModuleStepper}=await import(new URL('linked-module-envelope.mjs',url))
  const load=(mode)=>Object.fromEntries([entry,left,right,external].map(k=>[k,readFileSync(new URL('lexical-callable-fixtures/intrinsic-condensation/'+mode+'/'+k.slice(2),url),'utf8')]))
  const src=load('tailtdz')
  // New held-out source: preserve the live-binding/real alternate DFS root, change owned initializer.
  const alt={...load('rootsuccess'),[left]:load('rootsuccess')[left].replace('value = 7','value = 9')}
  for(const source of [src,alt,load('tailsuccess')]) {
    const cert=make(source)
    verify(source,cert)
    const artifact=lowerLinkedModuleEnvelope(compileStaticGraph(source,entry,{asyncDag:'intrinsic-condensation',namespaces:true}))
    const descriptor=describeLinkedModuleCapability(artifact)
    const m=createLinkedModuleStepper(artifact,{exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}})
    const first=m.step().after
    assert.equal(descriptor.intrinsicReadiness.component.cycleRoot,cert.root)
    assert.deepEqual(first.queue.map(j=>j.url),cert.ready)
    assert.equal(first.records.find(x=>x.id===left).pending,Number(cert.waiting))
    assert.equal(first.cells.find(x=>x.id===cert.cell).contents.kind,cert.waiting?'uninitialized':'number')
    while(m.step()) {}
    if(source===alt) assert.deepEqual(m.result().trace.map(([,v])=>v),[2,1,3,33,9,11,99])
    assert.throws(()=>verify(source,{...cert,waiting:!cert.waiting}))
    const misback=structuredClone(cert)
    misback.events.find(e=>e.at(-1)==='back')[6]='seen'
    assert.throws(()=>verify(source,misback))
    assert.throws(()=>verify(source,{...cert,cell:right+':value'}))
    // Duplicate a statically visible request after the final source statement. No need
    // to run it to reject using the old certificate for this different ordered graph.
    const dangling={...source,[entry]:source[entry]+"\nimport './external.mjs'\n"}
    assert.throws(()=>verify(dangling,cert))
  }
  assert.throws(()=>verify(alt,make(src)))
  console.log(dir+': 3 exact certificates, 13 independent rejections, retained-root value 9')
}
