---
"services-as-software": minor
---

Find a service under every audience it serves. A listing for several audiences
now records them all in `audiences`, and `Service.collection({ audience })`
matches any of them. `Service.load` restores the full list, not only the first.

Compatibility: `audience` still holds the primary audience, and listings with
one audience are stored as before. Listings published earlier for several
audiences recorded only the first, so publish them again to match the rest.
`MarketplaceRepoSchema` gains an optional `audiences` column.
