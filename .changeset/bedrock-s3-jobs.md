---
'ai-functions': patch
---

`createBedrockBatchJob()` writes its input in the form of the model: Titan, Nova, Llama and Mistral no longer get that of Claude. The limit of output tokens is lowered to what the model allows, as for single calls.
