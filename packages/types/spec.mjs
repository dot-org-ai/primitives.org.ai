import { AgentSchema, HumanSchema, WorkerSchema } from './src/index.ts'

export default [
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
