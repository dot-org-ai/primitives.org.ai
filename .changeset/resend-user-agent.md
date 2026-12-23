---
'digital-workers': minor
---

`createResendProvider()` sends a `User-Agent`. Resend answers 403 without one, and `fetch` in Cloudflare Workers sends none, so no email went out from there.
