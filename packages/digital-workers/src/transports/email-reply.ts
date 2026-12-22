/**
 * Separates what a person wrote in an email reply from the messages that it quotes.
 *
 * The requester wrote the quoted text and may gain from an approval, so only the
 * text above the first sign of a quote may approve. Mail clients mark quotes in many
 * ways and break the marks when they wrap lines. Below that sign, nobody can tell
 * for certain who wrote a line, so those lines can only stop an approval.
 */
import { hasQualifier } from '../utils/decision.js'

/** An email body as text */
export interface ReplyText {
  /** The visible text, with quoted lines marked by ">" */
  text: string
  /** Text that was struck out or hidden from the reader */
  hidden: string
}

/** The parts of a reply */
export interface ReplyParts {
  /** What the person wrote above the first sign of a quote */
  own: string
  /** Unmarked text from there on. Its author is unknown. */
  below: string
  /** Signatures and legal footers */
  signature: string
}

// =============================================================================
// Text sent in the request
// =============================================================================

const LONG_RUN = 5
const SHORT_RUN = 3

/** Runs of words from the request, which are never the words of the approver */
export interface SentPhrases {
  /** Runs long enough to recognize any part of the email that was sent */
  long: Set<string>
  /** Shorter runs from this request. The template says "approve this request", as a person may. */
  short: Set<string>
}

const wordsOf = (text: string): string[] =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? []

function* runs(words: string[], length: number): Generator<[start: number, run: string]> {
  for (let i = 0; i + length <= words.length; i++) {
    yield [i, words.slice(i, i + length).join(' ')]
  }
}

/** Index the texts of the template and of the email that was sent */
export function sentPhrases(template: string[], sent: string[]): SentPhrases {
  const collect = (texts: string[], length: number) =>
    new Set(texts.flatMap((text) => [...runs(wordsOf(text), length)].map(([, run]) => run)))
  const common = collect(template, SHORT_RUN)
  return {
    long: collect([...template, ...sent], LONG_RUN),
    short: new Set([...collect(sent, SHORT_RUN)].filter((run) => !common.has(run))),
  }
}

/** For each line, how many of its words belong to a run of `length` words in `phrases` */
function countSentWords(words: string[][], phrases: Set<string>, length: number): number[] {
  const lineOf = words.flatMap((line, index) => line.map(() => index))
  const counts = words.map(() => 0)
  let counted = 0
  for (const [start, run] of runs(words.flat(), length)) {
    if (!phrases.has(run)) continue
    for (let i = Math.max(start, counted); i < start + length; i++) counts[lineOf[i]!]!++
    counted = start + length
  }
  return counts
}

// =============================================================================
// Signs of a quote
// =============================================================================

const ATTRIBUTION_START = /^\s*(?:On|Am|Le|El|Il|Op|Em|Den)\b/i
const ATTRIBUTION_VERB =
  /\b(?:wrote|schrieb|a écrit|escribió|ha scritto|schreef|escreveu|skrev)(?![\p{L}])/iu
const MAX_ATTRIBUTION_LINES = 8

const startsAttribution = (line: string) => ATTRIBUTION_START.test(line) && /[\d@]/.test(line)

/** The index after the attribution that starts at a line, such as "On Monday, Ann wrote:" */
function attributionEnd(lines: string[], start: number): number | undefined {
  if (!startsAttribution(lines[start]!)) return undefined
  let verb = false
  for (let i = start; i < Math.min(lines.length, start + MAX_ATTRIBUTION_LINES); i++) {
    const line = lines[i]!
    if (!line.trim() || (i > start && startsAttribution(line))) return undefined
    verb ||= ATTRIBUTION_VERB.test(line)
    if (verb && line.trimEnd().endsWith(':')) return i + 1
  }
  return undefined
}

const HEADER_START = /^\s*[*_]*(?:From|Von|De|Da|Van|Från|Fra)\s*:/i
const HEADER =
  /^\s*[*_]*(?:From|Von|De|Da|Van|Från|Fra|Sent|Date|To|Cc|Subject|Gesendet|Datum|An|Betreff|Envoyé|À|Objet|Enviado|Fecha|Para|Asunto|Assunto|Inviato|Data|A|Oggetto|Verzonden|Aan|Onderwerp|Skickat|Till|Ämne|Sendt|Til|Emne)\s*:/i

/** Headers end at an empty line, but HTML may lose it */
const MAX_HEADER_LINES = 12

function startsHeaders(lines: string[], start: number): boolean {
  return (
    HEADER_START.test(lines[start]!) &&
    lines.slice(start + 1, start + 4).some((line) => HEADER.test(line))
  )
}

/** Lines that open a quoted message. Signs may be broad: at worst a person is asked again. */
const QUOTE_SIGNS = [
  /^\s*>/,
  /^\s*(?:-{4,}|_{4,}|={4,})/,
  /^\s*-{2,}\s*(?:Original Message|Original Appointment|Forwarded message|Ursprüngliche Nachricht|Message d'origine|Mensaje original)\b/i,
  /^\s*Begin forwarded message:/i,
  // The request that this transport sent, quoted without any marker
  /(?:^|- )\s*Approval Required\s*$/i,
  /\b(?:APPROVED|REJECTED) - to (?:approve|reject) this request/i,
  /^\s*Request ID:/i,
]

/** Longer lines hold a paragraph, and some patterns would be slow on them */
const MAX_SIGN_LENGTH = 1000

// =============================================================================
// Signatures and legal footers
// =============================================================================

const SIGNATURE_START = /^--\s*$/
const DEVICE_SIGNATURE = /^\s*(?:Sent from (?:my|Mail|Outlook|Yahoo)\b|Get Outlook for\b)/i

const FOOTER_START =
  /^\W*(?:(?:confidentiality|legal|privacy)\s+notice|disclaimer|this\s+(?:e-?mail|message|communication|transmission)|the\s+(?:information|contents?))\b/i

/**
 * The only words that a legal footer may contain. A condition on an approval needs
 * other words, so a footer that is recognized with this list cannot hide one.
 */
const FOOTER_WORDS = new Set(
  `a access accessed action addressed addressee addressees advise all an and any are as attached
  attachment attachments authorised authorized be been by communication computer confidential
  confidentiality contain contained containing contains content contents copied copies copy copying
  delete deleted destroy disclaimer disclose disclosed disclosing disclosure dissemination
  distribute distributed distributing distribution e else email entity error for from has have hereby if
  immediately in individual individuals information intended is it its legal legally mail may
  message named not notice notified notify of on only or original other person permanently please
  privacy privileged prohibited proprietary protected received recipient recipients reliance reply
  reproduction responsible retain return review sender sole solely strictly system taken taking that
  the them then they this to transmission transmitted unauthorised unauthorized unlawful use whom with
  you your`.split(/\s+/)
)

const MAX_FOOTER_LINES = 50

/** The index after the legal footer that starts at a line */
function footerEnd(lines: string[], words: string[][], start: number): number | undefined {
  // The first words may be wrapped
  const opening = lines.slice(start, start + 2).map((line) => line.slice(0, 100))
  if (!FOOTER_START.test(opening.join(' '))) return undefined
  let end = start
  const limit = start + MAX_FOOTER_LINES
  while (end < limit && words[end]?.length && words[end]!.every((word) => FOOTER_WORDS.has(word)))
    end++
  const text = words.slice(start, end).flat()
  const legal = text.includes('intended') && /\b(?:confidential|privileged)/.test(text.join(' '))
  return legal ? end : undefined
}

// =============================================================================
// Splitting
// =============================================================================

/** Separate a reply into the person's own words, their signature, and what is quoted */
export function splitReply(content: string, sent: SentPhrases): ReplyParts {
  const lines = content.split('\n')
  const words = lines.map(wordsOf)
  const sentWords = countSentWords(words, sent.long, LONG_RUN)
  const requestWords = countSentWords(words, sent.short, SHORT_RUN)

  const own: string[] = []
  const below: string[] = []
  const signature: string[] = []
  let quoted = false
  let signed = false
  let headersEnd = 0

  for (let i = 0; i < lines.length; ) {
    const line = lines[i]!
    const short = line.slice(0, MAX_SIGN_LENGTH)
    const attribution = attributionEnd(lines, i)
    if (!line.trim()) headersEnd = 0
    else if (startsHeaders(lines, i)) headersEnd = i + MAX_HEADER_LINES
    const header = i < headersEnd && HEADER.test(line)
    const footer = footerEnd(lines, words, i)

    quoted ||=
      attribution !== undefined ||
      header ||
      sentWords[i]! > 0 ||
      requestWords[i]! > 0 ||
      QUOTE_SIGNS.some((sign) => sign.test(short))

    if (footer !== undefined) {
      signature.push(...lines.slice(i, footer))
      i = footer
    } else if (attribution !== undefined) {
      const text = lines.slice(i, attribution)
      // The person's own words could look like an attribution
      if (hasQualifier(text.join('\n'))) below.push(...text)
      i = attribution
    } else if (header) {
      i++
    } else {
      if (!quoted) {
        signed ||= SIGNATURE_START.test(line)
        const device = DEVICE_SIGNATURE.test(line) && !hasQualifier(line)
        ;(signed || device ? signature : own).push(line)
      } else if (!/^\s*>/.test(line)) {
        const count = words[i]!.length
        const known = count > 0 && sentWords[i] === count
        const divider = count === 0 && /^[\s\-_=*]*$/.test(line)
        if (!known && !divider) below.push(line)
      }
      i++
    }
  }
  const join = (part: string[]) => part.join('\n').trim()
  return { own: join(own), below: join(below), signature: join(signature) }
}

// =============================================================================
// HTML
// =============================================================================

const BLOCKS = new Set(
  'p div br li ul ol dl dt dd h1 h2 h3 h4 h5 h6 tr td th table hr pre center section article header footer'.split(
    ' '
  )
)
const VOID = new Set('area base br col embed hr img input link meta source track wbr'.split(' '))
/** Elements whose content is never shown */
const UNSEEN = new Set(['head', 'script', 'style', 'template', 'title'])
const STRUCK = new Set(['s', 'strike', 'del'])

const HIDING_STYLE =
  /(?:^|;)(?:display:none|visibility:(?:hidden|collapse)|text-decoration[a-z-]*:[^;]*line-through|(?:font-size|opacity|max-height):(?:0+(?:\.0*)?|\.0+)[a-z%]*(?:!important)?(?:;|$)|font-size:(?:0*\.\d+|0*1(?:\.\d+)?)(?:px|pt)|font:0|mso-hide:all|color:transparent)/

const MAX_STYLE_LENGTH = 5000

/** Elements in which mail clients put the quoted message, often without a blockquote */
const QUOTE_ELEMENT =
  /(?:^|\s)(?:x_)*(?:divRplyFwdMsg|appendonsend|mail-editor-reference-message-container|gmail_quote|gmail_attr|yahoo_quoted|moz-cite-prefix|protonmail_quote|zmail_extra)/i

function readAttributes(source: string): Map<string, string> {
  const attributes = new Map<string, string>()
  const pattern = /([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g
  for (const [, name, double, single, bare] of source.matchAll(pattern)) {
    const key = name!.toLowerCase()
    if (!attributes.has(key)) attributes.set(key, decodeEntities(double ?? single ?? bare ?? ''))
  }
  return attributes
}

function isHidden(name: string, attributes: Map<string, string>): boolean {
  if (STRUCK.has(name) || attributes.has('hidden')) return true
  const style = attributes.get('style') ?? ''
  if (style.length > MAX_STYLE_LENGTH) return true
  return HIDING_STYLE.test(
    style
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\s+/g, '')
      .toLowerCase()
  )
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&[lr]squo;|&apos;/gi, "'")
    .replace(/&#(?:x([0-9a-f]{1,6})|(\d{1,7}));/gi, (entity, hex: string, decimal: string) => {
      const code = hex ? parseInt(hex, 16) : parseInt(decimal, 10)
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
}

/** The index of the ">" that ends a tag. One inside a quoted attribute does not. */
function tagEnd(html: string, start: number): number {
  let quote = ''
  for (let i = start; i < html.length; i++) {
    const char = html[i]!
    if (quote) {
      if (char === quote) quote = ''
    } else if (char === '"' || char === "'") quote = char
    else if (char === '>') return i
  }
  return -1
}

/**
 * Convert HTML to the text that a reader sees, in one pass over the input.
 *
 * An element that is never closed hides the rest. That text counts as hidden, so it
 * can still stop an approval. Only inline styles are read, not style sheets.
 */
export function htmlToText(html: string): ReplyText {
  const visible: string[] = []
  const hidden: string[] = []
  let line = ''
  let hiddenLine = ''
  let quotes = 0
  let hiding: { name: string; depth: number } | undefined

  const add = (text: string) => {
    if (hiding) hiddenLine += text
    else line += text
  }
  const flush = () => {
    const text = (hiding ? hiddenLine : line).replace(/\s+/g, ' ').trim()
    if (hiding) hiddenLine = ''
    else line = ''
    if (!text) return
    if (!hiding) visible.push(quotes ? `> ${text}` : text)
    else if (!quotes) hidden.push(text)
  }

  let at = 0
  while (at < html.length) {
    const open = html.indexOf('<', at)
    add(decodeEntities(html.slice(at, open < 0 ? undefined : open)))
    if (open < 0) break

    let rest = -1
    if (html.startsWith('<!--', open)) {
      const end = html.indexOf('-->', open + 2)
      if (end < 0) rest = open + 4
      else at = end + 3
    } else if (!/[a-z/!?]/i.test(html[open + 1] ?? '')) {
      add('<')
      at = open + 1
    } else {
      const end = tagEnd(html, open)
      if (end < 0) rest = open + 1
      else {
        at = end + 1
        const [, slash, tag, source = ''] =
          /^<(\/?)([a-z][^\s/>]*)([\s\S]*)$/i.exec(html.slice(open, end)) ?? []
        const name = tag?.toLowerCase() ?? ''
        const closes = slash === '/'
        const attributes = readAttributes(closes ? '' : source)

        if (!closes && UNSEEN.has(name)) {
          const close = new RegExp(`</${name}\\s*>`, 'gi')
          close.lastIndex = at
          if (close.exec(html)) at = close.lastIndex
          else rest = at
        } else {
          if (name === 'blockquote' || BLOCKS.has(name)) flush()
          if (name === 'blockquote') quotes = Math.max(0, quotes + (closes ? -1 : 1))
          if (['id', 'class'].some((key) => QUOTE_ELEMENT.test(attributes.get(key) ?? ''))) {
            flush()
            if (!hiding) visible.push('__________')
          }
          // Mail clients send some emoji as images
          const alt = name === 'img' ? attributes.get('alt') ?? '' : ''
          if (!/[\p{L}\p{N}]/u.test(alt)) add(alt)
          if (hiding) {
            if (name === hiding.name) hiding.depth += closes ? -1 : 1
            if (hiding.depth === 0) {
              flush()
              hiding = undefined
            }
          } else if (!closes && !VOID.has(name) && isHidden(name, attributes)) {
            hiding = { name, depth: 1 }
          }
        }
      }
    }
    if (rest >= 0) {
      flush()
      hiding = { name: '', depth: 1 }
      add(html.slice(rest).replace(/[<>]/g, ' '))
      break
    }
  }
  flush()
  hiding = undefined
  flush()
  return { text: visible.join('\n'), hidden: hidden.join('\n') }
}
