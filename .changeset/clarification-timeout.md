---
'services-as-software': minor
---

`service.invoke(input, { clarificationTimeout })` sets how many milliseconds a human step waits for `handle.clarify()`. It was always 30 seconds, and still is without the option, so set it when a person has to answer. `0` or `Infinity` means no limit.
