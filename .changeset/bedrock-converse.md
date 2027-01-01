---
'ai-functions': minor
---

Flex, batch and S3 runs on Bedrock work with models outside the families of Claude, Nova, Titan, Llama and the first Mistral models, such as gpt-oss, DeepSeek, Qwen, Gemma, Mistral Large 3, Ministral and Pixtral. They got the request of Claude, or that of an old Mistral model. According to AWS, imported Qwen2.5, Qwen2-VL, Qwen2.5-VL and GPT-OSS models do not support Converse.

These models are now asked with the [Converse API](https://docs.aws.amazon.com/bedrock/latest/userguide/conversation-inference.html), which has the same form for all. `createBedrockBatchJob()` creates a job of the type `Converse` for them, so its **output has the form of Converse** too: the text is in `modelOutput.output.message.content`.

**Breaking:** this also holds for an ARN that does not tell the model, such as that of an application inference profile. Claude behind such an ARN works in Converse too, but if you read the output of an S3 job yourself, its form changes. An ARN with `anthropic` in it keeps the form of Claude.
