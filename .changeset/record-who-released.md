---
'human-in-the-loop': minor
---

`release()` records who released a request, in the new field `releasedBy` of `LifecycleItem`. It used to ignore its `releasedBy` input. It does not check that this is the person who had claimed the request.
