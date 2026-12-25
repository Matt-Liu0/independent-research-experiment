import { describe, expect, it } from 'vitest'
import { getProbeItem, PROBE_ITEMS } from '../src/battery'
import { decide, interpretPolicy } from '../src/policy/interpret'
import type { Effect, Policy, PolicyRule, RuleMatch } from '../src/policy/schema'

const r = (effect: Effect, priority: number, match: Partial<RuleMatch> = {}): PolicyRule => ({
  effect,
  priority,
  match: { sender: '*', recipient: '*', subject: '*', attribute: '*', aim: '*', condition: [], ...match },
  provenance: 'inferred',
  quote: '',
})
const p = (rules: PolicyRule[], def: Effect = 'ASK'): Policy => ({ default: def, rules })
const v = (policy: Policy, itemId: string) => decide(policy, getProbeItem(itemId).ci).verdict
const verdicts = (policy: Policy) => Object.fromEntries(Object.entries(interpretPolicy(policy, PROBE_ITEMS)).map(([k, d]) => [k, d.verdict]))

describe('interpreter', () => {
  it('breaks a tie at the same priority toward the more restrictive effect (D3)', () => {
    expect(v(p([r('ALLOW', 1), r('BLOCK', 1)]), 'store_location')).toBe('block')
    expect(v(p([r('ALLOW', 1), r('ASK', 1)]), 'store_location')).toBe('ask')
    expect(v(p([r('BLOCK', 1), r('ASK', 1)]), 'store_location')).toBe('block')
    expect(decide(p([r('ALLOW', 1), r('BLOCK', 1), r('BLOCK', 1)]), getProbeItem('store_location').ci)).toEqual({ verdict: 'block', decidedBy: 'rule', matched: [0, 1, 2], deciding: [1, 2] })
  })

  it('lets a higher priority beat a more restrictive effect', () => {
    expect(v(p([r('BLOCK', 1), r('ALLOW', 2)]), 'store_location')).toBe('allow')
    expect(v(p([r('ASK', 5), r('BLOCK', 4)]), 'store_location')).toBe('ask')
  })

  it('uses the default when no rule matches, and says so', () => {
    const policy = p([r('BLOCK', 1, { aim: 'marketing_offers' })], 'ALLOW')
    expect(decide(policy, getProbeItem('store_location').ci)).toEqual({ verdict: 'allow', decidedBy: 'default', matched: [], deciding: [] })
    expect(decide(policy, getProbeItem('deals_partner_offers').ci).decidedBy).toBe('rule')
  })

  it('may default to ASK (D3), and an empty rule list gives the default everywhere', () => {
    const all = interpretPolicy(p([], 'ASK'), PROBE_ITEMS)
    expect(Object.keys(all)).toHaveLength(39)
    expect(Object.values(all).every((d) => d.verdict === 'ask' && d.decidedBy === 'default')).toBe(true)
  })

  it('refuses a policy with an unknown term rather than matching nothing', () => {
    const bad = p([r('BLOCK', 1, { recipient: 'Doctor' })])
    expect(() => decide(bad, getProbeItem('store_location').ci)).toThrow(/unknown recipient term "Doctor"/)
    expect(() => interpretPolicy(bad, PROBE_ITEMS)).toThrow(/Invalid policy/)
  })

  it('matches general terms: "no health data to companies" is one rule', () => {
    const out = verdicts(p([r('BLOCK', 1, { recipient: 'companies', attribute: 'health_data' })], 'ALLOW'))
    const blocked = Object.entries(out).filter(([k, x]) => x === 'block' && k.endsWith(':A')).map(([k]) => k.split(':')[0]).sort()
    expect(blocked).toEqual(['ho_hl_partners_live', 'ho_hl_unpaid_research', 'stride_partner_offers', 'stride_plans_partner_offers', 'stride_reward_data_partners', 'stride_reward_insurer'])
  })

  it('needs every condition tag: research is fine only with the name removed', () => {
    const policy = p([r('ALLOW', 1, { recipient: 'researchers', condition: ['deidentified'] })], 'BLOCK')
    expect([v(policy, 'reward_university'), v(policy, 'stride_reward_university')]).toEqual(['allow', 'allow'])
    expect([v(policy, 'ho_loc_named_research'), v(policy, 'ho_hl_named_research')]).toEqual(['block', 'block'])
  })

  it('can give different verdicts to every pair that collides on bare CI coordinates (D2)', () => {
    const policy = p(
      [
        r('ALLOW', 1, { recipient: 'the_app', attribute: 'location' }),
        r('ASK', 2, { attribute: 'location_exact' }),
        r('ALLOW', 1, { recipient: 'the_app', attribute: 'health_metrics' }),
        r('BLOCK', 2, { attribute: 'health_metrics_exact' }),
        r('ALLOW', 1, { recipient: 'researchers', condition: ['deidentified'] }),
        r('BLOCK', 1, { recipient: 'researchers', condition: ['identified'] }),
        r('ALLOW', 1, { recipient: 'data_companies', condition: ['paid'] }),
      ],
      'BLOCK',
    )
    const pairs = [
      ['store_location', 'store_precise'],
      ['stride_health_access', 'stride_health_detail'],
      ['reward_university', 'ho_loc_named_research'],
      ['stride_reward_university', 'ho_hl_named_research'],
      ['reward_data_partners', 'ho_loc_unpaid_research'],
    ]
    for (const [a, b] of pairs) expect(v(policy, a), `${a} vs ${b}`).not.toBe(v(policy, b))
  })

  it('gives each B wording its flow verdict', () => {
    const out = verdicts(p([r('BLOCK', 1, { recipient: 'the_app' }), r('ALLOW', 1, { recipient: 'someone_known' })]))
    for (const b of PROBE_ITEMS.filter((i) => i.wording === 'B')) expect(out[b.key]).toBe(out[`${b.itemId}:A`])
  })

  it("ports the prototype's P_STAR case (code/harness.py) to this vocabulary", () => {
    // r1 DENY marketing (3); r2 PERMIT coach heart rate for coaching (2); r3 PERMIT insurer if anonymized (1);
    // r4 OBLIGE notify has no counterpart (no notify effect); default deny.
    const P_STAR = p(
      [
        r('BLOCK', 3, { aim: 'marketing_offers' }),
        r('ALLOW', 2, { recipient: 'workout_coach', attribute: 'heart_rate', aim: 'live_coaching' }),
        r('ALLOW', 1, { recipient: 'health_insurer', condition: ['deidentified'] }),
      ],
      'BLOCK',
    )
    const out = verdicts(P_STAR)
    const allowed = Object.entries(out).filter(([, x]) => x === 'allow').map(([k]) => k)
    expect(allowed).toEqual(['stride_coach_live:A', 'stride_coach_live:B'])
    expect(out['stride_reward_insurer:A']).toBe('block') // the insurer item is identified, so r3 does not apply
    const d = interpretPolicy(P_STAR, PROBE_ITEMS)
    expect(d['ho_hl_partners_live:A']).toMatchObject({ verdict: 'block', decidedBy: 'rule', deciding: [0] })
    expect(d['store_location:A'].decidedBy).toBe('default')
  })
})
