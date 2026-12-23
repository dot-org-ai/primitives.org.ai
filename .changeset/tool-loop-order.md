---
"ai-functions": minor
---

`AgenticLoop` gives the model each tool call before its result, and the result carries the ID of the call. The order was reversed, which model providers refuse. The text that came with a tool call is kept too.

`continueOnError: false` now ends the loop after a step in which a tool failed, with `stopReason: 'error'`. It had no effect before. The default is now `true`, which is how the loop always behaved.
