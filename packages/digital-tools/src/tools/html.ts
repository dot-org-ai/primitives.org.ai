/**
 * Reads parts of HTML from any page on the web. Each function goes through the text once, also when many
 * tags in it do not end.
 */

/** The HTML with a blank for each tag */
export function withoutTags(html: string): string {
  // After the last `>` no tag ends, so nothing needs to look for the end of one
  const end = html.lastIndexOf('>') + 1
  return html.slice(0, end).replace(/<[^>]*>/g, ' ') + html.slice(end)
}

/** The HTML without the elements of one name, such as `script`, and what is in them */
export function withoutElements(html: string, name: string): string {
  const open = new RegExp(`<${name}`, 'gi')
  const close = new RegExp(`</${name}>`, 'gi')
  let result = ''
  let position = 0
  for (let match = open.exec(html); match; match = open.exec(html)) {
    close.lastIndex = open.lastIndex
    if (!close.test(html)) break
    result += html.slice(position, match.index)
    position = open.lastIndex = close.lastIndex
  }
  return result + html.slice(position)
}

/** The text of the first `<title>` that has only text in it */
export function titleOf(html: string): string | undefined {
  const open = /<title/gi
  const close = /<\/title>/iy
  while (open.test(html)) {
    const start = html.indexOf('>', open.lastIndex) + 1
    const end = start && html.indexOf('<', start)
    if (end <= 0) return undefined
    close.lastIndex = end
    if (end > start && close.test(html)) return html.slice(start, end)
    open.lastIndex = start
  }
  return undefined
}

/** What is between the first `<body>` and the last `</body>` */
export function bodyOf(html: string): string | undefined {
  const open = /<body/gi
  if (!open.test(html)) return undefined
  const start = html.indexOf('>', open.lastIndex) + 1
  if (!start) return undefined
  let end = -1
  for (const match of html.matchAll(/<\/body>/gi)) end = match.index
  return end < start ? undefined : html.slice(start, end)
}
