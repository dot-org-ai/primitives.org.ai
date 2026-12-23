---
'digital-tools': minor
---

**Security, Breaking:** a provider sends its credentials only to its own host.

- **Teams:** `listMeetings()` sent the access token to any address given as `cursor`. It now throws unless the cursor is a `nextCursor` that it gave.
- **Shopify, Zendesk and Mailchimp:** `initialize()` throws if `shopDomain`, `subdomain` or `serverPrefix` leads to a host outside `myshopify.com`, `zendesk.com` or `api.mailchimp.com`, such as `shop.myshopify.com.example.com`.
- **Cal.com:** the errors no longer contain the API key. An error of `fetch()` or an answer of the service can quote it.

You must change something only if you pass such a cursor or host.
