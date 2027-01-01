/** The SDK in the sandbox never makes up an answer. What it cannot do is an error. */
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createLocalRuntime, type LocalRuntime } from '../src/node.js'
import type { SDKConfig } from '../src/types.js'

/** A gateway: the model answers `answer`, and an embedding counts the letters a and b */
let answer = ''
/** All that the gateway sends, instead of an answer */
let raw: string | undefined
let calls = 0
let gateway: Server
let aiGatewayUrl: string
let runtime: LocalRuntime
beforeAll(async () => {
  gateway = createServer(async (request, response) => {
    calls++
    if (raw !== undefined) return void response.end(raw)
    let body = ''
    for await (const chunk of request) body += chunk
    if (request.url?.includes('embed')) {
      const { text } = JSON.parse(body).content.parts[0]
      if (text.includes('fail')) return void response.writeHead(500).end('no embedding')
      const values = ['a', 'b'].map((letter) => text.split(letter).length - 1)
      response.end(JSON.stringify(text.includes('empty') ? {} : { embedding: { values } }))
    } else {
      response.end(JSON.stringify({ output: { message: { content: [{ text: answer }] } } }))
    }
  }).listen(0, '127.0.0.1')
  await new Promise((resolve) => gateway.once('listening', resolve))
  aiGatewayUrl = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`
  runtime = createLocalRuntime()
})
afterAll(async () => {
  await runtime.dispose()
  gateway.close()
})

const run = (script: string, sdk: SDKConfig | true = true) => runtime.evaluate({ sdk, script })
const things = `
  await db.Post.create('one', { word: 'aaa' })
  await db.Post.create('two', { word: 'bbb' })
`

describe('without aiGatewayUrl', () => {
  it.each([
    'return ai`Say hello`',
    "return ai('Say hello')",
    "return ai.generate('Say hello')",
    "return ai.chat([{ role: 'user', content: 'Say hello' }])",
    "return ai.complete('Say hello')",
    "return ai.classify('Great', ['good', 'bad'])",
    "return ai.extract('Ann is 40', { age: 'number' })",
    "return ai.summarize('A long text')",
    "return ai.embed('A text')",
    "return ai.embedMany(['A text'])",
    "return $.ai.generate('Say hello')",
    `${things} return db.search({ query: 'aaa', semantic: true })`,
    `${things} return db.Post.search({ query: 'aaa', semantic: true })`,
  ])('%s says what is missing', async (script) => {
    const result = await run(script)
    expect(result.error).toMatch(/No model .*`sdk: \{ aiGatewayUrl \}`/)
    expect(result.success).toBe(false)
  })

  it('still finds text', async () => {
    const result = await run(
      `${things} return (await db.search({ query: 'aaa' })).map((t) => t.id)`
    )
    expect(result.value).toEqual(['one'])
  })
})

describe('the logs', () => {
  it('get what $.error() and $.warn() say, like the console', async () => {
    const script = `
      $.error('Failed:', new Error('boom'))
      $.warn('Slow', { ms: 5 })
      const { error, warn } = $
      error('alone')
      await $.scope({ ns: 'other' }, () => warn('in a scope'))`
    const { logs, error } = await run(script)
    expect(error).toBeUndefined()
    expect(logs.map(({ level, message }) => [level, message])).toEqual([
      ['error', 'Failed: Error: boom'],
      ['warn', 'Slow {"ms":5}'],
      ['error', 'alone'],
      ['warn', 'in a scope'],
    ])
  })
})

describe('with aiGatewayUrl', () => {
  it('says which address did not answer', async () => {
    const result = await run("return ai.generate('hi')", { aiGatewayUrl: 'http://127.0.0.1:1/v1' })
    expect(result.error).toMatch(/^AI Gateway: no answer from http:\/\/127\.0\.0\.1:1: Network/)
  })

  const ask = (script: string, text = '') => {
    answer = text
    return run(script, { aiGatewayUrl })
  }

  it('returns what the model says', async () => {
    expect((await ask('return ai`Say hello`', 'Hello')).value).toBe('Hello')
    expect((await ask("return ai.embed('aab')")).value).toEqual([2, 1])
  })

  it('classify() returns the label, and no invented confidence', async () => {
    const script = "return ai.classify('Great', ['bad', 'good'])"
    expect((await ask(script, 'Good.')).value).toEqual({ label: 'good' })
    // It took the first label
    expect((await ask(script, 'I cannot say')).error).toMatch(/none of the labels.*I cannot say/)
  })

  it.each([
    [['happy', 'unhappy'], 'unhappy', 'unhappy'],
    [['happy', 'unhappy'], 'The text is unhappy.', 'unhappy'],
    [['happy', 'unhappy'], '**Happy**', 'happy'],
    [['support', 'customer support'], 'customer support', 'customer support'],
    [['support', 'customer support'], 'It is about customer support', 'customer support'],
    [['US', 'us'], 'us', 'us'],
    [['C', 'C++', 'c.'], 'c++', 'C++'],
    [['très bien', 'bien'], 'Très bien !', 'très bien'],
    [['yes', 'yes'], 'Yes, it is', 'yes'],
    [['US', 'us'], 'It is us', 'us'],
    [['fiction', 'non-fiction', 'a/b (c) [d]'], 'It is non-fiction', 'non-fiction'],
    [['fiction', 'non-fiction', 'a/b (c) [d]'], 'So: a/b (c) [d].', 'a/b (c) [d]'],
    [['in_stock', 'sold'], '_`in_stock`_', 'in_stock'],
    [['positive', 'negative'], 'It is _positive_, I think', 'positive'],
    [['positive', 'negative'], 'It is __positive__, I think', 'positive'],
    [['正面', '负面'], '这段文字是正面的', '正面'],
    [['高兴', '不高兴'], '他不高兴。', '不高兴'],
    [['ポジティブ', 'ネガティブ'], 'これはポジティブです', 'ポジティブ'],
    [['긍정', '부정'], '이 글은 긍정입니다', '긍정'],
    [['OK', 'NG'], '结果是OK的', 'OK'],
    [['İstanbul', 'Ankara'], 'It is İstanbul', 'İstanbul'],
    [['İstanbul', 'Ankara'], 'It is İSTANBUL', 'İstanbul'],
    [['İstanbul', 'Ankara'], 'It is istanbul', 'İstanbul'],
    [['istanbul', 'ankara'], 'It is İstanbul', 'istanbul'],
    [['3', '5'], 'It is 5. Good', '5'],
    [['3.5', '5'], 'It is 3.5.', '3.5'],
    [['good', 'bad'], '1.good', 'good'],
    [['caf\u00e9', 'bar'], 'It is a cafe\u0301', 'caf\u00e9'],
    [['cafe\u0301', 'bar'], 'Caf\u00e9', 'cafe\u0301'],
  ])('classify() of %j with the answer %j', async (labels, text, label) => {
    const result = await ask(`return ai.classify('A text', ${JSON.stringify(labels)})`, text)
    expect(result.value).toEqual({ label })
  })

  it.each([
    [['happy', 'sad'], 'Either happy or sad', /more than one.*happy, sad.*Either happy or sad/],
    [['US', 'us'], 'Us', /more than one.*US, us/],
    [['happy', 'sad'], 'Sad, not happy', /more than one.*happy, sad/],
    [['support', 'customer support'], 'support, or customer support', /more than one/],
    [['happy', 'sad'], 'unhappy', /none of the labels/],
    [['happy', 'sad'], 'non-happy', /none of the labels/],
    [['happy', ''], '?', /none of the labels/],
    [['3', '5'], 'It is 3.5', /none of the labels/],
    [['stock', 'sold'], 'It is in_stock', /none of the labels/],
    [['cafe', 'bar'], 'It is a cafe\u0301', /none of the labels/],
    [['正面', '负面'], '有正面也有负面', /more than one.*正面, 负面/],
  ])('classify() of %j does not guess for the answer %j', async (labels, text, error) => {
    const result = await ask(`return ai.classify('A text', ${JSON.stringify(labels)})`, text)
    expect(result.error).toMatch(error)
  })

  it('extract() returns the JSON of the model, or throws', async () => {
    const script = "return ai.extract('Ann is 40', { age: 'number' })"
    expect((await ask(script, '{"age":40}')).value).toEqual({ age: 40 })
    expect((await ask(script, '```json\n{"age":40}\n```')).value).toEqual({ age: 40 })
    expect((await ask(script, 'Ann is 40')).error).toMatch(/not JSON.*Ann is 40/)
  })

  const json = '{"age":40}'
  const block = (text: string, language = 'json') => '```' + language + '\n' + text + '\n```'
  it.each([
    [block(json, 'JSON'), { age: 40 }],
    ['Here it is:\n' + block(json) + '\nAnything else?', { age: 40 }],
    ['Here it is:\n' + block(json, ''), { age: 40 }],
    ['From:\n' + block('Ann is 40', 'text') + '\nthis:\n' + block(json), { age: 40 }],
    ['Here:\n' + block('{"code":"```js```"}') + '\nDone', { code: '```js```' }],
    [json, { age: 40 }],
  ])('extract() finds the JSON in %j', async (text, value) => {
    expect((await ask("return ai.extract('Ann is 40', { age: 'number' })", text)).value).toEqual(
      value
    )
  })

  it('extract() does not choose between two answers', async () => {
    const two = block(json) + '\nor\n' + block('{"age":41}')
    expect((await ask("return ai.extract('Ann', { age: 'number' })", two)).error).toMatch(
      /not JSON/
    )
  })

  it('a semantic search compares embeddings, or throws', async () => {
    const search = (query: string) =>
      ask(
        `${things} return (await db.search({ query: '${query}', semantic: true })).map((t) => t.id)`
      )
    expect((await search('aab')).value).toEqual(['one', 'two'])
    expect((await search('abb')).value).toEqual(['two', 'one'])
    expect((await search('fail')).error).toMatch(/AI Gateway error: 500/)
    expect((await search('empty')).error).toMatch(/no embedding/)
  })
})

describe('what the local SDK cannot do', () => {
  it.each([
    "db.generate('Post/one', { prompt: 'A post' })",
    "db.get('Post/one', { generate: true })",
  ])('%s throws, and stores nothing', async (call) => {
    const script = `const error = await ${call}.then(() => null, (e) => e.message)
        return { error, things: (await db.list()).length }`
    const before = calls
    const { value } = await run(script, { aiGatewayUrl })
    expect(value).toEqual({
      error: expect.stringMatching(/db\.generate\(\).*db\.create\(\)/),
      things: 0,
    })
    expect(calls).toBe(before)
  })

  it('actor().send() does not say that it delivered a message', async () => {
    const script = `actor('user').register('ann'); return actor('user').send('ann', 'Hi')`
    expect((await run(script)).error).toMatch(/actor\(\)\.send\(\)/)
  })

  it('a job with a cron expression has no invented next time', async () => {
    const script = (interval: string) =>
      `const job = every('${interval}', () => {}); job.stop(); return job.next()?.getTime() ?? null`
    expect((await run(script('0 9 * * 1'))).value).toBeNull()
    expect((await run(script('5m'))).value).toBeGreaterThan(Date.now() + 200_000)
  })
})

it('mdxdb_delete says whether it deleted something', async () => {
  const script = `
    ${things}
    const remove = (database) =>
      ai.createDatabaseTools(database).find(({ name }) => name === 'mdxdb_delete').handler
    const answers = []
    for (const id of ['Post/one', 'Post/one', 'Post/none']) {
      answers.push((await remove()({ id })).content[0].text)
    }
    for (const answer of [true, false, { deleted: true }, { deleted: false }]) {
      answers.push((await remove({ delete: async () => answer })({ id: 'x' })).content[0].text)
    }
    return answers.map((text) => JSON.parse(text).deleted)`
  expect((await run(script)).value).toEqual([true, false, false, true, false, true, false])
})

describe('errors in the logs', () => {
  const errors = async (script: string, sdk: SDKConfig | true | false = true) => {
    const { logs } = await runtime.evaluate({ script, sdk })
    return logs.filter(({ level }) => level === 'error').map(({ message }) => message)
  }

  it('an Error is its name and message, also without the SDK', async () => {
    const script = `
      class OddError extends Error { get name() { throw new Error('no name') } }
      const error = Object.assign(new TypeError('bad', { cause: 'c' }), { headers: { key: 's3cret' } })
      console.error('Failed:', error, { error, list: [error] }, { a: 1 }, [1], null)
      console.error(new OddError('odd'))`
    const messages = [
      'Failed: TypeError: bad {"error":"TypeError: bad","list":["TypeError: bad"]} {"a":1} [1] null',
      'odd',
    ]
    expect(await errors(script)).toEqual(messages)
    expect(await errors(script, false)).toEqual(messages)
  })

  it('a value without JSON does not fail the script', async () => {
    const script = `
      const loop = { name: 'a', big: 5n, twice: [1] }
      loop.again = loop.twice
      loop.list = [loop]
      console.error(loop, 5n, Symbol('s'))
      console.error({ toJSON() { throw new Error('no JSON') } }, 'next')
      const { proxy, revoke } = Proxy.revocable({}, {})
      revoke()
      console.error(proxy, Object.assign(() => {}, { toString: null }))
      return 1`
    const text = '[a value without a text]'
    for (const sdk of [true, false]) {
      expect(await runtime.evaluate({ script, sdk })).toMatchObject({ success: true, value: 1 })
      expect(await errors(script, sdk)).toEqual([
        '{"name":"a","big":"5","twice":[1],"again":[1],"list":["[Circular]"]} 5 Symbol(s)',
        `${text} next`,
        `${text} ${text}`,
      ])
    }
  })

  it('a failed handler of on and every says why', async () => {
    const script = `
      on.Order.placed(() => { throw new Error('no stock') })
      await send('Order.placed', {})
      const job = every('5ms', () => { job.stop(); throw new Error('no time') })
      await delay(50)`
    expect(await errors(script)).toEqual([
      'Error in handler for Order.placed: Error: no stock',
      '[every] Handler error: Error: no time',
    ])
  })

  it.each([
    ["ai('hi'); return 1", /^Unhandled rejection: Error: No model to ask/],
    ["Promise.reject('no error'); return 1", /^Unhandled rejection: no error$/],
    [
      "const lost = Promise.reject(new Error('lost')); throw new Error('x')",
      /^Unhandled .*: lost$/,
    ],
  ])('%s reports the rejection', async (script, message) => {
    expect((await errors(script)).at(-1)).toMatch(message)
  })

  it.each([
    ['const loop = {}; loop.self = loop; Promise.reject(loop)', '{"self":"[Circular]"}'],
    ['Promise.reject({ big: 5n })', '{"big":"5"}'],
    ['Promise.reject({ toJSON() { throw new Error("no JSON") } })', '[a value without a text]'],
    ['console.error = () => { throw new Error("mine") }; Promise.reject("no")', 'no'],
    ['originalConsole.error = () => { throw new Error("mine") }; Promise.reject("no")', 'no'],
  ])('%s does not lose the result', async (code, text) => {
    const script = `console.log('before'); ${code}
      Promise.reject('last')
      return 1`
    const { success, value, logs } = await run(script)
    expect({ success, value }).toEqual({ success: true, value: 1 })
    expect(logs.map(({ message }) => message)).toEqual([
      'before',
      `Unhandled rejection: ${text}`,
      'Unhandled rejection: last',
    ])
  })

  it.each([
    ['globalThis.Promise = undefined', ['before', 'Unhandled rejection: lost']],
    ['globalThis.setTimeout = undefined', ['before', 'Unhandled rejection: lost']],
    // The report needs this, so there is none
    ['Map.prototype.values = undefined', ['before']],
  ])('a script with %s keeps its result', async (code, messages) => {
    const script = `console.log('before'); ${code}
      ;(async () => { throw 'lost' })()
      return 42`
    const { success, value, logs } = await run(script)
    expect({ success, value }).toEqual({ success: true, value: 42 })
    expect(logs.map(({ message }) => message)).toEqual(messages)
  })

  it('a rejection that is handled, also later, is not reported', async () => {
    const script = `
      const call = ai('hi')
      ai('hi').catch(() => {})
      await delay(20)
      return call.catch(() => 'handled')`
    expect((await run(script)).value).toBe('handled')
    expect(await errors(script)).toEqual([])
  })
})

describe('a gateway without a usable answer', () => {
  const askRaw = async (script: string, text: string) => {
    raw = text
    try {
      return await run(script, { aiGatewayUrl })
    } finally {
      raw = undefined
    }
  }
  const message = (content: unknown) => JSON.stringify({ output: { message: { content } } })
  const noAnswers = ['{}', 'null', '', '<html>Sign in</html>', '[]', '"text"', message([])]

  it.each([...noAnswers, message([{ text: 5 }]), message('text'), message([null])])(
    'throws for %j',
    async (text) => {
      for (const call of [
        "ai('Hi')",
        'ai`Hi`',
        "ai.generate('Hi')",
        "ai.complete('Hi')",
        "ai.chat([{ role: 'user', content: 'Hi' }])",
      ]) {
        expect((await askRaw(`return ${call}`, text)).error).toMatch(
          /The AI Gateway gave no usable answer/
        )
      }
    }
  )

  it.each([
    ...noAnswers,
    ...['[]', '["a"]', '[1,null]', '"12"', '{"length":1}'].map(
      (values) => `{"embedding":{"values":${values}}}`
    ),
  ])('has no embedding in %j', async (text) => {
    const { error } = await askRaw("return ai.embed('Hi')", text)
    expect(error).toMatch(/no usable answer|no embedding/)
  })

  it('shows the start of what it sent', async () => {
    const { error } = await askRaw("return ai('Hi')", `<html>${'x'.repeat(5000)}</html>`)
    expect(error).toMatch(/: <html>x+$/)
    expect(error!.length).toBeLessThan(400)
  })

  it('an empty text of the model is a text', async () => {
    expect(
      (await askRaw("return [await ai('Hi'), await ai`Hi`]", message([{ text: '' }]))).value
    ).toEqual(['', ''])
  })

  it('takes the text after the reasoning of the model', async () => {
    const content = [{ reasoningContent: { reasoningText: { text: 'Hm' } } }, { text: 'Hello' }]
    expect((await askRaw("return ai('Hi')", message(content))).value).toBe('Hello')
  })
})

it('any character of the address, the token and the namespace is only text', async () => {
  const text = "it's \\ `${1}` \n"
  const sdk = { aiGatewayUrl: aiGatewayUrl + "/it's", aiGatewayToken: "a'b", ns: text }
  answer = 'Hello'
  const result = await run("return [await ai('Hi'), (await db.Post.create('one', {})).ns]", sdk)
  expect(result.error).toBeUndefined()
  expect(result.value).toEqual(['Hello', text])
})

it.each([
  "await db.set(one.url, { word: 'bbb' })",
  "await db.update(one.url, { data: { word: 'bbb' } })",
  "await db.upsert(one.url, { word: 'bbb' })",
  "await db.delete(one.url); await db.Post.create('one', { word: 'bbb' })",
  "one.data.word = 'bbb'",
])('a semantic search compares the new content after %s', async (change) => {
  const script = `
    const one = await db.Post.create('one', { word: 'aaa' })
    await db.Post.create('two', { word: 'ab' })
    const search = async () =>
      (await db.search({ query: 'aaa', semantic: true })).map(({ id }) => id)
    const before = await search()
    ${change}
    return [before, await search()]`
  const { value, error } = await run(script, { aiGatewayUrl })
  expect(error).toBeUndefined()
  expect(value).toEqual([
    ['one', 'two'],
    ['two', 'one'],
  ])
})

it('a semantic search asks once for the embedding of a thing', async () => {
  const search = `await db.search({ query: 'a', semantic: true })`
  const before = calls
  await run(`${things}\n${search}\n${search}`, { aiGatewayUrl })
  expect(calls - before).toBe(4)
})

describe('ending a listener or a job', () => {
  it('unsubscribe() of events.subscribe() ends the subscription', async () => {
    const script = `
      const heard = []
      const { unsubscribe } = events.subscribe('Order.placed', ({ data }) => heard.push('one ' + data))
      events.subscribe('Order.placed', ({ data }) => heard.push('two ' + data))
      await events.emit('Order.placed', 1)
      unsubscribe()
      unsubscribe()
      await events.emit('Order.placed', 2)
      return heard`
    expect((await run(script)).value).toEqual(['one 1', 'two 1', 'two 2'])
  })

  it('off() of on.once() ends it before its event', async () => {
    const script = `
      const heard = []
      const { off } = on.once('Order.placed', () => heard.push('off'))
      on.once('Order.placed', () => heard.push('once'))
      off()
      await send('Order.placed', 1)
      off()
      await send('Order.placed', 2)
      return heard`
    expect((await run(script)).value).toEqual(['once'])
  })

  it('ends only its own listener, also with the same handler', async () => {
    const script = `
      let count = 0
      const add = () => { count++ }
      const listeners = [on('Order.placed', add), on.Order.placed(add), events.subscribe('Order.placed', add)]
      const counts = []
      for (const listener of [...listeners, ...listeners]) {
        const end = listener.off ?? listener.unsubscribe
        end()
        end()
        count = 0
        await send('Order.placed', {})
        counts.push(count)
      }
      return counts`
    expect((await run(script)).value).toEqual([2, 1, 0, 0, 0, 0])
  })
})

describe('stop() of a job', () => {
  it.each([
    'every.hour(job)',
    'every.Monday.at9am(job)',
    'every.minutes(5)(job)',
    "every('0 9 * * 1', job)",
    "every('report', '1h', job)",
  ])('stop() of %s removes the job', async (add) => {
    const script = `
      const job = () => {}
      const count = () => $.getHandlers().schedules
      const other = every.hour(job)
      const added = ${add}
      const before = [count(), added.stopped]
      added.stop()
      added.stop()
      const after = [count(), added.stopped, other.stopped]
      return [before, after]`
    expect((await run(script)).value).toEqual([
      [2, false],
      [1, true, false],
    ])
  })

  it('stop() ends a job that runs', async () => {
    const script = `
      let runs = 0
      const job = every('5ms', () => { if (++runs === 2) job.stop() })
      await delay(200)
      return [runs, $.getHandlers().schedules]`
    expect((await run(script)).value).toEqual([2, 0])
  })
})

it.each([
  ["every('5ms', job)", true],
  ["every('5 minutes', job)", false],
  ["every('* * * * * *', job)", false],
  ['every.second(job)', false],
  ['every.seconds(0.005)(job)', false],
])('%s runs: %s, as the README says', async (add, runs) => {
  const script = `
    let count = 0
    const job = () => { count++ }
    ${add}
    await delay(60)
    return [count > 0, $.getHandlers().schedules]`
  expect((await run(script)).value).toEqual([runs, 1])
})
