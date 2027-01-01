import { describe } from 'vitest'
import { MemoryProvider } from '../src/memory-provider.js'
import { removesFields } from './removing.suite.js'

describe('the memory provider', () => removesFields((work) => work(new MemoryProvider())))
