import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const base=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const load=name=>import(new URL(name,base))
const prim=(root,name)=>import(pathToFileURL(resolve(root,name)))
const {parse}=await import(pathToFileURL(resolve(process.env.INLINE_PROGRAM_YAML)))
const {readSource}=await prim(process.env.ORDINARY_PROGRAM_CUT_ROOT,'contract.mjs')
const {encodeOrdinaryProgramCut,readOrdinaryProgramCut,inspectOrdinaryProgramCut,abruptProgramCutFormat}=
  await prim(process.env.ORDINARY_PROGRAM_CUT_ROOT,'ordinary-program-cut.mjs')
const predecessor=await prim(process.env.OLD_CUT_ROOT,'ordinary-program-cut.mjs')
const {deriveInlineOrdinaryDiagnostic,deriveInlineAbruptDiagnostic,verifyInlineAbruptDiagnostic}=await load('inline-graphdl-certificate.mjs')
const {runOrdinaryProgramCut,inspectOrdinaryProgramCutAdapter}=await load('ordinary-program-cut-adapter.mjs')
const reader={parse,readSource}, selected={entry:'./entry.mjs',functionName:'choose'}, owner=selected.entry+':choose'
const deps={readOrdinaryProgramCut}
const loadYaml=name=>readFileSync(new URL('inline-ordinary-fixtures/'+name+'.yaml',base),'utf8')
const pure=deriveInlineOrdinaryDiagnostic(loadYaml('choose'),selected,reader).envelope
const oldBytes=predecessor.encodeOrdinaryProgramCut(pure)
assert.deepEqual(encodeOrdinaryProgramCut(pure),oldBytes)
assert.equal(oldBytes.byteLength,891)
assert.equal(inspectOrdinaryProgramCut(oldBytes).internal.length,0)
assert.deepEqual(predecessor.interpretOrdinaryProgramCut(oldBytes),runOrdinaryProgramCut(oldBytes,deps))
const large=loadYaml('abrupt-a').replace('throw pivot + 10','throw n < 3 ? 30 : 40')
const simplest=yaml=>yaml.replace('n < 3 ? pivot + 5 : pivot + 7','pivot + 5')
const broad=deriveInlineAbruptDiagnostic(large,selected,reader)
verifyInlineAbruptDiagnostic(large,selected,reader,broad)
assert.throws(()=>encodeOrdinaryProgramCut(broad.envelope,abruptProgramCutFormat),/expression budget/)
const cases=[
  [loadYaml('abrupt-a'),[12,15],false],
  [loadYaml('abrupt-b'),[22,25],false],
  [simplest(large),[30,40],true],
  [simplest(large.replace('30 : 40','40 : 30')),[40,30],true],
]
for(const [yaml,throws,nested] of cases){
  const output={result:nested?10:12,effects:[['observe',7]]}
  const diagnostic=deriveInlineAbruptDiagnostic(yaml,selected,reader)
  verifyInlineAbruptDiagnostic(yaml,selected,reader,diagnostic)
  const bytes=encodeOrdinaryProgramCut(diagnostic.envelope,abruptProgramCutFormat), before=bytes.slice()
  const a=inspectOrdinaryProgramCut(bytes), b=inspectOrdinaryProgramCutAdapter(bytes,deps)
  assert.deepEqual(a,b)
  assert.deepEqual(b.outcome,output)
  assert.deepEqual(runOrdinaryProgramCut(bytes,deps),output)
  const ids=[0,3]
  const expected=ids.flatMap((n,i)=>[
    ['enter',owner,n],['initialize-local',owner,'pivot',n+2],
    ...(nested?[['branch',owner,n<3]]:[]),
    ['throw-number',owner,throws[i]],['enter-finally',owner,{kind:'throw',reason:'number',value:throws[i]}],
    ...(!nested?[['branch',owner,n<3]]:[]),['return-finally',owner,i===0?7:output.result],['return',owner,i===0?7:output.result],
    i===0?['caller-observe',selected.entry,7]:['caller-publish',selected.entry+':latest',output.result],
  ])
  assert.deepEqual(b.internal,expected)
  assert.deepEqual(bytes,before)
  const saved=readOrdinaryProgramCut(bytes)
  for(const edit of [p=>p.receipt={site:1},p=>p.result[1]='string',p=>p.effects.push(['pending-throw','number',1]),p=>p.limits.calls++,
    p=>{const expr=p.program.modules[0].steps[0][2][1][3];expr[1]=expr[1][1]}]){
    const other=structuredClone(saved);edit(other)
    const invalid=new TextEncoder().encode(JSON.stringify(other))
    assert.throws(()=>inspectOrdinaryProgramCut(invalid),/Invalid closed ordinary Program/)
    assert.throws(()=>inspectOrdinaryProgramCutAdapter(invalid,deps),/Invalid closed ordinary Program/)
  }
}
console.log('4 equal-public independent abrupt byte executions, 40 invalid-domain refusals, exact 891-byte pure ABI')
