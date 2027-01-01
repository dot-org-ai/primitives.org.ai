/**
 * Stripe Finance Provider
 *
 * Concrete implementation of FinanceProvider using Stripe API.
 *
 * @packageDocumentation
 */

import type {
  FinanceProvider,
  ProviderConfig,
  ProviderHealth,
  ProviderInfo,
  CreateInvoiceOptions,
  InvoiceData,
  InvoiceListOptions,
  CreatePaymentOptions,
  PaymentData,
  PaymentListOptions,
  RefundData,
  CreateFinanceCustomerOptions,
  FinanceCustomerData,
  PaginatedResult,
  PaginationOptions,
} from '../types.js'
import { defineProvider, withDefaults } from '../registry.js'
import { ifFound, NotFoundError, orNull } from '../not-found.js'
import { createdInPart } from '../created-in-part.js'
import { refuseOptions } from '../refuse-options.js'

const STRIPE_API_URL = 'https://api.stripe.com/v1'

/**
 * The version that this provider is written for. Without one, Stripe uses that of the account. It is
 * the last whose invoices have `tax` and whose payments have `invoice`.
 * Source: https://docs.stripe.com/api/invoices/object?api-version=2025-02-24.acacia
 */
const STRIPE_VERSION = '2025-02-24.acacia'

// =============================================================================
// Stripe API Response Types
// =============================================================================

/** Stripe API error response */
interface StripeErrorResponse {
  error?: {
    message?: string
    type?: string
    code?: string
  }
}

/**
 * Stripe provider info
 */
export const stripeInfo: ProviderInfo = {
  id: 'finance.stripe',
  name: 'Stripe',
  description: 'Stripe payment processing and invoicing platform',
  category: 'finance',
  website: 'https://stripe.com',
  docsUrl: 'https://stripe.com/docs/api',
  requiredConfig: ['apiKey'],
  optionalConfig: ['webhookSecret'],
}

/** Filter a list by the time that its objects were created */
function addCreated(
  params: Record<string, string>,
  { since, until }: { since?: Date; until?: Date }
) {
  if (since) params['created[gte]'] = String(Math.ceil(since.getTime() / 1000))
  if (until) params['created[lte]'] = String(Math.floor(until.getTime() / 1000))
}

/**
 * Create Stripe finance provider
 */
export function createStripeProvider(config: ProviderConfig): FinanceProvider {
  let apiKey: string

  /**
   * Helper to make Stripe API requests
   */
  async function stripeRequest<T>(
    endpoint: string,
    options: {
      method?: string
      body?: Record<string, unknown>
      params?: Record<string, string>
    } = {}
  ): Promise<T> {
    const { method = 'GET', body, params } = options
    const url = new URL(`${STRIPE_API_URL}${endpoint}`)

    // Add query params for GET requests
    if (params && method === 'GET') {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined) {
          url.searchParams.append(key, value)
        }
      })
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      'Stripe-Version': STRIPE_VERSION,
    }

    let requestBody: string | undefined
    if (body && method !== 'GET') {
      // Stripe uses form-encoded data
      const params = new URLSearchParams()
      Object.entries(body).forEach(([key, value]) => {
        params.append(key, String(value))
      })
      requestBody = params.toString()
      headers['Content-Type'] = 'application/x-www-form-urlencoded'
    }

    const response = await fetch(url.toString(), {
      method,
      headers,
      ...(requestBody !== undefined && { body: requestBody }),
    })

    if (!response.ok) {
      const error = (await response.json().catch(() => ({}))) as StripeErrorResponse
      const message = error.error?.message || `Stripe API error: ${response.status}`
      throw response.status === 404 ? new NotFoundError(message) : new Error(message)
    }

    return response.json() as Promise<T>
  }

  /**
   * Convert Stripe nested params to form format
   */
  function flattenParams(obj: Record<string, unknown>, prefix = ''): Record<string, string> {
    const result: Record<string, string> = {}

    for (const [key, value] of Object.entries(obj)) {
      const fullKey = prefix ? `${prefix}[${key}]` : key

      if (value === null || value === undefined) {
        continue
      } else if (Array.isArray(value)) {
        value.forEach((item, index) => {
          if (typeof item === 'object' && item !== null) {
            Object.assign(
              result,
              flattenParams(item as Record<string, unknown>, `${fullKey}[${index}]`)
            )
          } else {
            result[`${fullKey}[${index}]`] = String(item)
          }
        })
      } else if (typeof value === 'object') {
        Object.assign(result, flattenParams(value as Record<string, unknown>, fullKey))
      } else {
        result[fullKey] = String(value)
      }
    }

    return result
  }

  /**
   * Make Stripe API request with nested params support
   */
  async function stripeRequestWithParams<T>(
    endpoint: string,
    options: {
      method?: string
      data?: Record<string, unknown>
      params?: Record<string, string>
    } = {}
  ): Promise<T> {
    const { method = 'GET', data, params } = options
    const url = new URL(`${STRIPE_API_URL}${endpoint}`)

    // Add query params for GET requests
    if (params && method === 'GET') {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined) {
          url.searchParams.append(key, value)
        }
      })
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      'Stripe-Version': STRIPE_VERSION,
    }

    let requestBody: string | undefined
    if (data && method !== 'GET') {
      // Flatten nested objects for Stripe's form format
      const flatParams = flattenParams(data)
      requestBody = new URLSearchParams(flatParams).toString()
      headers['Content-Type'] = 'application/x-www-form-urlencoded'
    }

    const response = await fetch(url.toString(), {
      method,
      headers,
      ...(requestBody !== undefined && { body: requestBody }),
    })

    if (!response.ok) {
      const error = (await response.json().catch(() => ({}))) as StripeErrorResponse
      const message = error.error?.message || `Stripe API error: ${response.status}`
      throw response.status === 404 ? new NotFoundError(message) : new Error(message)
    }

    return response.json() as Promise<T>
  }

  return {
    info: stripeInfo,

    async initialize(cfg: ProviderConfig): Promise<void> {
      cfg = withDefaults(cfg, config)
      apiKey = cfg.apiKey as string

      if (!apiKey) {
        throw new Error('Stripe API key is required')
      }
    },

    async healthCheck(): Promise<ProviderHealth> {
      const start = Date.now()
      try {
        // Use balance endpoint to verify API key
        await stripeRequest('/balance')

        return {
          healthy: true,
          latencyMs: Date.now() - start,
          message: 'Connected',
          checkedAt: new Date(),
        }
      } catch (error) {
        return {
          healthy: false,
          latencyMs: Date.now() - start,
          message: error instanceof Error ? error.message : 'Unknown error',
          checkedAt: new Date(),
        }
      }
    },

    async dispose(): Promise<void> {
      // No cleanup needed
    },

    async createInvoice(invoice: CreateInvoiceOptions): Promise<InvoiceData> {
      const currency = currencyOf('createInvoice', invoice)
      const data: Record<string, unknown> = {
        customer: invoice.customerId,
        currency,
        auto_advance: false, // Don't auto-finalize
      }

      if (invoice.dueDate) {
        // Only an invoice that Stripe sends to the customer can have one
        data['collection_method'] = 'send_invoice'
        data['due_date'] = Math.floor(invoice.dueDate.getTime() / 1000)
      }

      if (invoice.memo) {
        data['description'] = invoice.memo
      }

      // Create the invoice
      const stripeInvoice = await stripeRequestWithParams<any>('/invoices', {
        method: 'POST',
        data,
      })

      // Add line items
      for (const item of invoice.lineItems) {
        await stripeRequestWithParams('/invoiceitems', {
          method: 'POST',
          data: {
            customer: invoice.customerId,
            invoice: stripeInvoice.id,
            description: item.description,
            quantity: item.quantity,
            // Newer versions of the API do not know `unit_amount` here
            unit_amount_decimal: String(toMinor(item.unitPrice, currency)),
            currency,
          },
        }).catch((error: unknown) => {
          throw createdInPart(
            `Stripe created the invoice ${stripeInvoice.id} as a draft, but not all of its items: ${
              error instanceof Error ? error.message : 'Unknown error'
            }`,
            { invoiceId: stripeInvoice.id },
            error
          )
        })
      }

      // Retrieve updated invoice with line items
      const updatedInvoice = await stripeRequest<any>(`/invoices/${stripeInvoice.id}`).catch(
        (error: unknown) => {
          throw createdInPart(
            `Stripe created the invoice ${
              stripeInvoice.id
            } with its items, but did not give it back: ${
              error instanceof Error ? error.message : 'Unknown error'
            }`,
            { invoiceId: stripeInvoice.id },
            error
          )
        }
      )

      return mapStripeInvoice(updatedInvoice)
    },

    async getInvoice(invoiceId: string): Promise<InvoiceData | null> {
      return orNull(async () => {
        const invoice = await stripeRequest<any>(`/invoices/${invoiceId}`)

        return mapStripeInvoice(invoice)
      })
    },

    async updateInvoice(
      invoiceId: string,
      updates: Partial<CreateInvoiceOptions>
    ): Promise<InvoiceData> {
      refuseOptions('stripe.updateInvoice', updates, ['customerId', 'lineItems', 'currency'])
      const data: Record<string, unknown> = {}

      if (updates.dueDate) {
        // Only an invoice that Stripe sends to the customer can have one
        data['collection_method'] = 'send_invoice'
        data['due_date'] = Math.floor(updates.dueDate.getTime() / 1000)
      }

      if (updates.memo) {
        data['description'] = updates.memo
      }

      const invoice = await stripeRequestWithParams<any>(`/invoices/${invoiceId}`, {
        method: 'POST',
        data,
      })

      return mapStripeInvoice(invoice)
    },

    async listInvoices(options: InvoiceListOptions = {}): Promise<PaginatedResult<InvoiceData>> {
      refuseOptions('stripe.listInvoices', options, ['offset'])
      const params: Record<string, string> = {}

      if (options.limit) {
        params['limit'] = String(options.limit)
      }

      if (options.cursor) {
        params['starting_after'] = options.cursor
      }

      if (options.customerId) {
        params['customer'] = options.customerId
      }

      if (options.status) {
        params['status'] = options.status
      }

      addCreated(params, options)

      const response = await stripeRequest<any>('/invoices', { params })

      return {
        items: response.data.map(mapStripeInvoice),
        hasMore: response.has_more,
        nextCursor: response.has_more ? response.data[response.data.length - 1]?.id : undefined,
      }
    },

    async sendInvoice(invoiceId: string): Promise<boolean> {
      return ifFound(async () => {
        // First finalize the invoice if it's a draft
        const invoice = await stripeRequest<any>(`/invoices/${invoiceId}`)
        if (invoice.status === 'draft') {
          await stripeRequestWithParams(`/invoices/${invoiceId}/finalize`, {
            method: 'POST',
          })
        }

        // Send the invoice
        await stripeRequestWithParams(`/invoices/${invoiceId}/send`, {
          method: 'POST',
        })
      })
    },

    async voidInvoice(invoiceId: string): Promise<boolean> {
      return ifFound(async () => {
        await stripeRequestWithParams(`/invoices/${invoiceId}/void`, {
          method: 'POST',
        })
      })
    },

    async createPayment(payment: CreatePaymentOptions): Promise<PaymentData> {
      refuseOptions('stripe.createPayment', payment, ['invoiceId'])
      const currency = currencyOf('createPayment', payment)
      const data: Record<string, unknown> = {
        amount: toMinor(payment.amount, currency),
        currency,
        payment_method: payment.paymentMethod,
        confirm: true,
        // A method that sends the customer to another page would need a URL to come back to
        automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
      }

      if (payment.customerId) {
        data['customer'] = payment.customerId
      }

      if (payment.description) {
        data['description'] = payment.description
      }

      // For Stripe, we create a PaymentIntent
      const intent = await stripeRequestWithParams<any>('/payment_intents', {
        method: 'POST',
        data,
      })

      return {
        id: intent.id,
        amount: fromMinor(intent.amount, intent.currency),
        currency: intent.currency,
        status: mapStripePaymentStatus(intent.status),
        customerId: intent.customer || undefined,
        invoiceId: intent.invoice || undefined,
        paymentMethod: payment.paymentMethod,
        description: intent.description,
        createdAt: new Date(intent.created * 1000),
      }
    },

    async getPayment(paymentId: string): Promise<PaymentData | null> {
      return orNull(async () => {
        const intent = await stripeRequest<any>(`/payment_intents/${paymentId}`)

        return {
          id: intent.id,
          amount: fromMinor(intent.amount, intent.currency),
          currency: intent.currency,
          status: mapStripePaymentStatus(intent.status),
          customerId: intent.customer || undefined,
          invoiceId: intent.invoice || undefined,
          ...(intent.payment_method && { paymentMethod: intent.payment_method }),
          description: intent.description,
          createdAt: new Date(intent.created * 1000),
        }
      })
    },

    async listPayments(options: PaymentListOptions = {}): Promise<PaginatedResult<PaymentData>> {
      refuseOptions('stripe.listPayments', options, ['status', 'offset'])
      const params: Record<string, string> = {}

      if (options.limit) {
        params['limit'] = String(options.limit)
      }

      if (options.cursor) {
        params['starting_after'] = options.cursor
      }

      if (options.customerId) {
        params['customer'] = options.customerId
      }

      addCreated(params, options)

      const response = await stripeRequest<any>('/payment_intents', { params })

      return {
        items: response.data.map((intent: any) => ({
          id: intent.id,
          amount: fromMinor(intent.amount, intent.currency),
          currency: intent.currency,
          status: mapStripePaymentStatus(intent.status),
          customerId: intent.customer || undefined,
          invoiceId: intent.invoice || undefined,
          ...(intent.payment_method && { paymentMethod: intent.payment_method }),
          description: intent.description,
          createdAt: new Date(intent.created * 1000),
        })),
        hasMore: response.has_more,
        nextCursor: response.has_more ? response.data[response.data.length - 1]?.id : undefined,
      }
    },

    async refundPayment(paymentId: string, amount?: number): Promise<RefundData> {
      const data: Record<string, unknown> = {
        payment_intent: paymentId,
      }

      if (amount !== undefined) {
        // The amount depends on the currency, which only the payment has
        const intent = await stripeRequest<any>(`/payment_intents/${paymentId}`)
        data['amount'] = toMinor(amount, intent.currency)
      }

      const refund = await stripeRequestWithParams<any>('/refunds', {
        method: 'POST',
        data,
      })

      return {
        id: refund.id,
        paymentId: refund.payment_intent,
        amount: fromMinor(refund.amount, refund.currency),
        status: refund.status,
        createdAt: new Date(refund.created * 1000),
      }
    },

    async createCustomer(customer: CreateFinanceCustomerOptions): Promise<FinanceCustomerData> {
      const data: Record<string, unknown> = {
        name: customer.name,
      }

      if (customer.email) {
        data['email'] = customer.email
      }

      if (customer.phone) {
        data['phone'] = customer.phone
      }

      if (customer.address) {
        data['address'] = {
          line1: customer.address.line1,
          line2: customer.address.line2,
          city: customer.address.city,
          state: customer.address.state,
          postal_code: customer.address.postalCode,
          country: customer.address.country,
        }
      }

      const stripeCustomer = await stripeRequestWithParams<any>('/customers', {
        method: 'POST',
        data,
      })

      return {
        id: stripeCustomer.id,
        name: stripeCustomer.name,
        email: stripeCustomer.email,
        phone: stripeCustomer.phone,
        ...balanceOf(stripeCustomer),
        createdAt: new Date(stripeCustomer.created * 1000),
      }
    },

    async getCustomer(customerId: string): Promise<FinanceCustomerData | null> {
      return orNull(async () => {
        const customer = await stripeRequest<any>(`/customers/${customerId}`)
        // Stripe keeps the ID of a deleted customer, and nothing else
        if (customer.deleted) return null

        return {
          id: customer.id,
          name: customer.name,
          email: customer.email,
          phone: customer.phone,
          ...balanceOf(customer),
          createdAt: new Date(customer.created * 1000),
        }
      })
    },

    async listCustomers(
      options: PaginationOptions = {}
    ): Promise<PaginatedResult<FinanceCustomerData>> {
      refuseOptions('stripe.listCustomers', options, ['offset'])
      const params: Record<string, string> = {}

      if (options.limit) {
        params['limit'] = String(options.limit)
      }

      if (options.cursor) {
        params['starting_after'] = options.cursor
      }

      const response = await stripeRequest<any>('/customers', { params })

      return {
        items: response.data.map((customer: any) => ({
          id: customer.id,
          name: customer.name,
          email: customer.email,
          phone: customer.phone,
          ...balanceOf(customer),
          createdAt: new Date(customer.created * 1000),
        })),
        hasMore: response.has_more,
        nextCursor: response.has_more ? response.data[response.data.length - 1]?.id : undefined,
      }
    },
  }
}

// Stripe takes and gives every amount in the smallest unit of its currency.
// Source: https://docs.stripe.com/currencies#zero-decimal and #special-cases

/** The list of Stripe without UGX: a special case, which Stripe takes with two decimals, like ISK */
const ZERO_DECIMAL = new Set(
  'bif clp djf gnf jpy kmf krw mga pyg rwf vnd vuv xaf xof xpf'.split(' ')
)
/**
 * The currencies of Stripe whose smallest unit is a thousandth, by ISO 4217.
 *
 * In 2023 and 2024, the page of Stripe asked for a last digit of 0: 5.124 KWD had to be sent as 5120
 * or 5130. The page of December 2026 has no such rule, so the amount is sent as it is.
 */
const THREE_DECIMAL = new Set('bhd jod kwd omr tnd'.split(' '))

function minorPerUnit(currency: string): number {
  const code = currency.toLowerCase()
  return ZERO_DECIMAL.has(code) ? 1 : THREE_DECIMAL.has(code) ? 1000 : 100
}

/** The currency that the caller gives. Stripe asks for the code in lower case. */
function currencyOf(method: string, { currency }: { currency?: string }): string {
  if (!currency) throw new Error(`stripe.${method}() needs a currency, so nothing was done.`)
  return currency.toLowerCase()
}

const toMinor = (amount: number, currency: string) => Math.round(amount * minorPerUnit(currency))
const fromMinor = (amount: number, currency: string) => amount / minorPerUnit(currency)

/** The currency of a customer can be missing. A balance other than 0 is then left out. */
function balanceOf({ balance, currency }: { balance?: number; currency?: string | null }) {
  if (balance === 0) return { balance }
  return balance && currency ? { balance: fromMinor(balance, currency) } : {}
}

/** Map a Stripe invoice. Stripe gives `null` for a date that has not come and for no tax. */
function mapStripeInvoice(invoice: any): InvoiceData {
  const paidAt = invoice.status_transitions?.paid_at
  return {
    id: invoice.id,
    number: invoice.number || invoice.id,
    customerId: invoice.customer,
    status: mapStripeInvoiceStatus(invoice.status),
    currency: invoice.currency,
    subtotal: fromMinor(invoice.subtotal, invoice.currency),
    ...(typeof invoice.tax === 'number' && { tax: fromMinor(invoice.tax, invoice.currency) }),
    total: fromMinor(invoice.total, invoice.currency),
    amountDue: fromMinor(invoice.amount_due, invoice.currency),
    amountPaid: fromMinor(invoice.amount_paid, invoice.currency),
    ...(invoice.due_date && { dueDate: new Date(invoice.due_date * 1000) }),
    ...(paidAt && { paidAt: new Date(paidAt * 1000) }),
    url: invoice.hosted_invoice_url,
    createdAt: new Date(invoice.created * 1000),
  }
}

/**
 * Map Stripe invoice status to standard status
 */
function mapStripeInvoiceStatus(
  status: string
): 'draft' | 'open' | 'paid' | 'void' | 'uncollectible' {
  switch (status) {
    case 'draft':
      return 'draft'
    case 'open':
      return 'open'
    case 'paid':
      return 'paid'
    case 'void':
      return 'void'
    case 'uncollectible':
      return 'uncollectible'
    default:
      return 'draft'
  }
}

/**
 * Map Stripe payment status to standard status
 */
function mapStripePaymentStatus(status: string): 'pending' | 'succeeded' | 'failed' | 'refunded' {
  switch (status) {
    case 'requires_payment_method':
    case 'requires_confirmation':
    case 'requires_action':
    case 'processing':
      return 'pending'
    case 'succeeded':
      return 'succeeded'
    case 'canceled':
    case 'requires_capture':
      return 'failed'
    default:
      return 'pending'
  }
}

/**
 * Stripe provider definition
 */
export const stripeProvider = defineProvider(stripeInfo, async (config) =>
  createStripeProvider(config)
)
