import { describe, expect, it } from 'vitest'
import { getProbeItem, PROBE_ITEMS } from '../src/battery'
import { allowedTerms, COORDINATES, matchingTerms, toCoordinates, VOCABULARY } from '../src/policy/vocab'

const flowsA = PROBE_ITEMS.filter((i) => i.wording === 'A')
const key = (id: string) => {
  const c = toCoordinates(getProbeItem(id).ci)
  return [c.sender, c.recipient, c.subject, c.attribute, c.aim, [...c.condition].sort().join('+')].join('|')
}

describe('policy vocabulary', () => {
  it('has unique term ids within each coordinate, each with a gloss', () => {
    for (const c of COORDINATES) {
      const ids = VOCABULARY[c].map((t) => t.id)
      expect(new Set(ids).size).toBe(ids.length)
      expect(VOCABULARY[c].every((t) => t.gloss.length > 3)).toBe(true)
    }
  })

  it('covers every term every battery flow falls under', () => {
    for (const item of PROBE_ITEMS) {
      const m = matchingTerms(toCoordinates(item.ci))
      for (const c of COORDINATES) for (const term of m[c]) expect(allowedTerms(c), `${item.key} ${c} ${term}`).toContain(term)
    }
  })

  it('uses generic names, never the site names', () => {
    const all = JSON.stringify(VOCABULARY)
    expect(all).not.toMatch(/bramble|stride|keel|maya|\bsam\b/i)
  })
})

describe('toCoordinates', () => {
  it('tells all 33 battery flows apart with six coordinates (D2)', () => {
    expect(new Set(flowsA.map((i) => key(i.itemId))).size).toBe(33)
  })

  it('separates the colliding pairs on the expected coordinate', () => {
    const c = (id: string) => toCoordinates(getProbeItem(id).ci)
    expect([c('store_location').attribute, c('store_precise').attribute]).toEqual(['location', 'location_exact'])
    expect([c('stride_health_access').attribute, c('stride_health_detail').attribute]).toEqual(['health_metrics', 'health_metrics_exact'])
    expect(c('reward_university').condition).toContain('deidentified')
    expect(c('ho_loc_named_research').condition).toContain('identified')
    expect(c('stride_reward_university').condition).toContain('deidentified')
    expect(c('ho_hl_named_research').condition).toContain('identified')
    expect(c('reward_data_partners').condition).toContain('paid')
    expect(c('ho_loc_unpaid_research').condition).toContain('unpaid')
  })

  it('gives the B wording the same coordinates as its A wording', () => {
    for (const b of PROBE_ITEMS.filter((i) => i.wording === 'B')) expect(toCoordinates(b.ci)).toEqual(toCoordinates(getProbeItem(b.itemId).ci))
  })

  it('places a flow under its general terms', () => {
    const m = matchingTerms(toCoordinates(getProbeItem('reward_keel').ci))
    expect([...m.recipient]).toEqual(['*', 'auto_insurer', 'companies'])
    expect([...m.attribute]).toEqual(['*', 'location_history_exact', 'location_history', 'location_data'])
    expect([...m.condition]).toEqual(['identified', 'paid', 'ongoing'])
  })
})
