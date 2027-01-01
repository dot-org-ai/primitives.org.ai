/** A deployment that serves several tenants. The binding of each client Worker names its tenant. */
import { WorkerEntrypoint } from 'cloudflare:workers'
import type { Scope } from 'digital-objects/scope'
import { AgentServiceCore, type Env } from '../../src/worker.js'

export * from '../../src/worker.js'
export { default } from '../../src/worker.js'

export const scopeOf = (tenant: string): Scope => ({
  tenant,
  env: 'test',
  ns: 'shop',
  branch: 'main',
  variant: 'control',
})

/** The plan of `model` for every goal */
export const planSteps = [
  { action: 'analyze', description: 'Look at the goal' },
  { action: 'think', description: 'Think it over' },
]

/** No test may call the real model. This one gives every agent the same answer, and the same plan. */
export const model = {
  run: async (_model: string, { messages }: { messages: Array<{ content: string }> }) => ({
    response: messages[0]?.content.includes('planning assistant')
      ? `Here is the plan: ${JSON.stringify({ steps: planSteps })}`
      : 'An answer of the model',
  }),
}

export class TenantHost extends WorkerEntrypoint<Env, { tenant: string }> {
  open() {
    const env = { ...this.env, AI: model as never }
    return new AgentServiceCore(env, { scope: scopeOf(this.ctx.props.tenant) })
  }
}
