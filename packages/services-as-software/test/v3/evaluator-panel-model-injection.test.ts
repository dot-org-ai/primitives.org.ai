/**
 * Cluster-5 follow-up — EvaluatorPanel model-injection point.
 *
 * The Phase B harness needs the panel's LLM calls to flow through a
 * `wrapForV3(model, { cache, budget, trace })`-wrapped LanguageModelV3 so
 * cache/budget/trace observability hooks bind to the panel's own
 * `generateObject` invocations rather than relying on process-wide env-gated
 * middleware.
 *
 * These tests pin the resolution-order contract:
 *
 *   per-persona modelHint  >  per-call override  >  panel-level default  >
 *   string-name fallback
 *
 * Tests use a hand-rolled `LanguageModelV3` stub that records every
 * `doGenerate` invocation and returns a verdict-shaped JSON payload so
 * `Output.object` parsing succeeds end-to-end.
 */

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import type * as AiFunctions from 'ai-functions'
import { generateObject, type LanguageModelV3 } from 'ai-functions'

import { EvaluatorPanel, type AgenticPersona } from '../../src/v3/evaluator-panel.js'
import { Personas } from '../../src/v3/personas.js'

// Aliases resolve to real providers. Record the requested model without calling one.
vi.mock('ai-functions', async (importOriginal) => {
  const actual = await importOriginal<typeof AiFunctions>()
  return { ...actual, generateObject: vi.fn(actual.generateObject) }
})

// ============================================================================
// Stub LanguageModelV3 — records calls, returns a verdict-shaped JSON payload.
// ============================================================================

interface RecordingV3Stub extends LanguageModelV3 {
  /** Recorded `doGenerate` invocations (one entry per call). */
  calls: Array<{ promptText: string }>
}

/**
 * Build a `LanguageModelV3` whose `doGenerate` records the prompt and returns
 * a `{ verdict, rationale }` JSON payload that `Output.object` can parse.
 *
 * Each stub carries a unique `modelId` / `provider` pair so tests can assert
 * which stub a panel call routed to.
 */
function makeRecordingStub(opts: {
  provider: string
  modelId: string
  verdict?: 'approve' | 'reject'
  rationale?: string
}): RecordingV3Stub {
  const calls: Array<{ promptText: string }> = []
  const verdict = opts.verdict ?? 'approve'
  const rationale = opts.rationale ?? `${opts.modelId} stub response`
  const stub: LanguageModelV3 = {
    specificationVersion: 'v3',
    provider: opts.provider,
    modelId: opts.modelId,
    supportedUrls: {},
    async doGenerate(options) {
      // Flatten the prompt into a single text blob for assertion convenience.
      const promptText = JSON.stringify(options.prompt)
      calls.push({ promptText })
      const json = JSON.stringify({ verdict, rationale })
      return {
        content: [{ type: 'text', text: json }],
        // LanguageModelV3 FinishReason is { unified, raw } — NOT a bare string.
        finishReason: { unified: 'stop' as const, raw: 'stop' },
        usage: {
          inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 20, text: 20, reasoning: 0 },
        },
        warnings: [],
      }
    },
    async doStream() {
      throw new Error('doStream not used in EvaluatorPanel tests')
    },
  }
  return Object.assign(stub, { calls })
}

// ============================================================================
// Personas — minimal advisory personas so panel run doesn't hard-block.
// ============================================================================

function makePersona(name: string, extraConfig: Record<string, unknown> = {}): AgenticPersona {
  return {
    name,
    persona: `You are reviewer ${name}.`,
    signOff: 'advisory',
    config: { archetype: 'pedantic', domain: 'test', ...extraConfig },
  }
}

// ============================================================================
// Tests
// ============================================================================

describe('EvaluatorPanel — signOffPolicy', () => {
  it("refuses 'weighted', because personas have no weights", () => {
    const spec = {
      $id: 'panel:weighted',
      personas: [makePersona('p1')],
      signOffPolicy: 'weighted' as 'majority',
      iterationPolicy: { maxRounds: 1, onMaxRoundsExceeded: 'escalate' as const },
    }
    expect(() => EvaluatorPanel.define(spec)).toThrow(/"weighted" is not supported/)
  })
})

describe('EvaluatorPanel — cost', () => {
  it.each([
    ['parallel-multi-call', 0.5],
    ['aggregate-single-call', 0.25],
  ] as const)(
    'is what the provider charged for each call in the mode %s',
    async (mode, costUsd) => {
      const providerMetadata = { openrouter: { usage: { cost: 0.25, isByok: false } } }
      const approve = { verdict: 'approve', rationale: 'Good' }
      const object = mode === 'parallel-multi-call' ? approve : { p1: approve, p2: approve }
      const usage = { inputTokens: 1_000_000, outputTokens: 1_000_000 }
      const reply = async () => ({ object, usage, providerMetadata })
      for (let calls = costUsd / 0.25; calls > 0; calls--) {
        vi.mocked(generateObject).mockImplementationOnce(reply as never)
      }
      const panel = EvaluatorPanel.define({
        $id: `panel:charged-${mode}`,
        personas: [makePersona('p1'), makePersona('p2')],
        signOffPolicy: 'all-approve',
        iterationPolicy: { maxRounds: 1, onMaxRoundsExceeded: 'auto-fail' },
        mode,
        model: 'z-ai/glm-5.3',
      })
      const verdict = await panel.run({ artifact: 'hello' })
      expect(verdict.costUsd).toBe(costUsd)
      expect(verdict).not.toHaveProperty('estimated')
    }
  )

  it.each(['parallel-multi-call', 'aggregate-single-call'] as const)(
    'is marked as a guess when a call in the mode %s reports no tokens',
    async (mode) => {
      const approve = { verdict: 'approve', rationale: 'Good' }
      const object = mode === 'parallel-multi-call' ? approve : { p1: approve }
      vi.mocked(generateObject).mockImplementationOnce((async () => ({ object })) as never)
      const panel = EvaluatorPanel.define({
        $id: `panel:guessed-${mode}`,
        personas: [makePersona('p1')],
        signOffPolicy: 'all-approve',
        iterationPolicy: { maxRounds: 1, onMaxRoundsExceeded: 'auto-fail' },
        mode,
        model: 'sonnet',
      })
      expect(await panel.run({ artifact: 'hello' })).toMatchObject({ estimated: true })
    }
  )
})

describe('EvaluatorPanel — panel-level model injection', () => {
  it('uses the panel-level model for all internal LLM calls when supplied', async () => {
    const stub = makeRecordingStub({ provider: 'test', modelId: 'panel-default' })
    const panel = EvaluatorPanel.define({
      $id: 'panel:model-injection-default',
      personas: [makePersona('p1'), makePersona('p2')],
      signOffPolicy: 'all-approve',
      iterationPolicy: { maxRounds: 1, onMaxRoundsExceeded: 'auto-fail' },
      mode: 'parallel-multi-call',
      model: stub,
    })

    const verdict = await panel.run({ artifact: 'hello' })

    expect(stub.calls.length).toBe(2) // one call per persona
    expect(verdict.verdict).toBe('all-approved')
    expect(verdict.approvals).toHaveLength(2)
  })

  it('per-call override on `panel.run` wins over the panel-level default', async () => {
    const panelDefault = makeRecordingStub({ provider: 'test', modelId: 'panel-default' })
    const callOverride = makeRecordingStub({ provider: 'test', modelId: 'call-override' })
    const panel = EvaluatorPanel.define({
      $id: 'panel:model-injection-override',
      personas: [makePersona('p1'), makePersona('p2')],
      signOffPolicy: 'all-approve',
      iterationPolicy: { maxRounds: 1, onMaxRoundsExceeded: 'auto-fail' },
      mode: 'parallel-multi-call',
      model: panelDefault,
    })

    await panel.run({ artifact: 'hello' }, { model: callOverride })

    expect(callOverride.calls.length).toBe(2)
    expect(panelDefault.calls.length).toBe(0)
  })

  it('falls back to string-name resolution when no model is provided at either layer', async () => {
    // No `model` on define and no `model` on run() — the panel must NOT throw
    // in a way that requires a real model object. Round-7's existing path
    // routes to ai-providers via the string `'sonnet'` resolver.
    //
    // We can't actually exercise the network here, so we assert structural
    // behaviour: defining a panel WITHOUT `model` produces a panel whose
    // `model` is undefined, preserving the legacy resolution path. The
    // generative call itself is not exercised.
    const panel = EvaluatorPanel.define({
      $id: 'panel:model-injection-fallback',
      personas: [makePersona('p1')],
      signOffPolicy: 'all-approve',
      iterationPolicy: { maxRounds: 1, onMaxRoundsExceeded: 'auto-fail' },
      mode: 'parallel-multi-call',
    })
    // Panel surface stays compatible — no `model` property is required.
    expect(panel.$id).toBe('panel:model-injection-fallback')
    expect(panel.personas).toHaveLength(1)
    // Resolved model surface is undefined when no injection happened.
    expect((panel as { model?: unknown }).model).toBeUndefined()
  })

  it('per-persona modelHint (when present) overrides the panel-level model for that persona', async () => {
    const panelDefault = makeRecordingStub({ provider: 'test', modelId: 'panel-default' })
    // Persona p1 carries a `modelHint`; persona p2 does not. The modelHint
    // is a string alias resolved via ai-providers, which would try to hit a
    // real provider — we don't want that in unit tests. Instead, we run the
    // panel and accept that p1's call may throw (no API key); we then assert
    // that the panel-default stub was hit for p2 only (proving p1 did NOT
    // route to it). This is the routing-decision assertion: per-persona
    // modelHint trumps the panel-level injected model.
    const panel = EvaluatorPanel.define({
      $id: 'panel:model-injection-persona-hint',
      personas: [Personas.pedantic({ domain: 'p1', modelHint: 'opus' }), makePersona('p2')],
      signOffPolicy: 'all-approve',
      iterationPolicy: { maxRounds: 1, onMaxRoundsExceeded: 'auto-fail' },
      mode: 'parallel-multi-call',
      model: panelDefault,
    })

    // Promise.all fail-fasts; p2's call may or may not have completed before
    // p1's failure short-circuits the run. The routing assertion still holds:
    // the injected stub was NOT routed to for p1 (it carries modelHint).
    // Since Promise.all kicks off all promises synchronously, p2's
    // doGenerate is invoked even if p1 throws first.
    await panel.run({ artifact: 'hello' }).catch(() => {
      // p1's modelHint=`'opus'` resolves to a real Anthropic model and the
      // test environment has no ANTHROPIC_API_KEY; that throw is expected.
    })

    // Strongest invariant: the panel-default stub was hit AT MOST ONCE
    // (only for p2). It was NOT used for p1's call — proving the
    // resolution order: modelHint > panel-level model.
    expect(panelDefault.calls.length).toBeLessThanOrEqual(1)
    // And the persona prompt that DID route through the stub belonged to
    // p2 (the persona without a modelHint), confirming routing direction.
    if (panelDefault.calls.length === 1) {
      expect(panelDefault.calls[0]?.promptText).toContain('p2')
    }
  })
})

describe('EvaluatorPanel — aggregate-single-call model', () => {
  const generate = vi.mocked(generateObject)
  const approve = { verdict: 'approve', rationale: 'OK' }
  const spec = {
    $id: 'panel:aggregate',
    personas: [makePersona('p1', { modelHint: 'opus' }), makePersona('p2', { modelHint: 'haiku' })],
    signOffPolicy: 'all-approve' as const,
    iterationPolicy: { maxRounds: 1, onMaxRoundsExceeded: 'auto-fail' as const },
    mode: 'aggregate-single-call' as const,
  }

  beforeEach(() => {
    generate.mockClear()
    generate.mockResolvedValue({
      object: { p1: approve, p2: approve },
      usage: { inputTokens: 1_000_000, outputTokens: 0 },
    } as never)
  })
  afterEach(() => generate.mockReset())

  it('requires a panel-level model, since persona hints cannot apply to one call', () => {
    expect(() => EvaluatorPanel.define(spec)).toThrow(/modelHint.*aggregate-single-call/)
    for (const modelHint of ['', ' ']) {
      expect(() => EvaluatorPanel.define({ ...spec, modelHint })).toThrow(/modelHint/)
    }
    expect(() => EvaluatorPanel.define({ ...spec, mode: 'parallel-multi-call' })).not.toThrow()
  })

  it('makes one call on the panel hint and prices it at that model', async () => {
    const run = async (modelHint: string) => {
      generate.mockClear()
      const panel = EvaluatorPanel.define({ ...spec, modelHint })
      expect(panel.modelHint).toBe(modelHint)
      const verdict = await panel.run('artifact')
      expect(generate).toHaveBeenCalledTimes(1)
      expect(generate).toHaveBeenCalledWith(expect.objectContaining({ model: modelHint }))
      expect(verdict.verdict).toBe('all-approved')
      return verdict.costUsd
    }
    expect(await run('opus')).toBeGreaterThan(await run('haiku'))
  })

  it('prefers a per-call model, then the panel model, over the hint', async () => {
    const model = makeRecordingStub({ provider: 'test', modelId: 'panel' })
    const override = makeRecordingStub({ provider: 'test', modelId: 'call' })
    const panel = EvaluatorPanel.define({ ...spec, model, modelHint: 'opus' })
    await panel.run('artifact')
    await panel.run('artifact', { model: override })
    expect(generate.mock.calls.map(([options]) => options.model)).toEqual([model, override])
    expect(() => EvaluatorPanel.define({ ...spec, model })).not.toThrow()
  })

  it('uses the panel hint for parallel personas without their own', async () => {
    generate.mockResolvedValue({ object: approve, usage: {} } as never)
    const panel = EvaluatorPanel.define({
      ...spec,
      mode: 'parallel-multi-call',
      modelHint: 'haiku',
      personas: [makePersona('p1', { modelHint: 'opus' }), makePersona('p2')],
    })
    await panel.run('artifact')
    expect(generate.mock.calls.map(([options]) => options.model)).toEqual(['opus', 'haiku'])
  })
})
