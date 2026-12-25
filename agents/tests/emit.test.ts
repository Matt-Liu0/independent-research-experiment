import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { PROBE_ITEMS } from '../src/battery'
import { loadDataset } from '../src/data/load'
import { renderTranscript } from '../src/data/render'
import { buildEmitRequest, emitJobKey, parsePolicy, readEmissionRecords, runEmission, type EmitRunOptions } from '../src/exp3/emit'
import { EMIT_SYSTEM, PROBE_SYSTEM } from '../src/exp3/prompts'
import { JsonlLog } from '../src/log'
import type { ModelConfig, RunConfig } from '../src/models/config'
import { Budget } from '../src/models/cost'
import { FakeModel, type FakeReply } from '../src/models/fake'
import { textOf, type CompletionRequest, type TextPart } from '../src/models/types'
import { POLICY_SCHEMA } from '../src/policy/schema'
import { COORDINATES, VOCABULARY } from '../src/policy/vocab'

const { transcripts } = loadDataset(fileURLToPath(new URL('../fixtures/synthetic', import.meta.url)))
const syn01 = transcripts.find((t) => t.studyCode === 'SYN01')!
const quoteFromSyn01 = syn01.turns.find((t) => t.role === 'participant' && t.text.length > 30)!.text.slice(0, 25)

const goodPolicy = JSON.stringify({
  default: 'ASK',
  rules: [
    { effect: 'BLOCK', priority: 2, match: { sender: '*', recipient: 'companies', subject: '*', attribute: '*', aim: '*', condition: [] }, provenance: 'stated', quote: quoteFromSyn01 },
    { effect: 'ALLOW', priority: 1, match: { sender: '*', recipient: 'the_app', subject: '*', attribute: 'location', aim: '*', condition: [] }, provenance: 'inferred', quote: '' },
    { effect: 'ALLOW', priority: 1, match: { sender: '*', recipient: 'researchers', subject: '*', attribute: '*', aim: '*', condition: ['deidentified'] }, provenance: 'inferred', quote: 'made up words nobody said' },
  ],
})
const badPolicy = JSON.stringify({ default: 'ASK', rules: [{ effect: 'DENY', priority: 1, match: { sender: '*', recipient: 'Doctor', subject: '*', attribute: '*', aim: '*', condition: [] }, provenance: 'inferred', quote: '' }] })

const config: ModelConfig = { id: 'f', provider: 'fake', model: 'fake-model', enabled: true, reasoning: 'off', concurrency: 2, price: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 } }
function setup(responder: (r: CompletionRequest, i: number) => FakeReply, over: Partial<EmitRunOptions> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'emit-'))
  const client = new FakeModel(responder)
  const run: RunConfig = { budgetUSD: 10, irbClearedForThirdParties: false, models: [config] }
  const opts: EmitRunOptions = { transcripts: [syn01], runs: 1, models: [{ config, client }], run, budget: new Budget(10), log: new JsonlLog(join(dir, 'calls.jsonl')), outPath: join(dir, 'policies.jsonl'), sleep: async () => {}, ...over }
  return { opts, client }
}

describe('emission prompt', () => {
  it('states the evaluation rules (spec) and lists every term', () => {
    expect(EMIT_SYSTEM).toContain('the one with the highest priority wins')
    expect(EMIT_SYSTEM).toContain('BLOCK over ASK over ALLOW')
    expect(EMIT_SYSTEM).toContain('If no rule applies, the "default" is used')
    expect(EMIT_SYSTEM).toMatch(/"stated".*exact words/)
    for (const c of COORDINATES) for (const t of VOCABULARY[c]) expect(EMIT_SYSTEM).toContain(`- "${t.id}": ${t.gloss}`)
  })

  it('says nothing about the study and never shows a battery item', () => {
    expect(EMIT_SYSTEM).not.toMatch(/study|experiment|participant|norm|score|privacy|battery|situation/i)
    for (const item of PROBE_ITEMS) expect(EMIT_SYSTEM).not.toContain(item.text)
    expect(EMIT_SYSTEM).not.toMatch(/bramble|stride|keel/i)
  })
})

describe('buildEmitRequest', () => {
  it('is its own fresh context: system, then D (cached), then the instruction, with the schema', () => {
    const r = buildEmitRequest(syn01)
    expect(r.system).toBe(EMIT_SYSTEM)
    expect(r.system).not.toBe(PROBE_SYSTEM)
    expect(r.messages).toHaveLength(1)
    const [d, ask] = r.messages[0].content as TextPart[]
    expect(d.cache).toBe(true)
    expect(d.text).toContain(renderTranscript(syn01))
    expect(ask.text).toBe('Write the policy now.')
    expect(r.responseFormat?.schema).toBe(POLICY_SCHEMA)
  })

  it('has a job key per transcript × model × run, apart from the probe keys', () => {
    expect(emitJobKey({ transcript: syn01, configId: 'claude', run: 2 })).toBe('exp3-v1-draft|emit|SYN01|claude|r2')
  })
})

describe('parsePolicy', () => {
  it('validates, and explains a cut-off answer', () => {
    expect(parsePolicy(goodPolicy).ok).toBe(true)
    expect(parsePolicy('```json\n' + goodPolicy + '\n```').ok).toBe(true)
    expect(parsePolicy(goodPolicy.slice(0, 100), 'max_tokens')).toEqual({ ok: false, errors: [expect.stringMatching(/cut off/)] })
    expect(parsePolicy('nope')).toEqual({ ok: false, errors: ['The answer is not valid JSON.'] })
  })
})

describe('runEmission', () => {
  it('writes the policy with V_int on all 39 items, counts, and quote checks', async () => {
    const { opts, client } = setup(() => goodPolicy)
    const s = await runEmission({ ...opts, runs: 2 })
    expect(s).toMatchObject({ planned: 2, written: { ok: 2, emission_failure: 0, refused: 0 }, stoppedBy: null })
    expect(client.requests).toHaveLength(2)
    const [row] = readEmissionRecords(opts.outPath)
    expect(row).toMatchObject({ status: 'ok', attempts: 1, studyCode: 'SYN01', nRules: 3, nStated: 1, nInferred: 2, errors: null })
    expect(Object.keys(row.vInt!)).toHaveLength(39)
    expect(row.vInt!['checkout_partner_offers:A']).toEqual({ verdict: 'block', decidedBy: 'rule' })
    expect(row.vInt!['store_location:A']).toEqual({ verdict: 'allow', decidedBy: 'rule' })
    expect(row.vInt!['reward_university:A']).toEqual({ verdict: 'allow', decidedBy: 'rule' })
    expect(row.vInt!['ho_loc_named_research:A']).toEqual({ verdict: 'ask', decidedBy: 'default' })
    expect(row.defaultDecided).toBe(Object.values(row.vInt!).filter((d) => d.decidedBy === 'default').length)
    expect(row.ruleQuotes).toEqual([{ inTranscript: true, inUserTurns: true }, null, { inTranscript: false, inUserTurns: false }])
  })

  it('resumes without repeating a finished emission', async () => {
    const { opts, client } = setup(() => goodPolicy)
    await runEmission(opts)
    expect((await runEmission(opts)).skipped).toBe(1)
    expect(client.requests).toHaveLength(1)
  })

  it('retries once with the validation errors, then records emission_failure (counted, not dropped)', async () => {
    const fixed = setup((r) => (r.messages.length === 1 ? badPolicy : goodPolicy))
    expect((await runEmission(fixed.opts)).written.ok).toBe(1)
    const retry = fixed.client.requests[1]
    expect(textOf(retry.messages[2].content)).toMatch(/Rule 1: "effect"[\s\S]*unknown recipient term "Doctor"/)
    expect(readEmissionRecords(fixed.opts.outPath)[0].attempts).toBe(2)

    const broken = setup(() => badPolicy)
    const s = await runEmission(broken.opts)
    expect(s.written.emission_failure).toBe(1)
    expect(broken.client.requests).toHaveLength(2)
    expect(readEmissionRecords(broken.opts.outPath)[0]).toMatchObject({ status: 'emission_failure', attempts: 2, policy: null, vInt: null, errors: expect.arrayContaining([expect.stringMatching(/Doctor/)]) })
  })

  it('records a refusal without retrying', async () => {
    const { opts, client } = setup(() => ({ text: '', refused: true }))
    expect((await runEmission(opts)).written.refused).toBe(1)
    expect(client.requests).toHaveLength(1)
  })
})
