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
