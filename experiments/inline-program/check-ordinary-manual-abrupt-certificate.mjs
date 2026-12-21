import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const load=name=>import(new URL(name,dir))
const {compileNamespaceSourceMapping}=await load('linked-source-manifest.mjs')
const {verifyOrdinaryAbruptCertificate}=await load('ordinary-translation-certificate.mjs')
const {runBoundedOrdinaryCall}=await load('bounded-recursion.mjs')
const selector={module:'./entry.mjs',binding:'pick'}, cell=selector.module+':pick'
function prepare(delta){
  const source=`import './side.mjs';
const pick = (n) => { const slot = n; try { throw slot + ${delta}; } finally { return slot; } };
export const latest = pick(2);
`
  const {envelope}=compileNamespaceSourceMapping({[selector.module]:source,'./side.mjs':'observe(9);'},selector.module)
  const steps=envelope.modules.find(m=>m.url===selector.module).steps
  const instruction=steps.findIndex(step=>step[0]==='eval-default-callable'&&step[1]===cell)
  const row=(rule,datum,operand,start,width,premises=[])=>({rule,span:[start,start+width],operand,datum,premises})
  const init=source.indexOf('= n;',source.indexOf('const slot'))+2
  const bind=source.indexOf('{ const slot')
  const tr=source.indexOf('try {')
  const thr=source.indexOf('throw slot')
  const ret=source.indexOf('return slot')
  const finallyEnd=source.indexOf('}',ret)+1
  const proof=row('bind-const','slot',[1],bind,source.indexOf('}',finallyEnd)+1-bind,[
    row('formal','n',[1,2],init,1),
    row('finally-replace-throw',null,[1,3],tr,finallyEnd-tr,[
      row('protected-throw-number',null,[1,3,1],thr,15,[
        row('add-ltr',null,[1,3,1,1],thr+6,8,[
          row('read-const','slot',[1,3,1,1,1],thr+6,4),row('literal',delta,[1,3,1,1,2],thr+13,1),
        ]),
      ]),
      row('cleanup-return-number',null,[1,3,2],ret,12,[
        row('read-const','slot',[1,3,2],ret+7,4),
      ]),
    ]),
  ])
  const packet={format:'portable-ordinary-abrupt-certificate/1',claim:'one-argument-f64-small-integer-throw-finally-return/1',
    ...selector,instruction,formal:'n',proof,flow:['initialize-const','protected-throw<number>','enter-finally-with-throw<number>',
      'cleanup-return<number>','public-return<number>']}
  return {source,envelope,packet,rig:steps[instruction][2]}
}
const a=prepare(1),b=prepare(2)
for(const item of [a,b]){
  const got=verifyOrdinaryAbruptCertificate(item.source,item.envelope,selector,structuredClone(item.packet))
  assert.equal(got.checked,9)
  assert.deepEqual(got.completions,{
    pending:{kind:'throw',type:'number',valueOperand:[1,3,1,1]},
    cleanup:{kind:'return',type:'number',valueOperand:[1,3,2]},
    public:{kind:'return',selected:'cleanup'},
  })
  for(const edit of [
    p=>p.proof.premises[1].premises[0].premises[0].premises[0].datum='n',
    p=>p.proof.premises[1].premises[1].premises[0].operand=[1,3,1,1],
    p=>p.flow.splice(2,1,'enter-finally-with-return<number>'),
  ]){
    const changed=structuredClone(item.packet);edit(changed)
    assert.throws(()=>verifyOrdinaryAbruptCertificate(item.source,item.envelope,selector,changed),/certificate/i)
  }
}
assert.throws(()=>verifyOrdinaryAbruptCertificate(b.source,b.envelope,selector,a.packet),/certificate/i)
assert.throws(()=>verifyOrdinaryAbruptCertificate(a.source,b.envelope,selector,a.packet),/certificate/i)
const events=new Set(['initialize-local','throw-number','enter-finally','return-finally'])
for(const arg of [-0,0,1,2,3])for(const [delta,item] of [[1,a],[2,b]]){
  const observed=runBoundedOrdinaryCall(cell,item.rig,()=>assert.fail('unexpected capability'),arg,1)
  assert(Object.is(observed.result,arg))
  assert.deepEqual(observed.events.filter(([kind])=>events.has(kind)),[
    ['initialize-local',cell,'slot',arg],
    ['throw-number',cell,arg+delta],
    ['enter-finally',cell,{kind:'throw',reason:'number',value:arg+delta}],
    ['return-finally',cell,arg],
  ])
}
console.log('2 hand-authored abrupt packets; 10 actual typed pending/cleanup outcomes including signed zero; stale and wrong-scope/phase terms refused')
