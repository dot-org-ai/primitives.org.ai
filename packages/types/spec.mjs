import {
  AgentSchema,
  HumanSchema,
  WorkerSchema,
  createCapability,
  hasCapability,
  CapabilitySchema,
  IntegrationSchema,
  createGoalType,
  calculateGoalProgress,
  rollupGoalProgress,
} from './src/index.ts'
export default [
  {
    id: 'integration-binding',
    given: 'an integration for an agent with either a reference or an inline credential',
    when: 'its configuration and capability list are decoded',
    then: 'only a reference object or an omitted credential and a supported lifecycle state are accepted',
    domains: {
      status: ['pending', 'active', 'inactive', 'error', 'unknown'],
      credential: ['none', 'ref', 'inline', 'unrelated'],
      tools: ['valid', 'invalid'],
    },
    model: ({ status, credential, tools }) =>
      status !== 'unknown' && tools === 'valid' && ['none', 'ref'].includes(credential),
    observe({ status, credential, tools }) {
      const integration = {
        $id: 'https://example.org/apps/repo',
        $type: 'Integration',
        name: 'repo',
        provider: 'git',
        category: 'code',
        status,
        capabilities: tools === 'valid' ? ['Repository.read'] : [false],
      }
      if (credential !== 'none')
        integration.credentials = {
          ref: { ref: 'vault/key' },
          inline: 'example',
          unrelated: { name: 'vault/key' },
        }[credential]
      return IntegrationSchema.safeParse(integration).success
    },
  },
  {
    id: 'exact-capability',
    given: 'one capability for a specific business and deployment environment',
    when: 'a worker presents one grant or no grants',
    then: 'the typed capability is valid and membership requires an exact match',
    domains: {
      tenant: ['one', 'two'],
      env: ['test', 'live'],
      grant: ['one/test', 'one/live', 'two/test', 'two/live', 'none'],
    },
    model: ({ tenant, env, grant }) => ({ valid: true, allows: grant === tenant + '/' + env }),
    observe({ tenant, env, grant }) {
      const id = 'https://example.org/capabilities/'
      const capability = createCapability({
        $id: id + tenant + '/' + env,
        name: 'Publish',
        description: 'Publish a version',
        permissions: ['publish'],
      })
      return {
        valid: CapabilitySchema.safeParse(capability).success,
        allows: hasCapability(
          grant === 'none' ? {} : { capabilities: [id + grant] },
          capability.$id
        ),
      }
    },
  },
  {
    id: 'portfolio-progress',
    given: 'two startup goals with measured progress and independent allocation weights',
    when: 'the portfolio aggregates their progress',
    then: 'zero allocation contributes nothing and weight changes never change individual readings',
    domains: {
      first: [0, 1, 2],
      second: [0, 1, 2],
      progress: [0, 25, 100],
      weighted: [true, false],
    },
    model({ first, second, progress, weighted }) {
      const total = first + second
      const combined = total ? (first * progress + second * 50) / total : 0
      return [progress, 50, weighted ? combined : (progress + 50) / 2]
    },
    observe({ first, second, progress, weighted }) {
      const goal = (name, weight, currentValue) =>
        createGoalType({ id: name, name, priority: 'high', weight, targetValue: 200, currentValue })
      const children = [goal('a', first, progress * 2), goal('b', second, 100)]
      const measured = children.map((c) => ({ ...c, progress: calculateGoalProgress(c) }))
      return [
        ...measured.map((c) => c.progress),
        rollupGoalProgress(goal('studio', 1, 0), measured, { weighted }),
      ]
    },
  },
  {
    id: 'worker-identities',
    given: 'a worker record with an identity, status and optional agent settings',
    when: 'the worker, agent and human schemas validate the record',
    then: 'only recognized workers qualify and agents also need a model and autonomy flag',
    domains: {
      kind: ['Worker', 'Agent', 'Human', 'Person'],
      status: ['idle', 'working', 'paused', 'offline', 'retired'],
      fields: ['none', 'model', 'autonomy', 'both'],
    },
    model: ({ kind, status, fields }) => {
      const validStatus = status !== 'retired'
      return {
        worker: validStatus && kind !== 'Person',
        agent: validStatus && kind === 'Agent' && fields === 'both',
        human: validStatus && kind === 'Human',
      }
    },
    observe: async ({ kind, status, fields }) => {
      const record = {
        $id: 'https://example.org/workers/one',
        $type: kind === 'Person' ? 'https://schema.org/Person' : `https://schema.org.ai/${kind}`,
        status,
      }
      if (fields === 'both' || fields === 'model') record.model = 'local'
      if (fields === 'both' || fields === 'autonomy') record.autonomous = false
      return {
        worker: WorkerSchema.safeParse(record).success,
        agent: AgentSchema.safeParse(record).success,
        human: HumanSchema.safeParse(record).success,
      }
    },
  },
]
