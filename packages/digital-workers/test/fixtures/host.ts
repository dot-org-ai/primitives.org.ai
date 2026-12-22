/** A deployment that serves several tenants. The binding of each client Worker names its tenant. */
import { WorkerEntrypoint } from 'cloudflare:workers'
import type { Scope } from 'digital-objects/scope'
import { DigitalWorkersServiceCore, type Env } from '../../src/worker.js'

export * from '../../src/worker.js'
export { default } from '../../src/worker.js'

export const scopeOf = (tenant: string): Scope => ({
  tenant,
  env: 'test',
  ns: 'shop',
  branch: 'main',
  variant: 'control',
})

export class TenantHost extends WorkerEntrypoint<Env, { tenant: string }> {
  open() {
    return new DigitalWorkersServiceCore(this.env, { scope: scopeOf(this.ctx.props.tenant) })
  }
}
