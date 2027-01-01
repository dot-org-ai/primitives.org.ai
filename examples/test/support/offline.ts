import { afterEach } from 'vitest'
import { refuseNetwork } from '../../../packages/config/testing/refuse-network.js'

refuseNetwork(afterEach)
