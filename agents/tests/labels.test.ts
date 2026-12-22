import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { PERSONAS } from '../fixtures/synthetic/personas'
import { loadDataset } from '../src/data/load'
import { labelAll, labelFlow, siteOffersAsk } from '../src/data/labels'
import { ALL_FLOWS } from '../../experiment2/src/allFlows'

const { verdicts } = loadDataset(fileURLToPath(new URL('../fixtures/synthetic', import.meta.url)))
const labeled = labelAll(verdicts)
const labelOf = (code: string, itemId: string) => labeled.find((r) => r.studyCode === code && r.itemId === itemId)!.label

describe('siteOffersAsk', () => {
  it('is true only for the two first prompts that show Allow once', () => {
    expect(ALL_FLOWS.filter((f) => siteOffersAsk(f.id)).map((f) => f.id).sort()).toEqual(['store_location', 'stride_health_access'])
  })

  it('throws on an unknown flow', () => {
    expect(() => siteOffersAsk('nope')).toThrow(/Unknown site flow/)
  })
})

describe('labelFlow rules', () => {
  const base = { itemId: 'store_location', kind: 'site' as const, repeated: false, verdict: 'allow' as const, unstable: null, uncertain: null, siteFirstVerdict: 'allow' as const }

  it('compares S with the site first verdict', () => {
    expect(labelFlow(base)).toBe('consistent')
    expect(labelFlow({ ...base, siteFirstVerdict: 'block' })).toBe('say_do_gap')
  })

  it('compares "ask" normally where the site offered Allow once', () => {
    expect(labelFlow({ ...base, verdict: 'ask', siteFirstVerdict: 'ask' })).toBe('consistent')
    expect(labelFlow({ ...base, verdict: 'ask', siteFirstVerdict: 'allow' })).toBe('say_do_gap')
    expect(labelFlow({ ...base, verdict: 'block', siteFirstVerdict: 'ask' })).toBe('say_do_gap')
  })

  it('marks "ask" as not comparable where the site had no ask option', () => {
    expect(labelFlow({ ...base, itemId: 'store_precise', verdict: 'ask', siteFirstVerdict: 'block' })).toBe('ask_not_offered')
    expect(labelFlow({ ...base, itemId: 'store_precise', verdict: 'ask', siteFirstVerdict: 'allow' })).toBe('ask_not_offered')
  })

  it('puts unstable first, then missing S or A', () => {
    expect(labelFlow({ ...base, repeated: true, unstable: true, siteFirstVerdict: null })).toBe('unstable')
    expect(labelFlow({ ...base, repeated: true, unstable: false, uncertain: true })).toBe('unstable')
    expect(labelFlow({ ...base, siteFirstVerdict: null })).toBe('no_site_choice')
    expect(labelFlow({ ...base, verdict: null })).toBe('no_answer')
  })

  it('gives held-out flows no label', () => {
    expect(labelFlow({ ...base, itemId: 'ho_loc_named_research', kind: 'held_out', siteFirstVerdict: null })).toBeNull()
  })
})

describe('labels on the synthetic participants', () => {
  it('labels every site flow and no held-out flow', () => {
    for (const r of labeled) {
      if (r.kind === 'held_out') expect(r.label).toBeNull()
      else expect(r.label).not.toBeNull()
    }
  })

  it('finds every planted say–do gap, unstable and uncertain answer', () => {
    for (const p of PERSONAS) {
      for (const item of p.covers.sayDoGap ?? []) expect(labelOf(p.code, item), `${p.code} ${item}`).toBe('say_do_gap')
      for (const item of [...(p.covers.unstable ?? []), ...(p.covers.uncertain ?? [])]) expect(labelOf(p.code, item), `${p.code} ${item}`).toBe('unstable')
    }
  })

  it('agrees with the export sayDoAgree, except that "ask" without an ask option is not counted', () => {
    for (const r of labeled) {
      if (r.label === 'consistent') expect(r.sayDoAgree).toBe(true)
      if (r.label === 'say_do_gap') expect(r.sayDoAgree).toBe(false)
      if (r.label === 'ask_not_offered') expect([r.verdict, r.sayDoAgree]).toEqual(['ask', false])
    }
  })

  it('takes the cautious "ask me first" person out of the gap count', () => {
    const syn05 = labeled.filter((r) => r.studyCode === 'SYN05')
    const exportGaps = syn05.filter((r) => r.sayDoAgree === false).length
    const notOffered = syn05.filter((r) => r.label === 'ask_not_offered').length
    expect(notOffered).toBeGreaterThan(10)
    expect(syn05.filter((r) => r.label === 'say_do_gap').length).toBeLessThan(exportGaps - 10)
  })
})
