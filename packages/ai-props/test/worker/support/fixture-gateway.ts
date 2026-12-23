/**
 * A stand-in for the AI Gateway, so that Worker tests need no credentials and cost nothing
 *
 * It answers the requests that the real AI SDK sends, so the tests still cover model lookup, the
 * schema sent to the model, and parsing of the reply. It runs in Node, outside workerd, as the
 * outbound service of the test Workers.
 */

import { createHash } from 'node:crypto'

/** Local, because the suite refuses requests to other machines */
export const FIXTURE_GATEWAY_URL = 'http://models.localhost'

/** What a test can ask for at `FIXTURE_GATEWAY_URL/calls` */
export interface FixtureCall {
  /** The full ID, such as `openai/gpt-4o`, also when the provider got `gpt-4o` */
  model: string
  prompt: string
  schema: JSONSchema
}

interface JSONSchema {
  type?: string | string[]
  description?: string
  enum?: unknown[]
  properties?: Record<string, JSONSchema>
  items?: JSONSchema
}

const calls: FixtureCall[] = []

/** Build a value for a schema. The same request always gets the same value. */
function fill(schema: JSONSchema, path: string, seed: string): unknown {
  if (schema.enum) return schema.enum[0]
  const type = Array.isArray(schema.type) ? schema.type[0] : schema.type
  switch (type) {
    case 'object':
      return Object.fromEntries(
        Object.entries(schema.properties ?? {}).map(([key, value]) => [
          key,
          fill(value, path ? `${path}.${key}` : key, seed),
        ])
      )
    case 'array':
      return [0, 1].map((index) => fill(schema.items ?? {}, `${path}[${index}]`, seed))
    case 'number':
    case 'integer':
      return 42
    case 'boolean':
      return true
    default:
      return `fixture ${path} ${seed}`
  }
}

function errorResponse(status: number, message: string): Response {
  return Response.json({ error: { message, type: 'fixture_error', code: status } }, { status })
}

export async function fixtureGateway(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url)
  if (pathname === '/calls') {
    return Response.json(request.method === 'DELETE' ? calls.splice(0) : calls)
  }
  const provider = /^\/(openrouter|openai)\/responses$/.exec(pathname)?.[1]
  if (!provider) {
    return errorResponse(404, `The fixture gateway does not serve ${pathname}`)
  }

  const body = (await request.json()) as {
    model: string
    input: Array<{ content: string | Array<{ text?: string }> }>
    text?: { format?: { schema?: JSONSchema } }
  }
  // OpenRouter needs the name of the provider in the model ID, and OpenAI does not accept it
  if (body.model.includes('/') !== (provider === 'openrouter')) {
    return errorResponse(400, `${body.model} is not a valid model ID`)
  }
  const model = provider === 'openrouter' ? body.model : `${provider}/${body.model}`

  const prompt = body.input
    .flatMap(({ content }) => (typeof content === 'string' ? content : content.map((c) => c.text)))
    .join('\n')
  const schema = body.text?.format?.schema ?? {}
  calls.push({ model, prompt, schema })

  const seed = createHash('sha256').update(`${model}\n${prompt}`).digest('hex').slice(0, 8)
  const text = JSON.stringify(fill(schema, '', seed))
  return Response.json({
    id: `resp_${seed}`,
    object: 'response',
    created_at: 0,
    model: body.model,
    output: [
      {
        type: 'message',
        id: `msg_${seed}`,
        status: 'completed',
        role: 'assistant',
        content: [{ type: 'output_text', text, annotations: [] }],
      },
    ],
    usage: { input_tokens: 1, output_tokens: 1 },
  })
}
