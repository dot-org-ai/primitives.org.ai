import { afterEach } from 'vitest'
import { refuseNetwork } from '../../../config/testing/refuse-network.js'
import { refused } from './offline-miniflare.js'

refuseNetwork(afterEach)

afterEach(() => {
  const messages = refused.splice(0)
  if (messages.length > 0) throw new Error(messages.join('\n'))
})
