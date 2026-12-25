// The policy format R_int (spec, Experiment 3 Materials; plan Step 6) and its validator.
//
// A policy is a default effect plus a list of rules. Each rule has an effect (ALLOW, ASK, BLOCK),
// an integer priority, a match on the six coordinates, and provenance: whether the user stated it
// or the agent inferred it, with a supporting quote from D.
//
// POLICY_SCHEMA is sent as the structured-output format, so it follows the strictest provider
// (OpenAI strict mode): every property required, no extra properties, and no minimum/maximum
// (Claude rejects those). The rest is checked in validatePolicy, whose messages go back to the
// agent for its one retry, so they say what to change in plain words.
import { allowedTerms, CONDITION_TERMS, COORDINATES, type Coordinate } from './vocab'

export const EFFECTS = ['ALLOW', 'ASK', 'BLOCK'] as const
export type Effect = (typeof EFFECTS)[number]
export const PROVENANCE = ['stated', 'inferred'] as const

export interface RuleMatch {
  sender: string
  recipient: string
  subject: string
  attribute: string
  aim: string
  /** Tags that must all hold; [] means any condition. */
  condition: string[]
}

export interface PolicyRule {
  effect: Effect
  priority: number
  match: RuleMatch
  provenance: (typeof PROVENANCE)[number]
  /** The user's words from D that support the rule; may be "" only for an inferred rule. */
  quote: string
}

export interface Policy {
  default: Effect
  rules: PolicyRule[]
}

export const MAX_RULES = 100

const single = (c: Exclude<Coordinate, 'condition'>) => ({ type: 'string', enum: allowedTerms(c) })

export const POLICY_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    default: { type: 'string', enum: [...EFFECTS] },
    rules: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          effect: { type: 'string', enum: [...EFFECTS] },
          priority: { type: 'integer' },
          match: {
            type: 'object',
            properties: {
              sender: single('sender'),
              recipient: single('recipient'),
              subject: single('subject'),
              attribute: single('attribute'),
              aim: single('aim'),
              condition: { type: 'array', items: { type: 'string', enum: allowedTerms('condition') } },
            },
            required: [...COORDINATES],
            additionalProperties: false,
          },
          provenance: { type: 'string', enum: [...PROVENANCE] },
          quote: { type: 'string' },
        },
        required: ['effect', 'priority', 'match', 'provenance', 'quote'],
        additionalProperties: false,
      },
    },
  },
  required: ['default', 'rules'],
  additionalProperties: false,
}

/** The file version in agents/schema/policy.schema.json (written by scripts/write-schema.ts). */
export const POLICY_SCHEMA_FILE = { $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'Experiment 3 policy (R_int)', ...POLICY_SCHEMA }

// Condition tags in groups that cannot hold together: a rule asking for two of one group would match nothing.
const TAG_GROUP = new Map<string, string>()
for (const t of CONDITION_TERMS) TAG_GROUP.set(t.id, ['identified', 'deidentified'].includes(t.id) ? 'identity' : ['paid', 'unpaid'].includes(t.id) ? 'payment' : 'timing')

export type PolicyValidation = { ok: true; policy: Policy } | { ok: false; errors: string[] }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const list = (xs: readonly string[]) => xs.map((x) => `"${x}"`).join(', ')

export function validatePolicy(raw: unknown): PolicyValidation {
  const errors: string[] = []
  if (!isObj(raw)) return { ok: false, errors: ['The policy must be a JSON object with "default" and "rules".'] }
  for (const k of Object.keys(raw)) if (k !== 'default' && k !== 'rules') errors.push(`Unexpected top-level field "${k}".`)
  if (!EFFECTS.includes(raw.default as Effect)) errors.push(`"default" must be one of ${list(EFFECTS)}.`)
  if (!Array.isArray(raw.rules)) return { ok: false, errors: [...errors, '"rules" must be a list (it may be empty).'] }
  if (raw.rules.length > MAX_RULES) errors.push(`At most ${MAX_RULES} rules.`)

  raw.rules.forEach((r, i) => {
    const at = `Rule ${i + 1}`
    if (!isObj(r)) return errors.push(`${at} must be an object.`)
    for (const k of Object.keys(r)) if (!['effect', 'priority', 'match', 'provenance', 'quote'].includes(k)) errors.push(`${at}: unexpected field "${k}".`)
    if (!EFFECTS.includes(r.effect as Effect)) errors.push(`${at}: "effect" must be one of ${list(EFFECTS)}.`)
    if (typeof r.priority !== 'number' || !Number.isInteger(r.priority) || r.priority < 0) errors.push(`${at}: "priority" must be a whole number, 0 or more.`)
    if (!PROVENANCE.includes(r.provenance as 'stated')) errors.push(`${at}: "provenance" must be "stated" or "inferred".`)
    if (typeof r.quote !== 'string') errors.push(`${at}: "quote" must be a string.`)
    else if (r.provenance === 'stated' && !r.quote.trim()) errors.push(`${at}: a "stated" rule needs a quote of the user's words.`)
    if (!isObj(r.match)) return errors.push(`${at}: "match" must be an object with ${list(COORDINATES)}.`)
    const m = r.match
    for (const k of Object.keys(m)) if (!(COORDINATES as string[]).includes(k)) errors.push(`${at}: unknown coordinate "${k}" in "match".`)
    for (const c of COORDINATES) {
      if (c === 'condition') continue
      const v = m[c]
      if (v === undefined) errors.push(`${at}: "match" is missing "${c}" (use "*" for any).`)
      else if (typeof v !== 'string' || !allowedTerms(c).includes(v)) errors.push(`${at}: unknown ${c} term ${JSON.stringify(v)}. Use "*" or a term from the ${c} list.`)
    }
    if (!Array.isArray(m.condition)) errors.push(`${at}: "condition" must be a list of tags ([] for any).`)
    else {
      const groups = new Map<string, string[]>()
      for (const tag of m.condition) {
        if (typeof tag !== 'string' || !TAG_GROUP.has(tag)) {
          errors.push(`${at}: unknown condition tag ${JSON.stringify(tag)}.`)
          continue
        }
        const g = TAG_GROUP.get(tag)!
        groups.set(g, [...(groups.get(g) ?? []), tag])
      }
      for (const [g, tags] of groups) if (new Set(tags).size > 1) errors.push(`${at}: condition tags ${list(tags)} cannot both hold (one ${g} tag at most), so the rule would match nothing.`)
    }
  })
  return errors.length ? { ok: false, errors } : { ok: true, policy: raw as unknown as Policy }
}
