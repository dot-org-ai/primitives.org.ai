/**
 * The advertised provider IDs and the registry must describe the same adapters.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  allProviders,
  createProvider,
  getProvider,
  listProviders,
  builtinProviders,
  registerAllProviders,
} from '../src/providers/index.js'

const advertised: string[] = Object.values(allProviders).flat()

/** Creates an adapter from placeholder values for its own required config. */
function create(id: string) {
  const required = [...(getProvider(id)?.info.requiredConfig ?? [])]
  // Zendesk needs one of two kinds of credentials, so `requiredConfig` cannot name them
  if (id === 'support.zendesk') required.push('accessToken')
  return createProvider(id, Object.fromEntries(required.map((key) => [key, 'test'])))
}

const fetchMock = vi.fn(() => Promise.reject(new Error('network access is not allowed')))

beforeAll(() => {
  vi.stubGlobal('fetch', fetchMock)
  registerAllProviders()
})
afterAll(() => {
  expect(fetchMock).not.toHaveBeenCalled()
  vi.unstubAllGlobals()
})

describe('advertised providers', () => {
  it.each(advertised)('%s resolves to its own adapter', async (id) => {
    expect(getProvider(id)?.info.id).toBe(id)
    expect((await create(id)).info.id).toBe(id)
  })

  it('lists every registered provider exactly once', () => {
    const registered = listProviders().map(({ info }) => info.id)
    expect([...advertised].sort()).toEqual(registered.sort())
    expect(builtinProviders.map(({ info }) => info.id).sort()).toEqual(registered)
  })

  it('includes the marketing provider', () => {
    expect(allProviders.marketing).toEqual(['marketing.mailchimp'])
  })
})

describe('unsupported operations are absent', () => {
  it.each([
    ['meeting.google-meet', ['endMeeting', 'getParticipants', 'getRecordings']],
    ['meeting.teams', ['endMeeting', 'getParticipants', 'getRecordings']],
    ['meeting.jitsi', ['endMeeting', 'getParticipants', 'getRecordings']],
    ['spreadsheet.xlsx', ['export', 'import']],
  ])('%s does not offer %j', async (id, operations) => {
    const provider = await create(id)
    expect(operations.filter((name) => name in provider)).toEqual([])
  })

  it('describes the XLSX adapter as in-memory', () => {
    const info = getProvider('spreadsheet.xlsx')!.info
    expect(info.description).toMatch(/in-memory/i)
    expect(JSON.stringify(info)).not.toMatch(/sheetjs/i)
  })

  it('keeps the operations that adapters do support', async () => {
    expect(await create('video-conferencing.zoom')).toMatchObject({
      endMeeting: expect.any(Function),
      getParticipants: expect.any(Function),
      getRecordings: expect.any(Function),
    })
    expect(await create('spreadsheet.google-sheets')).toMatchObject({
      export: expect.any(Function),
    })
  })
})
