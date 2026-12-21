import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'

const suite = {edition:'ECMA-262 17.0',test262Reference:'bc82ccc',test262Execution:'not run; no vetted local corpus located',publication:'local authored harnesses only'}
const rows = [
 ['nullish typed port','Await, CoalesceExpression','sec-await; sec-binary-logical-operators-runtime-semantics-evaluation','check-typed-port-publication.mjs',null,'25 native pairs plus separate wire projection; finite scalars','No thenables, arbitrary coercion, or general Promise queue'],
 ['defaulted formal and original actual', 'OrdinaryCall, FunctionDeclarationInstantiation','sec-functiondeclarationinstantiation; sec-createunmappedargumentsobject','check-common-parameter-frame-control.mjs','1fee9476','Native strict function and explicit event projection','No general arguments object or sloppy aliasing'],
 ['same-return early branch','IfStatement, Block, ReturnStatement','sec-if-statement-runtime-semantics-evaluation; sec-block-runtime-semantics-evaluation; sec-return-statement-runtime-semantics-evaluation','check-same-return-scope-control.mjs','b3931eac','Native equal return with different effects; profile guard','No arbitrary nested scope/control-flow proof'],
 ['fall-through conditional write','IfStatement, AssignmentExpression','sec-if-statement-runtime-semantics-evaluation; sec-assignment-operators-runtime-semantics-evaluation','check-fallthrough-equal-result.mjs','6dc984c7','Native equal result with distinct selected write and nonexistent target refusal','No arbitrary branch flow or changed authority'],
 ['bounded structural counted loop','ForStatement, lexical initializer','sec-for-statement-runtime-semantics-evaluation; sec-forbodyevaluation','check-counted-loop-equal-result.mjs','cbb241cd','Native equal results with independent iteration count/ordinal and effects','A synchronous syntactic subset; no general fuel or suspension proof'],
 ['bounded labeled loop target','LabelledStatement, ContinueStatement, BreakStatement','sec-labelled-statements; sec-continue-statement-runtime-semantics-evaluation; sec-break-statement-runtime-semantics-evaluation','check-loop-label-suffix-control.mjs','3fa56010','Native later-arm gap regression, same return but changed suffix/ordinal','One owning loop; no arbitrary nesting or cross-suspension'],
 ['effectful switch tests','SwitchStatement, CaseBlock','sec-switch-statement-runtime-semantics-evaluation; sec-runtime-semantics-caseblockevaluation','check-effectful-switch-control.mjs','5810ae09','Native test effects separated from body visits','Only closed bounded known tests and case list'],
 ['same-name CaseBlock','LexicallyScopedDeclarations, CaseBlock','sec-switch-statement-runtime-semantics-evaluation; sec-blockdeclarationinstantiation','check-caseblock-discriminant-control.mjs','7f7e6a34','Native discriminant/inner search and prior effects; controlled ReferenceError','Only specified single-cell lexical shapes'],
 ['post-test zero threshold','DoWhileStatement','sec-do-while-statement-runtime-semantics-evaluation','check-zero-post-test-control.mjs','6f8f509a','Native same return but extra body effect and true decrement','No arbitrary DoWhile semantics'],
 ['indexed rest presence','BindingRestElement, MemberExpression, in','sec-destructuring-binding-patterns-runtime-semantics-iteratorbindinginitialization; sec-relational-operators-runtime-semantics-evaluation','check-rest-presence-control.mjs','eb58dc84','Native same undefined read, different presence','Only bounded own slots; no prototype mutation'],
 ['owned rest forwarding','ArgumentList spread, RestParameter','sec-argument-lists-runtime-semantics-argumentlistevaluation; sec-functiondeclarationinstantiation','check-rest-forward-native-control.mjs','08107dcb','Native fixed effect and raw tail journals','No general iterator/overridden rest iterator'],
 ['protected array shrink','DefineProperty, array length','sec-arraysetlength; sec-reflect.defineproperty','check-protected-array-partial-control.mjs','d992ea7','Native Reflect false and optional lock after partial deletion','One bounded payload/topology form'],
 ['undefined ESM publication','Module evaluation, export declaration','sec-source-text-module-records; sec-getmodule-namespace','check-undefined-export-replay.mjs','ff285011','Canonical artifact plus controlled replay negatives; native in pinned suite','No arbitrary Module graph or shadowed undefined'],
 ['ESM null present port','Module evaluation, typed boundary','sec-source-text-module-records','check-present-scalar-control.mjs','87775ce8','Canonical artifact; native in pinned suite','Port tags/types are project contract, not specified by ECMA-262'],
]
for(const row of rows) assert.equal(row.length,7)
if(process.argv.includes('--verify')){
  const root=resolve(process.env.ESM_AUDIT_ROOT || resolve(process.env.HOME,'projects/.esm-proof-audit'))
  for(const [label,,,script,ref] of rows){
    const args=[fileURLToPath(new URL(script,import.meta.url)),...(ref?[resolve(root,ref)]:[]),...(ref==='3fa56010'?['--later-arm']:[])]
    const r=spawnSync(ref?'bun':'node',args,{encoding:'utf8',timeout:3000,maxBuffer:32768,env:{PATH:process.env.PATH}})
    assert.equal(r.status,0,[label,r.error,r.stderr].filter(Boolean).join('\n'))
    console.error('PASS '+label)
  }
}
console.log(JSON.stringify({suite, rows:rows.map(([feature,grammar,sections,harness,localRef,evidence,excluded])=>({
  feature, grammar, normativeAnchorHints:sections.split('; '), harness,localRef,evidence,excluded,test262Status:'not run/unmapped exact file'
}))},null,2))
