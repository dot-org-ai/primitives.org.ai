---
"ai-props": patch
---

`streamMDXWithProps` from `ai-props/streaming` no longer hangs. With `chunkSize`, `highWaterMark` or
`onProgress` set, the stream stalled when a line of the output did not fill a chunk.
