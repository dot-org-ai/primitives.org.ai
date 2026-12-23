/**
 * Separates what a person wrote in an email reply from the messages that it quotes.
 *
 * The requester wrote the quoted text and may gain from an approval. Mail clients mark
 * quotes in many ways and break the marks when they wrap lines, so it is not always
 * possible to tell who wrote a line. These rules hold in every case:
 *
 * 1. No text is dropped. Every line that is not marked with ">" and is not the decision
 *    itself is returned, so that it reaches the notes. In HTML only an element marks a
 *    quote, so a line that starts with ">" is returned too.
 * 2. Every returned line is checked for conditions, also one that looks like a mail
 *    header, an attribution or a signature. The only exceptions are a legal footer made
 *    of a fixed list of words, the exact subject of the email that was sent, and, on the
 *    header and attribution lines, email addresses and the names in `SentEmail`.
 * 3. A line that resembles a quote, or repeats words that were sent, cannot approve.
 *    That never exempts it from rules 1 and 2.
 * 4. One complete copy of the email that was sent is skipped, below a sign of a quote.
 *    A partial or second copy is not.
 * 5. When this is not enough to be sure, the result is no decision.
 */

import { isCondition } from '../utils/decision.js'

/** An email body as text */
export interface ReplyText {
  /** The visible text, with quoted lines marked by ">" */
  text: string
  /** Text that was struck out or hidden, descriptions of images, and form fields */
  hidden: string
}

/** The parts of a reply. Together they hold every line without a quote mark. */
export interface ReplyParts {
  /** The lines that may hold the decision, above anything that resembles a quote */
  own: string
  /** All later lines */
  rest: string
  /** The same lines without the names of sender and recipient. They can stop an approval. */
  check: string
  /** Legal footers and the subject of the request, which do not limit an approval */
  harmless: string
}

// =============================================================================
// Text sent in the request
// =============================================================================

/** The email that a reply answers, as `generateApprovalEmail()` returned it */
export interface SentEmail {
  subject?: string
  text?: string
  html?: string
  /**
   * The From, To and Reply-To of the email, such as `Acme Bank <no-reply@acme.com>`. Their
   * names are not read as conditions in quoted mail headers, so take them from your own
   * configuration and never from the content of a request.
   */
  from?: string
  to?: string | string[]
  replyTo?: string
}

const LONG_RUN = 5
const SHORT_RUN = 3

export interface SentWords {
  /**
   * Versions of the email, each as the texts that it consists of. A text is a list of
   * words between spaces. The template has several, with the unknown request between them.
   */
  copies: string[][]
  subject: string
  /** Links in the email, which some mail clients write into the text */
  links: Set<string>
  /** Finds the names of sender and recipient where a header or attribution has them */
  names: RegExp | undefined
  /** Runs of words from the email or the template */
  long: Set<string>
  /** Shorter runs from this email only. The template says "approve this request", as a person may. */
  short: Set<string>
}

const URL_PATTERN = /https?:\/\/[^\s<>"]+/gi

const wordsOf = (text: string): string[] =>
  text
    .replace(URL_PATTERN, ' ')
    .normalize('NFKC')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? []

/**
 * Words, and the symbols that carry meaning. Mail clients change other punctuation, and
 * the shapes of bullets.
 */
const tokensOf = (text: string): string[] =>
  text
    .replace(URL_PATTERN, ' ')
    .normalize('NFKC')
    .toLowerCase()
    .match(
      /[\p{L}\p{N}]+|[?\u061f\p{Sc}]|(?![\u25a0-\u25ff])[\p{So}\p{Extended_Pictographic}]/gu
    ) ?? []

const joined = (words: string[]) => ` ${words.join(' ')} `

function runsOf(words: string[], length: number): string[] {
  return words.slice(length - 1).map((_, i) => words.slice(i, i + length).join(' '))
}

/** Stands for the parts of the template that differ for each request */
export const UNKNOWN = 'xunknownx'

/** Index the email that was sent, or else the template that all of them share */
export function readSent(
  template: SentEmail[],
  sent: SentEmail | undefined,
  approver: string
): SentWords {
  const bodies = ({ text = '', html = '' }: SentEmail) =>
    [text, htmlToText(html).text].filter((body) => body.trim())
  const templates = template.flatMap(bodies)
  const known = templates.map(wordsOf)
  const bodiesSent = sent ? bodies(sent) : []
  const own = bodiesSent.map(wordsOf)
  const subject = wordsOf(sent?.subject ?? '')
  const common = new Set(known.flatMap((words) => runsOf(words, SHORT_RUN)))
  const source = `${sent?.text ?? ''} ${sent?.html ?? ''}`.replace(/&amp;/g, '&')
  return {
    copies: sent
      ? bodiesSent.map((body) => [joined(tokensOf(body))])
      : templates.map((body) =>
          joined(tokensOf(body))
            .split(` ${UNKNOWN} `)
            .filter((part) => part.trim())
            .map((part) => ` ${part.trim()} `)
        ),
    subject: joined(tokensOf(sent?.subject ?? '')),
    names: namePattern([approver, sent?.from, sent?.to, sent?.replyTo].flat()),
    links: new Set(source.match(URL_PATTERN) ?? []),
    long: new Set([...known, ...own, subject].flatMap((words) => runsOf(words, LONG_RUN))),
    short: new Set(
      [...own, subject]
        .flatMap((words) => runsOf(words, SHORT_RUN))
        .filter((run) => !common.has(run))
    ),
  }
}

// The bounds keep this linear. A longer address is checked like any other text.
const EMAIL_ADDRESS = /(?<![\w.+'-])[\w.+'-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,9}/g

/** Longer headers do not name a person */
const MAX_HEADER_LENGTH = 1000

/** Matches the display names of addresses, where the address or the end of the entry follows */
function namePattern(addresses: Array<string | undefined>): RegExp | undefined {
  const names = addresses.flatMap((address) =>
    address && address.length <= MAX_HEADER_LENGTH
      ? [...address.matchAll(/(?:"([^"]+)"[^\S\n]?|([^"<>,;]+))<[^<>]*>/g)].map((match) =>
          (match[1] ?? match[2]!).trim()
        )
      : []
  )
  const patterns = names
    .filter((name) => /[\p{L}\p{N}]/u.test(name) && !isCondition(name))
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'))
  if (patterns.length === 0) return undefined
  return new RegExp(
    `(?<![\\p{L}\\p{N}])(?:${patterns.join('|')})(?=["']?\\s*(?:[<(\\[,;:]|\\n|$|${VERBS}))`,
    'giu'
  )
}

/** The words of a reply, with the line of each */
class ReplyWords {
  private readonly words: string[]
  private readonly lineOf: number[]
  private readonly text: string
  /** Where each word starts in the text, and the reverse */
  private readonly offsets: number[] = []
  private readonly wordAt = new Map<number, number>()

  constructor(private readonly lines: string[][]) {
    this.words = lines.flat()
    this.lineOf = lines.flatMap((line, index) => line.map(() => index))
    this.text = joined(this.words)
    let offset = 0
    this.words.forEach((word, index) => {
      this.offsets.push(offset)
      this.wordAt.set(offset, index)
      offset += word.length + 1
    })
  }

  /** The lines that contain a run of words from a set */
  linesWith(phrases: Set<string>, length: number): Set<number> {
    const found = new Set<number>()
    runsOf(this.words, length).forEach((run, start) => {
      if (!phrases.has(run)) return
      for (let i = start; i < start + length; i++) found.add(this.lineOf[i]!)
    })
    return found
  }

  /** The lines of which every word belongs to one copy of the texts, in order, after a line */
  copyOf(texts: string[], after: number): Set<number> {
    const counts = new Map<number, number>()
    let word = this.lineOf.findIndex((line) => line >= after)
    for (const text of texts) {
      if (word < 0 || !text.trim()) return new Set()
      const offset = this.offsets[word]
      const found = offset === undefined ? -1 : this.text.indexOf(text, offset)
      if (found < 0) return new Set()
      const start = this.wordAt.get(found)!
      word = start + text.trim().split(' ').length
      for (let i = start; i < word; i++) {
        counts.set(this.lineOf[i]!, (counts.get(this.lineOf[i]!) ?? 0) + 1)
      }
    }
    return new Set(
      [...counts]
        .filter(([line, count]) => count === this.lines[line]!.length)
        .map(([line]) => line)
    )
  }
}

// =============================================================================
// Signs of a quote
// =============================================================================

const VERBS = 'wrote|schrieb|a écrit|escribió|ha scritto|schreef|escreveu|skrev'
const ATTRIBUTION_START = /^\s*(?:On|Am|Le|El|Il|Op|Em|Den)\b/i
const ATTRIBUTION_VERB = new RegExp(`\\b(?:${VERBS})(?![\\p{L}])`, 'iu')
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
  /^\s*[*_]*(?:From|Von|De|Da|Van|Från|Fra|Sent|Date|To|Cc|Subject|Reply-To|Gesendet|Datum|An|Betreff|Envoyé|À|Objet|Enviado|Fecha|Para|Asunto|Assunto|Inviato|Data|A|Oggetto|Verzonden|Aan|Onderwerp|Skickat|Till|Ämne|Sendt|Til|Emne)\s*:/i

/** The index after the mail headers that start at a line. A long one may wrap at the address. */
function headersEnd(lines: string[], start: number): number | undefined {
  if (!HEADER_START.test(lines[start]!)) return undefined
  if (!lines.slice(start + 1, start + 4).some((line) => HEADER.test(line))) return undefined
  let end = start + 1
  while (end < lines.length && (HEADER.test(lines[end]!) || /^\s*</.test(lines[end]!))) end++
  return end
}

/** Lines that open a quoted message. Signs may be broad: at worst a person is asked again. */
const QUOTE_SIGNS = [
  /^\s*>/,
  /^\s*(?:-{4,}|_{4,}|={4,})/,
  /^\s*-{2,}\s*(?:Original Message|Original Appointment|Forwarded message|Ursprüngliche Nachricht|Message d'origine|Mensaje original)\b/i,
  /^\s*Begin forwarded message:/i,
]

/** Longer lines hold a paragraph, and some patterns would be slow on them */
const MAX_SIGN_LENGTH = 1000

// =============================================================================
// Signatures and legal footers
// =============================================================================

const SIGNATURE = /^(?:--\s*|\s*(?:Sent from (?:my|Mail|Outlook|Yahoo)\b|Get Outlook for\b).*)$/i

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

/** The lines, without addresses and known names in mail headers and attributions */
function withoutNames(lines: string[], names: RegExp | undefined): string[] {
  const result: string[] = []
  while (result.length < lines.length) {
    const start = result.length
    const end = attributionEnd(lines, start) ?? headersEnd(lines, start)
    if (end === undefined) {
      result.push(lines[start]!)
      continue
    }
    // Keep line breaks, since a long name can wrap
    const blank = (text: string) => text.replace(/[^\n]+/g, ' ')
    // Names first: what follows a name shows whether it is one
    const block = lines.slice(start, end).join('\n')
    const unnamed = names ? block.replace(names, blank) : block
    result.push(...unnamed.replace(EMAIL_ADDRESS, blank).split('\n'))
  }
  return result
}

const SUBJECT_LABELS = 'subject betreff objet asunto assunto oggetto onderwerp ämne emne'.split(' ')
const SUBJECT_PREFIXES = ['', 're ', 'aw ', 'sv ', 'fw ', 'fwd ', 'wg ', 'tr ']

/** Separate a reply into the lines that may decide and those that can only object */
export function splitReply(content: string, sent: SentWords): ReplyParts {
  const lines = content.split('\n')
  const words = lines.map(wordsOf)
  const reply = new ReplyWords(words)
  const tokens = lines.map(tokensOf)
  const exact = new ReplyWords(tokens)

  const repeated = reply.linesWith(sent.long, LONG_RUN)
  for (const line of reply.linesWith(sent.short, SHORT_RUN)) repeated.add(line)

  const sign = lines.findIndex(
    (line, i) =>
      attributionEnd(lines, i) !== undefined ||
      headersEnd(lines, i) !== undefined ||
      QUOTE_SIGNS.some((pattern) => pattern.test(line.slice(0, MAX_SIGN_LENGTH)))
  )
  let copy = new Set<number>()
  let subject = new Set<number>()
  if (sign >= 0) {
    for (const texts of sent.copies) if (!copy.size) copy = exact.copyOf(texts, sign)
    for (const label of SUBJECT_LABELS) {
      for (const prefix of SUBJECT_PREFIXES) {
        if (!subject.size)
          subject = exact.copyOf([` ${label} ${prefix}${sent.subject.trim()} `], sign)
      }
    }
  }

  const anonymous = withoutNames(lines, sent.names)

  const own: string[] = []
  const rest: string[] = []
  const check: string[] = []
  const harmless: string[] = []
  let deciding = true
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const end = footerEnd(lines, tokens, i)
    if (i === sign || repeated.has(i) || end !== undefined || SIGNATURE.test(line)) deciding = false

    if (end !== undefined) {
      harmless.push(...lines.slice(i, end))
      i = end - 1
    } else if (deciding) {
      own.push(line)
    } else if (copy.has(i)) {
      // The words were sent, but a link in the line may not have been
      harmless.push(...(line.match(URL_PATTERN) ?? []).filter((link) => !sent.links.has(link)))
    } else if (subject.has(i)) {
      harmless.push(line)
    } else if (!/^\s*>/.test(line) && line.trim()) {
      rest.push(line)
      check.push(anonymous[i]!)
    }
  }
  const join = (part: string[]) => part.join('\n').trim()
  return { own: join(own), rest: join(rest), check: join(check), harmless: join(harmless) }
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
/** Form fields. Their content is checked, but it is not where a person writes a reply. */
const FIELDS = new Set(['textarea', 'select'])

const HIDING_STYLE =
  /(?:^|;)(?:display:none|visibility:(?:hidden|collapse)|text-decoration[a-z-]*:[^;]*line-through|(?:font-size|opacity|max-height):(?:0+(?:\.0*)?|\.0+)[a-z%]*(?:!important)?(?:;|$)|font-size:(?:0*\.\d+|0*1(?:\.\d+)?)(?:px|pt)|font:0|mso-hide:all|color:transparent)/

const MAX_STYLE_LENGTH = 2000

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
  if (STRUCK.has(name) || FIELDS.has(name) || attributes.has('hidden')) return true
  const style = attributes.get('style') ?? ''
  if (style.length > MAX_STYLE_LENGTH || hasEntity(style)) return true
  // Inside a string, a url() or an escape, the sign of a comment does not start one. Rather
  // than find out, do not trust such a style.
  if (style.includes('/*') && /["'(\\]/.test(style)) return true
  const plain = style.replace(/\/\*[\s\S]*?\*\//g, '')
  // A client that knows no escapes may drop the backslash
  return [decodeCssEscapes(plain), plain.replace(/\\/g, '')].some((reading) =>
    HIDING_STYLE.test(reading.replace(/\s+/g, '').toLowerCase())
  )
}

/** Decode escapes such as `\69` and `\;`. An escaped sign then counts as a sign, to be safe. */
function decodeCssEscapes(style: string): string {
  return style.replace(
    /\\(?:([0-9a-f]{1,6})(?:\r\n|\s)?|([\s\S]))/gi,
    (_, hex?: string, sign?: string) => sign ?? fromCode(parseInt(hex!, 16)) ?? '\ufffd'
  )
}

// Names of U+00A0 to U+00FF, in order
const LATIN_NAMES =
  'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'.split(
    ' '
  )
const ENTITIES = new Map<string, string>([
  ...LATIN_NAMES.map((name, i): [string, string] => [name, String.fromCharCode(0xa0 + i)]),
  ...Object.entries({
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    lsquo: '\u2018',
    rsquo: '\u2019',
    sbquo: '\u201a',
    ldquo: '\u201c',
    rdquo: '\u201d',
    bdquo: '\u201e',
    lsaquo: '\u2039',
    rsaquo: '\u203a',
    ndash: '\u2013',
    mdash: '\u2014',
    hellip: '\u2026',
    bull: '\u2022',
    euro: '\u20ac',
    trade: '\u2122',
    ensp: '\u2002',
    emsp: '\u2003',
    thinsp: '\u2009',
    zwnj: '\u200c',
    zwj: '\u200d',
    lrm: '\u200e',
    rlm: '\u200f',
    OElig: '\u0152',
    oelig: '\u0153',
    Scaron: '\u0160',
    scaron: '\u0161',
    Yuml: '\u0178',
    hairsp: '\u200a',
    larr: '\u2190',
    rarr: '\u2192',
    hearts: '\u2665',
    check: '\u2713',
  }),
])

// Its sign means "not", but does not stop an approval as the word does
ENTITIES.delete('not')

/** Decode the common entities, once. Others stay, and `hasEntity()` finds them. */
function decodeEntities(text: string): string {
  return text.replace(
    /&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z][a-z0-9]{1,9}));/gi,
    (entity, hex?: string, decimal?: string, name?: string) =>
      (name ? ENTITIES.get(name) : fromCode(hex ? parseInt(hex, 16) : Number(decimal))) ?? entity
  )
}

// Browsers read the codes 128 to 159 as Windows-1252, where 146 is an apostrophe. Not with
// TextDecoder, because some versions of Workers read them as control characters.
const WINDOWS_1252 =
  '\u20ac\ufffd\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\ufffd\u017d\ufffd\ufffd\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\ufffd\u017e\u0178'

function fromCode(code: number): string | undefined {
  if (code >= 0x80 && code < 0xa0) return WINDOWS_1252[code - 0x80]
  const isCharacter = code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code < 0xe000)
  return isCharacter ? String.fromCodePoint(code) : undefined
}

const ENTITY = new RegExp(
  `&(?:#[\\dx]|[a-z][a-z\\d]+;|(?:not|${[...ENTITIES.keys()].join('|')}))`,
  'i'
)

/**
 * Whether decoded text still holds an entity: one that is unknown, was encoded twice or
 * lacks its semicolon. The words of the person are then not certain.
 */
export function hasEntity(text: string): boolean {
  // The parameters of a link look the same, as in `?a=1&copy=2`
  return ENTITY.test(text.replace(/https?:\/\/\S+/g, ' '))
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
    if (hiding) {
      if (!quotes) hidden.push(text)
    } else if (quotes) visible.push(`> ${text}`)
    else if (text.startsWith('>')) {
      // Typed, or a quote without an element. It opens a quote, but its words are not dropped.
      visible.push('>')
      const words = text.replace(/^[>\s]+/, '')
      if (words) visible.push(words)
    } else visible.push(text)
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
            if (!hiding) visible.push('>')
          }
          // Mail clients send some emoji as images. Other descriptions are not typed text.
          const alt = (name === 'img' && attributes.get('alt')?.replace(/\s+/g, ' ').trim()) || ''
          if (!/[\p{L}\p{N}]/u.test(alt)) add(alt)
          else if (!quotes) hidden.push(alt)
          const value = name === 'input' ? attributes.get('value') : undefined
          if (value?.trim() && !quotes) hidden.push(value.replace(/\s+/g, ' ').trim())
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
