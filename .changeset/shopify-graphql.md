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
- `updateProduct()` with `images` adds the new images, waits up to about 30 seconds until Shopify has loaded them, and then removes the old ones that are not in the list. An old image stays if its URL is in the list exactly as `getProduct()` gives it. The images get the order of the list, for which the method can wait up to 30 seconds more. If an image cannot be loaded or a later step fails, the old ones may still be there beside the new ones, and the error says so. If no old image goes and the order stays, the method does not wait, and a new image is missing in `images` until Shopify has loaded it.
- `createProduct()` says that the product may exist if there was no clear answer, such as after a network error.
- A product can have the status `unlisted`, and an order the financial status `expired`.
- A product without a description has no `description`, also if the text is empty.
- `updateInventory()` throws for a variant whose inventory Shopify does not track.
- An ID that is not a number is a record that does not exist.
- A wrong `shopDomain` is an error for all methods. The methods that read one record gave `null`, and `deleteProduct()` and `updateInventory()` gave `false`.
- A `limit` over 250 is 250.
