---
'digital-tools': minor
---

The Notion provider works with data sources. It uses version `2026-12-01` of the Notion API instead of `2022-06-28`, with which Notion refuses to read, query or fill a database as soon as someone adds a second data source to it.

You can keep passing the ID of a database. The provider looks up its data source, so `listPages()`, and `createPage()` in a database, make one more request.

- **Several data sources:** `createPage()` and `listPages()` throw an error with the name and ID of each. Pass one of these IDs as `parentId`, `spaceId` or `defaultDatabaseId`.
- **`listSpaces()`** gives one space for each data source if a database has several, with the ID of the data source. A database with one keeps its own ID. The list is now complete. It ended after 100.
- **`getSpace()`** also takes the ID of a data source.
- **`createPage()`** finds out whether the parent is a page or a database. It took each ID with dashes for a page and each one without for a database, so the IDs of `listSpaces()` did not work, nor did the ID in the address of a page.
