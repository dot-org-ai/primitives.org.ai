---
'ai-functions': minor
---

`AgenticLoop` sends the prompt to the model. Before, the model got only the system message, or no message at all, and then its own tool calls. Requests are therefore longer by the prompt.

A tool that throws an error without a message, or something that is not an `Error`, counts as failed. Before, the model was told that it succeeded, and `continueOnError: false` did not stop the loop.
