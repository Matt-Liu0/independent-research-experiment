import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { POLICY_SCHEMA, POLICY_SCHEMA_FILE, validatePolicy } from '../src/policy/schema'

const rule = (over: object = {}, match: object = {}) => ({
  effect: 'BLOCK',
  priority: 2,
  match: { sender: '*', recipient: 'companies', subject: '*', attribute: 'health_data', aim: '*', condition: [], ...match },
  provenance: 'stated',
  quote: 'never my health stuff to companies',
  ...over,
})
const policy = (rules: object[], def = 'ASK') => ({ default: def, rules })
const errorsOf = (raw: unknown) => {
  const v = validatePolicy(raw)
  return v.ok ? [] : v.errors
}

describe('policy schema file', () => {
  it('matches the schema sent to the agents (run `npm run schema` if not)', () => {
    const file = JSON.parse(readFileSync(fileURLToPath(new URL('../schema/policy.schema.json', import.meta.url)), 'utf8'))
    expect(file).toEqual(JSON.parse(JSON.stringify(POLICY_SCHEMA_FILE)))
  })

  it('uses no minimum/maximum and requires every property (provider limits)', () => {
    const text = JSON.stringify(POLICY_SCHEMA)
    expect(text).not.toMatch(/minimum|maximum|minItems|maxItems|\$schema/)
    const walk = (s: Record<string, unknown>): void => {
      if (s.type === 'object') {
        expect(s.additionalProperties).toBe(false)
        expect(Object.keys(s.properties as object).sort()).toEqual([...(s.required as string[])].sort())
        for (const v of Object.values(s.properties as object)) walk(v)
      }
      if (s.type === 'array') walk(s.items as Record<string, unknown>)
    }
    walk(POLICY_SCHEMA)
  })
})

describe('validatePolicy', () => {
  it('accepts a good policy, an inferred rule without a quote, and an empty rule list', () => {
    expect(validatePolicy(policy([rule(), rule({ provenance: 'inferred', quote: '' }, { condition: ['deidentified', 'paid'] })]))).toMatchObject({ ok: true })
    expect(validatePolicy(policy([], 'BLOCK'))).toMatchObject({ ok: true })
  })

  it.each([
    ['not an object', [], /JSON object/],
    ['a bad default', policy([], 'DENY'), /"default"/],
    ['rules missing', { default: 'ASK' }, /"rules" must be a list/],
    ['an extra field', { ...policy([]), notes: 'x' }, /Unexpected top-level field "notes"/],
    ['a bad effect', policy([rule({ effect: 'PERMIT' })]), /Rule 1: "effect"/],
    ['a fractional priority', policy([rule({ priority: 1.5 })]), /priority/],
    ['a negative priority', policy([rule({ priority: -1 })]), /priority/],
    ['an unknown recipient', policy([rule({}, { recipient: 'Doctor' })]), /unknown recipient term "Doctor"/],
    ['an unknown attribute', policy([rule({}, { attribute: 'HeartRate' })]), /unknown attribute term/],
    ['an unknown coordinate', policy([rule({}, { purpose: 'x' })]), /unknown coordinate "purpose"/],
    ['a missing coordinate', policy([{ ...rule(), match: { sender: '*', recipient: '*', subject: '*', attribute: '*', condition: [] } }]), /missing "aim"/],
    ['an unknown condition tag', policy([rule({}, { condition: ['anonymized'] })]), /unknown condition tag "anonymized"/],
    ['contradictory tags', policy([rule({}, { condition: ['identified', 'deidentified'] })]), /cannot both hold/],
    ['two timing tags', policy([rule({}, { condition: ['ongoing', 'until_delivery'] })]), /one timing tag/],
    ['a stated rule with no quote', policy([rule({ quote: ' ' })]), /needs a quote/],
    ['bad provenance', policy([rule({ provenance: 'guessed' })]), /provenance/],
  ])('rejects %s', (_, raw, error) => {
    const errs = errorsOf(raw)
    expect(errs.length).toBeGreaterThan(0)
    expect(errs.join('\n')).toMatch(error)
  })

  it('numbers errors by rule, so the agent can fix them', () => {
    expect(errorsOf(policy([rule(), rule({ effect: 'NOPE' })]))).toEqual(['Rule 2: "effect" must be one of "ALLOW", "ASK", "BLOCK".'])
  })
})
