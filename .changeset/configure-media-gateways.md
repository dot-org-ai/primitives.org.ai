---
"digital-workers": minor
---

**Compatibility:** `image()` and `video()` no longer fall back to `https://image.workers.do` and `https://video.workers.do`. If you relied on those defaults, configure the gateway:

- Images: pass `gatewayUrl`, or set `AI_GATEWAY_URL` or `IMAGE_GATEWAY_URL`. To keep the previous host, set `IMAGE_GATEWAY_URL=https://image.workers.do`.
- Videos: pass `gatewayUrl`, or set `VIDEO_GATEWAY_URL` or `VIDEO_WORKER_URL`. To keep the previous host, set `VIDEO_GATEWAY_URL=https://video.workers.do`.

Without configuration, image calls reject and video calls return a `failed` result. Both name the settings to use and send no request. Callers that already set `AI_GATEWAY_URL` or `IMAGE_GATEWAY_URL` for images, or `VIDEO_WORKER_URL` for videos, are unaffected.
