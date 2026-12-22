---
"digital-products": minor
---

**Breaking: hosts of the product worker must change their configuration.** Until they do,
`ProductService` refuses every connection. Before deploying:

1. Set the `PRODUCT_SCOPE` variable to
   `{ "tenant": "...", "env": "...", "ns": "...", "branch": "...", "variant": "..." }`.
2. Bind `PRODUCT_CATALOG` to the new `ProductCatalogDO` class, and export that class from
   your Worker if you have your own entry file.
3. Add a migration with `"new_sqlite_classes": ["ProductCatalogDO"]`.
4. If you construct `ProductServiceCore` yourself, pass a grant as its second argument:
   `new ProductServiceCore(env, { scope, authorize })`. Take the scope from configuration or
   a verified session, never from a request. A deployment with several tenants must do this
   for each caller, because `ProductService` serves one scope.

**Security fix:** all callers of one deployment shared the products, features, versions and
bundles in its memory, so each could list, read, change and delete those of the others. Each
scope now has its own Durable Object. An optional `authorize` check runs before every operation.

Data now survives a restart. Earlier data existed only in memory, so there is nothing to
migrate, and it is gone after the deployment, as after any restart before.
