import assert from 'node:assert/strict'

export function competingRejectionOracle(leaves) {
  const remaining = leaves.map(({jobs}) => [...jobs, 'leaf-settled'])
  const ready = leaves.map((_, i) => i)
  const events = []
  const errors = new Map()
  let parentError
  while (ready.length) {
    const i = ready.shift()
    const leaf = leaves[i]
    const job = remaining[i].shift()
    events.push([leaf.id,job])
    if (job === 'leaf-settled') {
      if (errors.has(leaf.id)) throw Error('duplicate settlement')
      errors.set(leaf.id,leaf.reason)
      parentError ??= leaf.reason
    } else ready.push(i)
  }
  return {events,parentError,errors:[...errors]}
}

async function nativeControl(leaves) {
  const observed = []
  const promises = leaves.map(({id,jobs,reason}) => {
    let p = Promise.resolve()
    for (const job of jobs) {
      assert.equal(job,'then')
      p = p.then(() => { observed.push([id,job]) })
    }
    return p.then(() => { observed.push([id,'leaf-settled']); throw reason })
  })
  const settled = Promise.allSettled(promises)
  const parentError = await Promise.all(promises).then(() => assert.fail(), e => e)
  const statuses = await settled
  return {events:observed,parentError,errors:observed.filter(([,j])=>j==='leaf-settled').map(([id]) =>
    [id,statuses[leaves.findIndex(leaf=>leaf.id===id)].reason])}
}

if (process.argv[1]?.endsWith('check-competing-intrinsic-rejection-order.mjs')) {
  for (const [depths,winner] of [[[3,1],42],[[1,3],17],[[2,2],17]]) {
    const leaves = [{id:'L',reason:17},{id:'R',reason:42}].map((leaf,i) => ({...leaf,jobs:Array(depths[i]).fill('then')}))
    const normal = competingRejectionOracle(leaves)
    const reverse = competingRejectionOracle([...leaves].reverse())
    assert.equal(normal.parentError,winner)
    assert.equal(reverse.parentError,depths[0]===depths[1]?42:winner)
    assert.deepEqual(await nativeControl(leaves),normal)
    assert.deepEqual(await nativeControl([...leaves].reverse()),reverse)
    assert.equal(normal.errors.length,2)
  }
  console.log('6 authored native FIFO controls: depth, tie, independent final reasons')
}
