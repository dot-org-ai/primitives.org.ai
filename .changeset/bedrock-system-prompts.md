---
'ai-functions': minor
---

- **System prompts on Bedrock:** flex and batch runs send the system prompt to Titan, Llama and Mistral, and to a model whose id does not tell its family, such as the ARN of an inference profile. They left it out. Llama gets it in its own format, and Titan and Mistral in front of the prompt.
- **Amazon Nova on Bedrock:** flex and batch runs send the request in the form of Nova, with the system prompt, and read its answer, usage and stop reason. They sent the form of Titan.
- **Bedrock through the Cloudflare AI Gateway:** Titan, Nova, Llama and Mistral get a request in their own form. They got the one for Claude.
