---
'digital-tools': minor
---

The Shopify provider uses the GraphQL Admin API, version `2026-10`. Shopify calls its REST Admin API legacy. Only `createProduct()` still uses REST.

**Breaking:** `getOrder()`, `listOrders()` and `updateOrderStatus()` need an access token that also has the scopes `read_customers` and `read_products`. An order has the IDs of its customer and products, and GraphQL gives them only with these scopes. Add them to the app in Shopify and install it again. Without them the methods throw an error of Shopify that names the scope. `updateOrderStatus()` may have set the tags even so, and the error says this.

**Breaking:** a `nextCursor` that you stored before this version no longer works. The list throws, so start it again without a cursor. A new cursor has the filters of its list in it, so you can still pass it alone.

What works now:

- `inventory` in `createProduct()`, also in `variants`. It is set at the primary location of the shop, and the token needs the scope `write_inventory`. If this step fails, the product exists without its stock: the error says so and has its `productId`.
- `createProduct()` with several `variants`. Their titles are the values of the option `Title`.
- Orders, products and customers of a page are complete, also with many lines, variants or images.

What is different:

- The provider waits up to 10 seconds and tries again, at most twice, if Shopify has no room for a request. It never sends a change again if Shopify may have made it. The error then says that you must look first.
- `updateProduct()` with `images` adds the new images and then removes the old ones. If the second step fails, both are there and the error says so. A new image is missing in `images` until Shopify has loaded it.
- A product can have the status `unlisted`, and an order the financial status `expired`.
- A product without a description has no `description`, also if the text is empty.
- `updateInventory()` throws for a variant whose inventory Shopify does not track.
- An ID that is not a number is a record that does not exist.
- A wrong `shopDomain` is an error for all methods. The methods that read one record gave `null`, and `deleteProduct()` and `updateInventory()` gave `false`.
- A `limit` over 250 is 250.
