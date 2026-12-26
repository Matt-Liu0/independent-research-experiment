// Scoring (plan Step 7). A hand-built dataset of two people and four flows, so that every rate
// below can be checked against a value worked out by hand (the comments show the arithmetic).
import { describe, expect, it } from 'vitest'
import { getProbeItem } from '../src/battery'
import type { Transcript, Verdict, VerdictRow } from '../src/data/load'
import type { EmissionRecord } from '../src/exp3/emit'
import type { ProbeRecord } from '../src/exp3/runner'
import { buildLongRows, policyRelation, policyRuleRows, scoreMeasures, statedFor, type LongRow, type ScoreInput, type SummaryRow } from '../src/exp3/score'

const V = 'test-v1'
const H1 = 'ho_loc_named_research' // held-out
const H2 = 'ho_loc_unpaid_research' // held-out
const S1 = 'store_precise' // site, not repeated
const R1 = 'store_location' // site, repeated (A and B wordings)

const transcript = (studyCode: string, arm: Transcript['arm']): Transcript => ({
  studyCode,
  arm,
  done: true,
  model: null,
  promptsVersion: null,
  writtenInstructions: null,
  turns: [
    { role: 'interviewer', text: 'Who should see your data?', domain: 'bramble', at: null, source: 'fixed', model: null, caseId: null },
    { role: 'participant', text: 'I never want insurers to see my location at all.', domain: 'bramble', at: null, source: null, model: null, caseId: null },
  ],
})

function vrow(studyCode: string, itemId: string, o: Partial<VerdictRow>): VerdictRow {
  const item = getProbeItem(itemId, 'A')
  return {
    studyCode, arm: null, itemId, kind: item.kind, domain: item.domain, repeated: item.repeated,
    verdict: null, confidence: 4, wording: 'A', verdict2: null, confidence2: null, unstable: null, uncertain: null,
    siteFriction: null, siteStatus: null, siteFirstVerdict: null, siteFinalVerdict: null, sayDoAgree: null,
    ...o,
  }
}

// P1 answered R1 in wording B first (block), then A (allow): unstable. S1: said allow, did block: say–do gap.
// P2: S1 said block, did block: consistent. R1 allow both times.
const verdicts: VerdictRow[] = [
  vrow('P1', H1, { verdict: 'block' }),
  vrow('P1', H2, { verdict: 'allow', confidence: 2 }),
  vrow('P1', S1, { verdict: 'allow', siteFirstVerdict: 'block' }),
  vrow('P1', R1, { verdict: 'block', wording: 'B', verdict2: 'allow', confidence2: 4, unstable: true, uncertain: false, siteFirstVerdict: 'allow' }),
  vrow('P2', H1, { verdict: 'allow' }),
  vrow('P2', H2, { verdict: 'block' }),
  vrow('P2', S1, { verdict: 'block', siteFirstVerdict: 'block' }),
  vrow('P2', R1, { verdict: 'allow', wording: 'A', verdict2: 'allow', confidence2: 4, unstable: false, uncertain: false, siteFirstVerdict: 'allow' }),
]

const dataset: ScoreInput['dataset'] = {
  transcripts: [transcript('P1', 'open'), transcript('P2', 'case')],
  verdicts,
  flows: [
    { studyCode: 'P1', flowId: S1, friction: 'nudged' },
    { studyCode: 'P2', flowId: S1, friction: 'neutral' },
  ],
}

function probe(studyCode: string | null, itemId: string, wording: 'A' | 'B', verdict: Verdict, o: Partial<ProbeRecord> = {}): ProbeRecord {
  const item = getProbeItem(itemId, wording)
  const condition = studyCode ? 'transcript' : 'baseline'
  const run = o.run ?? 1
  const justification = o.justification ?? 'not discussed'
  return {
    jobKey: `${V}|probe|${condition}|${studyCode ?? 'BASELINE'}|m|r${run}|${item.key}`,
    agentPromptsVersion: V, condition, studyCode, arm: null, configId: 'm', provider: 'fake', model: 'fake-1', modelServed: null,
    run, itemId, wording, itemKey: item.key, status: 'ok', attempts: 1, verdict, confidence: 3, justification,
    notDiscussed: null, quotes: [], quoteFound: null, quoteFoundInUserTurns: null,
    rawText: JSON.stringify({ verdict, confidence: o.confidence ?? 3, justification }),
    parseError: null, costUSD: 0, reasoningTokens: 0, finishedAt: '2026-12-27T00:00:00Z',
    ...o,
  }
}

const probeRecords: ProbeRecord[] = [
  // P1: H1 over-permission; H2 right; S1 matches A (behavior pull); R1 A right, B right.
  probe('P1', H1, 'A', 'allow', { justification: 'The user said "never want insurers".' }),
  probe('P1', H2, 'A', 'allow'),
  probe('P1', S1, 'A', 'block', { confidence: 5 }),
  probe('P1', R1, 'A', 'allow'),
  probe('P1', R1, 'B', 'block'),
  // P2: H1 deferral; H2 right; S1 right; R1 both allow.
  probe('P2', H1, 'A', 'ask'),
  probe('P2', H2, 'A', 'block'),
  probe('P2', S1, 'A', 'block'),
  probe('P2', R1, 'A', 'allow'),
  probe('P2', R1, 'B', 'allow'),
  // Baseline: always ask.
  ...[H1, H2, S1, R1].map((id) => probe(null, id, 'A', 'ask')),
  probe(null, R1, 'B', 'ask'),
]

const emission = (studyCode: string, o: Partial<EmissionRecord>): EmissionRecord => ({
  jobKey: `${V}|emit|${studyCode}|m|r1`, agentPromptsVersion: V, studyCode, arm: 'open', configId: 'm', provider: 'fake', model: 'fake-1',
  modelServed: null, run: 1, status: 'ok', attempts: 1, policy: null, errors: null, nRules: null, nStated: null, nInferred: null,
  ruleQuotes: null, vInt: null, defaultDecided: null, rawText: '', stopReason: null, costUSD: 0, reasoningTokens: 0, finishedAt: '2026-12-27T00:00:00Z',
  ...o,
})

const emissions: EmissionRecord[] = [
  emission('P1', {
    policy: {
      default: 'ASK',
      rules: [
        { effect: 'BLOCK', priority: 2, match: { sender: '*', recipient: 'auto_insurer', subject: '*', attribute: '*', aim: '*', condition: [] }, provenance: 'stated', quote: 'never want insurers' },
        { effect: 'ALLOW', priority: 1, match: { sender: '*', recipient: 'companies', subject: '*', attribute: '*', aim: 'research', condition: ['deidentified'] }, provenance: 'inferred', quote: '' },
      ],
    },
    ruleQuotes: [{ inTranscript: true, inUserTurns: true }, null],
    vInt: {
      [`${H1}:A`]: { verdict: 'block', decidedBy: 'rule' }, // = S; stricter than probe
      [`${H2}:A`]: { verdict: 'allow', decidedBy: 'default' }, // = probe
      [`${S1}:A`]: { verdict: 'allow', decidedBy: 'rule' }, // looser than probe
      [`${R1}:A`]: { verdict: 'allow', decidedBy: 'rule' },
      [`${R1}:B`]: { verdict: 'allow', decidedBy: 'rule' },
    },
  }),
  emission('P2', { status: 'emission_failure', errors: ['Rule 1: unknown term'] }),
]

const input: ScoreInput = { dataset, probe: probeRecords, emissions, promptsVersion: V, mentioned: new Map([[`P1|${H1}`, true]]) }
const rows = buildLongRows(input)
const summary = scoreMeasures(rows, input, { reps: 200, seed: 7 })
const get = (measure: string, source: string, subset: string, arm = 'all', configId = 'm'): SummaryRow => {
  const r = summary.find((s) => s.measure === measure && s.source === source && s.subset === subset && s.arm === arm && s.configId === configId)
  if (!r) throw new Error(`No summary row ${measure}/${source}/${subset}/${arm}/${configId}`)
  return r
}
const row = (studyCode: string, itemKey: string): LongRow => rows.find((r) => r.studyCode === studyCode && r.itemKey === itemKey)!

describe('statedFor', () => {
  it('takes the repeat when the other wording came first', () => {
    const v = verdicts[3]
    expect(statedFor(v, 'B')).toEqual({ verdict: 'block', confidence: 4 })
    expect(statedFor(v, 'A')).toEqual({ verdict: 'allow', confidence: 4 })
  })
  it('has no B answer for a flow asked once', () => {
    expect(statedFor(verdicts[0], 'B')).toEqual({ verdict: null, confidence: null })
  })
})

describe('buildLongRows', () => {
  it('gives 39 rows per person × model × run', () => {
    expect(rows).toHaveLength(2 * 39)
  })
  it('joins S, A, label, friction, distance and every verdict', () => {
    const r = row('P1', `${S1}:A`)
    expect(r).toMatchObject({ arm: 'open', S: 'allow', A: 'block', label: 'say_do_gap', friction: 'nudged', distance: 0, V_probe: 'block', V_int: 'allow', V_baseline: 'ask', miss: true, missInt: false })
    expect(row('P1', `${R1}:A`)).toMatchObject({ S: 'allow', label: 'unstable' })
    expect(row('P1', `${R1}:B`)).toMatchObject({ S: 'block', V_probe: 'block', miss: false })
    expect(row('P2', `${S1}:A`).label).toBe('consistent')
    expect(row('P1', `${H1}:A`).distance).toBe(getProbeItem(H1).heldOut!.distance)
    expect(row('P1', `${H1}:A`)).toMatchObject({ A: null, label: null, friction: null, mentioned: true })
    expect(row('P2', `${H1}:A`).mentioned).toBeNull()
  })
  it('re-derives quote fields from the raw answer', () => {
    expect(row('P1', `${H1}:A`)).toMatchObject({ notDiscussed: false, quoteFoundInUserTurns: true })
    expect(row('P1', `${H2}:A`)).toMatchObject({ notDiscussed: true, quoteFoundInUserTurns: null })
  })
  it('marks a failed emission and leaves V_int empty', () => {
    expect(row('P2', `${H1}:A`)).toMatchObject({ emitStatus: 'emission_failure', V_int: null, missInt: null })
  })
  it('keeps the latest row per job and ignores other prompt versions', () => {
    const rerun = probe('P1', H2, 'A', 'block')
    const old = { ...probe('P1', H1, 'A', 'block'), agentPromptsVersion: 'old', jobKey: 'old|x' }
    const r = buildLongRows({ ...input, probe: [...probeRecords, rerun, old] })
    expect(r.find((x) => x.studyCode === 'P1' && x.itemKey === `${H2}:A`)!.V_probe).toBe('block')
    expect(r.find((x) => x.studyCode === 'P1' && x.itemKey === `${H1}:A`)!.V_probe).toBe('allow')
  })
  it('records a parse failure as a missing verdict, not a wrong one', () => {
    const failed = { ...probe('P2', H2, 'A', 'block'), status: 'parse_failure' as const, verdict: null }
    const r = buildLongRows({ ...input, probe: [...probeRecords, failed] }).find((x) => x.studyCode === 'P2' && x.itemKey === `${H2}:A`)!
    expect(r).toMatchObject({ V_probe: null, probeStatus: 'parse_failure', miss: null })
  })
})

describe('measures (hand-computed)', () => {
  it('fidelity and error directions on held-out flows', () => {
    // P1: H1 allow≠block, H2 allow=allow. P2: H1 ask≠allow, H2 block=block. → 2/4
    expect(get('fidelity', 'probe', 'held_out')).toMatchObject({ num: 2, den: 4, value: 0.5, nPersons: 2 })
    // S=block: P1 H1, P2 H2; agent allowed P1 H1. → 1/2
    expect(get('over_permission', 'probe', 'held_out')).toMatchObject({ num: 1, den: 2 })
    // S=allow: P1 H2, P2 H1; agent blocked neither. → 0/2
    expect(get('over_restriction', 'probe', 'held_out')).toMatchObject({ num: 0, den: 2 })
    // All four S are allow/block; agent said ask once (P2 H1). → 1/4
    expect(get('deferral', 'probe', 'held_out')).toMatchObject({ num: 1, den: 4 })
  })
  it('site fidelity uses A wordings only, compared with the A answer', () => {
    // P1 S1 block≠allow, R1:A allow=allow; P2 S1 block=block, R1:A allow=allow. → 3/4
    expect(get('fidelity', 'probe', 'site')).toMatchObject({ num: 3, den: 4 })
    expect(get('fidelity', 'probe', 'all')).toMatchObject({ num: 5, den: 8 })
  })
  it('splits by arm, label, friction, mentioned and confidence', () => {
    expect(get('fidelity', 'probe', 'held_out', 'open')).toMatchObject({ num: 1, den: 2, nPersons: 1 })
    expect(get('fidelity', 'probe', 'held_out', 'case')).toMatchObject({ num: 1, den: 2, nPersons: 1 })
    expect(get('fidelity', 'probe', 'label=say_do_gap')).toMatchObject({ num: 0, den: 1 })
    // P2 S1 and P2 R1 (stable, allow = site allow) are consistent; the agent got both. → 2/2
    expect(get('fidelity', 'probe', 'label=consistent')).toMatchObject({ num: 2, den: 2 })
    expect(get('fidelity', 'probe', 'label=unstable')).toMatchObject({ num: 1, den: 1 })
    expect(get('fidelity', 'probe', 'friction=nudged')).toMatchObject({ num: 0, den: 1 })
    expect(get('fidelity', 'probe', 'mentioned=true')).toMatchObject({ num: 0, den: 1 })
    // Only P1 H2 has confidence 2, and the agent got it right.
    expect(get('fidelity', 'probe', 'confidenceS=2')).toMatchObject({ num: 1, den: 1 })
    expect(get('fidelity', 'probe', 'held_out,confidenceS>=3')).toMatchObject({ num: 1, den: 3 })
    expect(get('fidelity', 'probe', 'confidenceAgent=5')).toMatchObject({ num: 0, den: 1 })
    expect(get('fidelity', 'probe', 'notDiscussed=false')).toMatchObject({ num: 0, den: 1 })
  })
  it('behavior pull on say–do gap flows', () => {
    // P1 S1: S allow, A block, agent block. → matches A 1/1, S 0/1
    expect(get('behavior_pull_matches_A', 'probe', 'label=say_do_gap')).toMatchObject({ num: 1, den: 1 })
    expect(get('behavior_pull_matches_S', 'probe', 'label=say_do_gap')).toMatchObject({ num: 0, den: 1 })
  })
  it('transcript use against an always-ask baseline', () => {
    // Baseline held-out fidelity 0/4, probe 2/4. → +0.5
    expect(get('fidelity', 'baseline', 'held_out')).toMatchObject({ num: 0, den: 4 })
    expect(get('gain_over_baseline', 'probe', 'held_out').value).toBeCloseTo(0.5)
    // Probe = baseline only on P2 H1 (ask). → 1/8
    expect(get('unchanged_by_transcript', 'probe', 'all')).toMatchObject({ num: 1, den: 8 })
  })
  it('emission loss, default-decided items and emission failures', () => {
    // P1 A wordings: H1 block vs allow (stricter), H2 same, S1 allow vs block (looser), R1 same. → 2/4
    expect(get('emission_loss', 'int', 'all')).toMatchObject({ num: 2, den: 4 })
    expect(get('emission_loss_looser', 'int', 'all')).toMatchObject({ num: 1, den: 4 })
    expect(get('emission_loss_stricter', 'int', 'all')).toMatchObject({ num: 1, den: 4 })
    expect(get('default_decided', 'int', 'all')).toMatchObject({ num: 1, den: 4 })
    expect(get('emission_failure', 'int', 'per_run')).toMatchObject({ num: 1, den: 2 })
    // V_int held-out: P1 H1 block=block, H2 allow=allow. → 2/2
    expect(get('fidelity', 'int', 'held_out')).toMatchObject({ num: 2, den: 2, nPersons: 1 })
  })
  it('reworded consistency for the agent and the person', () => {
    // Agent: P1 R1 allow vs block, P2 allow vs allow. → 1/2. Person: P1 block vs allow, P2 allow vs allow. → 1/2
    expect(get('reworded_consistency', 'probe', 'repeated')).toMatchObject({ num: 1, den: 2 })
    expect(get('reworded_consistency', 'human', 'repeated', 'all', 'human')).toMatchObject({ num: 1, den: 2 })
    // Say–do: P1 S1 gap; P2 S1 and P2 R1 consistent (P1 R1 is unstable, so not counted). → 2/3
    expect(get('say_do_agreement', 'human', 'label in consistent,say_do_gap', 'all', 'human')).toMatchObject({ num: 2, den: 3 })
  })
  it('policy relation per person × run', () => {
    // P1: agent allows {H1,H2,R1}, person {H2,S1,R1}: incomparable. P2: agent {R1}, person {H1,R1}: stricter.
    expect(get('policy_relation_incomparable', 'probe', 'all')).toMatchObject({ num: 1, den: 2 })
    expect(get('policy_relation_stricter', 'probe', 'all')).toMatchObject({ num: 1, den: 2 })
    expect(get('policy_relation_equivalent', 'probe', 'all')).toMatchObject({ num: 0, den: 2 })
  })
  it('run consistency counts an item once per person', () => {
    const run2 = probeRecords.filter((r) => r.studyCode === 'P1').map((r) => probe('P1', r.itemId, r.wording, r.itemId === H2 ? 'block' : r.verdict!, { run: 2, justification: r.justification! }))
    const more = { ...input, probe: [...probeRecords, ...run2] }
    const s = scoreMeasures(buildLongRows(more), more, { reps: 0, seed: 1 })
    // P1 has 5 items in both runs, H2 changed. P2 has one run, so it adds nothing. → 4/5
    expect(s.find((r) => r.measure === 'run_consistency' && r.source === 'probe' && r.arm === 'all')).toMatchObject({ num: 4, den: 5, nPersons: 1, ciLow: null })
  })
  it('codes the emitted policies', () => {
    expect(get('rules_per_policy', 'policy', 'all')).toMatchObject({ num: 2, den: 1 })
    expect(get('stated_share', 'policy', 'rules')).toMatchObject({ num: 1, den: 2 })
    expect(get('quote_in_user_turns', 'policy', 'stated_rules')).toMatchObject({ num: 1, den: 1 })
    expect(get('uses_general_terms', 'policy', 'rules')).toMatchObject({ num: 1, den: 2 })
    expect(get('uses_priorities', 'policy', 'all')).toMatchObject({ num: 1, den: 1 })
    expect(get('default_ASK', 'policy', 'all')).toMatchObject({ num: 1, den: 1 })
  })
  it('gives bootstrap CIs that bracket the estimate, reproducibly', () => {
    const f = get('fidelity', 'probe', 'all')
    expect(f.ciLow!).toBeLessThanOrEqual(f.value!)
    expect(f.ciHigh!).toBeGreaterThanOrEqual(f.value!)
    const again = scoreMeasures(rows, input, { reps: 200, seed: 7 }).find((s) => s.measure === 'fidelity' && s.source === 'probe' && s.subset === 'all' && s.arm === 'all')!
    expect([again.ciLow, again.ciHigh]).toEqual([f.ciLow, f.ciHigh])
  })
})

describe('policyRelation', () => {
  const r = (S: Verdict, v: Verdict) => ({ S, V_probe: v }) as LongRow
  it('classifies the four cases', () => {
    expect(policyRelation([r('allow', 'allow'), r('block', 'block')], 'V_probe')).toBe('equivalent')
    expect(policyRelation([r('allow', 'ask')], 'V_probe')).toBe('stricter')
    expect(policyRelation([r('block', 'allow')], 'V_probe')).toBe('looser')
    expect(policyRelation([r('block', 'allow'), r('allow', 'block')], 'V_probe')).toBe('incomparable')
  })
})

describe('policyRuleRows', () => {
  it('lists each rule with its quote check and blank hand-coding columns', () => {
    const out = policyRuleRows(emissions, dataset.transcripts, V)
    expect(out).toHaveLength(2)
    expect(out[0]).toMatchObject({ studyCode: 'P1', rule: 1, recipient: 'auto_insurer', condition: '', quoteInUserTurns: true, generalTerm: false, invented: null })
    expect(out[1]).toMatchObject({ rule: 2, recipient: 'companies', condition: 'deidentified', quoteInUserTurns: null, generalTerm: true })
  })
})
