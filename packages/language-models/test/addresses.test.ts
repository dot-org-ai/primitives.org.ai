import { expect, it } from 'vitest'
import { checkAddress, checkModelName } from '../src/addresses.js'
import { list, resolveWithProvider } from '../src/index.js'
import { workersAIName } from '../src/workers-ai.js'

const REFUSED = [
  '..',
  '.',
  '../x',
  'x/../y',
  'x/./y',
  'x/..',
  'x/.. ',
  'x/ ../y',
  'google:../x',
  '@cf/../x',
  'x\\y',
  'x?y',
  'x#y',
  'x/.\t./y',
  'x\ny',
  'x\u0000',
  'x\u0085',
  'x/%2e%2e/y',
  'x/.%2E/y',
  'x%2Fy',
  'x%5cy',
  'x%252e%252e%252fy',
]

it.each(REFUSED.map((name) => [name]))('refuses %j', (name) => {
  expect(() => checkModelName(name)).toThrow('is not the name of a model')
  expect(() => resolveWithProvider(`@cf/${name}`)).toThrow('is not the name of a model')
  expect(() => workersAIName(`workers-ai/@cf/${name}`)).toThrow('is not the name of a model')
})

// OpenRouter and servers with the API of OpenAI get the name only in the body
it.each(['./models/llama', '../llama', 'C:\\models\\x.gguf', 'openai/model#deployment'])(
  'resolves %s to itself, because only an address needs the check',
  (name) => expect(resolveWithProvider(name)).toMatchObject({ id: name })
)

it.each([
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  'workers-ai/@cf/openai/gpt-oss-120b',
  '~openai/gpt-latest',
  'deepseek/deepseek-r1:free',
  'us.anthropic.claude-opus-4-5-20251101-v1:0',
  'arn:aws:bedrock:us-east-1:123456789012:inference-profile/us.amazon.nova-pro-v1:0',
  'ft:gpt-4o-2024-08-06:org::id',
  'tunedModels/my-model_1',
  'x..y/.hidden/z...',
])('allows %s', (name) => {
  expect(checkModelName(name)).toBe(name)
})

it('refuses what is not a text, because it could give another text later', () => {
  const circular: Record<string, unknown> = {}
  circular['self'] = circular
  for (const name of [{ toString: () => 'x' }, ['x'], 1, 1n, circular, undefined, null]) {
    expect(() => checkModelName(name as never)).toThrow('is not the name of a model')
  }
})

it('allows each model of the list', () => {
  for (const { id, provider_model_id } of list()) {
    checkModelName(id)
    if (provider_model_id) checkModelName(provider_model_id)
  }
})

it('an address must be under its base', () => {
  const base = 'https://gateway.test/v1/account/name'
  for (const address of [base, `${base}/x`, `${base}//x?y`, new URL(`${base}/a/../b`)]) {
    checkAddress(base, address)
    checkAddress(`${base}//`, address)
  }
  checkAddress('https://gateway.test', 'https://gateway.test/x')
  for (const address of [
    `${base}/../x`,
    `${base}/%2e%2e/x`,
    `${base}-2/x`,
    'http://gateway.test/v1/account/name/x',
    'https://gateway.test:8443/v1/account/name/x',
    'https://other.test/v1/account/name/x',
    '/v1/account/name/x',
  ]) {
    expect(() => checkAddress(base, address), address).toThrow('no request was sent')
  }
  // The address can have a password
  expect(() => checkAddress('https://me:made-up@a.test/v1', 'https://a.test/x')).toThrow(
    /^(?!.*made-up)/
  )
})
