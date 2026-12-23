---
'ai-functions': minor
---

`mermaid()` gives its span to a provider of `setTelemetryProvider()` from `@org.ai/types` that is set after its first call. It kept the first provider.

`withTelemetry()` and the other functions of `ai-functions/telemetry` are removed from the source. The package never exported them, and `withTelemetry()` gave no span for the calls inside it. For the calls of a model, use `traceMiddleware()`.
