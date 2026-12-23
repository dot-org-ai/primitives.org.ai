// Plain text projection. Step order belongs to a method. Dependency traversal
// describes reusable contracts, never an execution trace or a grant.
export function explain(selection) {
  const { root, operations, sources = [], pending } = selection
  const lines = []
  const seen = new Set()
  function show(id, indent) {
    const op = operations[id]
    if (!op) {
      const gap = pending.find((p) => p.path.at(-1) === id)
      lines.push(
        indent +
          id +
          ' · ' +
          gap.reason +
          (gap.candidates.length ? ' · ' + gap.candidates.join(', ') : '')
      )
      return
    }
    if (seen.has(id)) {
      lines.push(indent + id + ' · see above')
      return
    }
    seen.add(id)
    const line = (label) => lines.push(indent + '  ' + label)
    lines.push(indent + id + '(' + op.params.join(', ') + ') → ' + op.returns)
    if (op.description) line(op.description)
    if (op.on) line('On ' + op.on)
    if (op.by) {
      const policy = sources.find((s) => s.id === op.provider)?.roles[op.by]
      line(
        'By ' +
          op.by +
          (policy
            ? ' · ' +
              policy.budget.currency +
              ' ' +
              policy.budget.amount +
              ' minor units per run · escalate to ' +
              policy.escalate
            : '')
      )
    }
    if (op.steps) line('Steps   ' + op.steps.join(' → '))
    const checks = Object.entries(op.ensures).map(([k, v]) => k + ' = ' + JSON.stringify(v))
    if (checks.length) line('Checks  ' + checks.join(', '))
    for (const dep of [...new Set([...(op.steps ?? []), ...op.requires])]) show(dep, indent + '  ')
  }
  show(root, '')
  for (const gap of pending)
    if (gap.reason === 'cycle') lines.push('Cycle · ' + gap.path.join(' → '))
  lines.push(
    pending.length
      ? 'Unresolved · no plan'
      : seen.size + ' operations · ' + sources.length + ' modules · unverified'
  )
  return lines.join('\n')
}
