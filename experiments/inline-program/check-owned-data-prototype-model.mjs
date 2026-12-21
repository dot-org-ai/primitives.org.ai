import assert from 'node:assert/strict'
const absent={present:false}
const own=(scalar)=>({present:true,scalar})

export function dataLookupCertificate(graph, receiver, key){
  const route=[]
  let id=receiver
  while(id!==null){
    assert(!route.includes(id),'cyclic prototype')
    assert(graph[id],'unbound object')
    route.push(id)
    const fields=graph[id].fields
    if(Object.hasOwn(fields,key)) return {receiver,key,route,owner:id,present:true,value:fields[key]}
    id=graph[id].parent
  }
  return {receiver,key,route,owner:null,present:false,value:undefined}
}
export function checkDataLookupCertificate(graph, receiver, key, cert){
  assert.equal(cert.receiver,receiver)
  assert.equal(cert.key,key)
  assert.notEqual(cert.route.length,0)
  let cursor=receiver
  const seen=new Set()
  for(const [i,id] of cert.route.entries()){
    assert.equal(id,cursor)
    assert(!seen.has(id))
    seen.add(id)
    const node=graph[id]; assert(node)
    const slot=Object.getOwnPropertyDescriptor(node.fields,key)
    if(slot){
      assert.equal(i,cert.route.length-1)
      assert.equal(cert.owner,id)
      assert.equal(cert.present,true)
      assert.equal(cert.value,slot.value)
      return
    }
    cursor=node.parent
  }
  assert.equal(cursor,null)
  assert.equal(cert.owner,null)
  assert.equal(cert.present,false)
  assert.equal(cert.value,undefined)
}
export function prototypeControls(){
  let checked=0
  for(const a of [absent,own(undefined),own(7)]) for(const b of [absent,own(undefined),own(7)])
  for(const c of [absent,own(undefined),own(7)]){
    const root=Object.create(null),middle=Object.create(root),leaf=Object.create(middle)
    const graph=Object.fromEntries([['root',null,a,root],['middle','root',b,middle],['leaf','middle',c,leaf]]
      .map(([id,parent,slot,obj])=>{
        if(slot.present) Object.defineProperty(obj,'x',{value:slot.scalar})
        return [id,{parent,fields:slot.present?{x:slot.scalar}:{}}]
      }))
    const cert=dataLookupCertificate(graph,'leaf','x')
    checkDataLookupCertificate(graph,'leaf','x',cert)
    assert.equal(leaf.x,cert.value)
    assert.equal('x' in leaf,cert.present)
    assert.equal(Object.hasOwn(leaf,'x'),cert.owner==='leaf')
    checked++
  }
  const make=(near)=>{
    return {leaf:{parent:near,fields:{}},a:{parent:null,fields:{x:7}},b:{parent:null,fields:{x:7}}}
  }
  const ca=dataLookupCertificate(make('a'),'leaf','x'), cb=dataLookupCertificate(make('b'),'leaf','x')
  assert.equal(ca.value,cb.value)
  assert.notEqual(ca.owner,cb.owner)
  assert.throws(()=>checkDataLookupCertificate(make('b'),'leaf','x',ca))
  const ownUndef={leaf:{parent:'root',fields:{x:undefined}},root:{parent:null,fields:{x:7}}}
  assert.throws(()=>checkDataLookupCertificate(ownUndef,'leaf','x',
    {receiver:'leaf',key:'x',route:['leaf','root'],owner:'root',present:true,value:7}))
  assert.throws(()=>checkDataLookupCertificate({leaf:{parent:null,fields:{}}},'leaf','x',
    {receiver:'leaf',key:'x',route:['leaf'],owner:'leaf',present:true,value:undefined}))
  return checked
}
if(process.argv[1]?.endsWith('/check-owned-data-prototype-model.mjs')){
  console.log(prototypeControls()+' native/finite routes plus 3 mutant refusals')
}
