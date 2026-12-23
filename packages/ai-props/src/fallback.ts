/**
 * Tell that a component got its fallback props, because they look like generated ones. Only the message
 * of the error, because its other fields can hold secrets.
 */
export function warnOfFallback(error: unknown): void {
  const reason = error instanceof Error ? error.message : String(error)
  console.warn(`[ai-props] The fallback is used: ${reason}`)
}
