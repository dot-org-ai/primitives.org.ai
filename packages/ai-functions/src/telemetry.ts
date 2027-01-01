/**
 * Spans for the telemetry provider of `setTelemetryProvider()` from `@org.ai/types`. Only `mermaid()` has one.
 * For the calls of a model, use `traceMiddleware()`.
 *
 * @packageDocumentation
 */

import { getLogger, getTracer, SemanticAttributes, type SpanAttributes } from '@org.ai/types'

/**
 * A function that opens a span of the provider that is set at the time of the call
 */
export function traced<TArgs extends unknown[], TResult>(
  name: string,
  fn: (...args: TArgs) => Promise<TResult>,
  options: {
    kind?: 'internal' | 'client' | 'server'
    getAttributes?: (...args: TArgs) => SpanAttributes
  } = {}
): (...args: TArgs) => Promise<TResult> {
  return async (...args: TArgs): Promise<TResult> => {
    const tracer = getTracer('ai-functions')
    const logger = getLogger('ai-functions')

    const attributes: SpanAttributes = {
      [SemanticAttributes.AI_FUNCTION_NAME]: name,
      ...(options.getAttributes ? options.getAttributes(...args) : {}),
    }

    return tracer.withSpan(name, { kind: options.kind || 'internal', attributes }, async (span) => {
      logger.debug(`Executing ${name}`, { attributes })

      try {
        const result = await fn(...args)
        span.setStatus('ok')
        return result
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        span.setStatus('error', message)
        span.setAttribute(SemanticAttributes.EXCEPTION_MESSAGE, message)
        if (error instanceof Error && error.stack) {
          span.setAttribute(SemanticAttributes.EXCEPTION_STACKTRACE, error.stack)
        }
        logger.error(`Error in ${name}`, error instanceof Error ? error : undefined, {
          attributes,
        })
        throw error
      }
    }) as Promise<TResult>
  }
}
