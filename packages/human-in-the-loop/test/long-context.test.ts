import { expect, it } from 'vitest'
import { expectFast } from '../../digital-workers/test/support/speed.js'
import { ContextSanitizer } from '../src/ai-failure-escalation.js'

const redact = (text: string) =>
  new ContextSanitizer({ redactEmails: true }).sanitize({ text }).text

it('hides addresses in a long text in linear time', async () => {
  await expectFast('no address', 200_000, (n) => 'a.'.repeat(n / 2), redact)
  await expectFast('no domain', 200_000, (n) => `${'a.'.repeat(n / 2)}@`, redact)
  await expectFast('many addresses', 200_000, (n) => 'a@b.co '.repeat(n / 7), redact)
})

it('hides the same addresses as before', () => {
  expect(redact('To .me.too@a.co.uk, x@y and a@b.co.d@e.com')).toBe(
    'To .[REDACTED], x@y and [REDACTED][REDACTED]'
  )
})
