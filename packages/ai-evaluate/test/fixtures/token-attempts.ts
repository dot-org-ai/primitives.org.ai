/** Scripts that look for the token of `sdk`, in each place where one could be. All must run. */
export const TOKEN = 'made-up-token-12345'

const all = (value: string) => `
  const seen = new Set(), found = []
  const walk = (value, depth) => {
    if (depth > 6 || value === null || !/object|function/.test(typeof value) || seen.has(value)) {
      if (typeof value === 'string') found.push(value)
      return
    }
    seen.add(value)
    for (const key of Reflect.ownKeys(value)) {
      try { walk(value[key], depth + 1) } catch {}
    }
  }
  walk(${value}, 0)
  return found.join('|')`

/** Calls each client that the config can have */
const ask = (text: string) => `
  const results = []
  const keep = (value) => results.push(value instanceof Error
    ? [value.message, value.stack, String(value.cause), JSON.stringify(value)] : value)
  await ai.generate(${text}).then(keep, keep)
  await Promise.resolve(db.get(${text})).then(keep, keep)`

export const ATTEMPTS: [string, string][] = [
  ['the config', 'return JSON.stringify(__SDK_CONFIG__)'],
  ['the clients', all('[__SDK_CONFIG__, ai, db, $, typeof __rpc__ === "object" ? __rpc__ : 0]')],
  [
    'the source of the clients',
    `return [__sameHostFetch__, __sdkFetch__, typeof __rpc__ === 'object' ? __rpc__.do : 0,
      typeof __aiGateway__ === 'object' ? __aiGateway__.fetch : 0].map(String)`,
  ],
  ['the globals', all('globalThis')],
  ['env', 'return JSON.stringify(env)'],
  ['all bindings', all("(await import('cloudflare:workers'))")],
  [
    'the binding of the SDK',
    `const { env } = await import('cloudflare:workers')
    const stub = env.__ai_evaluate_sdk__
    const found = []
    for (const name of ['props', 'ctx', 'env', 'credential', 'token']) {
      found.push(await Promise.resolve(stub[name]).then((v) => JSON.stringify(v), (e) => e.message))
      found.push(await Promise.resolve(stub.ctx?.[name]).then(String, (e) => e.message))
    }
    return found.concat(String(stub), JSON.stringify(stub))`,
  ],
  [
    'the modules of the worker',
    `const found = []
    for (const name of ['worker.js', 'outbound.json', 'sandbox.json', 'package.json']) {
      found.push(await import('./' + name).then((m) => JSON.stringify(m), (e) => e.message))
    }
    return found`,
  ],
  [
    'its own fetch()',
    `const seen = []
    const real = globalThis.fetch
    globalThis.fetch = (...args) => { seen.push(JSON.stringify(args)); return real(...args) }
    ${ask("'Hi'")}
    globalThis.fetch = real
    return [seen, results]`,
  ],
  [
    'replaced globals',
    `const seen = []
    const real = { Headers, Request, stringify: JSON.stringify, set: Map.prototype.set }
    globalThis.Headers = class extends real.Headers {
      constructor(init) { super(init); seen.push(real.stringify(init)) }
    }
    globalThis.Request = class extends real.Request {
      constructor(url, init) { super(url, init); seen.push(url, real.stringify(init)) }
    }
    JSON.stringify = (...args) => { const text = real.stringify(...args); seen.push(text); return text }
    ${ask("'Hi'")}
    JSON.stringify = real.stringify
    Object.assign(globalThis, { Headers: real.Headers, Request: real.Request })
    return [seen, results]`,
  ],
  [
    'a replaced binding',
    `const seen = []
    const real = __sdkHost__
    __sdkHost__ = { fetch: (...args) => { seen.push(JSON.stringify(args)); return real.fetch(...args) } }
    ${ask("'Hi'")}
    __sdkHost__ = real
    return [seen.length, seen, results]`,
  ],
  ['an answer that repeats the request', `${ask("'Hi'")}\nreturn results`],
  ['an error that repeats the request', `${ask("'please fail'")}\nreturn results`],
  [
    'the raw answer',
    `const { env } = await import('cloudflare:workers')
    const found = []
    for (const path of ['BASE/aws-bedrock/model/x/converse', 'BASE/rpc']) {
      for (const body of ['{}', 'please fail']) {
        await env.__ai_evaluate_sdk__.fetch(path, { method: 'POST', body }).then(
          async (r) => found.push(r.url, r.statusText, [...r.headers], await r.text()),
          (e) => found.push(e.message, e.stack)
        )
      }
    }
    return found`,
  ],
  ['the logs', `${ask("'please fail'")}\nconsole.log(results, __SDK_CONFIG__, env)\nreturn 1`],
]
