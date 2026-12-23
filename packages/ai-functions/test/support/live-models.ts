import { model } from 'ai-providers'
import { EVAL_MODELS, type EvalModel, type ModelTier } from '../../src/eval/models.js'
import { liveProviderSkipReason, type LiveProvider } from './model-environment.js'

/** Where the calls to a model go */
export async function providerOf(id: string): Promise<LiveProvider> {
  const { provider, modelId } = (await model(id)) as { provider: string; modelId: string }
  // OpenRouter is called with the SDK of OpenAI, but its names have the maker in them
  if (modelId.includes('/')) return 'openrouter'
  return (provider === 'amazon-bedrock' ? 'bedrock' : provider.split('.')[0]) as LiveProvider
}

/** Why a live suite with this model cannot run, or `false` when it can */
export const liveModelSkipReason = async (id: string): Promise<string | false> =>
  liveProviderSkipReason(await providerOf(id))

/** The models that `MODEL` or `EVAL_TIERS` asks for, or else those of the tier `fast` */
function chosenModels(): EvalModel[] {
  const { MODEL: single, EVAL_TIERS: tiers } = process.env
  if (!single) {
    const chosen = (tiers?.split(',') as ModelTier[] | undefined) ?? ['fast']
    return EVAL_MODELS.filter(({ tier }) => chosen.includes(tier))
  }
  const found = EVAL_MODELS.find(
    ({ id, name }) => id === single || name.toLowerCase().includes(single.toLowerCase())
  )
  return found ? [found] : EVAL_MODELS.filter(({ tier }) => tier === 'fast').slice(0, 1)
}

/** The models of the evals that have a key. If none has one, all of them and the reason to skip. */
export async function evalModels(): Promise<{ models: EvalModel[]; skipReason: string | false }> {
  const chosen = await Promise.all(
    chosenModels().map(async (model) => ({ model, reason: await liveModelSkipReason(model.id) }))
  )
  const usable = chosen.filter(({ reason }) => !reason)
  if (usable.length === 0) {
    const reasons = [...new Set(chosen.map(({ reason }) => reason))]
    return { models: chosen.map(({ model }) => model), skipReason: reasons.join(', or ') }
  }
  for (const { model, reason } of chosen) {
    if (reason) console.warn(`No eval of ${model.name}: ${reason}`)
  }
  return { models: usable.map(({ model }) => model), skipReason: false }
}
