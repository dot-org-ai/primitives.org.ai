---
"ai-evaluate": minor
---

`workerCodeId()` and `dependenciesHash()` return a SHA-256 instead of a 53-bit hash that someone could make collide. Two different programs can no longer share an isolate under `isolation: 'cached'`. All ids change once with this release, so every cached isolate starts anew. A large binary module no longer fails in `workerCodeId()`.
