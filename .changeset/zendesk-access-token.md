---
'digital-tools': minor
---

The Zendesk provider takes an `accessToken` of OAuth in place of `email` and `apiKey`. Zendesk ends all API tokens on April 30, 2027, so change to an access token before that day. `requiredConfig` of the provider only names `subdomain`, as either kind of credentials will do.
