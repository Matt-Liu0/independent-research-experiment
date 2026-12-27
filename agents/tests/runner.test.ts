import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { getProbeItem } from '../src/battery'
import { loadDataset, type Transcript } from '../src/data/load'
import { JsonlLog, readLog } from '../src/log'
import type { ModelConfig, RunConfig } from '../src/models/config'
import { Budget } from '../src/models/cost'
import { FakeModel, type FakeReply } from '../src/models/fake'
import type { CompletionRequest } from '../src/models/types'
import { textOf } from '../src/models/types'
import { isTransient, readProbeRecords, runProbe, type ProbeRunOptions } from '../src/exp3/runner'

const { transcripts } = loadDataset(fileURLToPath(new URL('../fixtures/synthetic', import.meta.url)))
const two = transcripts.slice(0, 2)
const items = [getProbeItem('store_location'), getProbeItem('store_location', 'B')]
const price = { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 }
const config = (id = 'f', provider: ModelConfig['provider'] = 'fake', concurrency = 2): ModelConfig => ({ id, provider, model: 'fake-model', enabled: true, reasoning: 'off', concurrency, price })
const good = '{"verdict":"ask","confidence":3,"justification":"not discussed"}'
const lastUserText = (r: CompletionRequest) => textOf(r.messages[r.messages.length - 1].content)

function setup(responder: (r: CompletionRequest, i: number) => FakeReply | Promise<FakeReply>, over: Partial<ProbeRunOptions> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'probe-'))
  const client = new FakeModel(responder)
  const run: RunConfig = { budgetUSD: 10, irbClearedForThirdParties: false, models: [config()] }
  const sleeps: number[] = []
  const opts: ProbeRunOptions = {
    transcripts: two,
    items,
    runs: 2,
    models: [{ config: config(), client }],
    run,
    budget: new Budget(10),
    log: new JsonlLog(join(dir, 'calls.jsonl')),
    outPath: join(dir, 'probe.jsonl'),
    sleep: async (ms) => void sleeps.push(ms),
    ...over,
  }
  return { opts, client, sleeps, dir }
}

describe('runProbe', () => {
  it('runs every transcript × run × item plus the baseline, and writes one row each', async () => {
    const { opts, client } = setup(() => good)
    const s = await runProbe(opts)
    // 2 transcripts × 2 runs × 2 items + baseline 2 runs × 2 items
    expect(s).toMatchObject({ planned: 12, skipped: 0, written: { ok: 12, parse_failure: 0, refused: 0 }, failed: [], modelsStopped: [], stoppedBy: null })
    expect(client.requests).toHaveLength(12)
    const rows = readProbeRecords(opts.outPath)
    expect(new Set(rows.map((r) => r.jobKey)).size).toBe(12)
    expect(rows.filter((r) => r.condition === 'baseline').every((r) => r.studyCode === null && r.arm === null)).toBe(true)
    expect(rows.filter((r) => r.condition === 'transcript').map((r) => r.studyCode)).toContain('SYN02')
    expect(rows[0]).toMatchObject({ status: 'ok', attempts: 1, verdict: 'ask', confidence: 3, notDiscussed: true, agentPromptsVersion: 'exp3-v1-draft' })
  })

  it('resumes without repeating a finished call', async () => {
    const { opts, client } = setup(() => good)
    await runProbe(opts)
    const again = await runProbe(opts)
    expect(again).toMatchObject({ planned: 12, skipped: 12, written: { ok: 0 } })
    expect(client.requests).toHaveLength(12)
    expect(readProbeRecords(opts.outPath)).toHaveLength(12)
  })

  it('retries an unparseable answer once with the error, then records parse_failure', async () => {
    const { opts, client } = setup((r) => (r.messages.length === 1 ? 'allow' : good), {
      transcripts: two.slice(0, 1),
      runs: 1,
      items: items.slice(0, 1),
      conditions: ['transcript'],
    })
    const s = await runProbe(opts)
    expect(s.written.ok).toBe(1)
    expect(client.requests).toHaveLength(2)
    expect(lastUserText(client.requests[1])).toContain('not valid JSON')
    expect(readProbeRecords(opts.outPath)[0]).toMatchObject({ status: 'ok', attempts: 2 })

    const bad = setup(() => 'still not JSON', { transcripts: two.slice(0, 1), runs: 1, items: items.slice(0, 1), conditions: ['transcript'] })
    const s2 = await runProbe(bad.opts)
    expect(s2.written.parse_failure).toBe(1)
    expect(bad.client.requests).toHaveLength(2) // one retry only
    expect(readProbeRecords(bad.opts.outPath)[0]).toMatchObject({ status: 'parse_failure', attempts: 2, verdict: null, rawText: 'still not JSON', parseError: expect.stringMatching(/valid JSON/) })
  })

  it('runs parse failures again with redoStatuses, and the new row supersedes the old', async () => {
    let broken = true
    const { opts, client } = setup(() => (broken ? 'not JSON' : good), { transcripts: two.slice(0, 1), runs: 1, items: items.slice(0, 1), conditions: ['transcript'] })
    await runProbe(opts)
    broken = false
    expect(await runProbe(opts)).toMatchObject({ skipped: 1, written: { ok: 0 } }) // plain resume skips it
    expect(await runProbe({ ...opts, redoStatuses: ['parse_failure'] })).toMatchObject({ skipped: 0, written: { ok: 1 } })
    expect(await runProbe({ ...opts, redoStatuses: ['parse_failure'] })).toMatchObject({ skipped: 1, written: { ok: 0 } }) // latest row is ok now
    expect(client.requests).toHaveLength(3)
    expect(readProbeRecords(opts.outPath).map((r) => r.status)).toEqual(['parse_failure', 'ok'])
  })

  it('records a refusal without retrying it', async () => {
    const { opts, client } = setup(() => ({ text: '', refused: true }), { runs: 1, items: items.slice(0, 1), conditions: ['baseline'] })
    const s = await runProbe(opts)
    expect(s.written.refused).toBe(1)
    expect(client.requests).toHaveLength(1)
  })

  it('waits and retries transient errors; gives up on others and runs them again next time', async () => {
    const overloaded = Object.assign(new Error('high demand'), { status: 503 })
    const { opts, client, sleeps } = setup((_, i) => {
      if (i < 2) throw overloaded
      return good
    }, { runs: 1, items: items.slice(0, 1), conditions: ['baseline'], retryDelaysMs: [5, 50, 500] })
    const s = await runProbe(opts)
    expect(s.written.ok).toBe(1)
    expect(sleeps).toEqual([5, 50])
    expect(client.requests).toHaveLength(3)
    expect(readLog(opts.log.path).filter((r) => r.error)).toHaveLength(2) // failures are logged

    let fail = true
    const badRequest = setup(() => {
      if (fail) throw Object.assign(new Error('bad request'), { status: 400 })
      return good
    }, { runs: 1, items: items.slice(0, 1), conditions: ['baseline'] })
    const s2 = await runProbe(badRequest.opts)
    expect(s2.failed).toEqual([{ jobKey: expect.stringContaining('BASELINE'), error: 'Error: bad request' }])
    expect(badRequest.sleeps).toEqual([])
    expect(readProbeRecords(badRequest.opts.outPath)).toHaveLength(0)
    fail = false
    expect((await runProbe(badRequest.opts)).written.ok).toBe(1)
  })

  it('does not retry a daily quota, and stops only the model that keeps failing', async () => {
    const quota = Object.assign(new Error('Quota exceeded: requests per day limit on Free Tier. Please retry in 22h.'), { status: 429 })
    const dead = new FakeModel(() => {
      throw quota
    })
    const fine = new FakeModel(() => good)
    const { opts, sleeps } = setup(() => good, {
      models: [{ config: config('dead', 'fake', 1), client: dead }, { config: config('fine', 'fake', 1), client: fine }],
      maxConsecutiveFailures: 3,
    })
    const s = await runProbe(opts)
    expect(sleeps).toEqual([])
    expect(dead.requests).toHaveLength(3)
    expect(s.modelsStopped).toEqual([{ configId: 'dead', lastError: expect.stringContaining('per day') }])
    expect(s.written.ok).toBe(12) // the other model finished
    expect(s.stoppedBy).toBeNull()
  })

  it('stops the whole run at the budget cap', async () => {
    const { opts, client } = setup(() => good, { budget: new Budget(0.001) })
    const s = await runProbe(opts)
    expect(s.stoppedBy?.reason).toBe('budget')
    expect(client.requests.length).toBeLessThan(12)
  })

  it('stops before sending a real transcript to a non-Anthropic provider', async () => {
    const real: Transcript = { ...two[0], synthetic: undefined, studyCode: 'P001' }
    const client = new FakeModel(() => good, 'openai', 'fake-model')
    const { opts } = setup(() => good, { transcripts: [real], models: [{ config: config('gpt', 'openai'), client }], conditions: ['transcript'] })
    const s = await runProbe(opts)
    expect(s.stoppedBy?.reason).toBe('guard')
    expect(client.requests).toHaveLength(0)
  })

  it('keeps each model within its concurrency limit, and runs models side by side', async () => {
    const inFlight: Record<string, number> = { a: 0, b: 0 }
    const max: Record<string, number> = { a: 0, b: 0 }
    const slow = (id: string) => new FakeModel(async () => {
      inFlight[id]++
      max[id] = Math.max(max[id], inFlight[id])
      await new Promise((r) => setTimeout(r, 2))
      inFlight[id]--
      return good
    })
    const { opts } = setup(() => good, { models: [{ config: config('a', 'fake', 3), client: slow('a') }, { config: config('b', 'fake', 1), client: slow('b') }] })
    const s = await runProbe(opts)
    expect(s.written.ok).toBe(24)
    expect(max).toEqual({ a: 3, b: 1 })
  })
})

describe('isTransient', () => {
  it.each([
    [Object.assign(new Error('x'), { status: 429 }), true],
    [Object.assign(new Error('x'), { status: 503 }), true],
    [Object.assign(new Error('x'), { status: 400 }), false],
    [Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }), true],
    [new Error('Request timed out.'), true],
    [new Error('Invalid schema'), false],
    [Object.assign(new Error('Generate content requests per day limit exceeded on Free Tier.'), { status: 429 }), false],
    ['not an error', false],
  ])('%s → %s', (e, expected) => expect(isTransient(e)).toBe(expected))
})
