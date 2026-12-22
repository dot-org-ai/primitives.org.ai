/**
 * Reads an approval decision from text that a person wrote.
 *
 * An approval authorizes a real action, so only a clear decision counts. A
 * negated, conditional, mixed or questioning reply is not an approval, and
 * neither is anything this parser does not recognize.
 *
 * The line with the decision is read strictly: it approves only when it holds a
 * decision and plain courtesies. The lines after it are free text, which no
 * parser can read reliably. They cancel an approval when they contain a word that
 * usually limits or reverses one, but an unusual condition gets through. They are
 * returned as `notes`: show them to a person before acting on the approval.
 */

/**
 * What a reply decided. Without `approved` there was no clear decision, and the
 * person must be asked again.
 */
export interface ApprovalDecision {
  /** True to approve, false to refuse, absent when the reply is unclear */
  approved?: boolean
  /** What else the person wrote. It may limit an approval, so show it to a person. */
  notes?: string
}

const THE_REQUEST = String.raw`(?:\s+(?:this|it|that|(?:this|the|your)\s+request))?`
const APPROVE = String.raw`(?:i\s+(?:hereby\s+)?approved?|approved?)${THE_REQUEST}|(?:(?:this|it|(?:this|the|your)\s+request)(?:\s+is|'s)?|it's)\s+approved|lgtm`
const SEPARATOR = String.raw`[\s,.!:;)–—-]+`
const COURTESY = String.raw`(?:please|(?:many\s+)?thanks|thank\s+you|thx|cheers|looks\s+good(?:\s+to\s+me)?|go\s+ahead)`
/** Nothing but courtesies up to the end of the line */
const REST_OF_LINE = String.raw`(?:${SEPARATOR}${COURTESY})*(?:${SEPARATOR})?$`

const APPROVAL = new RegExp(`^(?:(?:yes|ok|okay)[\\s,.!]+)?(?:${APPROVE})${REST_OF_LINE}`)
// These words also open replies such as "ok" and then "let me check", so nothing may follow.
const WEAK_APPROVAL = new RegExp(`^(?:yes|ok|okay)${REST_OF_LINE}`)

// The refusal must end or pause here, so "no idea" is not a refusal.
const PAUSE = String.raw`(?=\s*(?:[,.!:;)–—-]+(?:\s|$)|\n|$))`
const NEGATION = String.raw`(?:do\s+not|don't|dont|did\s+not|didn't|cannot|can\s+not|can't|cant|will\s+not|won't|wont|would\s+not|wouldn't|am\s+not|'m\s+not|is\s+not|isn't|not|never)`
const NEGATED_APPROVAL = String.raw`(?:(?:i|we|please|it's|this|it|that|(?:this|the|your)\s+request)\s*)?(?:is\s+)?${NEGATION}\s+(?:be\s+|to\s+)?(?:approv(?:e|ed|ing)|ok|okay|lgtm)\b${THE_REQUEST}`
const REFUSAL = new RegExp(
  `^(?:no[\\s,.!]+)?(?:${NEGATED_APPROVAL}|(?:(?:i|please)\\s+)?(?:reject|refuse|decline|deny|disapprove)(?:ed|d)?${THE_REQUEST}${PAUSE}|(?:i\\s+)?denied${THE_REQUEST}${PAUSE}|no(?:\\s+(?:thanks|thank you))?${PAUSE})`
)

/** Phrases that contain a word below without qualifying the decision */
const HARMLESS =
  /\b(?:no|without)\s+(?:issues?|concerns?|problems?|objections?|questions?|comments?|notes?|changes?|worries|rush)\b|\bnot\s+a\s+problem\b/g

/** A line such as "Hi Bob," above the decision */
const GREETING =
  /^(?:hi|hello|hey|dear|good\s+(?:morning|afternoon|evening))(?:(?:\s+[\p{L}.'-]+){0,3}\s*[,.!:]|(?:\s+[\p{L}.'-]+)?)$/u

/** Words that can limit, delay, reverse or doubt an approval */
const QUALIFIER = new RegExp(
  String.raw`\b(?:no|not|nope|never|cannot|cant|dont|wont|\w+n't|nor|without|but|however|except|excluding|unless|until|till|if|once|when|whether|after|before|only|provided|providing|assuming|pending|subject(?!\s*:)|subject\W+to|condition\w*|contingent|as\s+long\s+as|although|though|instead|rather|wait\w*|hold|stop|pause|cancel\w*|revoke\w*|retract\w*|undo|ignore|disregard|mistake\w*|reject\w*|refus\w+|declin\w+|den(?:y|ied)|disapprov\w+|unapprov\w+|never\s*mind|nvm|scratch|thumbs\s+down|maybe|perhaps|possibly|probably|might|unsure|think|guess|later|yet|up\s+to|at\s+most|max\.?\s+\W?\d+|maximum|less\s+than|under|half|part|partial\w*|partly|some|smaller|lower|in\s+principle|(?:sort|kind)\s+of|kidding|joking|just|first|reduce\w*|false|wrong|tomorrow|starting|effective|next\s+(?:week|month|year)|with\s+(?:changes|conditions|modifications|edits)|aber|nicht|nein|erst|mais|pas|sauf|pero|salvo|mas)\b|👎|:-1:|❌|🚫|⛔|🛑`
)

/** Words that contradict or suspend a refusal */
const REVERSAL =
  /\b(?:approv\w+|yes|ok|okay|lgtm|go\s+ahead|unless|until|till|maybe|perhaps|unsure|ignore|disregard|mistake\w*)\b/

/** Make different spellings of the same text compare equal */
function normalize(text: string): string {
  return text
    .replace(/\u00b4/g, "'") // NFKC makes it a space with an accent
    .normalize('NFKC')
    .replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, '')
    .replace(/[\u2018\u2019\u201a\u201b\u02bc\u02b9\u2032\u00b4`]/g, "'")
    .replace(/[*_"\u201c\u201d]/g, '')
    .replace(/[^\S\n]+/g, ' ')
    .toLowerCase()
    .trim()
}

/**
 * Read an approval decision from a person's own words.
 *
 * Pass only what the person wrote: quoted messages must be removed first. Text whose
 * author is not certain goes in `aside`. It can stop an approval but never makes a
 * decision, and it is added to the notes.
 *
 * @example
 * ```ts
 * readApprovalDecision('APPROVED\n\nNice work')     // { approved: true, notes: 'Nice work' }
 * readApprovalDecision("I don't approve this")      // { approved: false, notes: ... }
 * readApprovalDecision('approved, the blue one')    // {}
 * ```
 */
export function readApprovalDecision(text: string, aside = ''): ApprovalDecision {
  const [greeting, words] = splitGreeting(text)
  const message = normalize(words)
  if (isQuestion(message)) return {}
  // A link is not a condition, and our own reject button is one
  const extra = normalize(aside.replace(/https?:\/\/\S+/g, ' '))
  const notes = readNotes(greeting, words, aside)

  const refusal = REFUSAL.exec(message)
  if (refusal) {
    const rest = message
      .slice(refusal[0].length)
      .replace(new RegExp(`\\b${NEGATED_APPROVAL}`, 'g'), '')
    return REVERSAL.test(rest) ? {} : { approved: false, ...notes }
  }

  const [line = '', ...later] = message.split('\n')
  const rest = later.join('\n').trim()
  const approves =
    (APPROVAL.test(line.trim()) && !mayQualify(rest)) || (!rest && WEAK_APPROVAL.test(line.trim()))
  if (!approves || isQuestion(extra) || mayQualify(extra)) return {}
  return { approved: true, ...notes }
}

function isQuestion(message: string): boolean {
  return /[?\u061f]/.test(message.replace(/https?:\/\/\S+/g, ''))
}

/** Separate one greeting line from the rest, unless its words could change the decision */
function splitGreeting(text: string): [greeting: string, rest: string] {
  const [first = '', ...later] = text.trim().split('\n')
  const line = normalize(first)
  return GREETING.test(line) && !mayQualify(line) ? [first, later.join('\n').trim()] : ['', text]
}

/** Whether text contains a word that can limit or reverse an approval, or cannot be read */
function mayQualify(text: string): boolean {
  return /[^\P{L}\p{Script=Latin}]/u.test(text) || hasQualifier(text)
}

/** Whether text contains a word that usually limits or reverses an approval */
function hasQualifier(text: string): boolean {
  const rest = normalize(text).replace(HARMLESS, '')
  return QUALIFIER.test(rest.normalize('NFD').replace(/\p{M}/gu, ''))
}

/** Whether a name states a condition, unlike "First National Bank" or "Do Not Reply" */
export function isCondition(name: string): boolean {
  // Common in the names of automatic senders, as in "First National Bank (no-reply)"
  const text = normalize(name).replace(/\b(?:do[\s-]?not|no)[\s-]?(?:reply|respond)\b/g, '')
  const words = [...text.matchAll(new RegExp(QUALIFIER, 'g'))].map(([word]) => word)
  return (
    words.length > 1 ||
    words.some((word) => word.includes(' ')) ||
    /\b(?:only|not|hold|wait|until|if|before|after)\s+(?:for|to|on|in|at|by|with|this|the)\b/.test(
      text
    ) ||
    /\b(?:do\s+not|don't|dont)\s+(?!reply|respond)/.test(text)
  )
}

/** The words after the decision, or the whole first line when it is a sentence, then the rest */
function readNotes(greeting: string, text: string, aside: string): { notes?: string } {
  const [first = '', ...later] = text.trim().split('\n')
  const keyword =
    /^[*_"]*(?:approved?|reject(?:ed)?|den(?:y|ied)|declined?|no|yes|ok|okay|lgtm)[*_"]*\s*(?:[,.!:;–—-]+\s*(.*))?$/is
  const match = keyword.exec(first.trim())
  const after = [match ? match[1] ?? '' : first, ...later].join('\n').trim()
  const notes = [greeting.trim(), after, aside.trim()].filter(Boolean).join('\n')
  return notes ? { notes } : {}
}
