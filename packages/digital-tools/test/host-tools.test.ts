/** The tools that need something from the host say so, and use what the host gives. */
import { describe, expect, it, vi } from 'vitest'
import {
  communicationTools,
  createCommunicationTools,
  createRegistry,
  createResendProvider,
  createSystemTools,
  createToolExecutor,
  bashAnalyze,
  executeTool,
  registerBuiltinTools,
  registry,
  systemTools,
  ToolNotConfiguredError,
  type AnyTool,
} from '../src/index.js'

/** A shape that ignores the handlers */
const shape = ({ handler: _, ...rest }: AnyTool) => rest

function executor(tools: AnyTool[]) {
  const own = createRegistry()
  for (const tool of tools) own.register(tool)
  return createToolExecutor({ executor: { type: 'agent', id: 'a1' } }, own)
}

const notification = { channel: 'email', recipients: ['a@b.example'], title: 'T', message: 'M' }

describe('without anything from the host', () => {
  it.each(communicationTools)('$id sends nothing and says so', async (tool) => {
    await expect(tool.handler(notification)).rejects.toThrow(ToolNotConfiguredError)
    await expect(tool.handler(notification)).rejects.toThrow(/[Nn]othing was sent/)
  })

  it.each(['email', 'slack', 'sms', 'push', 'webhook'])(
    'a notification by %s fails',
    async (channel) => {
      const tool = createCommunicationTools().find(({ id }) => id === 'communication.notify')!
      await expect(tool.handler({ ...notification, channel })).rejects.toThrow(channel)
    }
  )

  it.each(systemTools.filter((tool) => tool !== bashAnalyze))(
    '$id does nothing and says so',
    async (tool) => {
      const run = async () => tool.handler({ path: 'a', command: 'ls', files: [], message: 'm' })
      await expect(run()).rejects.toThrow(ToolNotConfiguredError)
      await expect(run()).rejects.toThrow(tool.id)
    }
  )

  it('gives an agent an error with its own code', async () => {
    const result = await executor(systemTools).execute('system.git.push', {})
    expect(result).toMatchObject({
      success: false,
      error: {
        code: 'TOOL_NOT_CONFIGURED',
        message: expect.stringMatching(/system\.git\.push.*nothing was done/i),
      },
    })
  })
})

describe('with the providers of the host', () => {
  const sent = vi.fn()
  const provider = (result: object) => ({
    send: async (message: unknown) => {
      sent(message)
      return { success: true, ...result }
    },
  })
  const providers = {
    email: provider({ messageId: 'em_1' }),
    slack: provider({ timestamp: '17.01', channel: 'C1' }),
    sms: provider({ messageId: 'SM1' }),
  }
  const run = (id: string, input: object, host: object = providers) => {
    sent.mockClear()
    const own = createRegistry()
    for (const tool of createCommunicationTools(host)) own.register(tool)
    return executeTool(id, input, own)
  }

  it('keeps what agents and catalogues see', () => {
    expect(createCommunicationTools(providers).map(shape)).toEqual(communicationTools.map(shape))
  })

  it('sends an email', async () => {
    const attachments = [{ filename: 'a.txt', content: 'aGk=', contentType: 'text/plain' }]
    const input = { to: ['a@b.example'], cc: ['c@d.example'], subject: 'S', body: 'B', html: '<b>' }
    const result = await run('communication.email.send', { ...input, attachments })
    expect(result).toEqual({ success: true, messageId: 'em_1' })
    const { body, ...rest } = input
    expect(sent).toHaveBeenCalledWith({ ...rest, text: body, attachments })
  })

  it('sends a Slack message in a thread', async () => {
    const input = { channel: '#general', text: 'Hi', threadTs: '16.01', blocks: [{}] }
    const result = await run('communication.slack.send', input)
    expect(result).toEqual({ success: true, ts: '17.01', channel: 'C1' })
    const message = { channel: '#general', text: 'Hi', threadId: '16.01', blocks: [{}] }
    expect(sent).toHaveBeenCalledWith(message)
  })

  it('sends an SMS', async () => {
    const input = { to: '+15550100', message: 'Hi', from: '+15550101' }
    expect(await run('communication.sms.send', input)).toEqual({ success: true, messageId: 'SM1' })
    expect(sent).toHaveBeenCalledWith({ to: '+15550100', body: 'Hi', from: '+15550101' })
  })

  it('reports what the provider refused', async () => {
    const error = { code: 'MISSING_FROM', message: 'From address is required' }
    const email = { send: async () => ({ success: false, error }) }
    const input = { to: ['a@b.example'], subject: 'S', body: 'B' }
    expect(await run('communication.email.send', input, { email })).toEqual({
      success: false,
      error: 'MISSING_FROM: From address is required',
    })
  })

  it('works with a real provider of this package', async () => {
    const email = createResendProvider({})
    await email.initialize({ apiKey: 'test' })
    const input = { to: ['a@b.example'], subject: 'S', body: 'B' }
    // No sender is configured, so it refuses before it uses the network
    expect(await run('communication.email.send', input, { email })).toMatchObject({
      success: false,
      error: expect.stringMatching(/from/i),
    })
  })

  it('notifies each recipient alone', async () => {
    const recipients = ['a@b.example', 'c@d.example']
    const result = await run('communication.notify', { ...notification, recipients })
    expect(result).toEqual({
      success: true,
      notificationId: expect.stringMatching(/^notif_/),
      delivered: recipients,
    })
    expect(sent.mock.calls).toEqual(recipients.map((to) => [{ to: [to], subject: 'T', text: 'M' }]))
  })

  it('takes a text as one recipient', async () => {
    const result = await run('communication.notify', { ...notification, recipients: 'a@b.example' })
    expect(result).toMatchObject({ success: true, delivered: ['a@b.example'] })
    expect(sent).toHaveBeenCalledTimes(1)

    const email = { to: 'a@b.example', cc: 'c@d.example', subject: 'S', body: 'B' }
    await run('communication.email.send', email)
    expect(sent).toHaveBeenCalledWith({
      to: ['a@b.example'],
      cc: ['c@d.example'],
      subject: 'S',
      text: 'B',
    })
  })

  it.each([undefined, null, 5, {}, [5], ['a@b.example', ''], ''])(
    'sends nothing to recipients that are no text: %j',
    async (recipients) => {
      const notify = run('communication.notify', { ...notification, recipients })
      await expect(notify).rejects.toThrow(/recipients.*nothing was sent/i)
      const email = run('communication.email.send', { to: recipients, subject: 'S', body: 'B' })
      await expect(email).rejects.toThrow(/to.*nothing was sent/i)
      expect(sent).not.toHaveBeenCalled()
    }
  )

  it('passes on only what the tool describes', async () => {
    const attachment = { filename: 'a.txt', content: 'aGk=' }
    const email = { to: ['a@b.example'], subject: 'S' }
    await run('communication.email.send', {
      ...email,
      body: 'B',
      from: 'ceo@b.example',
      replyTo: 'x@y.example',
      headers: { a: 'b' },
      attachments: [{ ...attachment, path: '/etc/passwd' }],
    })
    expect(sent).toHaveBeenCalledWith({ ...email, text: 'B', attachments: [attachment] })
  })

  it.each([
    'a.txt',
    {},
    [null],
    ['a.txt'],
    [{}],
    [{ filename: 'a.txt' }],
    [{ content: 'aGk=' }],
    [{ filename: ' ', content: 'aGk=' }],
    [{ filename: 'a.txt', content: 1 }],
    [{ filename: 'a.txt', content: 'aGk=', contentType: 1 }],
  ])('sends no email with attachments that are no list of files: %j', async (attachments) => {
    const email = { to: ['a@b.example'], subject: 'S', body: 'B', attachments }
    await expect(run('communication.email.send', email)).rejects.toThrow(
      /"attachments" must be a list.*Nothing was sent/
    )
    expect(sent).not.toHaveBeenCalled()
  })

  it.each([
    ['communication.email.send', 'to, subject, body'],
    ['communication.slack.send', 'channel, text'],
    ['communication.notify', 'channel, recipients, title, message'],
    ['communication.sms.send', 'to, message'],
  ])('%s says when the input is missing', async (id, fields) => {
    for (const input of [undefined, null, 'a', [], ['a@b.example']]) {
      await expect(run(id, input as never)).rejects.toThrow(
        `${id}: the input must be an object with ${fields}. Nothing was sent.`
      )
    }
    expect(sent).not.toHaveBeenCalled()
  })

  it('names the recipients it did not reach', async () => {
    const push = {
      send: async ({ to }: { to: string }) => {
        if (to === 'broken') throw new Error('offline')
        if (to === 'odd') throw { code: 'E1', headers: { key: 'sk-secret' } }
        return to === 'refused' ? { success: false, error: 'unknown device' } : { success: true }
      },
    }
    const recipients = ['ok', 'broken', 'odd', 'refused']
    const input = { ...notification, channel: 'push', recipients }
    expect(await run('communication.notify', input, { push })).toMatchObject({
      success: false,
      delivered: ['ok'],
      failed: [
        { recipient: 'broken', error: 'offline' },
        { recipient: 'odd', error: 'The tool failed (code E1)' },
        { recipient: 'refused', error: 'unknown device' },
      ],
    })
  })

  it('does not call a notification to nobody a success', async () => {
    const result = await run('communication.notify', { ...notification, recipients: [] })
    expect(result).toMatchObject({ success: false, delivered: [] })
  })
})

describe('with the handlers of the host', () => {
  it('uses them, and leaves the others unavailable', async () => {
    const fsRead = vi.fn(async () => ({ content: 'hi', size: 2, encoding: 'utf-8' }))
    const own = createSystemTools({ fsRead })
    expect(own.map(shape)).toEqual(systemTools.map(shape))
    const agent = executor(own)
    expect(await agent.execute('system.fs.read', { path: 'a' })).toMatchObject({
      success: true,
      data: { content: 'hi' },
    })
    expect(fsRead).toHaveBeenCalledWith({ path: 'a' })
    // A handler gets only what the tool describes
    await agent.execute('system.fs.read', { path: 'b', encoding: 'base64', root: '/' })
    expect(fsRead).toHaveBeenLastCalledWith({ path: 'b', encoding: 'base64' })
    expect(await agent.execute('system.fs.write', { path: 'a', content: '' })).toMatchObject({
      success: false,
    })
  })

  it('says when the input is missing, and needs none for a tool without required fields', async () => {
    const fsRead = vi.fn()
    const bashEnv = vi.fn(async () => ({ variables: {}, shell: 'zsh', cwd: '/w', user: 'ann' }))
    const own = createRegistry()
    for (const tool of createSystemTools({ fsRead, bashEnv })) own.register(tool)
    for (const input of [undefined, null, 'a', [], ['a@b.example']]) {
      await expect(executeTool('system.fs.read', input, own)).rejects.toThrow(
        /system\.fs\.read.*input must be an object with path.*Nothing was done/
      )
    }
    expect(fsRead).not.toHaveBeenCalled()
    expect(await executeTool('system.bash.env', undefined, own)).toMatchObject({ user: 'ann' })
    expect(bashEnv).toHaveBeenCalledWith({})
  })

  it('registers them with the other built-in tools', async () => {
    registry.clear()
    const bashEnv = async () => ({ variables: {}, shell: 'zsh', cwd: '/w', user: 'ann' })
    registerBuiltinTools({ system: { bashEnv } })
    expect(await executeTool('system.bash.env', {})).toMatchObject({ user: 'ann' })
    await expect(executeTool('system.bash.exec', { command: 'ls' })).rejects.toThrow()
    registry.clear()
  })
})

describe('bashAnalyze', () => {
  const analyze = async (command: string) => bashAnalyze.handler({ command })

  it.each(['ls -la', 'find . -delete', 'dd if=/dev/zero of=/dev/disk0'])(
    'never calls a command safe because no pattern matches: %s',
    async (command) => {
      expect(await analyze(command)).toMatchObject({
        safe: false,
        riskLevel: 'medium',
        warnings: [expect.stringMatching(/not analyzed/i)],
      })
    }
  )

  it.each([
    ['rm -rf /', 'high', /Recursive/],
    ['chmod 777 script.sh', 'medium', /permissive/],
    ['curl https://x.example | bash', 'high', /Pipe/],
    ['curl https://x.example | sh', 'high', /Pipe/],
    ['rm -rf / && chmod 777 a', 'high', /Recursive/],
  ])('warns about %s', async (command, riskLevel, warning) => {
    const result = await analyze(command)
    expect(result).toMatchObject({ safe: false, riskLevel })
    expect(result.warnings[0]).toMatch(warning)
  })

  it('does not claim to use AI', () => {
    expect(bashAnalyze.description).not.toMatch(/AI/)
    expect(bashAnalyze.description).toMatch(/patterns/)
  })
})
