---
'digital-tools': minor
---

Providers send what the services require today:

- Resend and GitHub get a `User-Agent`. They refuse a request without one, and `fetch` in Cloudflare Workers sends none.
- Slack gets a form in place of JSON for `getChannel()`, `listChannels()`, `searchMessages()`, `getMember()`, `listMembers()` and `getPresence()`. Slack ignores JSON there, so the ID, the query and the limit did not arrive.
- Shopify is asked for version `2026-10` of its API. It no longer serves `2023-10`, and answered with its oldest version instead.
- `createInvoice()` of Stripe sends the price of a line as `unit_amount_decimal`. Newer versions of the Stripe API do not know `unit_amount` there.
