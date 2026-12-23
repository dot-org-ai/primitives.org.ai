import type { DBCreateActionOptions } from 'ai-database'
import { getLogger } from 'ai-functions'
import type { MarketplaceRepo } from '../marketplace/repo.js'

interface ActionLog {
  create(action: DBCreateActionOptions): Promise<{ $id?: string; id?: string } | undefined>
}

/** An optional action log must never block verification or publication. */
export async function emitAction(
  repo: MarketplaceRepo,
  action: DBCreateActionOptions
): Promise<string | undefined> {
  try {
    const { db } = repo as { db?: { actions?: ActionLog } }
    const result = await db?.actions?.create?.(action)
    return result?.$id ?? result?.id
  } catch (error) {
    // Its console logger leaves out the fields of the error, which can hold the keys of a request
    getLogger().warn(`[Service] Failed to log ${action.action} for ${action.object}`, error)
    return undefined
  }
}
