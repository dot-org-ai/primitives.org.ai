---
'digital-tools': minor
---

The Todoist provider uses version 1 of the Todoist API. Todoist has shut down the REST API v2, so no call of the provider worked. Your API token stays the same. The new API does not take the numeric IDs of the old one, so read stored IDs of tasks and projects again.

- **Breaking:** `listTasks()` pages with `cursor` and `nextCursor`. It refuses an `offset`, and gives no `total`. One page has at most 200 tasks.
- **Breaking:** `listTasks({ completed: true })` throws, as Todoist lists only open tasks here. It returned an empty list.
- **Breaking:** `createdAt` of a task, and `authorId` and `createdAt` of a comment, are optional in the types, as Todoist does not always know them. `authorId` was always empty, and now names the author.
- A completed task has `completedAt`.
