---
'ai-functions': minor
---

A field of an AI result works in the template of another function. `` ai`why ${book.author}` `` sent the text `${dep_0}` to the model instead of the author.

- **Values:** fields, fields of fields, items of a list, and objects or arrays with such values in them work in every function that takes a template, also with `stream()` and in `.map()`. `decide` takes them as options too. Several fields of one result need one call of the model.
- **Schema:** `book.author.name` asks the model for an author with a name, and `ideas[0]` of `list` asks for a list. Before, the first asked for a text and the second for a field with the name "0".
- **Arrays, plain objects, `Map` and `Set`** in a prompt are YAML, also as items of `.map()`. A plain object was `[object Object]`, and an array was its items with commas.
- **Objects with a text of their own**, such as a URL or an instance of a class with `toString()`, are still that text, now also inside an array or an object. A `Date` is its ISO text. An `Error` is only its name and message, whatever its `toString()` gives. An instance with `toJSON()` but no `toString()` is what that gives. An instance that also has a field such as `headers` or `cookies` can hold a login, so inside an array or an object it is only `[object Object]`.
- **Other instances of classes** stay `[object Object]`, also inside an array or an object, because their fields can hold a secret. To send the fields, use single fields, or `{ ...user }` for all. `parseTemplate` sent such instances as YAML, and no longer does.
- **`.map()`:** `do` and `decide` work in the callback. They gave no result.
- **`stream()` of a field** gives that field. A stream that fails no longer has a second, unhandled rejection, which could end a Node process.
- **Memory:** a field that was read is freed after use. Each one stayed in memory, about 1.2 KB.

**Breaking:** these now throw, and send nothing:

- a prompt with a field that the other answer does not have. It said "undefined".
- a promise inside an instance of a class, a `Map` or a `Set` in a prompt. Await it first.
- an object that contains itself, or that has more than 500 levels.
- a function or a symbol inside an array or an object.
- a prompt with the `prompt` text of another promise that has such values. Use the promise itself.
- `parseTemplate` and `withTemplate` with a promise as value, because they cannot wait. `createTemplateFunction` waits.

The placeholders in `prompt` have a new form, so that text of yours such as `${dep_0}` is never replaced. `${dep_0}` still works with `addDependency()`.
