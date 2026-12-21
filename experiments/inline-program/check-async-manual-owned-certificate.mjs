import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const base=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const load=name=>import(new URL(name,base))
const {compileNamespaceSourceMapping}=await load('linked-source-manifest.mjs')
const {verifyAsyncOwnedCertificate}=await load('async-translation-certificate.mjs')
const {createLinkedModuleStepper}=await load('linked-module-envelope.mjs')
const entry='./entry.mjs', left='./left.mjs', right='./right.mjs'
const ids={module:left,factory:'make',closure:'work',result:'sequence'}
const texts=Object.fromEntries([entry,left,right].map(n=>[n,readFileSync(new URL('lexical-callable-fixtures/async-witness/'+n,base),'utf8')]))
function prepare(literal){
  const source=texts[left].replace('reply + 10','reply + '+literal)
  const {envelope}=compileNamespaceSourceMapping({...texts,[left]:source},entry)
  const term=(rule,immediate,operand,lexeme,startAt,premises=[])=>{
    const start=source.indexOf(lexeme,startAt)
    assert(start>=0)
    return {rule,span:[start,start+lexeme.length],operand,immediate,premises}
  }
  const span=(lexeme,startAt=0)=>term(null,null,[],lexeme,startAt).span
  const expr='delta < reply ? delta + 1 : reply + '+literal
  const guard=source.indexOf(expr), yes=source.indexOf('delta + 1',guard), no=source.indexOf('reply + '+literal,yes)
  const anchor=[0,2,2,3], at=(...p)=>[...anchor,...p]
  const proof=term('choose-lazy',null,at(),expr,guard,[
    term('less-ltr',null,at(1),'delta < reply',guard,[
      term('read-formal','delta',at(1,1),'delta',guard),
      term('read-bound-reply','reply',at(1,2),'reply',guard),
    ]),
    term('add-ltr',null,at(2),'delta + 1',yes,[
      term('read-formal','delta',at(2,1),'delta',yes),
      term('number',1,at(2,2),'1',yes),
    ]),
    term('add-ltr',null,at(3),'reply + '+literal,no,[
      term('read-bound-reply','reply',at(3,1),'reply',no),
      term('number',literal,at(3,2),String(literal),no),
    ]),
  ])
  const point=[left,left+':work',1]
  const packet={format:'portable-async-owned-certificate/1',claim:'one-local-await-fulfill-integer-or-reject/1',...ids,
    bindings:[['x',span('x',source.indexOf('(x)')),[0,2,1]],
      ['delta',span('delta',source.indexOf('(delta)')),[0,2,2,1]],
      ['reply',span('reply',source.indexOf('const reply')),[0,2,2,2]]],
    values:[7,4,2],sequence:[
      {rule:'open-owned-await',span:span('await pause(1)'),operand:[0,2,3],point},
      {rule:'resume-owned-await',span:span('return x += ('+expr+')'),point,reply:'reply',proof},
      {rule:'caller-write-after-return',span:span('sequence = await work(2)'),instruction:4,cell:left+':sequence'},
    ]}
  return {source,envelope,packet}
}
const a=prepare(10), b=prepare(11)
for(const item of [a,b]){
  assert.deepEqual(verifyAsyncOwnedCertificate(item.source,item.envelope,ids,structuredClone(item.packet)).location,
    {owner:left,closure:left+':work',site:1})
  for(const edit of [p=>p.sequence[0].point[2]=2, p=>p.sequence[1].proof.premises.reverse(),
    p=>p.bindings[2][2]=[0,2,2,1],p=>p.sequence[2].cell=right+':sequence']){
    const bad=structuredClone(item.packet);edit(bad)
    assert.throws(()=>verifyAsyncOwnedCertificate(item.source,item.envelope,ids,bad),/certificate/i)
  }
}
assert.throws(()=>verifyAsyncOwnedCertificate(a.source,b.envelope,ids,a.packet),/certificate/i)
assert.throws(()=>verifyAsyncOwnedCertificate(b.source,b.envelope,ids,a.packet),/certificate/i)
const exportRead={module:entry,export:'latest',cell:entry+':latest',type:'number'}
const replies=(x)=>[{owner:left,occurrence:1,fulfilled:x!==null,...(x===null?{}:{value:x})},
  {owner:right,occurrence:1,fulfilled:true,value:3}]
for(const edit of [
  rs=>rs[0].occurrence=2,rs=>rs[0].site=1,rs=>rs[0].owner=right,
  rs=>rs[0]=a.packet.sequence[0],rs=>rs[0].certificate=a.packet,
]){
  const fixtureReplies=replies(4);edit(fixtureReplies)
  assert.throws(()=>createLinkedModuleStepper(a.envelope,{exportRead,fixtureReplies}),/fixture replies/)
}
const observed=[]
for(const x of [4,1,null])for(const [item,literal] of [[a,10],[b,11]]){
  const m=createLinkedModuleStepper(item.envelope,{exportRead,fixtureReplies:replies(x)}), rows=[]
  for(let t;(t=m.step());)rows.push(t)
  const jobs=rows.filter(r=>r.job.url===left).filter(r=>['deliver-namespace-fixture','resume-async-closure','resume-async-closure-caller'].includes(r.job.kind))
  assert.deepEqual(jobs.map(r=>r.job.kind),['deliver-namespace-fixture','resume-async-closure','resume-async-closure-caller'])
  for(const row of jobs){assert.equal(row.job.occurrence,1);assert.equal(row.job.site,undefined)}
  const capture=jobs[1].signals.filter(s=>s.kind==='write-parameter-cell')
  const writes=jobs[2].signals.filter(s=>s.kind==='write-async-closure-result')
  assert.equal(capture.length,x===null?0:1)
  assert.equal(writes.length,x===null?0:1)
  if(x!==null)assert.deepEqual(capture[0].reads,['argument','reply',2<x?'argument':'reply'])
  const got=m.result()
  assert.equal(got.output?.value,x===null?undefined:7+(2<x?3:x+literal))
  observed.push(got)
}
assert.deepEqual(observed[0],observed[1]);assert.notDeepEqual(observed[2],observed[3]);assert.deepEqual(observed[4],observed[5])
console.log('2 independently hand-built async derivations, 6 actual phase projections, 5 non-receipt substitutions refused')
