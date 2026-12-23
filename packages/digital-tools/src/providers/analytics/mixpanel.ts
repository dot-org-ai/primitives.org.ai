/**
 * Mixpanel Analytics Provider
 *
 * Concrete implementation of AnalyticsProvider using Mixpanel API.
 *
 * @packageDocumentation
 */

import { thrownError } from '@org.ai/types'
import { getLogger } from 'ai-functions'
import type {
  AnalyticsProvider,
  ProviderConfig,
  ProviderHealth,
  ProviderInfo,
  TrackEventOptions,
  AnalyticsQueryOptions,
  AnalyticsQueryResult,
  AnalyticsReportData,
} from '../types.js'
import { defineProvider, withDefaults } from '../registry.js'
import { refuseOptions } from '../refuse-options.js'

// Without `verbose`, Mixpanel answers with a bare 1 or 0
const MIXPANEL_TRACK_URL = 'https://api.mixpanel.com/track?verbose=1'
const MIXPANEL_ENGAGE_URL = 'https://api.mixpanel.com/engage?verbose=1'
const MIXPANEL_QUERY_URL = 'https://mixpanel.com/api/query'

/** Dates and their counts, by event or by segment. A report with a breakdown nests deeper. */
type MixpanelSeries = { [key: string]: number | MixpanelSeries }

/** Mixpanel gives this name to the sum of all segments */
const OVERALL = '$overall'

/** The counts of one event, or of one combination of its segments */
interface Counts {
  /** The event, and then the segment of each breakdown */
  path: string[]
  days: Record<string, unknown>
}

function countsOf(series: MixpanelSeries, parents: string[] = []): Counts[] {
  return Object.entries(series).flatMap(([key, inner]): Counts[] => {
    if (typeof inner !== 'object' || inner === null) return []
    const path = [...parents, key]
    const isDeeper = Object.values(inner).some(
      (value) => value !== null && typeof value === 'object'
    )
    return isDeeper ? countsOf(inner as MixpanelSeries, path) : [{ path, days: inner }]
  })
}

/** The names of the columns. `metric` has the event, so a property with that name needs another one. */
function columnsOf(dimensions: string[]): string[] {
  const columns = ['metric']
  for (let name of dimensions) {
    while (columns.includes(name)) name = `properties.${name}`
    columns.push(name)
  }
  return columns
}

/** A row for each combination, with a column for each breakdown and each date, and the sum of each metric */
function toResult(counts: Counts[], dimensions: string[] = []): AnalyticsQueryResult {
  const columns = columnsOf(dimensions)
  const rows = counts.map(({ path, days }) => ({
    ...days,
    ...Object.fromEntries(path.map((key, level) => [columns[level] ?? `level${level}`, key])),
  }))

  // The rows of the other segments have the same counts as that of the sum. There can be only the sum.
  const above = (path: string[], level: number) => JSON.stringify(path.slice(0, level))
  const isSum = (key: string, level: number) => level > 0 && key === OVERALL
  const split = new Set(
    counts.flatMap(({ path }) =>
      path.flatMap((key, level) => (isSum(key, level) ? [] : [above(path, level)]))
    )
  )
  const totals: Record<string, number> = {}
  for (const { path, days } of counts) {
    if (path.some((key, level) => isSum(key, level) && split.has(above(path, level)))) continue
    const metric = path[0]!
    for (const value of Object.values(days)) {
      if (typeof value === 'number') totals[metric] = (totals[metric] ?? 0) + value
    }
  }
  return { rows, totals, rowCount: rows.length }
}

/**
 * Mixpanel provider info
 */
export const mixpanelInfo: ProviderInfo = {
  id: 'analytics.mixpanel',
  name: 'Mixpanel',
  description: 'Mixpanel product analytics and user engagement platform',
  category: 'analytics',
  website: 'https://mixpanel.com',
  docsUrl: 'https://docs.mixpanel.com/reference/overview',
  requiredConfig: ['projectToken'],
  optionalConfig: ['apiSecret'],
}

/**
 * Create Mixpanel analytics provider
 */
export function createMixpanelProvider(config: ProviderConfig): AnalyticsProvider {
  let projectToken: string
  let apiSecret: string | undefined

  return {
    info: mixpanelInfo,

    async initialize(cfg: ProviderConfig): Promise<void> {
      cfg = withDefaults(cfg, config)
      projectToken = cfg['projectToken'] as string
      apiSecret = cfg['apiSecret'] as string | undefined

      if (!projectToken) {
        throw new Error('Mixpanel project token is required')
      }
    },

    async healthCheck(): Promise<ProviderHealth> {
      const start = Date.now()
      try {
        // Nothing here may track an event, because it would count in the reports.
        // A token cannot be checked: https://docs.mixpanel.com/reference/track-event
        const params = new URLSearchParams({
          event: '["health_check"]',
          type: 'general',
          unit: 'day',
          interval: '1',
        })
        const response = apiSecret
          ? await fetch(`${MIXPANEL_QUERY_URL}/events?${params}`, {
              headers: {
                Authorization: `Basic ${Buffer.from(`${apiSecret}:`).toString('base64')}`,
              },
            })
          : await fetch(MIXPANEL_TRACK_URL)
        const healthy = apiSecret ? response.ok : response.status < 500

        return {
          healthy,
          latencyMs: Date.now() - start,
          message: !healthy
            ? `HTTP ${response.status}`
            : apiSecret
            ? 'Connected'
            : 'Mixpanel answers. It cannot check a projectToken.',
          checkedAt: new Date(),
        }
      } catch (error) {
        return {
          healthy: false,
          latencyMs: Date.now() - start,
          message: error instanceof Error ? error.message : 'Unknown error',
          checkedAt: new Date(),
        }
      }
    },

    async dispose(): Promise<void> {
      // No cleanup needed
    },

    async track(event: TrackEventOptions): Promise<boolean> {
      try {
        const eventData = {
          event: event.event,
          properties: {
            token: projectToken,
            // Empty is how Mixpanel marks an event of no user
            distinct_id: event.userId || event.anonymousId || '',
            time: event.timestamp
              ? Math.floor(event.timestamp.getTime() / 1000)
              : Math.floor(Date.now() / 1000),
            $insert_id: `${event.event}_${Date.now()}_${Math.random().toString(36).substring(7)}`,
            ...event.properties,
          },
        }

        const response = await fetch(MIXPANEL_TRACK_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify([eventData]),
        })

        const result = (await response.json()) as { status: number }
        return response.ok && result.status === 1
      } catch (error) {
        getLogger().error('Mixpanel track error:', thrownError(error, 'The request'))
        return false
      }
    },

    async identify(userId: string, traits?: Record<string, unknown>): Promise<boolean> {
      try {
        const engageData = {
          $token: projectToken,
          $distinct_id: userId,
          $set: traits || {},
        }

        const response = await fetch(MIXPANEL_ENGAGE_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify([engageData]),
        })

        const result = (await response.json()) as { status: number }
        return response.ok && result.status === 1
      } catch (error) {
        getLogger().error('Mixpanel identify error:', thrownError(error, 'The request'))
        return false
      }
    },

    async page(name: string, properties?: Record<string, unknown>): Promise<boolean> {
      return this.track({
        event: 'Page Viewed',
        properties: {
          page_name: name,
          ...properties,
        },
      })
    },

    async alias(userId: string, previousId: string): Promise<boolean> {
      try {
        const aliasEvent = {
          event: '$create_alias',
          properties: {
            token: projectToken,
            distinct_id: previousId,
            alias: userId,
          },
        }

        const response = await fetch(MIXPANEL_TRACK_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify([aliasEvent]),
        })

        const result = (await response.json()) as { status: number }
        return response.ok && result.status === 1
      } catch (error) {
        getLogger().error('Mixpanel alias error:', thrownError(error, 'The request'))
        return false
      }
    },

    async getReport(reportId: string): Promise<AnalyticsReportData | null> {
      if (!apiSecret) {
        throw new Error('Mixpanel API secret is required for querying reports')
      }

      try {
        const auth = Buffer.from(`${apiSecret}:`).toString('base64')
        const params = new URLSearchParams({ bookmark_id: reportId })
        const response = await fetch(`${MIXPANEL_QUERY_URL}/insights?${params}`, {
          headers: {
            Authorization: `Basic ${auth}`,
          },
        })

        if (response.status === 404) return null
        if (!response.ok) {
          throw new Error(`Mixpanel API error: ${response.status}`)
        }

        const {
          headers = [],
          series,
          date_range,
        } = (await response.json()) as {
          headers?: string[]
          series: MixpanelSeries
          date_range: { from_date: string; to_date: string }
        }
        // The first header is that of the events
        const dimensions = headers.slice(1)
        return {
          id: reportId,
          // Mixpanel gives the result of a report, without its name or its dates
          name: reportId,
          query: {
            metrics: Object.keys(series),
            ...(dimensions.length > 0 && { dimensions }),
            dateRange: { start: new Date(date_range.from_date), end: new Date(date_range.to_date) },
          },
          result: toResult(countsOf(series), dimensions),
        }
      } catch (error) {
        getLogger().error('Mixpanel getReport error:', thrownError(error, 'The request'))
        throw error
      }
    },

    async runQuery(query: AnalyticsQueryOptions): Promise<AnalyticsQueryResult> {
      refuseOptions('mixpanel.runQuery', query, ['filters', 'orderBy'])
      if (!apiSecret) {
        throw new Error('Mixpanel API secret is required for running queries')
      }
      if (query.metrics.length === 0) {
        throw new Error('mixpanel.runQuery() needs metrics, which are the names of events.')
      }
      const [dimension, ...others] = query.dimensions ?? []
      if (others.length > 0) {
        throw new Error('mixpanel.runQuery() supports one dimension, so nothing was done.')
      }

      try {
        const auth = Buffer.from(`${apiSecret}:`).toString('base64')

        const read = async (endpoint: string, params: Record<string, string>) => {
          const search = new URLSearchParams({
            from_date: query.dateRange.start.toISOString().slice(0, 10),
            to_date: query.dateRange.end.toISOString().slice(0, 10),
            type: 'general',
            unit: 'day',
            ...params,
          })
          const response = await fetch(`${MIXPANEL_QUERY_URL}/${endpoint}?${search}`, {
            headers: {
              Authorization: `Basic ${auth}`,
            },
          })

          if (!response.ok) {
            throw new Error(`Query failed: ${response.statusText || `HTTP ${response.status}`}`)
          }

          const { data } = (await response.json()) as { data: { values: MixpanelSeries } }
          return data.values
        }

        const counts: Counts[] = []
        if (dimension === undefined) {
          const values = await read('events', { event: JSON.stringify(query.metrics) })
          counts.push(...countsOf(values))
        } else {
          // This endpoint takes one event at a time
          for (const metric of query.metrics) {
            const values = await read('segmentation', {
              event: metric,
              on: `properties[${JSON.stringify(dimension)}]`,
              ...(query.limit && { limit: String(query.limit) }),
            })
            counts.push(...countsOf(values, [metric]))
          }
        }

        return toResult(query.limit ? counts.slice(0, query.limit) : counts, query.dimensions)
      } catch (error) {
        getLogger().error('Mixpanel runQuery error:', thrownError(error, 'The request'))
        throw error
      }
    },
  }
}

/**
 * Mixpanel provider definition
 */
export const mixpanelProvider = defineProvider(mixpanelInfo, async (config) =>
  createMixpanelProvider(config)
)
