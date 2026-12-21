import assert from 'node:assert/strict'

export function derivedModel({arg,delta,before=false,failure=0,plain=false}){
  const events=[], external=[7], fields={}
  const target=plain?'Base':'Derived'
  if(!plain)events.push(['derived-toplevel','uninitialized'])
  if(before&&!plain)return {events,external,fields,thisBound:false,final:false,error:'ReferenceError'}
  const actualArg=plain?arg:arg+delta
  events.push(['base','Base',target,actualArg],['allocate',target+'Proto'],['write','raw',actualArg])
  external.push(['base',target,actualArg])
  fields.raw=actualArg
  if(failure)return {events,external,fields,thisBound:false,final:false,error:failure}
  if(!plain){
    events.push(['bind-this',target],['write','extra',arg])
    fields.extra=arg
  }
  events.push(['bind-result',target],['inherited-method','BaseProto',target+'Proto'])
  return {events,external,fields,thisBound:!plain,final:true,scalar:actualArg+(plain?0:arg)}
}
function native({arg,delta,before=false,failure=0,plain=false}){
  const external=[7]
  class Base {
    constructor(x){external.push(['base',new.target.name,x]);this.raw=x;if(failure)throw failure;return 99}
    total(){return this.raw+(this.extra??0)}
  }
  class Derived extends Base {
    constructor(x){if(before)this.extra=x;super(x+delta);this.extra=x}
  }
  try{const x=plain?new Base(arg):new Derived(arg);return {external,final:true,scalar:x.total()}}
  catch(e){return {external,final:false,error:e instanceof ReferenceError?'ReferenceError':e}}
}
export function derivedControls(){
  let checks=0
  for(const plain of [false,true]) for(const before of [false,true])for(const failure of [0,42])for(const arg of [7,11])for(const delta of [2,5]){
    const input={arg,delta,before,failure,plain}
    const {external,final,scalar,error}=derivedModel(input)
    assert.deepEqual(native(input),final?{external,final,scalar}:{external,final,error})
    checks++
  }
  return checks
}
if(process.argv[1]?.endsWith('/check-derived-construct-model.mjs')) console.log(derivedControls()+' authored native derived source controls')
