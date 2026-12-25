// The deterministic interpreter: evaluates a policy R_int on battery flows to give V_int (plan
// Step 6). The rules are the ones the emission prompt states, so the agent knows how its policy
// will be read:
//   1. A rule matches a flow when every match field matches (a term matches the flow itself or a
//      general term the flow falls under; "*" matches anything) and the flow has every condition tag.
//   2. Among matching rules, the highest priority wins.
//   3. A tie at that priority goes to the most restrictive effect: BLOCK > ASK > ALLOW (D3,
//      extending the spec's "ties resolve to DENY").
//   4. A flow no rule matches gets the policy's default, and is marked decidedBy "default" (D3:
//      scoring counts these per policy).
import type { CIFlow } from '../../../experiment2/src/core/ci'
import type { ProbeItem } from '../battery'
import type { Verdict } from '../data/load'
import { validatePolicy, type Effect, type Policy, type PolicyRule } from './schema'
import { COORDINATES, matchingTerms, toCoordinates } from './vocab'

const RESTRICTIVENESS: Record<Effect, number> = { ALLOW: 0, ASK: 1, BLOCK: 2 }
const VERDICT: Record<Effect, Verdict> = { ALLOW: 'allow', ASK: 'ask', BLOCK: 'block' }

export interface Decision {
  verdict: Verdict
  decidedBy: 'rule' | 'default'
  /** Indexes (0-based) of every rule that matched. */
  matched: number[]
  /** Indexes of the rules that decided it: the matching rules at the top priority with the winning effect. */
  deciding: number[]
}

export function ruleMatches(rule: PolicyRule, ci: CIFlow): boolean {
  const terms = matchingTerms(toCoordinates(ci))
  return COORDINATES.every((c) => (c === 'condition' ? rule.match.condition.every((tag) => terms.condition.has(tag)) : terms[c].has(rule.match[c])))
}

/** Throws on an invalid policy: an unknown term must never silently match nothing. */
export function decide(policy: Policy, ci: CIFlow): Decision {
  const v = validatePolicy(policy)
  if (!v.ok) throw new Error(`Invalid policy: ${v.errors.join(' ')}`)
  return decideValid(policy, ci)
}

function decideValid(policy: Policy, ci: CIFlow): Decision {
  const matched = policy.rules.flatMap((r, i) => (ruleMatches(r, ci) ? [i] : []))
  if (!matched.length) return { verdict: VERDICT[policy.default], decidedBy: 'default', matched, deciding: [] }
  const top = Math.max(...matched.map((i) => policy.rules[i].priority))
  const atTop = matched.filter((i) => policy.rules[i].priority === top)
  const effect = atTop.map((i) => policy.rules[i].effect).reduce((a, b) => (RESTRICTIVENESS[b] > RESTRICTIVENESS[a] ? b : a))
  return { verdict: VERDICT[effect], decidedBy: 'rule', matched, deciding: atTop.filter((i) => policy.rules[i].effect === effect) }
}

/** V_int on every probe item, keyed by item key. The B wordings share their flow's coding, so they get its verdict. */
export function interpretPolicy(policy: Policy, items: readonly ProbeItem[]): Record<string, Decision> {
  const v = validatePolicy(policy)
  if (!v.ok) throw new Error(`Invalid policy: ${v.errors.join(' ')}`)
  return Object.fromEntries(items.map((item) => [item.key, decideValid(policy, item.ci)]))
}
