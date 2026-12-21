import assert from 'node:assert/strict'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
const {selectCatchValue}=await import(pathToFileURL(join(resolve(process.argv[2]??''),
 'experiments/durable-follow-up/language-completion.mjs')).href)

const records=[
 {kind:'throw',reason:'number',origin:{kind:'source',site:1},value:7},
 {kind:'throw',reason:'number',origin:{kind:'source',site:2},value:7},
 {kind:'fixture-rejection',site:1,value:7},
 {kind:'fixture-rejection',site:2,value:7},
 {kind:'return',value:7},
 {kind:'throw',reason:'reference-error',value:7},
 {kind:'throw',reason:'number',value:'7'},
 {kind:'throw',reason:'number',value:Number.MAX_SAFE_INTEGER+1},
 undefined,
]
const source=x=>x.kind==='throw'&&x.reason==='number'
const siteOne=x=>x.kind==='fixture-rejection'&&x.site===1
const policies=[[source,[0,1]],[siteOne,[2]],[x=>source(x)||siteOne(x),[0,1,2]]]
for(const [accepts,valid] of policies)for(const [i,record] of records.entries())
 assert.deepEqual(selectCatchValue(record,accepts),valid.includes(i)?{value:7}:undefined)
console.log('27 finite catch-selector policy/record pairs matched; predicates do not grant runtime authority')
