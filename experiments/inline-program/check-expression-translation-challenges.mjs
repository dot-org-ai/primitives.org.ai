import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'

// Independent, pure closed source-model trees. No parser/compiler imports.
// The vocabulary is deliberately narrower than JS: integer inputs, Boolean
// conditions, safe additions, and no coercion. "read" marks the projected
// local access, not a host effect or a native hidden-engine observation.
const lit=value=>({literal:value}),local=name=>({local:name})
const add=(left,right)=>({sum:[left,right]})
const choose=(test,yes,no)=>({select:[test,yes,no]})
const scopes={flag:'boolean',x:'integer',y:'integer'}
export function runSource(tree,env){
 const reads=[]
 const evaluate=(expr,path)=>{
  if(Object.hasOwn(expr,'literal')) return expr.literal
  if(Object.hasOwn(expr,'local')){
   assert(Object.hasOwn(env,expr.local))
   reads.push([path.join('/'),expr.local])
   return env[expr.local]
  }
  if(Object.hasOwn(expr,'sum')){
   const a=evaluate(expr.sum[0],[...path,'left']), b=evaluate(expr.sum[1],[...path,'right'])
   assert(Number.isSafeInteger(a)&&Number.isSafeInteger(b)&&Number.isSafeInteger(a+b))
   return a+b
  }
  const test=evaluate(expr.select[0],[...path,'test'])
  assert.equal(typeof test,'boolean')
  const key=test?'yes':'no'
  return evaluate(expr.select[test?1:2],[...path,key])
 }
 const value=evaluate(tree,[])
 return {value,reads}
}
export const cases=[
 {
   id:'constant-fold-is-not-exact-correspondence',source:add(lit(2),lit(3)),wrong:lit(5),
   envs:[{flag:true,x:0,y:0}], sameProjectedTrace:true,
 },
 {
   id:'dormant-insertion-has-no-dynamic-witness',source:choose(local('flag'),local('x'),local('y')),
   wrong:choose(local('flag'),local('x'),add(local('y'),lit(0))),
   envs:[{flag:true,x:7,y:7},{flag:false,x:7,y:7}],sameProjectedTrace:false,
 },
 {
   id:'reordered-arms-same-value-distinct-local',source:choose(local('flag'),local('x'),local('y')),
   wrong:choose(local('flag'),local('y'),local('x')),
   envs:[{flag:true,x:7,y:7},{flag:false,x:7,y:7}],sameProjectedTrace:false,
 },
 {
   id:'reordered-add-operands-same-value-distinct-order',source:add(local('x'),local('y')),
   wrong:add(local('y'),local('x')),
   envs:[{flag:true,x:2,y:5}],sameProjectedTrace:false,
 },
 {
   id:'extra-condition-same-value-repeated-discriminant',source:choose(local('flag'),local('x'),local('y')),
   wrong:choose(local('flag'),choose(local('flag'),local('x'),local('x')),local('y')),
   envs:[{flag:true,x:7,y:7},{flag:false,x:7,y:7}],sameProjectedTrace:false,
 },
]
export function verifyChallenges(){
 for(const row of cases){
  assert.notDeepEqual(row.source,row.wrong)
  const expected=row.envs.map(env=>runSource(row.source,env))
  const actual=row.envs.map(env=>runSource(row.wrong,env))
  assert.deepEqual(actual.map(x=>x.value),expected.map(x=>x.value))
  assert.equal(JSON.stringify(actual)===JSON.stringify(expected),row.sameProjectedTrace)
 }
 const dormant=cases.find(x=>x.id.startsWith('dormant'))
 assert.deepEqual(runSource(dormant.source,dormant.envs[0]),runSource(dormant.wrong,dormant.envs[0]))
 return cases.length
}

// Optional adapter is an independently reviewed local artifact (not loaded
// by the baseline). It must implement acceptance for exact authored syntax:
// same-result rewrites are intentionally not valid derivations here.
if(process.argv[1]?.endsWith('/check-expression-translation-challenges.mjs')){
 const count=verifyChallenges()
 if(process.argv[2]){
  const {emit,accept}=await import(pathToFileURL(resolve(process.argv[2])))
  for(const row of cases){
   assert.equal(await accept(row.source,await emit(row.source,scopes),scopes),true,row.id)
   assert.equal(await accept(row.source,await emit(row.wrong,scopes),scopes),false,row.id)
  }
 }
 console.log(`${count} independent same-result expression counterfactuals`)
}
