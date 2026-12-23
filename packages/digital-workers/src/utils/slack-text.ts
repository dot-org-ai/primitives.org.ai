/** Text that a person wrote, so that Slack shows it unchanged and notifies nobody */
export function escapeSlackText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/**
 * Text that may hold Slack's own format, such as links, without what notifies a whole
 * channel or group: `<!channel>`, `<!here>`, `<!everyone>` and `<!subteam^ID>`
 */
export function withoutBroadcasts(text: string): string {
  return text.replace(/<!(?!date\^)/g, '&lt;!')
}

/** Slack refuses a message whose text block is longer, with an error */
export const MAX_SLACK_TEXT = 3000

/** Shorten text for Slack, without cutting an entity, a link or a character in half */
export function limitSlackText(text: string, limit = MAX_SLACK_TEXT): string {
  if (text.length <= limit) return text
  let end = 0
  for (const [unit] of text.matchAll(/&(?:amp|lt|gt);|<[^<>]{1,500}>|[\s\S]/gu)) {
    if (end + unit.length >= limit) break // Leaves room for the ellipsis
    end += unit.length
  }
  return `${text.slice(0, end)}…`
}
