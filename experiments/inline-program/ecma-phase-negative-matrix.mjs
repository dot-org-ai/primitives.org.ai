import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve,dirname} from 'node:path'

const here=dirname(fileURLToPath(import.meta.url))
const root=resolve(process.env.ESM_AUDIT_ROOT || resolve(process.env.HOME,'projects/.esm-proof-audit'))
const local=(script,...args)=>['bun',[resolve(here,script),...args.map(a=>a.startsWith('--')?a:resolve(root,a))],here,undefined,/\S/]
const test=(ref,file,pattern)=>['bun',['test','experiments/durable-follow-up/'+file+'.test.mjs','-t',pattern],resolve(root,ref),undefined,/1 pass\b/]
const wire=(ref,pattern)=>['bash',['experiments/durable-follow-up/run-coexistence.sh'],resolve(root,ref),{PRIMITIVES_REPO:resolve(process.env.HOME,'projects/primitives.org.ai')},pattern]
const rows=[
 {id:'checker-typeof', phase:'TypeScript typecheck before emit',
  anchors:['sec-typeof-operator-runtime-semantics-evaluation','sec-declarative-environment-records-getbindingvalue-n-s'],
  authored:'012c251e6ba5709c581284d315f99ebb6b770c70',
  negative:'TS2304 (unresolvable) / TS2448 (TDZ) stop checked emit.',
  comparison:'Native authored unresolvable typeof returns undefined, direct read and TDZ throw; initialized case emits and runs.',
  check:test('012c251','typescript-generator-port','strict TS refuses unresolved and TDZ reads')},
 {id:'portable-lowering-gap',phase:'portable source admission, not ECMAScript early error',
  anchors:['sec-continue-statement-runtime-semantics-evaluation','sec-labelled-statements'],
  authored:'f7e7386e5244697234d5be29884ecd56795288d0 -> 3fa5601062742f0af82bfceebd07f90a0aba4255',
  negative:'Same later-arm continue source is valid native; older profile refuses at lowering.',
  comparison:'Identical source admitted at later pin, native effect order and owner/ordinal agree. Unknown target still negative.',
  check:local('check-loop-label-suffix-control.mjs','f7e7386e'),
  contrast:local('check-loop-label-suffix-control.mjs','3fa56010','--later-arm')},
 {id:'caught-runtime-tdz',phase:'language runtime, catchable ReferenceError',
  anchors:['sec-declarative-environment-records-getbindingvalue-n-s','sec-try-statement-runtime-semantics-evaluation'],
  authored:'619bd35c',
  negative:'Admitted lexical read throws before callee can run.',
  comparison:'Catch runs, prior effects remain, outer binding is observed after scope restoration.',
  check:test('619bd35c','lexical-callable','a caught lexical TDZ aborts before callee entry')},
 {id:'terminal-module-tdz',phase:'runtime error propagates to module endpoint',
  anchors:['sec-functiondeclarationinstantiation','sec-source-text-module-records'],
  authored:'80970872eeedaefb601c488f1e704ceb80de11ad',
  negative:'Braced let read is admitted but reaches ReferenceError and has no output.',
  comparison:'Identical braced var read observes initialized undefined, prior observations preserved in both.',
  check:local('check-braced-var-hoist-control.mjs','80970872')},
 {id:'captured-vs-callable-tdz',phase:'two language runtime ReferenceErrors, distinguish target-side entry',
  anchors:['sec-functiondeclarationinstantiation','sec-declarative-environment-records-getbindingvalue-n-s'],
  authored:'a4de5f0af007b837b261f3a9d959b9117d784d43',
  negative:'Identical native marker prefix and ReferenceError without result in both paths.',
  comparison:'Only target-side journal shows ready helper entry before captured TDZ; lexical-callable TDZ prevents entry.',
  check:local('check-two-tdz-entry-controls.mjs','a4de5f0a')},
 {id:'captured-tdz-recovery',phase:'caught language runtime failure before reinvocation',
  anchors:['sec-declarative-environment-records-getbindingvalue-n-s','sec-try-statement-runtime-semantics-evaluation'],
  authored:'3c17baf094e95bd2be3afe7258fb41e0942d42ee',
  negative:'Ready helper enters but first call throws before assignment can retain a returned value.',
  comparison:'Native prefix/return matched; portable journal has one failed entry and one initialized successful return on same helper, with effects retained.',
  check:local('check-captured-tdz-recovery-control.mjs','3c17baf0')},
 {id:'wire-admission-vs-runtime',phase:'wire receiver preflight / admitted runtime / publication',
  anchors:['sec-functiondeclarationinstantiation','sec-source-text-module-records'],
  authored:'31df528119006d2383d044b6ab18a7becc0ed9bd',
  negative:'Wrong artifact or reader refuses before ownership; peek at admitted pending work refuses; completed lexical TDZ is a language result without export.',
  comparison:'Correctly registered lexical lane preserves trace/error but stays uninitialized; successful var and earlier neighboring lanes publish.',
  check:wire('31df528',/\(pass\) hoisted var observes initialized undefined while lexical TDZ blocks the export on wire/)},
 {id:'wire-enumeration-projection',phase:'receiver-selected fixture projection vs ordinary native operation',
  anchors:['sec-enumerableownproperties','sec-object.entries','sec-object.values'],
  authored:'7a4e9a6fb10ec144b9d4bb41ef8216d24874c85e',
  negative:'Only closed registered enumeration fixture admitted; wrong caller mode/artifact not evidence of JavaScript failure.',
  comparison:'Native own descriptor changes under getter are observed after key snapshot in supported entries/values cases.',
  check:wire('7a4e9a6',/\(pass\) Object.entries and values snapshot keys and consult live own descriptors on wire/)},
]
const perform=([cmd,args,cwd,env,witness],id)=>{
  const run=spawnSync(cmd,args,{cwd,env:{PATH:process.env.PATH,HOME:process.env.HOME,...env},encoding:'utf8',timeout:240000,maxBuffer:2097152})
  assert.equal(run.status,0,[id,run.error,run.stderr?.slice(-2500)].filter(Boolean).join('\n'))
  const body=(run.stdout??'')+'\n'+(run.stderr??'')
  assert.match(body,witness,id+': must run an actual matching test')
}
const verifyLogs=process.argv.includes('--verify-wire-logs')
const selection=process.argv.includes('--verify') || process.argv.includes('--verify-wire') || verifyLogs
if(selection)for(const row of rows){
  const isWire=row.check[0]==='bash'
  if(isWire && verifyLogs){
    const [,,cwd,,witness]=row.check
    const revision=spawnSync('git',['rev-parse','HEAD'],{cwd,encoding:'utf8'})
    assert.equal(revision.status,0)
    assert.equal(revision.stdout.trim(),row.authored)
    const capture=readFileSync('/tmp/esm-'+row.authored.slice(0,7)+'-audit.log','utf8')
    assert.match(capture,witness)
    assert.match(capture,/\d+ pass\s+0 fail/)
    console.error('PASS existing exact wire audit log: '+row.id)
    continue
  }
  if(isWire&&!process.argv.includes('--verify-wire')){console.error('SKIP exact wire: '+row.id);continue}
  perform(row.check,row.id)
  if(row.contrast)perform(row.contrast,row.id+' contrast')
  console.error('PASS '+row.id)
}
console.log(JSON.stringify({status:'local authored specimens; no official Test262',rows:rows.map(({check,contrast,...row})=>({...row,
   reproduction:[check[0],...check[1].map(a=>a.replace(here,'$LEDGER').replace(root,'$AUDITS'))],
   ...(contrast?{contrastCommand:[contrast[0],...contrast[1].map(a=>a.replace(here,'$LEDGER').replace(root,'$AUDITS'))]}:{})
}))},null,2))
