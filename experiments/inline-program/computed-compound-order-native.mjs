// Authored pure native diagnostic; no fixture input or arbitrary source execution.
for (const reject of [false,true]) {
  const trace=[]
  const key={ [Symbol.toPrimitive](hint){trace.push(hint);return 'p'} }
  const target={ get p(){trace.push('get');return 4},set p(v){trace.push(['set',v])} }
  const rhs=async()=>{trace.push('rhs');if(reject)throw 5;return 5}
  try { target[key]+=await rhs() } catch(error){trace.push(['throw',error])}
  console.log(JSON.stringify(trace))
}
