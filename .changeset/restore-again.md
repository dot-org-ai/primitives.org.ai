---
'digital-tasks': minor
'human-in-the-loop': minor
---

`TaskStateDO` and `HumanReviewStateDO` read their storage again on the next call if the first read
fails. Before, every call failed until the object was restarted.

The README of `digital-tasks` now says to stop the old version before you upgrade a deployment that
has tasks. A task that it stores during a gradual deployment can stay hidden.
