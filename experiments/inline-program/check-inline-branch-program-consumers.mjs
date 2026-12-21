import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const reader=pathToFileURL(resolve(process.env.INLINE_PROGRAM_FIXTURE_ROOT,'contract.mjs'))
const {readSource,format,reference,admit}=await import(reader)
const {parse}=await import(pathToFileURL(resolve(process.env.INLINE_PROGRAM_YAML)))
const {compileProgram,runPlan}=await import(new URL('plan.mjs',dir))
const scalar=readSource(parse(readFileSync(resolve(process.env.INLINE_PROGRAM_FIXTURE_ROOT,'fixture.yaml'),'utf8')))
const {code,dependencies}=compileProgram(scalar)
const bytes=JSON.stringify({format,code,dependencies})
const expectVersions={request:'request@1','opportunities.current':'opportunities.current@1','ai.reconnectRequest':'ai.reconnectRequest@1'}
assert.deepEqual(JSON.parse(bytes).dependencies,expectVersions)
function getFresh(){const fresh=JSON.parse(bytes);assert.equal(JSON.stringify(fresh),bytes);return fresh}
const rpcInterpreter=async (artifact,send)=>{
  const {code}=admit(artifact)
  return (await runPlan(code,{send},{steps:20})).value
}
const primitiveInterpreter=(artifact,call)=>reference(artifact,call)
const canonical=(id,note)=>id==='O7'?
  {result:'O7',trace:[['request',[]],['opportunities.current',['O7']]]}:
  {result:note,trace:[['request',[]],['ai.reconnectRequest',[note]]]}
for(const id of ['O7','O8'])for(const note of ['review','distinct fixture value']){
  const answers=[]
  for(const evaluate of [primitiveInterpreter,rpcInterpreter]){
    const trace=[], acknowledges=[]
    const artifact=getFresh()
    const provision=async(op,args)=>{
      assert(Object.hasOwn(expectVersions,op))
      trace.push([op,args])
      assert(trace.length<=2)
      return op==='request'?{id,note}:args[0]
    }
    const adapter=async batch=>{
      assert.equal(batch.length,1)
      acknowledges.push({lane:'simulated backend adapter',count:batch.length})
      const [{op,args}]=batch
      return [{ok:true,value:await provision(op,args)}]
    }
    const result=await evaluate(artifact,evaluate===rpcInterpreter?adapter:provision)
    assert.equal(JSON.stringify(artifact),bytes)
    assert.deepEqual({result,trace},canonical(id,note))
    // Acknowledgments are transport/adapter bookkeeping, not language effects.
    assert.equal(acknowledges.length,evaluate===rpcInterpreter?2:0)
    answers.push({result,trace})
  }
  assert.deepEqual(answers[0],answers[1])
}
for(const mutate of [
  p=>p.dependencies.request='request@2',
  p=>p.dependencies.unsupported='unsupported@1',
  p=>p.code[2][1][1]='unsupported',
  p=>p.format='inline-branch-fixture/2',
]){
  const artifact=getFresh();mutate(artifact)
  for(const evaluate of [primitiveInterpreter,rpcInterpreter]){
    let effects=0
    await assert.rejects(async()=>evaluate(artifact,()=>{effects++;return []}))
    assert.equal(effects,0)
  }
}
console.log('4 cross-consumer immutable artifact comparisons, distinct adapter acknowledgements, 8 incompatible admission attempts before effects')
