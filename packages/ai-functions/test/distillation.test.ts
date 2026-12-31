import { describe, expect, it, vi } from 'vitest'
import {
  createDistillationGate,
  DistillationGate,
  estimateOutcomeCost,
  type DistillationTransitionEvent,
} from '../src/distillation.js'
import * as main from '../src/index.js'

describe('DistillationGate (agentic → code cascade)', () => {
  it('is exported from both main entry and subpath', () => {
    expect(main.DistillationGate).toBe(DistillationGate)
    expect(main.createDistillationGate).toBe(createDistillationGate)
    expect(main.estimateOutcomeCost).toBe(estimateOutcomeCost)
  })

  it('stays agentic below minSamples or below 0.95 passRate, then promotes at >= 0.95', () => {
    const transitions: DistillationTransitionEvent[] = []
    const gate = createDistillationGate({
      id: 'invoice-parser',
      minSamples: 20,
      promoteThreshold: 0.95,
      demoteThreshold: 0.9,
      onTransition: (e) => transitions.push(e),
    })

    // 19 passes: still below minSamples=20
    for (let i = 0; i < 19; i++) {
      gate.recordOutcome({ stage: 'agentic', passed: true, costUsd: 0.02, latencyMs: 500 })
    }
    expect(gate.stage).toBe('agentic')
    expect(gate.shouldUseCode()).toBe(false)

    // 20th sample fails -> 19/20 = 0.95! Wait: exact 0.95 promotes!
    // Let's first test 18/20 = 0.90 stays agentic with a fresh gate
    const gateBelow = createDistillationGate({ minSamples: 20 })
    for (let i = 0; i < 18; i++) {
      gateBelow.recordOutcome({ stage: 'agentic', passed: true, costUsd: 0.02, latencyMs: 500 })
    }
    for (let i = 0; i < 2; i++) {
      gateBelow.recordOutcome({ stage: 'agentic', passed: false, costUsd: 0.02, latencyMs: 500 })
    }
    expect(gateBelow.getStatus().agentic.passRate).toBeCloseTo(0.9, 10)
    expect(gateBelow.stage).toBe('agentic')

    // 20th sample is a failure: 19/20 = 0.95 -> strictly meets >= 0.95 -> PROMOTES
    const status = gate.recordOutcome({
      stage: 'agentic',
      passed: false,
      costUsd: 0.02,
      latencyMs: 500,
    })
    expect(status.agentic.sampleCount).toBe(20)
    expect(status.agentic.passRate).toBe(0.95)
    expect(status.stage).toBe('code')
    expect(status.promoted).toBe(true)
    expect(status.promotions).toBe(1)
    expect(transitions).toHaveLength(1)
    expect(transitions[0]?.from).toBe('agentic')
    expect(transitions[0]?.to).toBe('code')
    // usdPerOutcome = (20 * 0.02) / 19 accepted outcomes
    expect(status.agentic.usdPerOutcome).toBeCloseTo(0.4 / 19, 10)
  })

  it('auto-demotes back to agentic when post-promotion pass rate drops below demoteThreshold', () => {
    const gate = createDistillationGate({
      minSamples: 20,
      promoteThreshold: 0.95,
      demoteThreshold: 0.9,
      minDemoteSamples: 5,
    })

    for (let i = 0; i < 20; i++) {
      gate.recordOutcome({ stage: 'agentic', passed: true, costUsd: 0.01, latencyMs: 400 })
    }
    expect(gate.stage).toBe('code')

    // 4 passes + 1 fail = 4/5 = 0.80 < 0.90 -> demotes
    for (let i = 0; i < 4; i++) {
      gate.recordOutcome({ stage: 'code', passed: true, costUsd: 0.0001, latencyMs: 2 })
    }
    expect(gate.stage).toBe('code')

    const after = gate.recordOutcome({
      stage: 'code',
      passed: false,
      costUsd: 0.0001,
      latencyMs: 2,
    })
    expect(after.stage).toBe('agentic')
    expect(after.demotions).toBe(1)
    expect(after.code.passRate).toBe(0.8)
    // Agentic window reset to prevent flapping on a single pass
    expect(after.agentic.sampleCount).toBe(0)
  })

  it('executes agentic -> promotes to code -> falls back & demotes when code throws', async () => {
    const gate = createDistillationGate({
      minSamples: 20,
      promoteThreshold: 0.95,
      demoteThreshold: 0.9,
    })

    const codeFn = vi.fn(async (n: number) => {
      if (n < 0) throw new Error('negative unsupported')
      return n * 2
    })
    const agenticFn = vi.fn(async (n: number) => {
      await new Promise((r) => setTimeout(r, 1))
      return n * 2
    })
    const evaluate = (out: number, input: number) => out === input * 2
    const estimateCostUsd = (stage: 'agentic' | 'code') => (stage === 'agentic' ? 0.01 : 0.00005)

    // First 20 calls run agentic and converge
    for (let i = 1; i <= 20; i++) {
      const res = await gate.execute(i, { code: codeFn, agentic: agenticFn, evaluate, estimateCostUsd })
      expect(res.stage).toBe('agentic')
      expect(res.fellBack).toBe(false)
    }
    expect(codeFn).not.toHaveBeenCalled()
    expect(agenticFn).toHaveBeenCalledTimes(20)
    expect(gate.stage).toBe('code')

    // Next 5 valid calls run on distilled code
    for (let i = 1; i <= 5; i++) {
      const res = await gate.execute(i, { code: codeFn, agentic: agenticFn, evaluate, estimateCostUsd })
      expect(res.stage).toBe('code')
      expect(res.fellBack).toBe(false)
      expect(res.output).toBe(i * 2)
    }
    expect(codeFn).toHaveBeenCalledTimes(5)
    expect(agenticFn).toHaveBeenCalledTimes(20)

    const beforeCrash = gate.getStatus()
    expect(beforeCrash.savings.costReductionRatio).toBeCloseTo(0.995, 5)
    expect(beforeCrash.savings.usdPerOutcomeDelta).toBeCloseTo(0.00995, 5)
    expect(beforeCrash.savings.latencyMsDelta).toBeGreaterThan(0)

    // Code throws -> auto-demotes and falls back seamlessly to agentic
    const fallback = await gate.execute(-3, {
      code: codeFn,
      agentic: agenticFn,
      evaluate,
      estimateCostUsd,
    })
    expect(fallback.output).toBe(-6)
    expect(fallback.stage).toBe('agentic')
    expect(fallback.fellBack).toBe(true)
    expect(fallback.fallbackError).toBeInstanceOf(Error)
    expect(gate.stage).toBe('agentic')
    expect(gate.getStatus().demotions).toBe(1)
  })

  it('bounds sliding window accurately with O(1) ring buffer', () => {
    const gate = createDistillationGate({
      minSamples: 5,
      windowSize: 5,
      promoteThreshold: 0.95,
    })

    // 1 fail followed by 4 passes = 4/5 = 0.80 -> stays agentic
    gate.recordOutcome({ stage: 'agentic', passed: false, costUsd: 1, latencyMs: 100 })
    for (let i = 0; i < 4; i++) {
      gate.recordOutcome({ stage: 'agentic', passed: true, costUsd: 1, latencyMs: 100 })
    }
    expect(gate.stage).toBe('agentic')
    expect(gate.getStatus().agentic.passRate).toBe(0.8)

    // Next pass evicts the old fail -> window is 5/5 = 1.0 -> promotes!
    const status = gate.recordOutcome({ stage: 'agentic', passed: true, costUsd: 1, latencyMs: 100 })
    expect(status.agentic.sampleCount).toBe(5)
    expect(status.agentic.passRate).toBe(1)
    expect(status.stage).toBe('code')
  })

  it('validates invalid constructor options', () => {
    expect(() => new DistillationGate({ minSamples: 0 })).toThrow(RangeError)
    expect(() => new DistillationGate({ windowSize: 0 })).toThrow(RangeError)
    expect(() => new DistillationGate({ promoteThreshold: 1.5 })).toThrow(RangeError)
    expect(() => new DistillationGate({ demoteThreshold: 0.96, promoteThreshold: 0.95 })).toThrow(
      RangeError
    )
  })
})
