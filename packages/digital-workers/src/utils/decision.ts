/**
 * Reads an approval decision from text that a person wrote.
 *
 * An approval authorizes a real action, so only a clear decision counts. A
 * negated, conditional, mixed or questioning reply is not an approval, and
 * neither is anything this parser does not recognize.
 */

/**
 * What a reply decided. Without `approved` there was no clear decision, and the
 * person must be asked again.
 */
export interface ApprovalDecision {
  /** True to approve, false to refuse, absent when the reply is unclear */
  approved?: boolean
  /** Text that followed the decision */
  notes?: string
}

const THE_REQUEST = String.raw`(?:\s+(?:this|it|that|(?:this|the|your)\s+request))?`
const COURTESY = String.raw`(?:[\s,]+(?:please|thanks|thank you|thx))?`
const APPROVE = String.raw`(?:i\s+(?:hereby\s+)?approved?|approved?)${THE_REQUEST}|(?:(?:this|it|(?:this|the|your)\s+request)(?:\s+is|'s)?|it's)\s+approved|lgtm`
// The text must end or pause here, so "approved for $400" is not a plain approval.
const PAUSE = String.raw`(?=\s*(?:[,.!:;)–—-]+(?:\s|$)|\n|$))`

const APPROVAL = new RegExp(`^(?:(?:yes|ok|okay)[\\s,.!]+)?(?:${APPROVE})${COURTESY}${PAUSE}`)
// These words also open replies such as "ok, let me check", so they must stand alone.
const WEAK_APPROVAL = new RegExp(`^(?:yes|ok|okay)(?:[\\s,]+go\\s+ahead)?${COURTESY}[.!]*$`)

const NEGATION = String.raw`(?:do\s+not|don't|dont|did\s+not|didn't|cannot|can\s+not|can't|cant|will\s+not|won't|wont|would\s+not|wouldn't|am\s+not|'m\s+not|is\s+not|isn't|not|never)`
const NEGATED_APPROVAL = String.raw`(?:(?:i|we|please|it's|this|it|that|(?:this|the|your)\s+request)\s*)?(?:is\s+)?${NEGATION}\s+(?:be\s+|to\s+)?(?:approv(?:e|ed|ing)|ok|okay|lgtm)\b${THE_REQUEST}`
const REFUSAL = new RegExp(
  `^(?:no[\\s,.!]+)?(?:${NEGATED_APPROVAL}|(?:(?:i|please)\\s+)?(?:reject|refuse|decline|deny|disapprove)(?:ed|d)?${THE_REQUEST}${PAUSE}|(?:i\\s+)?denied${THE_REQUEST}${PAUSE}|no(?:\\s+(?:thanks|thank you))?${PAUSE})`
)

/** Phrases that contain a word below without qualifying the decision */
const HARMLESS =
  /\b(?:no|without)\s+(?:issues?|concerns?|problems?|objections?|questions?|comments?|notes?|changes?|worries|rush)\b|\bnot\s+a\s+problem\b/g

/** Words that can limit, delay, reverse or doubt an approval */
const QUALIFIER = new RegExp(
  String.raw`\b(?:no|not|nope|never|cannot|cant|dont|wont|\w+n't|nor|without|but|however|except|excluding|unless|until|till|if|once|when|whether|after|before|only|provided|providing|assuming|pending|subject|condition\w*|contingent|as\s+long\s+as|although|though|instead|rather|wait\w*|hold|stop|pause|cancel\w*|revoke\w*|retract\w*|undo|ignore|disregard|mistake\w*|reject\w*|refus\w+|declin\w+|den(?:y|ied)|disapprov\w+|unapprov\w+|maybe|perhaps|possibly|probably|might|unsure|think|guess|later|yet|up\s+to|at\s+most|max\.?\s+\W?\d+|maximum|less\s+than|under|half|part|partial\w*|partly|some|smaller|lower|in\s+principle|(?:sort|kind)\s+of|kidding|joking|just|first|reduce\w*|false|wrong|tomorrow|starting|effective|next\s+(?:week|month|year)|with\s+(?:changes|conditions|modifications|edits)|aber|nicht|nein|erst|mais|pas|sauf|pero|salvo|mas)\b`
)

/** Words that contradict or suspend a refusal */
const REVERSAL =
  /\b(?:approv\w+|yes|ok|okay|lgtm|go\s+ahead|unless|until|till|maybe|perhaps|unsure|ignore|disregard|mistake\w*)\b/

/** Make different spellings of the same text compare equal */
function normalize(text: string): string {
  return text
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
 * Pass only what the person wrote: quoted messages must be removed first.
 *
 * @example
 * ```ts
 * readApprovalDecision('APPROVED, looks good')      // { approved: true, notes: 'looks good' }
 * readApprovalDecision("I don't approve this")      // { approved: false }
 * readApprovalDecision('approved, but not today')   // {}
 * ```
 */
export function readApprovalDecision(text: string): ApprovalDecision {
  const message = normalize(text)
  const questionable = message.replace(/https?:\/\/\S+/g, '')
  if (/[?\u061f]/.test(questionable)) return {}

  const refusal = REFUSAL.exec(message)
  if (refusal) {
    const rest = message
      .slice(refusal[0].length)
      .replace(new RegExp(`\\b${NEGATED_APPROVAL}`, 'g'), '')
    return REVERSAL.test(rest) ? {} : { approved: false, ...readNotes(text) }
  }

  const approval = APPROVAL.exec(message)
  if (approval) {
    const rest = message.slice(approval[0].length).replace(HARMLESS, '')
    // Notes in a script this parser cannot read may qualify the decision.
    const unreadable = /[^\P{L}\p{Script=Latin}]/u.test(rest)
    const plain = rest.normalize('NFD').replace(/\p{M}/gu, '')
    return unreadable || QUALIFIER.test(plain) ? {} : { approved: true, ...readNotes(text) }
  }

  return WEAK_APPROVAL.test(message) ? { approved: true } : {}
}

/** The words after the decision, or the whole first line when it is a sentence, then later lines */
function readNotes(text: string): { notes?: string } {
  const [first = '', ...later] = text.trim().split('\n')
  const keyword =
    /^[*_"]*(?:approved?|reject(?:ed)?|den(?:y|ied)|declined?|no|lgtm)[*_"]*\s*(?:[,.!:;–—-]+\s*(.*))?$/i
  const match = keyword.exec(first.trim())
  const notes = [match ? match[1] ?? '' : first, ...later].join('\n').trim()
  return notes ? { notes } : {}
}
