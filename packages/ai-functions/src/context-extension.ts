type TemplateTag = (strings: TemplateStringsArray, ...values: unknown[]) => unknown

type FunctionsExtension<AI> = {
  readonly id: 'ai-functions'
  readonly members: { readonly ai: AI }
}

/**
 * Expose a selected function or a namespace of named functions at $.ai.
 * Opting in with functionsContext(ai, { root: true }) also uses that same
 * callable as the root tag. Forward it unchanged to preserve template chunks,
 * interpolated values, overloaded methods and lazy AIPromise results.
 */
export function functionsContext<AI extends TemplateTag>(
  ai: AI,
  options: { root: true }
): FunctionsExtension<AI> & { readonly tag: AI }
export function functionsContext<AI extends object>(
  ai: AI,
  options?: { root?: false }
): FunctionsExtension<AI>
export function functionsContext<AI extends object>(ai: AI, options?: { root?: boolean }) {
  if (!ai || (typeof ai !== 'object' && typeof ai !== 'function')) {
    throw new TypeError('functionsContext requires a function or namespace')
  }
  const extension = { id: 'ai-functions', members: { ai } } as const
  if (!options?.root) return extension
  if (typeof ai !== 'function') throw new TypeError('The root tag must be callable')
  return { ...extension, tag: ai } as const
}
