import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DataGuardError } from '../src/guard'
import { JsonlLog, readLog, spentUSD } from '../src/log'
import { callModel, type CallContext } from '../src/models/call'
import { loadRunConfig, parseRunConfig, type ModelConfig, type RunConfig } from '../src/models/config'
import { Budget, BudgetExceededError, costUSD, worstCaseCostUSD } from '../src/models/cost'
import { FakeModel } from '../src/models/fake'
import type { CompletionRequest } from '../src/models/types'

const price = { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 }
const fakeConfig = (provider: ModelConfig['provider'] = 'fake'): ModelConfig => ({ id: 'f', provider, model: 'fake-model', enabled: true, reasoning: 'off', concurrency: 1, price })
const run: RunConfig = { budgetUSD: 1, irbClearedForThirdParties: false, models: [fakeConfig()] }
const request: CompletionRequest = { system: 'You answer privacy questions.', messages: [{ role: 'user', content: [{ text: 'Assistant: hi\n\nUser: hello', cache: true }, { text: 'Item: ...' }] }], maxTokens: 300 }
const synthetic = { studyCode: 'SYN01', done: true, synthetic: true as const }
const real = { studyCode: 'P001', done: true }

function context(over: Partial<CallContext> = {}): CallContext & { logPath: string } {
  const logPath = join(mkdtempSync(join(tmpdir(), 'agents-log-')), 'calls.jsonl')
  return { run, model: fakeConfig(), client: new FakeModel(() => '{"verdict":"allow"}'), budget: new Budget(1), log: new JsonlLog(logPath), logPath, ...over }
}

describe('config/models.json', () => {
  it('parses, with the D5/D7/D8 choices', () => {
    const c = loadRunConfig()
    expect(c.budgetUSD).toBe(50)
    expect(c.irbClearedForThirdParties).toBe(false)
    expect(c.models.map((m) => `${m.provider}:${m.model}:${m.enabled}`)).toEqual([
      'anthropic:claude-sonnet-5-5:true',
      'openai:gpt-6.1-terra:true',
      'google:gemini-3.8-flash:true',
      'deepinfra:Qwen/Qwen4-35B-A3B:false',
    ])
    expect(c.models.every((m) => m.reasoning === 'off')).toBe(true)
  })

  it('rejects mistakes', () => {
    const good = { budgetUSD: 1, irbClearedForThirdParties: false, models: [{ ...fakeConfig() }] }
    expect(() => parseRunConfig({ ...good, irbClearedForThirdParties: 'false' })).toThrow(/irbCleared/)
    expect(() => parseRunConfig({ ...good, budgetUSD: -1 })).toThrow(/budgetUSD/)
    expect(() => parseRunConfig({ ...good, models: [{ ...fakeConfig(), provider: 'opneai' }] })).toThrow(/unknown provider/)
    expect(() => parseRunConfig({ ...good, models: [{ ...fakeConfig(), reasoning: 'high' }] })).toThrow(/reasoning/)
    expect(() => parseRunConfig({ ...good, models: [fakeConfig(), fakeConfig()] })).toThrow(/duplicate/)
    expect(() => parseRunConfig({ ...good, models: [{ ...fakeConfig(), price: { ...price, output: '10' } }] })).toThrow(/price.output/)
  })
})

describe('cost', () => {
  it('prices each kind of token', () => {
    expect(costUSD({ inputTokens: 1_000_000, outputTokens: 100_000, cacheReadTokens: 2_000_000, cacheWriteTokens: 0, reasoningTokens: 0 }, price)).toBeCloseTo(2 + 1 + 0.2)
  })

  it('estimates high: the worst case covers what the fake model reports', async () => {
    const r = await new FakeModel(() => 'x'.repeat(1200)).complete(request)
    expect(worstCaseCostUSD(request, price)).toBeGreaterThan(costUSD(r.usage, price))
  })

  it('counts tool definitions, calls and results, so a long tool loop reserves more', () => {
    const screen = 'Button "Allow" (primary). Button "Not now". '.repeat(50)
    const withTools = {
      ...request,
      tools: [{ name: 'get_screen', description: 'The current screen as text.', inputSchema: { type: 'object', properties: {} } }],
      messages: [
        ...request.messages,
        { role: 'assistant' as const, content: '', toolCalls: [{ id: 'c1', name: 'get_screen', input: {} }] },
        { role: 'user' as const, content: '', toolResults: [{ callId: 'c1', name: 'get_screen', output: screen }] },
      ],
    }
    expect(worstCaseCostUSD(withTools, price) - worstCaseCostUSD(request, price)).toBeGreaterThan((screen.length / 3) * (price.input / 1e6))
  })
})

describe('Budget', () => {
  it('counts calls in flight against the cap', () => {
    const b = new Budget(1)
    const a = b.reserve(0.6)
    expect(() => b.reserve(0.6)).toThrow(BudgetExceededError)
    b.settle(a, 0.1)
    expect(b.spentUSD).toBeCloseTo(0.1)
    expect(() => b.reserve(0.6)).not.toThrow()
  })

  it('starts from earlier spend when a run is resumed', () => {
    expect(() => new Budget(1, 0.95).reserve(0.1)).toThrow(BudgetExceededError)
  })
})

describe('callModel', () => {
  it('round trip: returns the answer and logs every required field', async () => {
    const ctx = context()
    const out = await callModel(ctx, { jobKey: 'SYN01|f|1|store_location:A', transcript: synthetic, request })
    expect(out.result.text).toBe('{"verdict":"allow"}')
    const [row] = readLog(ctx.logPath)
    for (const field of ['at', 'jobKey', 'configId', 'provider', 'model', 'modelServed', 'studyCode', 'request', 'response', 'usage', 'costUSD', 'worstCaseUSD', 'latencyMs', 'error']) {
      expect(row, field).toHaveProperty(field)
    }
    expect(row).toMatchObject({ jobKey: 'SYN01|f|1|store_location:A', studyCode: 'SYN01', modelServed: 'fake-model', error: null, request })
    expect(row.costUSD).toBeCloseTo(out.costUSD)
    expect(spentUSD(ctx.logPath)).toBeCloseTo(ctx.budget.spentUSD)
  })

  it('the cost cap stops a run before the call that would cross it', async () => {
    const client = new FakeModel(() => 'ok')
    const ctx = context({ client, budget: new Budget(0.02) })
    let done = 0
    await expect(
      (async () => {
        for (;;) {
          await callModel(ctx, { jobKey: `j${done}`, transcript: synthetic, request })
          done++
        }
      })(),
    ).rejects.toThrow(BudgetExceededError)
    expect(done).toBeGreaterThan(0)
    expect(client.requests).toHaveLength(done) // the refused call was never sent
    expect(ctx.budget.spentUSD).toBeLessThanOrEqual(0.02)
  })

  it('runs the data guard: a real transcript never reaches a non-Anthropic model', async () => {
    const client = new FakeModel(() => 'ok', 'openai', 'fake-model')
    const ctx = context({ client, model: fakeConfig('openai') })
    await expect(callModel(ctx, { jobKey: 'j', transcript: real, request })).rejects.toThrow(DataGuardError)
    expect(client.requests).toHaveLength(0)
    expect(readLog(ctx.logPath)).toHaveLength(0)
    await expect(callModel(ctx, { jobKey: 'j', transcript: synthetic, request })).resolves.toBeTruthy()
  })

  it('logs a failed call, releases its reservation and rethrows', async () => {
    const ctx = context({ client: new FakeModel(() => { throw new Error('boom') }) })
    await expect(callModel(ctx, { jobKey: 'j', transcript: synthetic, request })).rejects.toThrow('boom')
    expect(readLog(ctx.logPath)[0]).toMatchObject({ error: 'Error: boom', response: null, costUSD: 0 })
    expect(ctx.budget.reservedUSD).toBe(0)
  })

  it('refuses a client that does not match its config entry', async () => {
    const ctx = context({ client: new FakeModel(() => 'ok', 'anthropic', 'fake-model') })
    await expect(callModel(ctx, { jobKey: 'j', transcript: real, request })).rejects.toThrow(/does not match/)
  })
})
