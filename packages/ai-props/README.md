# ai-props

![Stability: Experimental](https://img.shields.io/badge/stability-experimental-red)

**Stop manually writing placeholder props. Let AI fill in the blanks.**

You've built a beautiful component library. But every time you use a component, you're stuck inventing placeholder text, mock data, and dummy content. Your `<UserCard />` needs a bio. Your `<ProductCard />` needs a description. Your `<SEOHead />` needs meta tags.

What if your components could intelligently complete themselves?

## Before & After

```typescript
// BEFORE: Manual placeholder props (tedious, repetitive, inconsistent)
<UserCard
  name="John Doe"
  bio="Lorem ipsum dolor sit amet..."  // You've typed this a thousand times
  avatar="/placeholder.png"
/>

// AFTER: AI-powered props (intelligent, contextual, automatic)
const UserCard = AI({
  schema: {
    name: 'User name',
    bio: 'User biography',
    avatar: 'Avatar URL',
  },
})

const props = await UserCard({ name: 'John Doe' })
// { name: 'John Doe', bio: 'Software engineer passionate about...', avatar: 'https://...' }
```

## Quick Start

### 1. Install

```bash
npm install ai-props
```

### 2. Define Your Schema

```typescript
import { AI } from 'ai-props'

const ProductCard = AI({
  schema: {
    title: 'Product title',
    description: 'Product description',
    price: 'Price (number)',
  },
  required: ['price'],  // AI won't generate required props
})
```

### 3. Generate Props

```typescript
const props = await ProductCard({ price: 99 })
// { title: 'Premium Widget Pro', description: 'A high-quality...', price: 99 }
```

That's it. Your components now complete themselves intelligently.

---

## Core API

### `AI()` - The Smart Component Wrapper

Wrap any component schema to enable intelligent prop generation:

```typescript
import { AI } from 'ai-props'

// Name the props, because TypeScript takes them from `defaults`, `required` and `exclude` otherwise
const UserCard = AI<{ name: string; bio: string; avatar: string; internal?: string }>({
  schema: {
    name: 'Full name of the user',
    bio: 'A short biography',
    avatar: 'URL to avatar image',
    internal: 'Notes for the team',
  },
  defaults: {
    avatar: '/default-avatar.png',
  },
  exclude: ['internal'],  // Never generate these props
})

const props = await UserCard({ name: 'Jane' })
```

### `generateProps()` - Low-Level Generation

Direct access to prop generation with full metadata:

```typescript
import { generateProps } from 'ai-props'

const result = await generateProps({
  schema: {
    title: 'SEO-optimized page title',
    description: 'Meta description',
    keywords: ['Relevant keywords'],
  },
  context: { topic: 'AI-powered applications' },
})

console.log(result.props)     // Generated props
console.log(result.cached)    // Cache hit?
console.log(result.metadata)  // Model, duration
```

### `createAIComponent()` - Full TypeScript Support

Get complete type inference for your generated props:

```typescript
import { createAIComponent } from 'ai-props'

// A type, not an interface: that has no index signature
type ProductProps = {
  title: string
  price: number
  description: string
}

const ProductCard = createAIComponent<ProductProps>({
  schema: {
    title: 'Product title',
    price: 'Price in USD (number)',
    description: 'Product description',
  },
})

const props = await ProductCard({})  // Typed as ProductProps
```

---

## Batch & Factory Patterns

### Generate Multiple Items

```typescript
import { createComponentFactory } from 'ai-props'

const factory = createComponentFactory({
  schema: {
    name: 'Product name',
    price: 'Price (number)',
  },
})

// Single item
const product = await factory.generate({ category: 'electronics' })

// Multiple items in parallel
const products = await factory.generateMany([
  { category: 'electronics' },
  { category: 'clothing' },
  { category: 'home' },
])
```

### Compose Multiple Schemas

```typescript
import { composeAIComponents } from 'ai-props'

const FullProfile = composeAIComponents({
  user: {
    schema: { name: 'User name', bio: 'Biography' },
  },
  settings: {
    schema: { theme: 'Theme preference', notifications: 'Notification pref' },
  },
})

const profile = await FullProfile({
  user: { name: 'John' },
  settings: {},
})
```

---

## SSR & Framework Integration

### Props Enhancer

```typescript
import { createPropsEnhancer } from 'ai-props'

const enhancer = createPropsEnhancer<{ title: string; description: string }>({
  schema: {
    title: 'Page title',
    description: 'Page description',
  },
  defaults: { title: 'My App' },
})

const props = await enhancer({ description: 'Welcome page' })
```

### Async Props Provider (Next.js)

```typescript
import { createAsyncPropsProvider } from 'ai-props'

const getPageProps = createAsyncPropsProvider({
  schema: {
    title: 'SEO title',
    meta: { description: 'Meta description' },
  },
})

// In getStaticProps or getServerSideProps
export async function getStaticProps() {
  const props = await getPageProps.getProps({ slug: 'about' })
  return { props }
}
```

### Batch Generation

```typescript
import { createBatchGenerator } from 'ai-props'

const batch = createBatchGenerator({
  schema: { title: 'Item title', description: 'Description' },
  concurrency: 3,
})

const items = await batch.generate([
  { id: 1, category: 'tech' },
  { id: 2, category: 'science' },
])
```

---

## Validation

Ensure your props match expectations:

```typescript
import { validateProps, assertValidProps } from 'ai-props'

// Validate and get errors
const result = validateProps(
  { name: 'John', age: '25' },
  { name: 'Name', age: 'Age (number)' }
)

if (!result.valid) {
  console.log(result.errors)
  // [{ path: 'age', message: 'Expected number, got string' }]
}

// Or throw on invalid
assertValidProps(props, schema)
```

### Validation Utilities

```typescript
import {
  hasRequiredProps,
  getMissingProps,
  isComplete,
  sanitizeProps,
  mergeWithDefaults,
  createValidator,
} from 'ai-props'

type User = { name: string; email: string }
hasRequiredProps<User>({ name: 'John' }, ['name', 'email'])  // false
getMissingProps<User>({ name: 'John' }, ['name', 'email'])   // ['email']
isComplete({ name: 'John' }, { name: 'Name', age: 'Age' })  // false
sanitizeProps({ name: 'John', extra: 'x' }, { name: 'Name' })  // { name: 'John' }

const validate = createValidator({ name: 'Name', age: 'Age (number)' })
validate({ name: 'John', age: 25 })  // { valid: true, errors: [] }
```

---

## Caching

Avoid redundant AI calls with built-in caching:

```typescript
import { configureAIProps, configureCache, clearCache } from 'ai-props'

// Global configuration
configureAIProps({
  model: 'gpt-4',
  cache: true,
  cacheTTL: 5 * 60 * 1000,  // 5 minutes
})

// Or configure the cache directly: how long it keeps props, and how many (1000 by default).
// This starts an empty cache. For the time, the last of the two calls counts
configureCache(10 * 60 * 1000, 5000)

// Clear when needed
clearCache()
```

Props are cached by their schema, context, model, system prompt and prompt. `getPropsSync()` looks for the configured model and system prompt, so pass it what else `generateProps()` got:

```typescript
import { generateProps, getPropsSync } from 'ai-props'

await generateProps({ schema, context, model: 'gpt-4' })
const props = getPropsSync(schema, context, { model: 'gpt-4' })
```

### Cache Implementations

```typescript
import { MemoryPropsCache, LRUPropsCache } from 'ai-props'

// Simple memory cache
const memCache = new MemoryPropsCache(5 * 60 * 1000)

// LRU cache with max entries
const lruCache = new LRUPropsCache(100, 5 * 60 * 1000)

lruCache.set('key', { name: 'John' })
const entry = lruCache.get<{ name: string }>('key')
```

---

## MDX Frontmatter

`parseMDX()` and `renderMDXWithProps()` from `ai-props/mdx` read the frontmatter with a small reader for the common part of YAML:

```yaml
title: "Tabs\t and \"quotes\"" # a comment
my-key: 'it''s'
tags: [a, b, 1, true]
author: { name: Ann, links: [https://a.b/#c] }
questions:
  - q: What?
    a: |
      Several
      lines
```

It reads:

- objects and lists by indent or in brackets, in one another up to 100 deep, and so all of JSON but long numbers
- texts, numbers, `.inf`, `.nan`, `true` and `false`, and in brackets also `null` and `~`
- texts in quotes, also over several lines, with the escapes of YAML such as `\n`, `\"` and `\u00e9`
- block texts with `|` and `>`
- comments, also behind a value after a blank

It differs from YAML here:

- `key:` without a value is `{}`, and `key: null` outside of brackets is the text `null`.
- `key: #fff` is the text `#fff`, unless the value is in the lines below.
- A whole number with more digits than a JavaScript number can hold, such as `9007199254740993`, stays a text with all its digits.
- A text without quotes ends with its line, unless it is in brackets. A text cannot start in the line below its key.
- Anchors, aliases, tags (`&a`, `*a`, `!!str`), dates and `? key` are not read. The value stays a text, and so does the whole list or object in brackets that has one in it. The lines below `a: &b` or `a: !!map` are left out, and so is a list at the indent of the key.

`{tags}` in the page is the list as a text, `a,b,1,true`. An object is JSON there, also one in a list: `{author}` is `{"name":"Ann","links":["https://a.b/#c"]}`.

### Code in a page

As in MDX, a tag or a `{name}` in code is only text. It stays as it is written, and its component is not read or rendered. Code is:

- a fence of ` ``` ` or `~~~`, also with an indent, in a list or in a quote. Without a closing fence it goes to the end of the page, list or quote.
- a code span in one or more backticks
- a string, a template literal or a comment in braces, such as `{"<Hero />"}`

A `\<` or `\{` starts no tag or place either.

A tag in the code of a component's children stays text in what its renderer returns too, also if it returns them twice, cut, in another order or without the backticks. So does a tag in a prop, and in the lists and objects in it. That holds for the props in the page, for those that you pass and for those that a model generated. Two things are not covered:

- the prop `children`, whether you pass it or a model generated it. It is content, and its tags are rendered. Do not pass the text of a stranger there, and give a model no schema with `children`.
- a renderer that builds or decodes a tag itself, such as from `&lt;Icon />`

A tag that could be code or the text of a prop stays text. This matters only for a component that is named in the code of the children, or in a prop, such as in `` `<Icon />` ``:

- An `<Icon />` that the renderer adds itself stays text. Return the output of the component there, not its tag.
- An `<Icon>` in the children is rendered, also if the renderer turns Markdown into HTML with escaped code, and puts the code into an attribute too, such as `data-code`. A tag whose attributes the renderer changes can stay text. If a prop has `<Icon` or `&lt;Icon` in its text, so can one whose content it changes in more than simple Markdown, such as a link.
- If a prop has the same tag as the children, and the renderer returns both and changes the children, that tag is text in both.

Rare mixes of empty list items or single backticks directly below a line of text are not read as in MDX, and neither is a list item directly followed by a quote with a later number (`- b`, `> a`, then `` > 2. ``` ``). Put a blank line before a list with code, also in a quote, so that its code is read as such.

In `<Link title="{title}">` the value is filled in, with `&quot;` for each `"` in it, or `&#39;` for each `'` in a string in single quotes. Write `title="{title}"`, not `title={title}`: without a renderer for the component, that becomes `title=Hello`, which is no valid MDX.

---

## Schema Type Hints

Use type hints in your schema strings for precise generation:

```typescript
const schema = {
  name: 'User name',                    // string
  age: 'User age (number)',             // number
  count: 'Item count (integer)',        // integer
  active: 'Is active (boolean)',        // boolean
  tags: ['Tag names'],                  // array
  status: 'pending | active | done',    // enum
  profile: {                            // nested object
    bio: 'User bio',
    avatar: 'Avatar URL',
  },
}
```

---

## Configuration

```typescript
import { configureAIProps, getConfig, resetConfig } from 'ai-props'

configureAIProps({
  model: 'sonnet',
  cache: true,
  cacheTTL: 300000,
  system: 'Generate realistic, contextual content',
  // Instead of a model. TypeScript cannot know the type of the props
  generate: async (schema, context): Promise<any> => {
    return { title: `About ${context.topic}` }
  },
})

const config = getConfig()
resetConfig()
```

---

## TypeScript Reference

```typescript
interface PropSchema {
  [key: string]: string | string[] | PropSchema
}

interface GeneratePropsOptions {
  schema: PropSchema
  context?: Record<string, unknown>
  prompt?: string
  model?: string
  system?: string
}

interface GeneratePropsResult<T> {
  props: T
  cached: boolean
  metadata?: {
    model: string
    tokens?: number
    duration?: number
  }
}

interface AIComponentOptions<P> {
  schema: PropSchema
  defaults?: Partial<P>
  required?: (keyof P)[]
  exclude?: (keyof P)[]
  config?: { model?: string; system?: string } // The rest is in `configureAIProps()`
}

interface ValidationResult {
  valid: boolean
  errors: ValidationError[]
}

interface ValidationError {
  path: string
  message: string
  expected?: string
  received?: unknown
}
```

---

## What You Achieve

With `ai-props`, you:

- **Ship faster** - No more inventing placeholder content
- **Stay consistent** - AI generates contextually appropriate props
- **Type safely** - Full TypeScript inference throughout
- **Cache intelligently** - Avoid redundant AI calls
- **Scale effortlessly** - Batch generation for multiple items

Your components become smarter. Your development becomes faster. Your content becomes consistent.

---

## License

MIT
