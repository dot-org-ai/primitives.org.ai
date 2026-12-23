#!/usr/bin/env npx tsx
/**
 * Fetch models from OpenRouter and save to data/models.js
 *
 * Fetches from both:
 * - /api/v1/models - Basic model info
 * - /api/frontend/v1/catalog/models - The host that serves each model, and its native model ID there.
 *   This address is public but not documented, so it can change without notice.
 *
 * Writes nothing if the native IDs cannot be read, if a model would lose the one it has, or if more
 * than a fifth of the known models are missing. `--allow-lost` accepts the last two.
 *
 * Usage: npx tsx scripts/fetch-models.ts [--allow-lost]
 */

import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const MODELS_URL = 'https://openrouter.ai/api/v1/models'
const CATALOG_URL = 'https://openrouter.ai/api/frontend/v1/catalog/models'
const OUTPUT_PATH = fileURLToPath(new URL('../data/models.js', import.meta.url))
const HEADER =
  '// Written by scripts/fetch-models.ts. A module and not JSON, because every runtime and bundler can import it.'

/** Models retire, but a list without more than this part of the known ones is probably incomplete */
const MAX_MISSING = 0.2

export interface Model {
  id: string
  created?: number
  pricing: Record<string, unknown>
  provider?: string
  provider_model_id?: string
  endpoint?: { baseUrl: string; modelId: string }
}

/** A model, or one of its variants: both have the same slug */
export interface CatalogEntry {
  slug: string
  endpoint?: {
    /** `standard`, or for example `free`, `batch` or `extended` */
    variant?: string
    provider_model_id?: string | null
    /** The host with a plan, region or precision, such as `openai/zdr` */
    provider_slug?: string
    provider_info?: { slug?: string; baseUrl?: string }
  } | null
}

async function fetchList<Item>(url: string): Promise<Item[]> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} answered ${response.status} ${response.statusText}`)
  const { data } = (await response.json()) as { data?: Item[] }
  if (!Array.isArray(data)) throw new Error(`${url} has no list of models`)
  return data
}

function removeNativeId(model: Model): void {
  delete model.provider_model_id
  delete model.endpoint
}

/** `claude-haiku-4.5` is `claude-haiku-4-5` at its host */
const plainName = (name: string): string => name.replaceAll('.', '-')

const DATE = /-\d{4}-\d{2}-\d{2}$|[-@]\d{8}$/
/** Also month and year, as in `command-r-08-2024` */
const VERSION = /-(?:\d{3,}|latest)$|-\d{2}-\d{4}$|-\d{4}-\d{2}-\d{2}$|[-@]\d{8}$/

/** Adds the host and the native ID of each model. A variant never stands in for its model. */
function addRouting(models: Model[], catalog: CatalogEntry[]): void {
  const standard = new Map(
    catalog
      .filter(({ endpoint }) => endpoint?.variant === 'standard')
      .map(({ slug, endpoint }) => [slug, endpoint!])
  )
  const sharing = new Map<string, Model[]>()
  for (const model of models) {
    const endpoint = standard.get(model.id)
    const host = endpoint?.provider_info?.slug ?? endpoint?.provider_slug?.split('/')[0]
    model.provider = host ?? model.id.split('/')[0]!

    const nativeId = endpoint?.provider_model_id
    if (!nativeId) continue
    model.provider_model_id = nativeId
    const baseUrl = endpoint.provider_info?.baseUrl
    if (baseUrl) model.endpoint = { baseUrl, modelId: nativeId }

    const key = `${host} ${nativeId}`
    sharing.set(key, [...(sharing.get(key) ?? []), model])
  }

  // The native ID belongs to the model with that name. Another model with the same price can be that
  // name without its version, as `mistral-large` for `mistral-large-2407`, but nothing else:
  // `o3-mini-high` is `o3-mini` with a setting that the native ID does not have.
  for (const group of sharing.values()) {
    const prices = new Set(
      group.map(({ pricing }) => JSON.stringify(Object.entries(pricing).sort()))
    )
    if (group.length === 1) continue
    for (const model of group) {
      const nativeId = model.provider_model_id!
      const name = plainName(model.id.slice(model.id.indexOf('/') + 1))
      const isSame = plainName(nativeId.replace(DATE, '')) === name
      const isShorter = prices.size === 1 && plainName(nativeId.replace(VERSION, '')) === name
      if (!isSame && !isShorter && plainName(nativeId) !== name) removeNativeId(model)
    }
  }
}

export async function fetchModels(options: {
  output: string
  /** The models that the output has now */
  current: Model[]
  allowLost?: boolean
}): Promise<void> {
  const [models, catalog] = await Promise.all([
    fetchList<Model>(MODELS_URL),
    fetchList<CatalogEntry>(CATALOG_URL),
  ])
  addRouting(models, catalog)

  const native = new Set(models.filter((m) => m.provider_model_id).map(({ id }) => id))
  if (native.size === 0) throw new Error(`${CATALOG_URL} has no native IDs of these models`)

  const offered = new Set(models.map(({ id }) => id))
  const lost = options.current
    .filter(({ id, provider_model_id }) => provider_model_id && offered.has(id) && !native.has(id))
    .map(({ id }) => id)
  const missing = options.current.filter(({ id }) => !offered.has(id)).map(({ id }) => id)

  const problems: string[] = []
  if (missing.length > options.current.length * MAX_MISSING) {
    problems.push(
      `${missing.length} of the ${options.current.length} known models are missing: ` +
        `${missing.join(', ')}.`
    )
  }
  if (lost.length > 0) {
    problems.push(`${lost.length} models would lose their native ID: ${lost.join(', ')}.`)
  }
  if (problems.length > 0 && !options.allowLost) {
    throw new Error(`${problems.join(' ')} Run again with --allow-lost if that is right.`)
  }

  // Newest first
  models.sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
  writeFileSync(options.output, `${HEADER}\nexport default ${JSON.stringify(models, null, 2)}\n`)

  console.log(`Saved ${models.length} models to ${options.output}, ${native.size} with a native ID`)
  // `ai-providers` calls these providers directly, if they are the host of the model
  for (const provider of ['openai', 'anthropic']) {
    const direct = (list: Model[]) =>
      list.filter(
        (m) => m.provider_model_id && m.id.startsWith(`${provider}/`) && m.provider === provider
      ).length
    console.log(
      `${provider} hosts ${direct(models)} of its models, ${direct(options.current)} before`
    )
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { default: current } = (await import('../data/models.js')) as { default: Model[] }
  await fetchModels({
    output: OUTPUT_PATH,
    current,
    allowLost: process.argv.includes('--allow-lost'),
  })
}
