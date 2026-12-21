import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {readSource}=await import(pathToFileURL(resolve(process.env.INLINE_PROGRAM_FIXTURE_ROOT,'contract.mjs')))
const {parse}=await import(pathToFileURL(resolve(process.env.INLINE_PROGRAM_YAML)))
const {deriveInlineOrdinaryDiagnostic,verifyInlineOrdinaryDiagnostic}=await import(new URL('inline-graphdl-certificate.mjs',dir))
const {createLinkedModuleStepper}=await import(new URL('linked-module-envelope.mjs',dir))
const {compileNamespaceSourceMapping}=await import(new URL('linked-source-manifest.mjs',dir))
const yaml=readFileSync(new URL('inline-ordinary-fixtures/choose.yaml',dir),'utf8')
const direct=readFileSync(new URL('inline-ordinary-fixtures/entry.mjs',dir),'utf8')
const reader={parse,readSource}, selector={entry:'./entry.mjs',functionName:'choose'}
const probeName='__fixture_inline_diagnostic_was_executed'
let calls=0
globalThis[probeName]=()=>{calls++;return 0}
try{
  const original=deriveInlineOrdinaryDiagnostic(yaml,selector,reader)
  assert.equal(original.normalizedSource,readSource(parse(yaml)))
  const equalWrappers=[
    yaml.replaceAll('\n','\r\n'),
    '# independent wrapper comment\n'+yaml,
  ]
  for(const wrapped of equalWrappers){
    assert.notEqual(wrapped,yaml)
    assert.equal(readSource(parse(wrapped)),original.normalizedSource)
    assert.deepEqual(deriveInlineOrdinaryDiagnostic(wrapped,selector,reader),original)
    verifyInlineOrdinaryDiagnostic(wrapped,selector,reader,structuredClone(original))
  }
  const stripped=yaml.replace('source: |','source: |-')
  const extra=yaml.replace('source: |','source: |+')+'\n'
  for(const variant of [stripped,extra]){
    const normalized=readSource(parse(variant)), modified=deriveInlineOrdinaryDiagnostic(variant,selector,reader)
    assert.notEqual(normalized,original.normalizedSource)
    assert.equal(modified.normalizedSource,normalized)
    assert.deepEqual(modified.envelope,original.envelope)
    assert.throws(()=>verifyInlineOrdinaryDiagnostic(variant,selector,reader,original),/normalized source identity/)
  }
  const directEnvelope=compileNamespaceSourceMapping({[selector.entry]:direct},selector.entry).envelope
  assert.deepEqual(directEnvelope,original.envelope)
  for(const wrapper of ['\npermission: true\n','\nFunction: {}\n'])
    assert.throws(()=>deriveInlineOrdinaryDiagnostic(yaml+wrapper,selector,reader),/closed plain data|keys must be unique/i)
  assert.throws(()=>deriveInlineOrdinaryDiagnostic(yaml+'      '+probeName+'()\n',selector,reader),/one inline declaration/)
  assert.throws(()=>deriveInlineOrdinaryDiagnostic(yaml.replace('pivot + 7',probeName+'()'),selector,reader),/source expression grammar/)
  assert.equal(calls,0)
  const wrong=structuredClone(original)
  wrong.envelope.modules[0].steps[2][2][2]=0
  assert.throws(()=>verifyInlineOrdinaryDiagnostic(yaml,selector,reader,wrong),/caller harness/)
  const ineligible={module:selector.entry,export:'choose',cell:selector.entry+':choose',type:'number'}
  assert.throws(()=>createLinkedModuleStepper(original.envelope,{exportRead:ineligible}),/export/i)
  const m=createLinkedModuleStepper(original.envelope,{exportRead:{module:selector.entry,export:'latest',cell:selector.entry+':latest',type:'number'}})
  while(m.step()){}
  assert.equal(m.result().output.value,12)
  assert.deepEqual(m.result().trace,[[selector.entry,7]])
  assert.equal(calls,0)
}finally{delete globalThis[probeName]}
console.log('Original exact reader; CRLF/comment wrapper equivalence, two chomp identities, rejected executable/authority-shaped input, separate local run')
