---
'digital-tools': minor
---

**Breaking:** a provider returns `null` only if the service does not have the record. Any other fault throws: no access, a rate limit, no network or an answer that cannot be read. It was `null` too, so a real order or ticket looked as if it did not exist. This is for:

- `getInvoice()`, `getPayment()` and `getCustomer()` of Stripe
- `getProduct()`, `getOrder()` and `getEcommerceCustomer()` of Shopify
- `getTicket()` and `getUser()` of Zendesk
- `getCalendar()` and `getEvent()` of Google Calendar, and `get()` and `getSheet()` of Google Sheets
- `getProject()` and `getIssue()` of Linear
- `getMessage()`, `getChannel()` and `getMember()` of Slack. `getMessage()` also returns `null` if there is no message with this `ts` in the channel. It returned the one before it.
- `get()` of Resend and Cloudinary, and `getReport()` of Mixpanel

A field that is `null` at the service is now missing in the result, as the types say:

- `getOrder()` of Shopify failed for an order whose variant no longer exists, and `getTicket()` of Zendesk for a ticket without a requester or an assignee.
- Texts and numbers such as the `currency` of a HubSpot deal, the `description` of a Linear issue or the `sku` of a Shopify product were `null`.
- **Breaking:** the `price` of a variant and of a line of an order is optional in the types. Shopify gave `NaN` without one.
- `listCustomers()` of Stripe keeps a `balance` of 0.
