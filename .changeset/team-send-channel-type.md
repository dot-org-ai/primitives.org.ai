---
'autonomous-agents': minor
---

`sendTo()` of a team uses its `channelType` option, as `broadcast()` already did: it writes one line for each channel of that type. Both only write to the console and deliver nothing, which their documentation now says.
