---
'ai-database': minor
---

`search()` of `PostgresProvider` also ignores case outside of A to Z in a database with the locale `C` or `POSIX`: `É` finds `é`. It uses the collation `und-x-icu` there, for queries with such letters only. If the database has no ICU, the search is as before. The first query with such a letter asks the database once what it can do.
