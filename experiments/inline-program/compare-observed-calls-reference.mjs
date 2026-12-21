import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

// Independent exact fixture grammar. No target AST, emitted graph, or call reducer.
class SourceTDZ extends ReferenceError {}
class SourceConstWrite extends TypeError {}
class SourceNumericThrow { constructor(value,site){this.value=value;this.site=site} }
class SourceReturn { constructor(value){this.value=value} }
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
 let i=0,depth=0,throwSite=0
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
  if(x==='void'){take('0');return ['undefined']}
  if(/^[0-9]+$/.test(x??''))return Number(x)
  if(!/^[a-z][a-zA-Z]*$/.test(x??''))throw Error('Outside atom')
  if(!eat('('))return ['name',x]
  const args=[]
  if(!eat(')')){args.push(expression());if(eat(','))args.push(expression());take(')')}
  return ['call',x,args]
 }
 function statements(stop,level=0){
  const list=[]
  while(t[i]!==stop){
   if(list.length>=4||i>=t.length)throw Error('Outside statement budget')
   if(eat('try')){
    if(level>1)throw Error('Outside try nesting')
    take('{');const body=statements('}',level+1);take('}')
    let binding,handler,cleanup
    if(eat('catch')){
     if(eat('(')){
      binding=t[i++]
      if(!/^[a-z][a-zA-Z]*$/.test(binding??'')||binding==='n')throw Error('Outside catch binding')
      take(')')
     }
     take('{');handler=statements('}',level+1);take('}')
    }
    if(eat('finally')){take('{');cleanup=statements('}',level+1);take('}')}
    if(!handler&&!cleanup)throw Error('Outside try statement')
    list.push(['try-language',body,handler,binding,cleanup]);continue
   }
   if(eat('{')){
    if(level>=1)throw Error('Outside nesting')
    list.push(['block',statements('}',level+1)]);take('}');eat(';');continue
   }
   if(eat('throw'))list.push(['throw',expression(),++throwSite])
   else if(eat('return'))list.push(['return',expression()])
   else if(t[i]==='const'||t[i]==='let'||t[i+1]==='='){
    const kind=t[i]==='const'||t[i]==='let'?t[i++]:'assign'
    const binding=t[i++]
    if(!/^[a-z][a-zA-Z]*$/.test(binding??'')||binding==='n'||kind!=='assign'&&list.some(x=>x[0]!=='assign'&&x[1]===binding))
     throw Error('Outside source binding')
    take('=');list.push([kind,binding,expression()])
   }else list.push(['effect',expression()])
   if(t[i]!==stop&&t[i]!=='try')take(';')
  }
  return list
 }
 take('import',"'./side.mjs'")
 const fns=new Map(), globals=new Map()
 while(eat('const')){
  const name=t[i++];if(!/^[a-z]+$/.test(name)||fns.has(name)||fns.size>=7)throw Error('Outside declaration')
  take('=')
  if(/^[0-9]+$/.test(t[i]??'')){globals.set(name,{kind:'const',value:Number(t[i++])});continue}
  const named=eat('function')
  if(named)take(name)
  take('(')
  const param=()=>{
   const name=t[i++]
   if(!/^[a-z]+$/.test(name??''))throw Error('Outside parameter')
   return [name,eat('=')?expression():null]
  }
  const params=[param()]
  if(eat(','))params.push(param())
  if(new Set(params.map(x=>x[0])).size!==params.length)throw Error('Outside parameters')
  take(')');if(!named)take('=>')
  let result, body=[]
  if(eat('{')){body=statements('}');take('}')}
  else result=expression()
  fns.set(name,{result,body,params})
 }
 const top=[]
 while(t[i]==='observe')top.push(expression())
 take('export','const','latest','=')
 const ending=expression()
 if(i!==t.length)throw Error('Outside top-level source')
 const trace=[Number(sideTokens[2])], entered=[], writes=[], initializations=[], numericAbrupt=[], unwound=[], finallyAudit=[], origins=[], tuples=[], defaults=[], rawArguments=[]
 let steps=0
 function evaluate(x,n,active=[],env=new Map()){
  if(++steps>192)throw Error('Outside evaluation budget')
  if(Number.isSafeInteger(x))return x
  const [op,a,b]=x
  if(op==='undefined')return undefined
  if(op==='name'){
   if(env.has(a)&&Number.isSafeInteger(env.get(a)?.value))return env.get(a).value
   if(!env.has(a))throw Error('Outside predeclared source binding: '+a)
   throw new SourceTDZ('Source local unavailable before initialization: '+a)
  }
  if(op==='plus')return evaluate(a,n,active,env)+evaluate(b,n,active,env)
  if(op==='less')return evaluate(a,n,active,env)<evaluate(b,n,active,env)
  if(op==='choose')return evaluate(evaluate(a,n,active,env)?b:x[3],n,active,env)
  if(op==='seq'){evaluate(a,n,active,env);return evaluate(b,n,active,env)}
  if(op==='call'){
   const values=b.map(arg=>evaluate(arg,n,active,env)),value=values[0]
   if(a==='observe'){assert(values.length===1&&Number.isSafeInteger(value));trace.push(value);return undefined}
   const fn=fns.get(a)
   if(!fn||values.length>fn.params.length||values.length<fn.params.filter(([,init])=>!init).length||active.includes(a)||active.length>=4)throw Error('Outside call graph')
   const stack=[...active,a]
   entered.push(a)
   if(fn.params.length===2){
    rawArguments.push([a,values])
    const projected=[...values]
    while(projected.length&&projected.at(-1)===undefined)projected.pop()
    tuples.push([a,projected.map(x=>x===undefined?null:x)])
   }
   try{
    const params=new Map([...globals,...fn.params.map(([name])=>[name,{kind:'const'}])])
    for(const [i,[name,initializer]] of fn.params.entries()){
     let bound=values[i]
     if(bound===undefined){
      if(!initializer)throw Error('Outside missing default')
      bound=evaluate(initializer,value,stack,params)
      defaults.push([a,i,bound])
     }
     params.get(name).value=bound
    }
    const locals=runStatements(fn.body,params,value,stack)
    if(fn.result===undefined)throw Error('Outside bounded return')
    return evaluate(fn.result,value,stack,locals)
   }catch(error){
    if(error instanceof SourceReturn)return error.value
    if(error instanceof SourceNumericThrow)unwound.push([a,error.value])
    throw error
   }
  }
  throw Error('Outside observed-call evaluation')
 }
 function runStatements(list,parent,n,active){
  const locals=new Map(parent)
  for(const [kind,name] of list)if(kind==='const'||kind==='let')locals.set(name,{kind})
  for(const [kind,name,init,catchName,cleanup] of list){
   if(kind==='try-language'){
    const completion=f=>{
     try{f();return null}catch(error){
      if(!(error instanceof SourceReturn || error instanceof SourceTDZ || error instanceof SourceConstWrite || error instanceof SourceNumericThrow))throw error
      return error
     }
    }
    let pending=completion(()=>runStatements(name,locals,n,active))
    if(init&&pending&&!(pending instanceof SourceReturn)){
     const caught=new Map(locals)
     if(pending instanceof SourceNumericThrow)numericAbrupt.push(['catch-number',catchName,pending.value])
     if(catchName)caught.set(catchName,{kind:'let',value:pending instanceof SourceNumericThrow?pending.value:undefined})
     pending=completion(()=>runStatements(init,caught,n,active))
    }
    if(cleanup){
     finallyAudit.push(['enter-finally',active.at(-1),pending instanceof SourceReturn?{kind:'return',value:pending.value}:
      pending instanceof SourceNumericThrow?{kind:'throw',reason:'number',value:pending.value}:null])
     const override=completion(()=>runStatements(cleanup,locals,n,active))
     if(override instanceof SourceReturn)finallyAudit.push(['return-finally',active.at(-1),override.value])
     if(override)pending=override
    }
    if(pending)throw pending
    continue
   }
   if(kind==='block'){runStatements(name,locals,n,active);continue}
   if(kind==='throw'){
    const number=evaluate(name,n,active,locals)
    if(!Number.isSafeInteger(number))throw Error('Outside numeric throw')
    numericAbrupt.push(['throw-number',number])
    origins.push([init,number])
    throw new SourceNumericThrow(number,init)
   }
   if(kind==='return')throw new SourceReturn(evaluate(name,n,active,locals))
   if(kind==='effect'){evaluate(name,n,active,locals);continue}
   const derived=evaluate(init,n,active,locals),binding=locals.get(name)
   if(kind==='assign'){
    if(!binding||!Number.isSafeInteger(binding.value))throw new SourceTDZ('Source assignment target not initialized')
    if(binding.kind!=='let')throw new SourceConstWrite('Source assignment requires initialized mutable let')
    writes.push({name,before:binding.value,after:derived,observations:[...trace]})
   }else initializations.push([name,derived])
   binding.value=derived
  }
  return locals
 }
 let result
 try{
  for(const s of top)evaluate(s)
  result={latest:evaluate(ending)}
 }catch(error){
  if(!(error instanceof SourceNumericThrow))throw error
  result={error:error.value,site:error.site}
 }
 return {trace,...result,entered,writes,initializations,numericAbrupt,unwound,finallyAudit,origins,tuples,defaults,rawArguments}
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
 const {entered:_audit,writes:_writes,initializations:_initializations,numericAbrupt:_abrupt,unwound:_unwound,finallyAudit:_finally,origins:_origins,tuples:_tuples,defaults:_defaults,rawArguments:_raw,...model}=sourceModel(text,baseline[side]), source={...baseline,[entry]:text}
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

for(const [pin,kind] of [[process.argv[3],'dag'],[process.argv[4],'paired'],[process.argv[5],'conditional'],[process.argv[6],'expression'],[process.argv[7],'local'],[process.argv[8],'write'],[process.argv[9],'shadow'],[process.argv[10],'caught'],[process.argv[11],'caught-const'],[process.argv[12],'caught-number'],[process.argv[13],'unwind'],[process.argv[14],'finally'],[process.argv[16],'tuple'],[process.argv[17],'defaults'],[process.argv[18],'parameter-tdz']]){
 if(!pin)continue
 const paired=kind==='paired', conditional=kind==='conditional', expression=kind==='expression', local=kind==='local', write=kind==='write', shadow=kind==='shadow', caught=kind==='caught', constant=kind==='caught-const', numeric=kind==='caught-number', unwind=kind==='unwind', cleanup=kind==='finally', tuple=kind==='tuple', defaults=kind==='defaults', parameterTdz=kind==='parameter-tdz'
 const dagRoot=join(resolve(pin),'experiments/durable-follow-up')
 const dagLoad=f=>import(pathToFileURL(join(dagRoot,f)).href)
 const {compileNamespaceSourceMapping:compile,verifyNamespaceSourceMapping:verify}=await dagLoad('linked-source-manifest.mjs')
 const {createLinkedModuleStepper:step}=await dagLoad('linked-module-envelope.mjs')
 const folder=join(dagRoot,'lexical-callable-fixtures',parameterTdz?'parameter-tdz':defaults?'tuple-default':tuple?'tuple-call':cleanup?'sync-finally':unwind?'unwind-number':numeric?'caught-number':constant?'caught-const':caught?'caught-tdz':shadow?'local-shadow':write?'local-set':local?'local-call':expression?'expression-call':conditional?'conditional-call':paired?'paired-calls':'call-dag')
 const original=Object.fromEntries([entry,side].map(f=>[f,readFileSync(join(folder,f),'utf8')]))
 const oldDag=compile(original,entry)
 for(const flip of [false,true]){
  const [oldOrder,newOrder]=parameterTdz?['pair(void 0, g(value + 10))','pair(void 0, g(value + 11))']:defaults?['pair(g(value + 1), zero(0))','pair(g(value + 1), 0)']:tuple?['fail(value + 2)','fail(value + 1)']:cleanup?['try { return h(value + 2) } finally','try { throw h(value + 2) } finally']:unwind?[
   'middle(value + 2) + h(n + 30)','h(n + 30) + middle(value + 2)',
  ]:numeric?[
   'catch (reason) { return g(reason + 1) }','catch (failure) { return g(failure + 1) }',
  ]:constant?[
   'const value = g(n + 1); try { value = h(n + 2) } catch (error) { observe(80) } return h(value + 0)',
   'const prior = g(n + 1); try { prior = h(n + 2) } catch (error) { observe(80) } return h(prior + 0)',
  ]:caught?[
   'let value = g(n + 1); try { let value = h(value + 2) } catch (error) { observe(70) } return h(value + 0)',
   'let prior = g(n + 1); try { let prior = h(prior + 2) } catch (error) { observe(70) } return h(prior + 0)',
  ]:shadow?['let value = g(n + 1); { let value = h(n + 2); g(value + 1) } return h(value + 0)','let prior = g(n + 1); { let prior = h(n + 2); g(prior + 1) } return h(prior + 0)']:write?['4 + h(n + 2)','h(n + 2) + 4']:local?['const value = g(n + 1); let next = h(value + value); return next + value','const prior = g(n + 1); let next = h(prior + prior); return next + prior']:expression?['g(h(n + 2))','h(g(n + 2))']:conditional?['g(n + 5) + h(n + 7)','h(n + 7) + g(n + 5)']:paired?['g(n + 2) + h(n + 1)','h(n + 1) + g(n + 2)']:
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
  if(parameterTdz){
   assert.deepEqual(model.trace,flip?[9,32,37,3,11,11,13,42,47,2,10]:[9,32,37,3,11,11,12,42,47,2,10])
   assert.equal(model.latest,10)
   assert.deepEqual(model.rawArguments,[['pair',[]],['pair',[8]],['pair',[undefined,flip?18:17]],['pair',[7]]])
   assert.deepEqual(model.defaults,[['pair',1,3],['pair',1,3]])
   assert.deepEqual(callAudits.flatMap(events=>events.filter(x=>x[0]==='argument-tuple')
    .map(([,id,values])=>[id.split(':').at(-1),values])),model.tuples)
   for(const failed of [callAudits[0],callAudits[2]]){
    assert.deepEqual(failed.filter(x=>x[0].includes('parameter-reference-error')).map(x=>x[0]),
     ['throw-parameter-reference-error','catch-parameter-reference-error'])
    assert(!failed.some(x=>x[0]==='observe'&&x[1].endsWith(':pair')))
   }
  }else if(defaults){
   assert.deepEqual(model.trace,flip?[9,3,11,19,3,0,8,4,12,21,2,0]:
    [9,3,11,19,3,0,0,8,4,12,21,2,0,0])
   assert.equal(model.latest,7)
   assert.deepEqual(model.rawArguments,[['pair',[8]],['pair',[8,0]],['pair',[9,undefined]],['pair',[7,0]]])
   assert.deepEqual(model.defaults,[['pair',1,11],['pair',1,12]])
   assert.deepEqual(callAudits.flatMap(events=>events.filter(x=>x[0]==='argument-tuple')
    .map(([,id,values])=>[id.split(':').at(-1),values])),model.tuples)
   assert.deepEqual(callAudits.flatMap(events=>events.filter(x=>x[0]==='default-parameter')
    .map(([,id,i,value])=>[id.split(':').at(-1),i,value])),model.defaults)
  }else if(tuple){
   assert.deepEqual(model.trace,flip?[9,3,4,21,22,8,14,23,3,8,14,23,2,3,19]:
    [9,3,4,21,22,8,14,23,3,9,15,24,2,3,19])
   assert.equal(model.latest,20)
   assert.deepEqual(callAudits.flatMap(events=>events.filter(x=>x[0]==='argument-tuple')
    .map(([,id,values])=>[id.split(':').at(-1),values])),model.tuples)
   assert.deepEqual(model.tuples,[['pair',[8,13]],['pair',[7,12]]])
   for(const failed of callAudits.slice(1,3))assert(!failed.some(x=>x[0]==='enter'&&x[1].endsWith(':pair')))
   if(flip)assert.deepEqual(model.numericAbrupt.filter(x=>x[0]==='throw-number').map(x=>x[1]),[13,13])
  }else if(cleanup){
   assert.deepEqual(model.trace,[9,2,9,10,15,3,13,11,16,1,11,9])
   assert.equal(model.latest,14)
   assert.deepEqual(callAudits.flatMap(events=>events.filter(x=>x[0].includes('finally'))
    .map(([tag,id,value])=>[tag,id.split(':').at(-1),value])),model.finallyAudit)
   assert.deepEqual(model.finallyAudit[0],['enter-finally','f',flip?
    {kind:'throw',reason:'number',value:18}:{kind:'return',value:18}])
  }else if(unwind){
   assert.deepEqual(model.trace,flip?[9,2,31,14,24,29,3,32,15,25,30,1,30,13,23]:[9,2,14,24,29,3,15,25,30,1,13,23])
   assert.equal(model.latest,28)
   assert.deepEqual(callAudits.flatMap(events=>events.filter(x=>x[0]==='unwind-call-frame')
    .map(([,id,value])=>[id.split(':').at(-1),value])),model.unwound)
  }else if(numeric){
   assert.deepEqual(model.trace,[9,2,9,19,24,3,10,20,25,1,8,18])
   assert.deepEqual(internal,['f','g','h','g','f','g','h','g','f','g','h','g'])
   assert.equal(model.latest,23)
   assert.deepEqual(callAudits.flatMap(events=>events.filter(x=>x[0]==='throw-number'||x[0]==='catch-number')
    .map(([kind,,...args])=>[kind,...args])),model.numericAbrupt)
   for(const [index,events] of callAudits.entries()){
    const abrupt=events.filter(x=>['throw-number','catch-number'].includes(x[0]))
    const exact=[18,19,17][index]
    assert.deepEqual(abrupt.map(x=>[x[0],x.at(-1)]),[['throw-number',exact],['catch-number',exact]])
    assert.deepEqual(abrupt[1].slice(2),[flip?'failure':'reason',exact])
   }
  }else if(constant){
   assert.deepEqual(model.trace,[9,2,3,80,7,16,3,4,80,8,17,1,2,80,6])
   assert.deepEqual(internal,['f','g','h','h','f','g','h','h','f','g','h','h'])
   assert.equal(model.latest,15)
   assert.deepEqual(model.writes,[])
   for(const events of callAudits){
    const thrown=events.findIndex(x=>x[0]==='throw-type-error'),caughtAt=events.findIndex(x=>x[0]==='catch-type-error')
    assert.equal(events.slice(0,thrown).filter(x=>x[0]==='observe'&&x[1].endsWith(':h')).length,1)
    assert(caughtAt>thrown)
    assert(!events.some(x=>x[0]==='set-local'))
   }
   assert.throws(()=>compile({...source,[entry]:source[entry].replace('const '+(flip?'prior':'value'),'let '+(flip?'prior':'value'))},entry),/initialized const/)
  }else if(caught){
   assert.deepEqual(model.trace,[9,2,70,7,16,3,70,8,17,1,70,6])
   assert.deepEqual(internal,['f','g','h','f','g','h','f','g','h'])
   assert.equal(model.latest,15)
   for(const events of callAudits){
    assert.deepEqual(events.filter(x=>x[0].includes('reference-error')).map(x=>x[0]),
     ['throw-reference-error','catch-reference-error'])
    assert.equal(events.filter(x=>x[0]==='enter'&&x[1].endsWith(':h')).length,1)
   }
   const bad={...source,[entry]:original[entry].replace('h(value + 2)','outside(value + 2)')}
   assert.throws(()=>compile(bad,entry))
   assert.throws(()=>sourceModel(original[entry].replace('h(value + 2)','h(absent + 2)'),original[side]),/Outside predeclared source binding/)
  }else if(shadow){
   assert.deepEqual(model.trace,[9,2,3,13,7,16,3,4,14,8,17,1,2,12,6])
   assert.equal(model.latest,15)
   const initializations=callAudits.flatMap(events=>events.filter(x=>x[0]==='initialize-local').map(x=>x.slice(2)))
   assert.deepEqual(initializations,model.initializations)
   const noShadow={...original,[entry]:original[entry].replace(
    '{ let value = h(n + 2); g(value + 1) }','{ let inner = h(n + 2); g(inner + 1) }',
   )}
   const renamed=sourceModel(noShadow[entry],noShadow[side])
   assert.deepEqual({trace:renamed.trace,latest:renamed.latest},projection)
   assert.throws(()=>compile(noShadow,entry),/Expected bounded lexical shadow block/)
   const invalid={...source,[entry]:readFileSync(join(folder,'tdz.mjs'),'utf8')}
   assert.throws(()=>sourceModel(invalid[entry],invalid[side]),ReferenceError)
   assert.throws(()=>compile(invalid,entry),/Shadowed local used before initialization/)
   const tdz=JSON.parse(execFileSync('node',['--max-old-space-size=32',join(folder,'native.mjs'),'tdz'],
    {timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
   assert.deepEqual(tdz,{error:'ReferenceError',trace:[9,2]})
  }else if(write){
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
 console.log(parameterTdz?'2 later-parameter TDZ source/model/target/native comparisons; supplied argument effects happen before failed binding':defaults?'2 ordered defaults parser/model/target/native comparisons; source omission differs from void zero but projects same default decision':tuple?'2 ordered tuple parser/model/target/native comparisons; equal throw payload, different prior effects':cleanup?'2 synchronous finally parser/model/target/native comparisons; identical pending scalar/visible effects, distinct completion kind':unwind?'2 unwind parser/model/target/native comparisons; later sibling is suppressed only on throw-first branch':numeric?'2 numeric throw parser/model/target/native comparisons; exact caught scalar and rename':constant?'2 caught const parser/model/target/native comparisons; RHS precedes TypeError and no write':caught?'2 caught TDZ parser/model/target/native comparisons; source error caught before callee entry':shadow?'2 scoped shadow parser/model/target/native comparisons; rename and TDZ boundary verified':write?'2 local-write source/model/target/native comparisons; same markers/results after operand rewrite; const write refused':local?'2 lexical binding source/model/target/native comparisons; single evaluation, forward/self reads refused':expression?'2 normalized expression source/model/target/native comparisons; nested arguments reverse effect and visit order at equal result':conditional?'2 conditional source/model/target/native comparisons; modified dormant arm changes only selected effects':paired?'2 paired-call parser/model/target/native comparisons; equal result, sibling visitation and visible order differ':'2 DAG parser/model/target/native comparisons; identical call sequence but independently observable order differs')
}

if(process.argv[15]){
 const nextRoot=join(resolve(process.argv[15]),'experiments/durable-follow-up')
 const nextLoad=f=>import(pathToFileURL(join(nextRoot,f)).href)
 const {compileNamespaceSourceMapping:compile,verifyNamespaceSourceMapping:verify}=await nextLoad('linked-source-manifest.mjs')
 const {createLinkedModuleStepper:step}=await nextLoad('linked-module-envelope.mjs')
 const folder=join(nextRoot,'lexical-callable-fixtures/sync-rethrow')
 const original=Object.fromEntries([entry,side].map(f=>[f,readFileSync(join(folder,f),'utf8')]))
 const oldPlan=compile(original,entry)
 for(const rename of [false,true]){
  const source={...original,[entry]:rename?original[entry].replace(
   'catch (reason) { throw reason }','catch (again) { throw again }'):original[entry]}
  const model=sourceModel(source[entry],source[side])
  const machine=step(compile(source,entry).envelope,{exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}})
  const signals=[]
  for(let i=0;i<24;i++){
   const row=machine.step()
   if(!row)break
   assert(i<23)
   signals.push(...row.signals)
  }
  const terminal=machine.result()
  assert.equal(terminal.status,'SourceThrow');assert.equal(terminal.output,undefined)
  const thrown=signals.find(x=>x.kind==='uncaught-synchronous-throw').completion
  const events=signals.find(x=>x.kind==='bounded-ordinary-call').events
  assert.deepEqual(events.filter(x=>x[0]==='throw-number').map(x=>[x[3].site,x[2]]),model.origins)
  assert.deepEqual(model.origins,[[1,18],[2,18]])
  const target={trace:terminal.trace.map(([,v])=>v),error:thrown.value}
  assert.deepEqual(target,{trace:model.trace,error:model.error})
  assert.equal(thrown.origin.site,model.site)
  assert.deepEqual(model.trace,[9,2,9,10])
  if(rename)assert.throws(()=>verify(source,entry,oldPlan))
  const tmp=mkdtempSync(join(tmpdir(),'observed-rethrow-'))
  try{
   for(const [file,text] of Object.entries(source))writeFileSync(join(tmp,file),text)
   writeFileSync(join(tmp,'native.mjs'),readFileSync(join(folder,'native.mjs')))
   const native=JSON.parse(execFileSync('node',['--max-old-space-size=32',join(tmp,'native.mjs')],
    {timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
   assert.deepEqual(native,target)
  }finally{rmSync(tmp,{recursive:true,force:true})}
 }
 console.log('2 source rethrow parser/model/target/native comparisons; same payload at separate modeled sites')
}
