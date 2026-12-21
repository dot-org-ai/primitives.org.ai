import assert from 'node:assert/strict'

// Independent admission relation on a normalized TWO-module fragment.
// These illustrative budgets do not configure or characterize actual runtime caps.
const grammar={
  'new-class':{family:'classes',output:'instance',inputs:[]},
  'call-method':{family:'classes',output:'scalar',inputs:['instance']},
  'array':{family:'array-defaults',output:'array',inputs:[]},
  'spread-defaults':{family:'array-defaults',output:'scalar',inputs:['array','scalar']},
  'literal':{family:null,output:'scalar',inputs:[]},
  'observe':{family:null,output:null,inputs:['scalar']},
}
const name=x=>typeof x==='string'&&/^[a-z][a-z0-9]*$/.test(x)
const check=(ok,why)=>{if(!ok)throw Error(why)}
const absent=()=>Object.create(null)
const limits={steps:8,join:2,exports:2}
export function inferClassArrayAdmission(modules,entry,budget=limits){
  check(modules.length>=1&&modules.length<=2,'module cap')
  const byName=new Map(modules.map(x=>[x.name,x]))
  check(byName.size===modules.length&&byName.has(entry),'module binding')
  const active=new Set(),visited=new Set(),rows=[],families=new Set()
  let total=0, joins=0, exported=0
  function module(id){
    if(visited.has(id))return
    check(byName.has(id)&&!active.has(id),'static dependency cycle or missing module')
    active.add(id)
    const m=byName.get(id), local=absent(), exports=absent(), imports=[]
    for(const [from,binding,alias] of m.imports){
      check(name(alias)&&!Object.hasOwn(local,alias),'import name collision')
      module(from)
      const origin=rows.find(r=>r.id===from).exports[binding]
      check(origin?.kind==='scalar','only owned scalar import')
      local[alias]={...origin}
      imports.push({alias,...origin});joins++
    }
    for(const [op,bind,...refs] of m.steps){
      const shape=grammar[op]
      check(Object.hasOwn(grammar,op)&&refs.length===shape.inputs.length,'operation family or arity')
      for(const [i,ref] of refs.entries())check(local[ref]?.kind===shape.inputs[i],'unbound reference or wrong scoped type')
      if(shape.output){
        check(name(bind)&&!Object.hasOwn(local,bind),'lexical collision')
        local[bind]={kind:shape.output,owner:id,binding:bind}
      }else check(bind===null,'effect cannot bind')
      if(shape.family)families.add(shape.family)
      total++
    }
    for(const binding of m.exports){
      const origin=local[binding]
      check(origin?.kind==='scalar'&&origin.owner===id,'only defining scalar exported')
      check(!Object.hasOwn(exports,binding),'duplicate export')
      exports[binding]={...origin};exported++
    }
    active.delete(id);visited.add(id)
    rows.push({id,imports,exports:Object.fromEntries(Object.entries(exports))})
  }
  module(entry)
  check(visited.size===modules.length,'dormant module outside registered closed graph')
  check(total<=budget.steps&&joins<=budget.join&&exported<=budget.exports,'combined operation budget')
  return {entry,rows,families:[...families].sort(),total,joins,exported}
}
export function checkClassArrayCertificate(modules,entry,given,budget=limits){
  assert.deepEqual(given,inferClassArrayAdmission(modules,entry,budget))
}
const left={name:'state',imports:[],steps:[['new-class','point'],['call-method','total','point']],exports:['total']}
const right={name:'entry',imports:[['state','total','base']],steps:[['array','items'],['spread-defaults','latest','items','base']],exports:['latest']}
if(process.argv[1]?.endsWith('/check-owned-class-array-admission.mjs')){
  const closed=[left,right], cert=inferClassArrayAdmission(closed,'entry')
  checkClassArrayCertificate(closed,'entry',cert)
  assert.deepEqual(cert.families,['array-defaults','classes'])
  assert.deepEqual(cert.rows.at(-1).imports,[{alias:'base',kind:'scalar',owner:'state',binding:'total'}])
  assert.throws(()=>checkClassArrayCertificate(closed,'entry',{...cert,families:['classes']}))
  assert.throws(()=>checkClassArrayCertificate(closed,'entry',{...cert,total:2}))
  const ref=structuredClone(cert);ref.rows[1].imports[0].owner='entry'
  assert.throws(()=>checkClassArrayCertificate(closed,'entry',ref))
  const bad=structuredClone(closed);bad[0].exports=['point'];bad[1].imports[0][1]='point'
  assert.throws(()=>inferClassArrayAdmission(bad,'entry'),/only defining scalar/)
  const collision=structuredClone(closed);collision[1].steps[0][1]='base'
  assert.throws(()=>inferClassArrayAdmission(collision,'entry'),/lexical collision/)
  assert.doesNotThrow(()=>inferClassArrayAdmission([left],'state',{steps:3,join:0,exports:1}))
  const rightAlone={...right,imports:[],steps:[['literal','base'],...right.steps]}
  assert.doesNotThrow(()=>inferClassArrayAdmission([rightAlone],'entry',{steps:3,join:0,exports:1}))
  assert.throws(()=>inferClassArrayAdmission(closed,'entry',{steps:3,join:1,exports:2}),/combined/)
  assert.throws(()=>inferClassArrayAdmission(closed,'entry',{steps:8,join:0,exports:2}),/combined/)
  const forward=structuredClone(closed);forward[1].steps.reverse()
  assert.throws(()=>inferClassArrayAdmission(forward,'entry'),/unbound/)
  const unexpected=structuredClone(closed);unexpected[1].steps.push(['await','late','latest'])
  assert.throws(()=>inferClassArrayAdmission(unexpected,'entry'),/operation family/)
  console.log('1 closed class/array join, 2 independently admitted halves, 9 refused bounded structural counterexamples')
}
