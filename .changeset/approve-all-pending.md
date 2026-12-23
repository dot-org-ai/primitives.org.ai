---
'digital-workers': minor
---

`approve.all()` no longer counts a pending answer as a rejection. If nobody refused but somebody has not answered yet, the result has `pending`, and `notes` counts the rejections and the pending answers. One refusal still decides. `approved` is the same as before.
