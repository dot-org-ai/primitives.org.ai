/**
 * Tests for model aliases
 *
 * These tests verify the alias mapping and ensure all documented
 * aliases are present and correctly mapped.
 */

import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { ALIASES } from '../src/aliases.js'
import { get } from '../src/index.js'

describe('ALIASES', () => {
  it('is an object', () => {
    expect(typeof ALIASES).toBe('object')
    expect(ALIASES).not.toBeNull()
  })

  it('has string keys and values', () => {
    for (const [key, value] of Object.entries(ALIASES)) {
      expect(typeof key).toBe('string')
      expect(typeof value).toBe('string')
    }
  })

  it('has no empty keys or values', () => {
    for (const [key, value] of Object.entries(ALIASES)) {
      expect(key.length).toBeGreaterThan(0)
      expect(value.length).toBeGreaterThan(0)
    }
  })

  it('all values are valid model IDs with provider prefix', () => {
    for (const [, value] of Object.entries(ALIASES)) {
      expect(value).toContain('/')
      const [provider, modelName] = value.split('/')
      expect(provider.length).toBeGreaterThan(0)
      expect(modelName.length).toBeGreaterThan(0)
    }
  })

  describe('Claude (Anthropic) aliases', () => {
    it('has opus alias', () => {
      expect(ALIASES['opus']).toBe('anthropic/claude-opus-4.5')
    })

    it('has sonnet alias', () => {
      expect(ALIASES['sonnet']).toBe('anthropic/claude-sonnet-4.5')
    })

    it('has haiku alias', () => {
      expect(ALIASES['haiku']).toBe('anthropic/claude-haiku-4.5')
    })

    it('has claude default alias', () => {
      expect(ALIASES['claude']).toBe('anthropic/claude-sonnet-4.5')
    })

    it('claude aliases point to anthropic provider', () => {
      expect(ALIASES['opus']).toContain('anthropic/')
      expect(ALIASES['sonnet']).toContain('anthropic/')
      expect(ALIASES['haiku']).toContain('anthropic/')
      expect(ALIASES['claude']).toContain('anthropic/')
    })
  })

  describe('GPT (OpenAI) aliases', () => {
    it('has gpt alias', () => {
      expect(ALIASES['gpt']).toBe('openai/gpt-4o')
    })

    it('has gpt-4o alias', () => {
      expect(ALIASES['gpt-4o']).toBe('openai/gpt-4o')
    })

    it('has gpt-4o-mini alias', () => {
      expect(ALIASES['gpt-4o-mini']).toBe('openai/gpt-4o-mini')
    })

    it('has 4o shorthand', () => {
      expect(ALIASES['4o']).toBe('openai/gpt-4o')
    })

    it('openai aliases point to openai provider', () => {
      expect(ALIASES['gpt']).toContain('openai/')
      expect(ALIASES['gpt-4o']).toContain('openai/')
      expect(ALIASES['4o']).toContain('openai/')
      expect(ALIASES['o1']).toContain('openai/')
      expect(ALIASES['o3']).toContain('openai/')
    })
  })

  describe('Gemini (Google) aliases', () => {
    it('google aliases point to google provider', () => {
      expect(ALIASES['gemini']).toContain('google/')
      expect(ALIASES['flash']).toContain('google/')
      expect(ALIASES['gemini-flash']).toContain('google/')
      expect(ALIASES['gemini-pro']).toContain('google/')
    })
  })

  describe('aliases whose model OpenRouter dropped', () => {
    it.each([
      ['o1', 'openai/gpt-6.2-sol'],
      ['o3', 'openai/gpt-6.2-sol'],
      ['o3-mini', 'openai/gpt-6.1-terra'],
      ['o4-mini', 'openai/gpt-6.1-terra'],
      ['gemini', 'google/gemini-3.5-flash-lite'],
      ['flash', 'google/gemini-3.5-flash-lite'],
      ['gemini-flash', 'google/gemini-3.5-flash-lite'],
      ['gemini-pro', 'google/gemini-4-carbon'],
      ['r1', 'deepseek/deepseek-v4-pro-0813'],
      ['mistral', 'mistralai/mistral-large-4-0'],
      ['codestral', 'mistralai/mistral-large-4-0'],
      ['qwen', 'qwen/qwen3-235b-a22b-2507'],
      ['grok', 'x-ai/grok-4.7'],
    ])('%s is now %s', (alias, id) => {
      expect(ALIASES[alias]).toBe(id)
    })

    it.each(Object.entries(ALIASES))('%s is a model that the list still has', (_, id) => {
      expect(get(id)).toBeDefined()
      expect(get(id)!.delisted).toBeUndefined()
    })
  })

  describe('Llama (Meta) aliases', () => {
    it('has llama alias', () => {
      expect(ALIASES['llama']).toBe('meta-llama/llama-4-maverick')
    })

    it('has llama-4 alias', () => {
      expect(ALIASES['llama-4']).toBe('meta-llama/llama-4-maverick')
    })

    it('has llama-70b alias', () => {
      expect(ALIASES['llama-70b']).toBe('meta-llama/llama-3.3-70b-instruct')
    })

    it('llama aliases point to meta-llama provider', () => {
      expect(ALIASES['llama']).toContain('meta-llama/')
      expect(ALIASES['llama-4']).toContain('meta-llama/')
      expect(ALIASES['llama-70b']).toContain('meta-llama/')
    })
  })

  describe('DeepSeek aliases', () => {
    it('has deepseek alias', () => {
      expect(ALIASES['deepseek']).toBe('deepseek/deepseek-chat')
    })

    it('deepseek aliases point to deepseek provider', () => {
      expect(ALIASES['deepseek']).toContain('deepseek/')
      expect(ALIASES['r1']).toContain('deepseek/')
    })
  })

  describe('Mistral aliases', () => {
    it('mistral aliases point to mistralai provider', () => {
      expect(ALIASES['mistral']).toContain('mistralai/')
      expect(ALIASES['codestral']).toContain('mistralai/')
    })
  })

  describe('Qwen aliases', () => {
    it('qwen alias points to qwen provider', () => {
      expect(ALIASES['qwen']).toContain('qwen/')
    })
  })

  describe('Grok (X.AI) aliases', () => {
    it('grok alias points to x-ai provider', () => {
      expect(ALIASES['grok']).toContain('x-ai/')
    })
  })

  describe('Perplexity aliases', () => {
    it('has sonar alias', () => {
      expect(ALIASES['sonar']).toBe('perplexity/sonar-pro')
    })

    it('sonar alias points to perplexity provider', () => {
      expect(ALIASES['sonar']).toContain('perplexity/')
    })
  })

  describe('alias uniqueness', () => {
    it('has no duplicate keys', () => {
      const keys = Object.keys(ALIASES)
      const uniqueKeys = new Set(keys)
      expect(keys.length).toBe(uniqueKeys.size)
    })

    it('has unique lowercase keys', () => {
      const lowerKeys = Object.keys(ALIASES).map((k) => k.toLowerCase())
      const uniqueLowerKeys = new Set(lowerKeys)
      expect(lowerKeys.length).toBe(uniqueLowerKeys.size)
    })
  })

  describe('alias conventions', () => {
    it('uses lowercase keys', () => {
      for (const key of Object.keys(ALIASES)) {
        expect(key).toBe(key.toLowerCase())
      }
    })

    it('uses lowercase provider names in values', () => {
      for (const value of Object.values(ALIASES)) {
        const provider = value.split('/')[0]
        expect(provider).toBe(provider.toLowerCase())
      }
    })

    it('uses kebab-case or lowercase for model names', () => {
      for (const value of Object.values(ALIASES)) {
        const modelName = value.split('/')[1]
        // Model names should not have uppercase letters or spaces
        expect(modelName).not.toMatch(/[A-Z]/)
        expect(modelName).not.toContain(' ')
      }
    })
  })

  describe('provider coverage', () => {
    it('covers major AI providers', () => {
      const providers = new Set(Object.values(ALIASES).map((v) => v.split('/')[0]))

      expect(providers.has('anthropic')).toBe(true)
      expect(providers.has('openai')).toBe(true)
      expect(providers.has('google')).toBe(true)
      expect(providers.has('meta-llama')).toBe(true)
    })

    it('has multiple aliases per major provider', () => {
      const providerCounts: Record<string, number> = {}

      for (const value of Object.values(ALIASES)) {
        const provider = value.split('/')[0]
        providerCounts[provider] = (providerCounts[provider] || 0) + 1
      }

      // Major providers should have multiple aliases
      expect(providerCounts['anthropic']).toBeGreaterThanOrEqual(3)
      expect(providerCounts['openai']).toBeGreaterThanOrEqual(5)
      expect(providerCounts['google']).toBeGreaterThanOrEqual(3)
    })
  })

  describe('README documentation alignment', () => {
    it('matches the table in the README', () => {
      const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
      const [, table = ''] = /## Supported Aliases\n([^#]+)/.exec(readme) ?? []
      const rows = table.split('\n').flatMap((line): Array<[string, string]> => {
        const [names = [], [id] = []] = line
          .split('|')
          .slice(1, 3)
          .map((cell) => [...cell.matchAll(/`([^`]+)`/g)].map(([, name]) => name!))
        return id ? names.map((name) => [name, id]) : []
      })
      expect(rows.length).toBeGreaterThanOrEqual(20)
      for (const [name, id] of rows) expect(ALIASES[name], name).toBe(id)
    })
  })

  describe('alias count', () => {
    it('has reasonable number of aliases', () => {
      const count = Object.keys(ALIASES).length
      expect(count).toBeGreaterThanOrEqual(20)
      expect(count).toBeLessThanOrEqual(100)
    })
  })
})
