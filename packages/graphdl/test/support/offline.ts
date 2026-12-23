import { afterEach } from 'vitest'
import { refuseNetwork } from '../../../config/testing/refuse-network.js'

refuseNetwork(afterEach)
