import { describe } from 'vitest'
import { MemoryProvider } from '../src/memory-provider.js'
import { searches } from './searching.suite.js'

describe('the memory provider', () => searches((work) => work(new MemoryProvider())))
