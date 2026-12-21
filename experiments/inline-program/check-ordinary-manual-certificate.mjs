import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const load=name=>import(new URL(name,dir))
const {compileNamespaceSourceMapping}=await load('linked-source-manifest.mjs')
const {verifyOrdinaryPureCertificate}=await load('ordinary-translation-certificate.mjs')
const {runBoundedOrdinaryCall}=await load('bounded-recursion.mjs')
const selector={module:'./entry.mjs',binding:'pick'}, cell=selector.module+':pick'
function prepare(delta){
  const source=`import './side.mjs';
const pick = (n) => { const slot = n; return n < 3 ? slot : slot + ${delta}; };
export const latest = pick(2);
`
  const {envelope}=compileNamespaceSourceMapping({[selector.module]:source,'./side.mjs':'observe(9);'},selector.module)
  const steps=envelope.modules.find(m=>m.url===selector.module).steps
  const instruction=steps.findIndex(step=>step[0]==='eval-default-callable'&&step[1]===cell)
  const row=(rule,datum,operand,start,width,premises=[])=>({rule,span:[start,start+width],operand,datum,premises})
  const init=source.indexOf('= n;',source.indexOf('const slot'))+2
  const guard=source.indexOf('n < 3')
  const yes=source.indexOf('slot',guard)
  const no=source.indexOf('slot',yes+4)
  const bind=source.indexOf('{ const slot')
  const proof=row('bind-const','slot',[1],bind,source.indexOf('}',no)+1-bind,[
    row('formal','n',[1,2],init,1),
    row('select-lazy',null,[1,3],guard,no+8-guard,[
      row('less-ltr',null,[1,3,1],guard,5,[
        row('formal','n',[1,3,1,1],guard,1),row('literal',3,[1,3,1,2],guard+4,1)]),
      row('read-const','slot',[1,3,2],yes,4),
      row('add-ltr',null,[1,3,3],no,8,[
        row('read-const','slot',[1,3,3,1],no,4),row('literal',delta,[1,3,3,2],no+7,1)]),
    ]),
  ])
  const packet={format:'portable-ordinary-pure-certificate/1',claim:'one-argument-f64-small-integer/1',
    ...selector,instruction,formal:'n',proof}
  return {source,envelope,packet,rig:steps[instruction][2]}
}
const a=prepare(1),b=prepare(2)
for(const item of [a,b]){
  assert.equal(verifyOrdinaryPureCertificate(item.source,item.envelope,selector,structuredClone(item.packet)).checked,10)
  const wrong=structuredClone(item.packet)
  wrong.proof.premises[1].premises[1].rule='formal'
  assert.throws(()=>verifyOrdinaryPureCertificate(item.source,item.envelope,selector,wrong),/certificate/i)
  const reordered=structuredClone(item.packet)
  reordered.proof.premises[1].premises.reverse()
  assert.throws(()=>verifyOrdinaryPureCertificate(item.source,item.envelope,selector,reordered),/certificate/i)
}
assert.throws(()=>verifyOrdinaryPureCertificate(b.source,b.envelope,selector,a.packet),/certificate/i)
assert.throws(()=>verifyOrdinaryPureCertificate(a.source,b.envelope,selector,a.packet),/certificate/i)
for(const arg of [-0,0,1,2,3]){
  const left=runBoundedOrdinaryCall(cell,a.rig,()=>assert.fail('unexpected external call'),arg,1)
  const right=runBoundedOrdinaryCall(cell,b.rig,()=>assert.fail('unexpected external call'),arg,1)
  assert(Object.is(left.result,arg<3?arg:arg+1))
  assert(Object.is(right.result,arg<3?arg:arg+2))
  assert.equal(left.events.find(([kind])=>kind==='branch')[2],arg<3)
  assert.equal(right.events.find(([kind])=>kind==='branch')[2],arg<3)
}
for(const outOfContract of [-1,4,Infinity,NaN,0.5])
  assert.throws(()=>runBoundedOrdinaryCall(cell,a.rig,()=>{},outOfContract,1),/Invalid bounded ordinary call/)
console.log('2 hand-built certificates (no producer); stale/retargeted/unordered terms rejected; 10 actual bounded runtime cases with preserved −0')
