# Getting Started with ai-functions

Build AI-powered applications in 5 minutes. No boilerplate. No configuration files. Just say what you need.

## 1. Install

```bash
npm install ai-functions
# or
pnpm add ai-functions
```

## 2. Configure Your Provider

The default model `sonnet` goes through [OpenRouter](https://openrouter.ai), so the examples below need its key:

```bash
export OPENROUTER_API_KEY=sk-or-...
```

These models go to their provider and need its key. Give the model with each call, such as `write('a poem', { model: 'opus' })`:

| Key | Models |
|-----|--------|
| `ANTHROPIC_API_KEY` | `opus`, `haiku` |
| `OPENAI_API_KEY` | `gpt-4o`, `gpt-4o-mini` |

`gemini` goes through OpenRouter too.

## 3. Your First AI Call

Create `hello.ts`:

```typescript
import { write } from 'ai-functions'

// Just ask for what you need
const greeting = await write`a friendly greeting for a developer`

console.log(greeting)
```

Run it:

```bash
npx tsx hello.ts
```

Output:
```
Hey there, fellow developer! Hope your code compiles on the first try today.
```

## 4. Get Structured Data with `list()`

AI that returns actual data types, not just strings:

```typescript
import { list } from 'ai-functions'

// Get a typed array of strings
const ideas = await list`5 startup ideas in the AI space`

ideas.forEach((idea, i) => {
  console.log(`${i + 1}. ${idea}`)
})
```

Output:
```
1. AI-powered code review tool
2. Automated customer support agent
3. Intelligent document summarization
4. Personalized learning assistant
5. Smart contract audit platform
```

### Batch Processing with `.map()`

Process items efficiently - the AI calls for all items are sent together:

```typescript
import { list, is, write } from 'ai-functions'

// No await here, so that .map() can collect the calls
const ideas = list`startup ideas in healthcare`

// All these AI calls are sent together
const evaluated = await ideas.map(idea => ({
  idea,
  viable: is`${idea} is technically feasible`,
  market: write`one-line market analysis for ${idea}`,
}))

evaluated.forEach(({ idea, viable, market }) => {
  console.log(`${idea}`)
  console.log(`  Viable: ${viable}`)
  console.log(`  Market: ${market}`)
})
```

## 5. Add Type Safety with Schemas

### Simple Schema Syntax

Define structure with plain objects - no Zod required:

```typescript
import { AI } from 'ai-functions'

// Define your schema with human-readable descriptions
const ai = AI({
  analyzeCompany: {
    name: 'Company name',
    industry: 'tech | healthcare | finance | retail | other',
    score: 'Investment potential 1-100 (number)',
    strengths: ['Key competitive advantages'],
    risks: ['Potential concerns'],
  },
})

// Fully typed return value
const analysis = await ai.analyzeCompany('Analyze Tesla for investment potential')

console.log(analysis.name)       // string
console.log(analysis.score)      // number
console.log(analysis.strengths)  // string[]
```

### Schema Syntax Reference

| Syntax | Type | Example |
|--------|------|---------|
| `'description'` | string | `name: 'Company name'` |
| `'desc (number)'` | number | `score: 'Score 1-100 (number)'` |
| `'desc (boolean)'` | boolean | `qualified: 'Is qualified? (boolean)'` |
| `'opt1 \| opt2'` | enum | `priority: 'high \| medium \| low'` |
| `['description']` | array | `items: ['List of items']` |
| `{ nested }` | object | `contact: { name, email }` |

### Using Zod for Full Type Safety

When you need advanced validation:

```typescript
import { generateObject } from 'ai-functions'
import { z } from 'zod'

const result = await generateObject({
  model: 'sonnet',
  schema: z.object({
    title: z.string().describe('Recipe title'),
    servings: z.number().min(1).max(20).describe('Number of servings'),
    difficulty: z.enum(['easy', 'medium', 'hard']),
    ingredients: z.array(z.string()).describe('List of ingredients'),
    steps: z.array(z.string()).describe('Cooking steps'),
  }),
  prompt: 'Create a simple pasta recipe for beginners',
})

// result.object is fully typed
console.log(result.object.title)
console.log(result.object.ingredients)
```

## 6. More Primitives

### Boolean Classification

```typescript
import { is } from 'ai-functions'

const isSpam = await is`${email} looks like spam`
const isUrgent = await is`${ticket} requires immediate attention`

if (isSpam) {
  // handle spam
}
```

### Multiple Named Lists

```typescript
import { lists } from 'ai-functions'

// The names tell the model what to list. Take them before you await
const { pros, cons } = lists`pros and cons of remote work`

console.log('Pros:', await pros)
console.log('Cons:', await cons)
```

### Structured Extraction

```typescript
import { ai, extract } from 'ai-functions'

// A list of all that is in the text
const emails = await extract`email addresses from: ${businessCard}`

// Fields by name
const { name, phone } = ai`contact info from: ${businessCard}`
console.log(await name, await phone)
```

### Long-form Content

```typescript
import { write } from 'ai-functions'

const post = await write`
  blog post about TypeScript best practices
  for a senior developer audience
`
```

## Complete Example

Put it all together:

```typescript
import { list, is, lists, write } from 'ai-functions'

async function analyzeMarket(industry: string) {
  // Generate competitor list
  const competitors = list`top 5 companies in ${industry}`

  // Analyze each competitor
  const analyses = await competitors.map(company => ({
    company,
    isPublic: is`${company} is publicly traded`,
    analysis: write`one paragraph analysis of ${company}'s market position`,
  }))

  // Get overall market insights
  const { opportunities, threats } = lists`
    market opportunities and threats in ${industry}
  `

  return {
    competitors: analyses,
    opportunities: await opportunities,
    threats: await threats,
  }
}

// Run it
const result = await analyzeMarket('electric vehicles')
console.log(JSON.stringify(result, null, 2))
```

## Next Steps

- [ai-functions README](../packages/ai-functions/README.md) - Full feature overview

## Model Aliases

Use simple names instead of full model IDs:

| Alias | Model |
|-------|-------|
| `sonnet` | Claude Sonnet 4.5 (default) |
| `opus` | Claude Opus 4.5 |
| `gpt-4o` | GPT-4o |
| `gemini` | Gemini 3.5 Flash-Lite |

```typescript
import { configure, list, write } from 'ai-functions'

// For one call
const result = await write('explain quantum computing', { model: 'opus' })

// For the prompts in a callback of .map()
configure({ model: 'gpt-4o' })
const posts = await list`3 blog post titles`.map(title => write`a blog post: ${title}`)
```

`configure()` sets the model, the provider and the batch settings only for the prompts in a callback of `.map()`. Every other call uses `sonnet` unless you give it a model, also the `list` above.

---

**Ready to build?** Check out the [examples](../examples/) directory for real-world patterns.
