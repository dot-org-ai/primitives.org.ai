---
"ai-functions": patch
---

Stop a failed batch auto-submit from raising an unhandled rejection, which ended the Node process, when the caller handles the failure through the `error` event or `submissionError`.
