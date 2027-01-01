---
'ai-database': minor
---

`generateCascade()` gives new entities a longer ID, such as `customer-customer-` and 32 characters instead of 16. Two different entities could get the same short ID. Then the second was not stored, or replaced the first in ClickHouse, and its children belonged to the other one. With names that differ only in a number, this happened after about 42,000 entities in one case.

Stored rows keep their ID. If you run a cascade of an older version again, it finds its rows and does not store them twice, unless you deleted the entity above them: that one is stored again under a long ID, and so are all entities below it. For this it looks for the root under its short ID before it writes, which is one read for each cascade. If the root is found, it also looks for the entities below.

While old and new versions run at the same time, as in a rolling deployment, the same cascade can be stored twice: once by each.

If you go back to an older version, a repeated run of a cascade that this version stored stores its entities again, under short IDs.
