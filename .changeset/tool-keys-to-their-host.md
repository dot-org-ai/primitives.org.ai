---
'digital-tools': minor
---

**Security, Breaking:** a provider sends its credentials only to its own host.

- **Teams:** `listMeetings()` sent the access token to any address given as `cursor`. It now throws unless the cursor is a `nextCursor` that it gave.
- **Shopify, Zendesk and Mailchimp:** `initialize()` throws if `shopDomain`, `subdomain` or `serverPrefix` leads to a host outside `myshopify.com`, `zendesk.com` or `api.mailchimp.com`, such as `shop.myshopify.com.example.com`.
- **Shopify redirects:** a call that Shopify redirects to another host, such as that of a renamed shop, now throws an error that names the new host. `fetch()` would send `X-Shopify-Access-Token` along. This is also so for `getProduct()`, `getOrder()`, `getEcommerceCustomer()`, `deleteProduct()` and `updateInventory()`, which answer other errors with `null` or `false`.
- **Cal.com:** the errors no longer contain the API key. Its API takes the key in the address, which some errors of `fetch()` quote.

You must change something only if you pass such a cursor or host, or if your shop was renamed: then set `shopDomain` to its new or permanent `myshopify.com` name.
