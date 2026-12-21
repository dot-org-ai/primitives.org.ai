import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

// Independent exact fixture grammar. No target AST, emitted graph, or call reducer.
function sourceModel(text,side){
 if(text.length>2048||side.length>128)throw Error('Outside source budget')
 const tokenize=s=>{
  const all=[], re=/\s+|'\.\/side\.mjs'|=>|[a-z][a-zA-Z]*|[0-9]{1,4}|[{}();,=+<?:]/gy
  while(re.lastIndex<s.length){
   const at=re.lastIndex,m=re.exec(s);if(!m)throw Error('Outside observed-call source at '+at)
   if(!/^\s/.test(m[0]))all.push(m[0])
  }
  if(all.length>256)throw Error('Outside token budget')
  return all
 }
 const t=tokenize(text),sideTokens=tokenize(side)
 assert.deepEqual(sideTokens,['observe','(',sideTokens[2],')'])
 assert(/^[0-9]+$/.test(sideTokens[2]))
 let i=0,depth=0
 const eat=x=>t[i]===x?(i++,true):false
 function take(...xs){for(const x of xs)if(!eat(x))throw Error('Outside observed-call source: expected '+x)}
 function expression(){
  if(++depth>24)throw Error('Outside expression depth')
  let e=sum()
  if(eat('<'))e=['less',e,sum()]
  if(eat('?')){const selected=expression();take(':');e=['choose',e,selected,expression()]}
  depth--
  return e
 }
 function sum(){let e=atom();while(eat('+'))e=['plus',e,atom()];return e}
 function atom(){
  if(eat('(')){
   const e=expression(),seq=eat(',')?['seq',e,expression()]:e
   take(')');return seq
  }
  const x=t[i++]
  if(/^[0-9]+$/.test(x??''))return Number(x)
  if(!/^[a-z][a-zA-Z]*$/.test(x??''))throw Error('Outside atom')
  if(!eat('('))return ['name',x]
  const arg=expression()
  take(')');return ['call',x,arg]
 }
 take('import',"'./side.mjs'")
 const fns=new Map()
 while(eat('const')){
  const name=t[i++];if(!/^[a-z]+$/.test(name)||fns.has(name)||fns.size>=4)throw Error('Outside declaration')
  take('=','(','n',')','=>')
  let first, result
  const bindings=[]
  if(eat('{')){
   if(t[i]!=='const'&&t[i]!=='let'){first=expression();take(';')}
   while(t[i]!=='return'){
    if(bindings.length>=3)throw Error('Outside source binding budget')
    const kind=t[i]==='const'||t[i]==='let'?t[i++]:'assign'
    const binding=t[i++]
    if(!/^[a-z][a-zA-Z]*$/.test(binding??'')||binding==='n'||kind!=='assign'&&bindings.some(x=>x[1]===binding))
     throw Error('Outside source binding')
    take('=');bindings.push([kind,binding,expression()]);take(';')
   }
   take('return');result=expression();take('}')
  }
  else result=expression()
  fns.set(name,{first,result,bindings})
 }
 const top=[]
 while(t[i]==='observe')top.push(expression())
 take('export','const','latest','=')
 const ending=expression()
 if(i!==t.length)throw Error('Outside top-level source')
 const trace=[Number(sideTokens[2])], entered=[], writes=[]
 let steps=0
 function evaluate(x,n,active=[],env=new Map()){
  if(++steps>128)throw Error('Outside evaluation budget')
  if(Number.isSafeInteger(x))return x
  const [op,a,b]=x
  if(op==='name'){
   if(a==='n'&&Number.isSafeInteger(n))return n
   if(env.has(a)&&Number.isSafeInteger(env.get(a)?.value))return env.get(a).value
   throw Error('Source local unavailable before initialization: '+a)
  }
  if(op==='plus')return evaluate(a,n,active,env)+evaluate(b,n,active,env)
  if(op==='less')return evaluate(a,n,active,env)<evaluate(b,n,active,env)
  if(op==='choose')return evaluate(evaluate(a,n,active,env)?b:x[3],n,active,env)
  if(op==='seq'){evaluate(a,n,active,env);return evaluate(b,n,active,env)}
  if(op==='call'){
   const value=evaluate(b,n,active,env)
   if(a==='observe'){assert(Number.isSafeInteger(value));trace.push(value);return undefined}
   const fn=fns.get(a)
   if(!fn||active.includes(a)||active.length>=4)throw Error('Outside call graph')
   const stack=[...active,a]
   entered.push(a)
   const locals=new Map()
   if(fn.first)evaluate(fn.first,value,stack,locals)
   for(const [kind,name,init] of fn.bindings){
    const derived=evaluate(init,value,stack,locals)
    if(kind==='assign'){
     const binding=locals.get(name)
     if(!binding||binding.kind!=='let')throw Error('Source assignment requires initialized mutable let')
     writes.push({name,before:binding.value,after:derived,observations:[...trace]})
     binding.value=derived
    }else locals.set(name,{kind,value:derived})
   }
   return evaluate(fn.result,value,stack,locals)
  }
  throw Error('Outside observed-call evaluation')
 }
 for(const s of top)evaluate(s)
 return {trace,latest:evaluate(ending),entered,writes}
}
const root=join(resolve(process.argv[2]??''),'experiments/durable-follow-up')
const load=file=>import(pathToFileURL(join(root,file)).href)
const {compileNamespaceSourceMapping,verifyNamespaceSourceMapping}=await load('linked-source-manifest.mjs')
const {runLinkedModuleEnvelope}=await load('linked-module-envelope.mjs')
const dir=join(root,'lexical-callable-fixtures/effect-call'), entry='./entry.mjs', side='./side.mjs'
const baseline=Object.fromEntries([entry,side].map(f=>[f,readFileSync(join(dir,f),'utf8')]))
const old=compileNamespaceSourceMapping(baseline,entry)
for(const flip of [false,true]){
 const text=flip?baseline[entry].replace('(observe(40), 4) + g((observe(50), n + 2))',
 'g((observe(50), n + 2)) + (observe(40), 4)'):baseline[entry]
 const {entered:_audit,writes:_writes,...model}=sourceModel(text,baseline[side]), source={...baseline,[entry]:text}
 const {envelope}=compileNamespaceSourceMapping(source,entry)
 const out=runLinkedModuleEnvelope(envelope,{exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}})
 assert.deepEqual({trace:out.trace.map(([,v])=>v),latest:out.output.value},model)
 const tmp=mkdtempSync(join(tmpdir(),'observed-call-source-'))
 try{
  for(const [f,s] of Object.entries(source))writeFileSync(join(tmp,f),s)
  writeFileSync(join(tmp,'native.mjs'),readFileSync(join(dir,'native.mjs')))
  const native=JSON.parse(execFileSync('node',['--max-old-space-size=32',join(tmp,'native.mjs')],
   {timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
  assert.deepEqual(native,model)
 }finally{rmSync(tmp,{recursive:true,force:true})}
 assert.equal(model.latest,13)
 assert.deepEqual(model.trace.slice(1,5),flip?[50,5,40,14]:[40,50,5,14])
 if(flip)assert.throws(()=>verifyNamespaceSourceMapping(source,entry,old))
}
assert.throws(()=>sourceModel(baseline[entry].replace('observe(50)','unapproved(50)'),baseline[side]),/Outside call graph/)
console.log('2 independent observed-call parser/model/target/native comparisons, incl equal result/different visible order')

for(const [pin,kind] of [[process.argv[3],'dag'],[process.argv[4],'paired'],[process.argv[5],'conditional'],[process.argv[6],'expression'],[process.argv[7],'local'],[process.argv[8],'write']]){
 if(!pin)continue
 const paired=kind==='paired', conditional=kind==='conditional', expression=kind==='expression', local=kind==='local', write=kind==='write'
 const dagRoot=join(resolve(pin),'experiments/durable-follow-up')
 const dagLoad=f=>import(pathToFileURL(join(dagRoot,f)).href)
 const {compileNamespaceSourceMapping:compile,verifyNamespaceSourceMapping:verify}=await dagLoad('linked-source-manifest.mjs')
 const {createLinkedModuleStepper:step}=await dagLoad('linked-module-envelope.mjs')
 const folder=join(dagRoot,'lexical-callable-fixtures',write?'local-set':local?'local-call':expression?'expression-call':conditional?'conditional-call':paired?'paired-calls':'call-dag')
 const original=Object.fromEntries([entry,side].map(f=>[f,readFileSync(join(folder,f),'utf8')]))
 const oldDag=compile(original,entry)
 for(const flip of [false,true]){
  const [oldOrder,newOrder]=write?['4 + h(n + 2)','h(n + 2) + 4']:local?['const value = g(n + 1); let next = h(value + value); return next + value','const prior = g(n + 1); let next = h(prior + prior); return next + prior']:expression?['g(h(n + 2))','h(g(n + 2))']:conditional?['g(n + 5) + h(n + 7)','h(n + 7) + g(n + 5)']:paired?['g(n + 2) + h(n + 1)','h(n + 1) + g(n + 2)']:
   ['leaf((observe(60), n + 3)) + (observe(70), 9)','(observe(70), 9) + leaf((observe(60), n + 3))']
  assert.equal(original[entry].split(oldOrder).length,2)
  const source={...original,[entry]:flip?original[entry].replace(oldOrder,newOrder):original[entry]}
  const model=sourceModel(source[entry],source[side])
  const m=step(compile(source,entry).envelope,{exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}})
  const internal=[], callAudits=[]
  for(let i=0;i<32;i++){
   const r=m.step()
   if(!r)break
   assert(i<31)
   for(const signal of r.signals)if(signal.kind==='bounded-ordinary-call'){
    callAudits.push(signal.events)
    internal.push(...signal.events.filter(x=>x[0]==='enter').map(x=>x[1].split(':').at(-1)))
   }
  }
  const output=m.result(), projection={trace:model.trace,latest:model.latest}
  assert.deepEqual({trace:output.trace.map(([,x])=>x),latest:output.output.value},projection)
  assert.deepEqual(internal,model.entered)
  if(write){
   assert.deepEqual(model.trace,[9,2,3,32,3,4,34,1,2])
   assert.deepEqual(model.writes.map(x=>[x.name,x.before,x.after,x.observations.at(-1)]),
    [['value',7,16,3],['value',8,17,4],['value',6,15,2]])
   const committed=callAudits.map(events=>{
    const at=events.findIndex(x=>x[0]==='set-local')
    const [, ,name,before,after]=events[at]
    const marker=events.slice(0,at).findLast(x=>x[0]==='observe'&&x[1].endsWith(':h'))
    assert(marker)
    return [name,before,after,marker[2]]
   })
   assert.deepEqual(committed,model.writes.map(x=>[x.name,x.before,x.after,x.observations.at(-1)]))
   assert.equal(model.latest,30)
   const invalid={...source,[entry]:source[entry].replace('let value','const value')}
   assert.throws(()=>sourceModel(invalid[entry],invalid[side]),/initialized mutable let/)
   assert.throws(()=>compile(invalid,entry),/assignable let/)
  }else if(local){
   assert.deepEqual(model.trace,[9,2,14,30,3,16,33,1,12])
   assert.deepEqual(internal,['f','g','h','f','g','h','f','g','h'])
   assert.equal(model.latest,27)
   for(const bad of ['value','next']){
    const invalid={...source,[entry]:original[entry].replace('g(n + 1)','g('+bad+' + 1)')}
    assert.throws(()=>sourceModel(invalid[entry],invalid[side]),/before initialization/)
    assert.throws(()=>compile(invalid,entry),/Local used before initialization/)
   }
  }else if(expression){
   assert.deepEqual(model.trace,flip?[9,3,2,19,4,9,18,2,1]:[9,3,2,19,4,13,18,2,1])
   assert.deepEqual(internal,flip?['f','g','h','f','g','h','f','g','h']:['f','g','h','f','h','g','f','g','h'])
   assert.equal(model.latest,17)
  }else if(conditional){
   assert.deepEqual(model.trace,flip?[9,4,9,10,8,32,3]:[9,4,9,8,10,32,3])
   assert.deepEqual(internal,flip?['f','g','f','both','h','g','f','g']:['f','g','f','both','g','h','f','g'])
   assert.equal(model.latest,8)
  }else if(paired){
   assert.deepEqual(internal.slice(0,3),flip?['f','h','g']:['f','g','h'])
   assert.deepEqual(model.trace.slice(1,4),flip?[4,5,23]:[5,4,23])
   assert.equal(model.latest,40)
  }else{
   assert.deepEqual(internal.slice(0,4),['top','f','g','leaf'])
   assert.deepEqual(model.trace.slice(4,7),flip?[70,60,7]:[60,7,70])
   assert.equal(model.latest,25)
  }
  if(flip)assert.throws(()=>verify(source,entry,oldDag))
  const dir=mkdtempSync(join(tmpdir(),'observed-dag-'))
  try{
   for(const [file,text] of Object.entries(source))writeFileSync(join(dir,file),text)
   writeFileSync(join(dir,'native.mjs'),readFileSync(join(folder,'native.mjs')))
   const native=JSON.parse(execFileSync('node',['--max-old-space-size=32',join(dir,'native.mjs')],
    {timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
   assert.deepEqual(native,projection)
  }finally{rmSync(dir,{recursive:true,force:true})}
 }
 console.log(write?'2 local-write source/model/target/native comparisons; same markers/results after operand rewrite; const write refused':local?'2 lexical binding source/model/target/native comparisons; single evaluation, forward/self reads refused':expression?'2 normalized expression source/model/target/native comparisons; nested arguments reverse effect and visit order at equal result':conditional?'2 conditional source/model/target/native comparisons; modified dormant arm changes only selected effects':paired?'2 paired-call parser/model/target/native comparisons; equal result, sibling visitation and visible order differ':'2 DAG parser/model/target/native comparisons; identical call sequence but independently observable order differs')
}
