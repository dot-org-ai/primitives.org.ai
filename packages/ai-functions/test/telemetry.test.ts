import { afterEach, expect, it } from 'vitest'
import { noopTelemetryProvider, setTelemetryProvider } from '@org.ai/types'
import type { Span, TelemetryProvider } from '@org.ai/types'
import { traced } from '../src/telemetry.js'

afterEach(() => setTelemetryProvider(noopTelemetryProvider))

it('uses a provider that is set after the first call', async () => {
  const fn = traced('work', async () => 'done')
  await fn()

  const names: string[] = []
  const span = { setStatus() {}, setAttribute() {} } as unknown as Span
  setTelemetryProvider({
    ...noopTelemetryProvider,
    getTracer: () => ({
      startSpan: () => span,
      withSpan: async (name: string, _options: unknown, run: (span: Span) => unknown) => {
        names.push(name)
        return run(span)
      },
    }),
  } as unknown as TelemetryProvider)
  expect(await fn()).toBe('done')
  expect(names).toEqual(['work'])
})
