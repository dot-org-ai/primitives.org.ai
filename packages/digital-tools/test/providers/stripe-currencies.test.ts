/** Amounts by currency: https://docs.stripe.com/currencies#zero-decimal and #special-cases */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createStripeProvider } from '../../src/providers/finance/stripe.js'

const realFetch = globalThis.fetch
let sent: { path: string; body: URLSearchParams }[]
/** What Stripe has stored */
let currency: string
let minor: number

beforeEach(() => {
  sent = []
  globalThis.fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(input)).pathname.replace('/v1', '')
    if (init?.method === 'POST') sent.push({ path, body: new URLSearchParams(String(init.body)) })
    const amounts = { amount: minor, balance: minor, subtotal: minor, tax: minor, total: minor }
    const due = { amount_due: minor, amount_paid: minor }
    const record = { id: 'x', currency, created: 1, status: 'open', ...amounts, ...due }
    return Response.json(
      /^\/(invoices|payment_intents|customers)$/.test(path) && init?.method !== 'POST'
        ? { data: [record], has_more: false }
        : record
    )
  }) as typeof globalThis.fetch
})
afterEach(() => {
  globalThis.fetch = realFetch
})

const cases: [currency: string, amount: number, minor: number][] = [
  ['usd', 49.99, 4999],
  ['JPY', 500, 500],
  ['krw', 12000, 12000],
  ['vnd', 50000, 50000],
  ['kwd', 5.12, 5120],
  ['BHD', 1.234, 1234],
  // Without decimals today, but Stripe still takes them with two
  ['isk', 5, 500],
  ['ugx', 5, 500],
]

it.each(cases)('%s: %d is %d for Stripe, in both directions', async (code, amount, stored) => {
  currency = code.toLowerCase()
  minor = stored
  const provider = createStripeProvider({ apiKey: 'sk_test_1' })
  await provider.initialize({ apiKey: 'sk_test_1' })

  const payment = await provider.createPayment({ amount, currency: code, paymentMethod: 'pm' })
  expect(sent.at(-1)!.body.get('amount')).toBe(String(stored))
  const refund = await provider.refundPayment('pi_1', amount)
  expect(sent.at(-1)!.path).toBe('/refunds')
  expect(sent.at(-1)!.body.get('amount')).toBe(String(stored))
  for (const record of [
    payment,
    refund,
    await provider.getPayment('pi_1'),
    (await provider.listPayments()).items[0],
  ]) {
    expect(record!.amount).toBe(amount)
  }

  const lineItems = [{ description: 'Saw', quantity: 1, unitPrice: amount }]
  const invoice = await provider.createInvoice({ customerId: 'c', currency: code, lineItems })
  const item = sent.find(({ path }) => path === '/invoiceitems')!
  expect(item.body.get('unit_amount_decimal')).toBe(String(stored))
  const all = {
    subtotal: amount,
    tax: amount,
    total: amount,
    amountDue: amount,
    amountPaid: amount,
  }
  for (const record of [
    invoice,
    await provider.getInvoice('in_1'),
    await provider.updateInvoice('in_1', { memo: 'x' }),
    (await provider.listInvoices()).items[0],
  ]) {
    expect(record).toMatchObject(all)
  }

  for (const customer of [
    await provider.createCustomer({ name: 'Ann' }),
    await provider.getCustomer('c'),
    (await provider.listCustomers()).items[0],
  ]) {
    expect(customer!.balance).toBe(amount)
  }
})

it('refunds nothing if it cannot know the currency of the payment', async () => {
  const provider = createStripeProvider({ apiKey: 'sk_test_1' })
  await provider.initialize({ apiKey: 'sk_test_1' })
  globalThis.fetch = vi.fn(async () =>
    Response.json({ error: { message: 'No such payment' } }, { status: 404 })
  ) as typeof globalThis.fetch
  await expect(provider.refundPayment('pi_0', 5)).rejects.toThrow('No such payment')
  expect(globalThis.fetch).toHaveBeenCalledTimes(1)
  expect(vi.mocked(globalThis.fetch).mock.calls[0]![1]?.method ?? 'GET').toBe('GET')
})

it('sends the code of a currency in lower case, as Stripe asks', async () => {
  currency = 'jpy'
  minor = 500
  const provider = createStripeProvider({ apiKey: 'sk_test_1' })
  await provider.initialize({ apiKey: 'sk_test_1' })
  await provider.createPayment({ amount: 500, currency: 'JPY', paymentMethod: 'pm_1' })
  const lineItems = [{ description: 'Saw', quantity: 1, unitPrice: 500 }]
  await provider.createInvoice({ customerId: 'c', currency: 'JPY', lineItems })
  expect(sent.map(({ body }) => body.get('currency'))).toEqual(['jpy', 'jpy', 'jpy'])
})

it('makes no payment in a currency that nobody named', async () => {
  const provider = createStripeProvider({ apiKey: 'sk_test_1' })
  await provider.initialize({ apiKey: 'sk_test_1' })
  for (const none of [undefined, '']) {
    // The type needs a currency, but not every caller is checked
    const payment = { amount: 5, currency: none as string, paymentMethod: 'pm_1' }
    await expect(provider.createPayment(payment)).rejects.toThrow('needs a currency')
  }
  expect(sent).toEqual([])
})
