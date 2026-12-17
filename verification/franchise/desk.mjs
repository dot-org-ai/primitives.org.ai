// A paid shipping help desk. The operator owns the controls, customer terms
// and provider. A replacement agent needs only its job and the shipping manual.
const minute = 60_000
const question = 'When will my order ship?'
const route = [
  // action, role, operation kind, required evidence, prior results
  ['acquire', 'intake', 'api', 'inquiry', []],
  ['review', 'reviewer', 'function', 'policyMatch', ['acquire']],
  ['collect', 'cashier', 'api', 'payment', ['review']],
  ['deliver', 'advisor', 'service', 'answerSent', ['review', 'collect']],
  ['support', 'advocate', 'service', 'trackingSent', ['deliver']],
]

export function owner(n) {
  return { tenant: 'studio', startup: `desk-${n}`, company: 'retail', environment: 'test' }
}

export function knowledge(n) {
  return {
    name: 'shippingPolicy',
    value: 'Orders ship within two business days.',
    source: owner(n).startup + '/shipping-manual',
    roles: route.map(([, role]) => role),
  }
}

function terms() {
  return {
    promise: 'Send a verified shipping answer and tracking instructions within five minutes.',
    price: { amount: '250', currency: 'USD' },
    workflow: 'answer',
    deadlineMs: 5 * minute,
  }
}

export function acceptance(id, version = 1) {
  return {
    id,
    customer: `buyer-${id}`,
    offer: 'help',
    release: 'v' + version,
    terms: terms(),
    request: question,
  }
}

export function appointments(n, version = 1) {
  return route.map(([action, role]) => ({
    seat: action,
    from: Date.UTC(2026, 0, 1),
    until: Date.UTC(2030, 0, 1),
    grants: [action],
    agent: {
      identity: `desk-${n}-${role}-v${version}`,
      profile: `${role}-profile-v${version}`,
      persona: `${role}-persona-v${version}`,
      soul: `service-v${version}`,
      model: `writer-v${version}`,
      harness: `runner-v${version}`,
      skills: [action],
    },
  }))
}

// The host supplies this profile independently of the candidate deployment.
function controls() {
  const part = (kind, check, ...requires) => ({ kind, checks: [check], requires })
  const parts = {
    manual: part('system', 'policy-source'),
    desk: part('team', 'staffed', 'manual'),
    consent: part('process', 'buyer-permission'),
    answer: part(
      'workflow',
      'independent-review',
      'consent',
      'acquire',
      'review',
      'collect',
      'deliver',
      'support'
    ),
    guidance: part('capability', 'shipping-question', 'answer'),
    help: part('offer', 'published-price', 'guidance'),
  }
  for (const [action, role, kind, evidence] of route) {
    parts[role] = part('role', role + '-qualified', 'desk')
    parts[action] = part(kind, evidence, role)
  }
  return { id: 'shipping', version: '1', parts }
}

export function deployment(n, version = 1) {
  const model = controls()
  model.version = String(version)
  const answer = route.map(([id, role, , evidence, after]) => ({
    id,
    role,
    operation: id,
    evidence,
    after: [...after],
    withinMs: minute,
    independentOf: id === 'review' ? ['acquire'] : [],
  }))
  return {
    release: 'v' + version,
    profile: controls(),
    collection: { help: 'collect' },
    staff: appointments(n, version).map((appointment, i) => ({ role: route[i][1], appointment })),
    definition: {
      model,
      roles: route.map(([action, id]) => ({
        id,
        team: 'desk',
        skills: [action],
        actions: [action],
      })),
      workflows: { answer },
      offers: { help: terms() },
      objectives: {
        onTime: {
          owner: 'desk',
          metric: 'onTime',
          atLeast: 1,
          windowMs: 90 * 86_400_000,
          minSamples: 1,
        },
      },
    },
  }
}

function priced(price) {
  return price?.amount === '250' && price.currency === 'USD'
}

// Two deterministic local writers use the same institutional facts and handoffs.
// Only the answer and support outputs are customer-facing.
function content({ owner, step, order, inputs, knowledge }) {
  const policy = knowledge.find((fact) => fact.name === 'shippingPolicy')
  if (!policy?.value || policy.source !== owner.startup + '/shipping-manual')
    throw Error('Missing shipping policy')
  for (const prior of step.after ?? []) {
    const value = inputs[prior]
    if (
      !value?.startsWith(order.customer + ' — ') &&
      !value?.startsWith('Hello ' + order.customer + ',\n')
    )
      throw Error('Unrelated customer handoff')
  }
  switch (step.id) {
    case 'acquire':
      return order.request
    case 'review':
      if (!inputs.acquire.includes(order.request)) throw Error('Unrelated inquiry')
      return `Verified ${policy.source} for ${order.request} — ${policy.value}`
    case 'collect':
      if (!inputs.review.includes(policy.source)) throw Error('Unreviewed charge')
      return `Collected USD 2.50 for ${order.id}`
    case 'deliver':
      if (
        !inputs.review.includes(policy.value) ||
        !inputs.collect.includes('USD 2.50 for ' + order.id)
      )
        throw Error('Unverified delivery')
      return `${policy.value} See ${policy.source}.`
    case 'support':
      if (!inputs.deliver.includes(policy.value)) throw Error('Missing shipping answer')
      return `${policy.value} Open Orders and choose Track shipment for updates.`
    default:
      throw Error('Unknown desk operation')
  }
}

function brief(job) {
  return `${job.order.customer} — ${content(job)}`
}

function letter(job) {
  return `Hello ${job.order.customer},\n${content(job)}\nYour shipping desk`
}

function approve({ job, proposal, charge }) {
  const { order, step } = job
  if (order.customer !== 'buyer-' + order.id) return false
  if (order.request !== question || order.offer !== 'help' || !priced(order.terms.price))
    return false
  if (step.id === 'collect' ? !priced(charge) : charge !== null) return false
  try {
    return proposal === brief(job) || proposal === letter(job)
  } catch {
    return false
  }
}

export function fulfill({ key, job, proposal, charge, preparedAt }, occurredAt = preparedAt) {
  return {
    occurredAt,
    id: 'receipt-' + key,
    key,
    evidence: job.step.evidence,
    output: proposal,
    paid: charge,
    work: { mode: 'agent', minutes: 0 },
  }
}

export function deskHost(clock, provider) {
  return {
    now: clock,
    readiness(scope, order, facts, plan) {
      const steps = plan.definition.workflows[order.terms.workflow]
      const predicates = route.flatMap(([id, role, , evidence, after], i) => {
        const step = steps?.[i]
        const qualified = plan.definition.roles.some(
          (r) =>
            r.id === role && r.team === 'desk' && r.skills.includes(id) && r.actions.includes(id)
        )
        const routed =
          step?.id === id &&
          step.role === role &&
          step.operation === id &&
          step.evidence === evidence &&
          after.every((input) => step.after?.includes(input))
        return [
          [role + '-qualified', qualified],
          [evidence, routed],
        ]
      })
      const policy = facts.find((f) => f.name === 'shippingPolicy')
      // Baseline observations are supplied by this trusted fixture, independent
      // of the model under evaluation. Buyer-specific checks run at acceptance.
      const passed = {
        'policy-source':
          policy?.source === scope.startup + '/shipping-manual' &&
          !!policy.value.trim() &&
          route.every(([, role]) => policy.roles.includes(role)),
        staffed: plan.definition.roles.every((r) =>
          plan.staff.some((seat) => seat.role.id === r.id)
        ),
        'independent-review':
          steps?.length === route.length &&
          steps[1].independentOf?.includes('acquire') &&
          plan.collection.help === 'collect',
        ...Object.fromEntries(predicates),
        'shipping-question': order.request === question,
        'published-price': priced(order.terms.price),
        'buyer-permission':
          order.customer === 'buyer-' + order.id && order.release === scope.release,
      }
      return Object.entries(passed).map(([id, ok]) => ({ id, status: ok ? 'pass' : 'fail' }))
    },
    async propose(agent, job) {
      const version = /^writer-v(\d+)$/.exec(agent.model)?.[1]
      if (!version || agent.harness !== 'runner-v' + version)
        throw Error('Unsupported model binding')
      return version === '1' ? brief(job) : letter(job)
    },
    approve,
    lookup: provider.lookup,
    perform: provider.perform,
    verify(instruction, receipt) {
      return (
        approve(instruction) &&
        receipt.key === instruction.key &&
        receipt.id === 'receipt-' + instruction.key &&
        receipt.evidence === instruction.job.step.evidence &&
        receipt.output === instruction.proposal &&
        (instruction.charge ? priced(receipt.paid) : receipt.paid === null)
      )
    },
  }
}
