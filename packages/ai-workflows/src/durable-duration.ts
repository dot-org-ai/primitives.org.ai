/** Convert local delays to milliseconds. Native WorkflowStep calls take the original duration. */
export function parseDuration(
  input: string | number,
  adapter: 'local' | 'cloudflare' = 'local'
): number {
  if (typeof input === 'number') return input
  const match = input
    .trim()
    .toLowerCase()
    .match(/^(\d+(?:\.\d+)?)\s*([a-z]+)$/)
  if (match) {
    const value = Number(match[1])
    switch (match[2]) {
      case 'ms':
      case 'millisecond':
      case 'milliseconds':
        return value
      case 's':
      case 'sec':
      case 'second':
      case 'seconds':
        return value * 1_000
      case 'm':
      case 'min':
      case 'minute':
      case 'minutes':
        return value * 60_000
      case 'h':
      case 'hr':
      case 'hour':
      case 'hours':
        return value * 3_600_000
      case 'd':
      case 'day':
      case 'days':
        return value * 86_400_000
      case 'w':
      case 'week':
      case 'weeks':
        if (adapter === 'cloudflare') return value * 604_800_000
    }
  }
  if (adapter === 'cloudflare')
    throw new Error(`Cloudflare Workflows adapter: unrecognised duration "${input}"`)
  throw new Error(`Unrecognised duration: "${input}"`)
}
