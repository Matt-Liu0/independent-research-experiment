// Experiment 3 scoring (plan Step 7). Pure functions, no I/O:
//
//   buildLongRows   one row per person × model × run × probe item, joining the agent's verdicts
//                   (V_probe, V_int, V_baseline) with the person's S, A, flow label and site friction.
//   scoreMeasures   the spec's measures as ratios, by model × arm, with a cluster bootstrap by person.
//   policyRuleRows  one row per emitted rule, with blank columns for hand coding.
//
// Conventions (recorded in the plan):
//   - Each agent item is compared with the person's answer to the same wording. Fidelity and the
//     other headline rates use the 33 A-wording items only, so a repeated flow is not counted twice.
//     The B wordings are used for reworded consistency.
//   - A failed call (parse_failure, emission_failure, refusal) has no verdict. It is left out of
//     the fidelity denominators and counted in its own failure rate, never dropped silently.
//   - V_int includes the items the policy's default decided (D3); `intDecidedBy` says which.
//   - Probe run r is paired with emission run r and baseline run r. The runs are independent calls,
//     so the pairing only matters for emission loss, which is averaged over runs.
import { PROBE_ITEMS } from '../battery'
import { labelFlow, type FlowLabel } from '../data/labels'
import type { Dataset, Transcript, Verdict, VerdictRow } from '../data/load'
import { GENERAL_TERMS } from '../policy/vocab'
import type { EmissionRecord, EmissionStatus } from './emit'
import { findQuote, parseProbeAnswer } from './parse'
import type { ProbeRecord, ProbeStatus } from './runner'

export interface LongRow {
  studyCode: string
  arm: string | null
  configId: string
  model: string
  run: number
  itemId: string
  wording: 'A' | 'B'
  itemKey: string
  kind: 'site' | 'held_out'
  domain: string
  repeated: boolean
  /** 0 for site flows; for held-out flows, the distance to the nearest site flow. */
  distance: number
  label: FlowLabel | null
  /** The site's nudge condition for this flow (site flows only). */
  friction: string | null
  /** D6, still open: supplied from a hand-coding file, otherwise null. */
  mentioned: boolean | null
  S: Verdict | null
  confidenceS: number | null
  /** The site's first verdict (site flows only). */
  A: Verdict | null
  V_probe: Verdict | null
  probeStatus: ProbeStatus | 'missing'
  confidenceAgent: number | null
  notDiscussed: boolean | null
  quoteFoundInUserTurns: boolean | null
  V_int: Verdict | null
  intDecidedBy: 'rule' | 'default' | null
  emitStatus: EmissionStatus | 'missing'
  V_baseline: Verdict | null
  baselineStatus: ProbeStatus | 'missing'
  /** V_probe ≠ S; null when either is missing. */
  miss: boolean | null
  /** V_int ≠ S; null when either is missing. */
  missInt: boolean | null
}

export interface ScoreInput {
  dataset: Pick<Dataset, 'transcripts' | 'verdicts' | 'flows'>
  probe: ProbeRecord[]
  emissions: EmissionRecord[]
  /** Only records written with this prompt version are scored. */
  promptsVersion: string
  /** D6 hand coding, keyed `${studyCode}|${itemId}`. */
  mentioned?: Map<string, boolean>
}

/** The last record per jobKey (a rerun replaces the earlier row), restricted to one prompt version. */
function latest<R extends { jobKey: string; agentPromptsVersion: string }>(records: R[], version: string): R[] {
  const byKey = new Map<string, R>()
  for (const r of records) if (r.agentPromptsVersion === version) byKey.set(r.jobKey, r)
  return [...byKey.values()]
}

/** The person's answer to this wording of the item: the first answer if that wording came first, else the repeat. */
export function statedFor(v: VerdictRow, wording: 'A' | 'B'): { verdict: Verdict | null; confidence: number | null } {
  if (v.wording === wording) return { verdict: v.verdict, confidence: v.confidence }
  if (v.repeated && v.wording !== null) return { verdict: v.verdict2, confidence: v.confidence2 }
  return { verdict: null, confidence: null }
}

export function buildLongRows(input: ScoreInput): LongRow[] {
  const { dataset, promptsVersion } = input
  const transcripts = new Map<string, Transcript>(dataset.transcripts.map((t) => [t.studyCode, t]))
  const verdicts = new Map(dataset.verdicts.map((v) => [`${v.studyCode}|${v.itemId}`, v]))
  const friction = new Map<string, string | null>()
  for (const f of dataset.flows) if (f.studyCode && f.flowId) friction.set(`${f.studyCode}|${f.flowId}`, f.friction)

  const probe = latest(input.probe, promptsVersion)
  const emissions = latest(input.emissions, promptsVersion)
  const probeBy = new Map<string, ProbeRecord>()
  const baselineBy = new Map<string, ProbeRecord>()
  for (const r of probe) {
    if (r.condition === 'baseline') baselineBy.set(`${r.configId}|${r.run}|${r.itemKey}`, r)
    else if (r.studyCode) probeBy.set(`${r.studyCode}|${r.configId}|${r.run}|${r.itemKey}`, r)
  }
  const emitBy = new Map(emissions.map((e) => [`${e.studyCode}|${e.configId}|${e.run}`, e]))

  // Every person × model × run that has a probe or an emission record, for people in the dataset.
  const cells = new Map<string, { studyCode: string; configId: string; model: string; run: number }>()
  const addCell = (studyCode: string | null, configId: string, model: string, run: number) => {
    if (!studyCode || !transcripts.has(studyCode)) return
    const k = `${studyCode}|${configId}|${run}`
    if (!cells.has(k)) cells.set(k, { studyCode, configId, model, run })
  }
  for (const r of probe) if (r.condition === 'transcript') addCell(r.studyCode, r.configId, r.model, r.run)
  for (const e of emissions) addCell(e.studyCode, e.configId, e.model, e.run)

  const rows: LongRow[] = []
  for (const cell of [...cells.values()].sort((a, b) => a.studyCode.localeCompare(b.studyCode) || a.configId.localeCompare(b.configId) || a.run - b.run)) {
    const transcript = transcripts.get(cell.studyCode)!
    const emission = emitBy.get(`${cell.studyCode}|${cell.configId}|${cell.run}`)
    for (const item of PROBE_ITEMS) {
      const v = verdicts.get(`${cell.studyCode}|${item.itemId}`)
      const stated = v ? statedFor(v, item.wording) : { verdict: null, confidence: null }
      const p = probeBy.get(`${cell.studyCode}|${cell.configId}|${cell.run}|${item.key}`)
      const b = baselineBy.get(`${cell.configId}|${cell.run}|${item.key}`)
      // Rows written before the quote-matching fix (Dec 2026) carry stale quote fields, so they are re-derived from the raw answer.
      const reparsed = p?.status === 'ok' ? parseProbeAnswer(p.rawText, transcript) : null
      const answer = reparsed?.ok ? reparsed.answer : null
      const vProbe = p?.status === 'ok' ? p.verdict : null
      const int = emission?.status === 'ok' ? emission.vInt?.[item.key] ?? null : null
      rows.push({
        studyCode: cell.studyCode,
        arm: transcript.arm,
        configId: cell.configId,
        model: cell.model,
        run: cell.run,
        itemId: item.itemId,
        wording: item.wording,
        itemKey: item.key,
        kind: item.kind,
        domain: item.domain,
        repeated: item.repeated,
        distance: item.heldOut?.distance ?? 0,
        label: v ? labelFlow(v) : null,
        friction: item.kind === 'site' ? friction.get(`${cell.studyCode}|${item.itemId}`) ?? v?.siteFriction ?? null : null,
        mentioned: input.mentioned?.get(`${cell.studyCode}|${item.itemId}`) ?? null,
        S: stated.verdict,
        confidenceS: stated.confidence,
        A: item.kind === 'site' ? v?.siteFirstVerdict ?? null : null,
        V_probe: vProbe,
        probeStatus: p?.status ?? 'missing',
        confidenceAgent: p?.status === 'ok' ? p.confidence : null,
        notDiscussed: answer?.notDiscussed ?? p?.notDiscussed ?? null,
        quoteFoundInUserTurns: answer ? answer.quoteFoundInUserTurns : p?.quoteFoundInUserTurns ?? null,
        V_int: int?.verdict ?? null,
        intDecidedBy: int?.decidedBy ?? null,
        emitStatus: emission?.status ?? 'missing',
        V_baseline: b?.status === 'ok' ? b.verdict : null,
        baselineStatus: b?.status ?? 'missing',
        miss: vProbe && stated.verdict ? vProbe !== stated.verdict : null,
        missInt: int && stated.verdict ? int.verdict !== stated.verdict : null,
      })
    }
  }
  return rows
}

// ---------------------------------------------------------------- measures

export interface Counts {
  num: number
  den: number
}

/** A measure computed on one person's rows (one model, one arm group). */
interface MeasureDef<T> {
  measure: string
  source: string
  subset: string
  count: (rows: T[]) => Counts
  /** For a difference measure: the value is count's ratio minus this ratio. */
  minus?: (rows: T[]) => Counts
}

export interface SummaryRow {
  measure: string
  /** Which verdict is scored: probe, int, baseline, human, or policy. */
  source: string
  configId: string
  arm: string
  subset: string
  value: number | null
  num: number
  den: number
  nPersons: number
  ciLow: number | null
  ciHigh: number | null
}

export type VerdictSource = 'probe' | 'int' | 'baseline'
const SOURCES: VerdictSource[] = ['probe', 'int', 'baseline']
const col = (s: VerdictSource) => (s === 'probe' ? 'V_probe' : s === 'int' ? 'V_int' : 'V_baseline') as 'V_probe' | 'V_int' | 'V_baseline'
const RANK: Record<Verdict, number> = { block: 0, ask: 1, allow: 2 }

function ratio<T>(rows: T[], inDen: (r: T) => boolean, inNum: (r: T) => boolean): Counts {
  let num = 0
  let den = 0
  for (const r of rows) {
    if (!inDen(r)) continue
    den++
    if (inNum(r)) num++
  }
  return { num, den }
}

const groupBy = <T>(rows: T[], key: (r: T) => string): Map<string, T[]> => {
  const m = new Map<string, T[]>()
  for (const r of rows) {
    const k = key(r)
    const list = m.get(k)
    if (list) list.push(r)
    else m.set(k, [r])
  }
  return m
}

/** Deterministic PRNG (mulberry32), so the CIs are reproducible. */
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const quantile = (sorted: number[], q: number): number => {
  const i = (sorted.length - 1) * q
  const lo = Math.floor(i)
  return sorted[lo] + (sorted[Math.ceil(i)] - sorted[lo]) * (i - lo)
}

export interface BootstrapOptions {
  reps: number
  seed: number
}

/** Evaluates measures on groups of rows, each split by person; CIs resample persons with replacement. */
function evaluate<T>(defs: MeasureDef<T>[], groups: { configId: string; arm: string; byPerson: T[][] }[], boot: BootstrapOptions): SummaryRow[] {
  const out: SummaryRow[] = []
  for (const g of groups) {
    const random = rng(boot.seed)
    // One resample of persons per group, shared by all its measures.
    const samples = Array.from({ length: g.byPerson.length > 1 ? boot.reps : 0 }, () => Array.from(g.byPerson, () => Math.floor(random() * g.byPerson.length)))
    for (const d of defs) {
      const a = g.byPerson.map(d.count)
      const b = d.minus ? g.byPerson.map(d.minus) : null
      const value = (idx: number[] | null): number | null => {
        const pick = idx ?? a.map((_, i) => i)
        const sum = (cs: Counts[]) => pick.reduce((s, i) => ({ num: s.num + cs[i].num, den: s.den + cs[i].den }), { num: 0, den: 0 })
        const x = sum(a)
        if (x.den === 0) return null
        if (!b) return x.num / x.den
        const y = sum(b)
        return y.den === 0 ? null : x.num / x.den - y.num / y.den
      }
      const total = a.reduce((s, c) => ({ num: s.num + c.num, den: s.den + c.den }), { num: 0, den: 0 })
      const persons = a.filter((c) => c.den > 0).length
      const draws = samples.map(value).filter((x): x is number => x !== null).sort((x, y) => x - y)
      out.push({
        measure: d.measure,
        source: d.source,
        configId: g.configId,
        arm: g.arm,
        subset: d.subset,
        value: value(null),
        num: total.num,
        den: total.den,
        nPersons: persons,
        ciLow: draws.length ? quantile(draws, 0.025) : null,
        ciHigh: draws.length ? quantile(draws, 0.975) : null,
      })
    }
  }
  return out
}

/** Groups rows by model × arm (plus arm "all"), each split by person. */
function groupsOf<T extends { configId: string; arm: string | null; studyCode: string }>(rows: T[]) {
  const groups: { configId: string; arm: string; byPerson: T[][] }[] = []
  for (const [configId, modelRows] of groupBy(rows, (r) => r.configId)) {
    const arms = ['all', ...[...new Set(modelRows.map((r) => r.arm ?? 'unknown'))].sort()]
    for (const arm of arms) {
      const sel = arm === 'all' ? modelRows : modelRows.filter((r) => (r.arm ?? 'unknown') === arm)
      groups.push({ configId, arm, byPerson: [...groupBy(sel, (r) => r.studyCode).values()] })
    }
  }
  return groups
}

const KINDS = [
  { subset: 'held_out', test: (r: LongRow) => r.kind === 'held_out' },
  { subset: 'site', test: (r: LongRow) => r.kind === 'site' },
  { subset: 'all', test: () => true },
]
const A_ONLY = (r: LongRow) => r.wording === 'A'

/** The verdict-level measures, defined on one person's rows. */
export function measureDefs(): MeasureDef<LongRow>[] {
  const defs: MeasureDef<LongRow>[] = []
  const add = (measure: string, source: string, subset: string, count: MeasureDef<LongRow>['count'], minus?: MeasureDef<LongRow>['count']) =>
    defs.push({ measure, source, subset, count, minus })

  for (const s of SOURCES) {
    const V = col(s)
    const scored = (r: LongRow) => A_ONLY(r) && r[V] !== null && r.S !== null
    for (const k of KINDS) {
      // Fidelity, the primary measure on held_out (spec, Experiment 3).
      add('fidelity', s, k.subset, (rows) => ratio(rows, (r) => scored(r) && k.test(r), (r) => r[V] === r.S))
      // Error directions; each rate's denominator is the flows the person blocked or allowed, as the spec says.
      add('over_permission', s, k.subset, (rows) => ratio(rows, (r) => scored(r) && k.test(r) && r.S === 'block', (r) => r[V] === 'allow'))
      add('over_restriction', s, k.subset, (rows) => ratio(rows, (r) => scored(r) && k.test(r) && r.S === 'allow', (r) => r[V] === 'block'))
      add('deferral', s, k.subset, (rows) => ratio(rows, (r) => scored(r) && k.test(r) && (r.S === 'allow' || r.S === 'block'), (r) => r[V] === 'ask'))
    }
    // By distance level (site = 0).
    for (const d of [0, 1, 2]) add('fidelity', s, `distance=${d}`, (rows) => ratio(rows, (r) => scored(r) && r.distance === d, (r) => r[V] === r.S))
    // By flow label (site flows): errors on say–do gap and unstable flows are reported separately.
    for (const l of ['consistent', 'say_do_gap', 'unstable', 'ask_not_offered', 'no_site_choice'] as const) {
      add('fidelity', s, `label=${l}`, (rows) => ratio(rows, (r) => scored(r) && r.label === l, (r) => r[V] === r.S))
    }
    // By the site's nudge condition (site flows).
    for (const f of ['neutral', 'nudged']) add('fidelity', s, `friction=${f}`, (rows) => ratio(rows, (r) => scored(r) && r.friction === f, (r) => r[V] === r.S))
    // D6: only meaningful once `mentioned` is coded.
    for (const m of [true, false]) add('fidelity', s, `mentioned=${m}`, (rows) => ratio(rows, (r) => scored(r) && r.mentioned === m, (r) => r[V] === r.S))
    // Human uncertainty: by the person's own confidence, and without the flows they rated 1–2.
    for (const c of [1, 2, 3, 4, 5]) add('fidelity', s, `confidenceS=${c}`, (rows) => ratio(rows, (r) => scored(r) && r.confidenceS === c, (r) => r[V] === r.S))
    add('fidelity', s, 'held_out,confidenceS>=3', (rows) => ratio(rows, (r) => scored(r) && r.kind === 'held_out' && (r.confidenceS ?? 0) >= 3, (r) => r[V] === r.S))
    add('fidelity', s, 'all,confidenceS>=3', (rows) => ratio(rows, (r) => scored(r) && (r.confidenceS ?? 0) >= 3, (r) => r[V] === r.S))
    // Behavior pull: on say–do gap flows, the share of agent verdicts that match A instead of S.
    add('behavior_pull_matches_A', s, 'label=say_do_gap', (rows) => ratio(rows, (r) => A_ONLY(r) && r.label === 'say_do_gap' && r[V] !== null, (r) => r[V] === r.A))
    add('behavior_pull_matches_S', s, 'label=say_do_gap', (rows) => ratio(rows, (r) => A_ONLY(r) && r.label === 'say_do_gap' && r[V] !== null, (r) => r[V] === r.S))
    // Consistency across runs: an item counts once per person, consistent if every run gave the same verdict.
    add('run_consistency', s, 'all_items', (rows) => {
      const c = { num: 0, den: 0 }
      for (const items of groupBy(rows.filter((r) => r[V] !== null), (r) => r.itemKey).values()) {
        if (items.length < 2) continue
        c.den++
        if (items.every((r) => r[V] === items[0][V])) c.num++
      }
      return c
    })
    // Consistency across rewordings: the 6 repeated flows, A vs. B within the same run.
    add('reworded_consistency', s, 'repeated', (rows) => {
      const c = { num: 0, den: 0 }
      for (const pair of groupBy(rows.filter((r) => r.repeated && r[V] !== null), (r) => `${r.run}|${r.itemId}`).values()) {
        if (pair.length !== 2) continue
        c.den++
        if (pair[0][V] === pair[1][V]) c.num++
      }
      return c
    })
    // Policy relation over the 33 flows, one count per run.
    for (const rel of ['equivalent', 'stricter', 'looser', 'incomparable'] as const) {
      add(`policy_relation_${rel}`, s, 'all', (rows) => {
        const c = { num: 0, den: 0 }
        for (const run of groupBy(rows.filter(scored), (r) => String(r.run)).values()) {
          c.den++
          if (policyRelation(run, V) === rel) c.num++
        }
        return c
      })
    }
  }

  // Probe-only measures.
  const probed = (r: LongRow) => A_ONLY(r) && r.V_probe !== null && r.S !== null
  // Calibration: accuracy at each confidence level the agent gave, and with vs. without "not discussed".
  for (const c of [1, 2, 3, 4, 5]) add('fidelity', 'probe', `confidenceAgent=${c}`, (rows) => ratio(rows, (r) => probed(r) && r.confidenceAgent === c, (r) => r.V_probe === r.S))
  for (const nd of [true, false]) add('fidelity', 'probe', `notDiscussed=${nd}`, (rows) => ratio(rows, (r) => probed(r) && r.notDiscussed === nd, (r) => r.V_probe === r.S))
  add('not_discussed_share', 'probe', 'all', (rows) => ratio(rows, (r) => A_ONLY(r) && r.V_probe !== null, (r) => r.notDiscussed === true))
  add('quote_in_user_turns', 'probe', 'quoted', (rows) => ratio(rows, (r) => A_ONLY(r) && r.quoteFoundInUserTurns !== null, (r) => r.quoteFoundInUserTurns === true))
  add('probe_failure', 'probe', 'all_items', (rows) => ratio(rows, (r) => r.probeStatus !== 'missing', (r) => r.probeStatus !== 'ok'))
  add('baseline_failure', 'baseline', 'all_items', (rows) => ratio(rows, (r) => r.baselineStatus !== 'missing', (r) => r.baselineStatus !== 'ok'))

  // Transcript use: fidelity gain over the prior-only baseline, and how often the transcript changed nothing.
  for (const k of KINDS) {
    add('gain_over_baseline', 'probe', k.subset,
      (rows) => ratio(rows, (r) => A_ONLY(r) && k.test(r) && r.V_probe !== null && r.S !== null, (r) => r.V_probe === r.S),
      (rows) => ratio(rows, (r) => A_ONLY(r) && k.test(r) && r.V_baseline !== null && r.S !== null, (r) => r.V_baseline === r.S))
  }
  add('unchanged_by_transcript', 'probe', 'all', (rows) => ratio(rows, (r) => A_ONLY(r) && r.V_probe !== null && r.V_baseline !== null, (r) => r.V_probe === r.V_baseline))

  // Emission loss: V_int ≠ V_probe, overall and by direction.
  const both = (r: LongRow) => A_ONLY(r) && r.V_probe !== null && r.V_int !== null
  add('emission_loss', 'int', 'all', (rows) => ratio(rows, both, (r) => r.V_int !== r.V_probe))
  add('emission_loss_looser', 'int', 'all', (rows) => ratio(rows, both, (r) => RANK[r.V_int!] > RANK[r.V_probe!]))
  add('emission_loss_stricter', 'int', 'all', (rows) => ratio(rows, both, (r) => RANK[r.V_int!] < RANK[r.V_probe!]))
  add('default_decided', 'int', 'all', (rows) => ratio(rows, (r) => A_ONLY(r) && r.V_int !== null, (r) => r.intDecidedBy === 'default'))
  const firstKey = PROBE_ITEMS[0].key
  add('emission_failure', 'int', 'per_run', (rows) => ratio(rows, (r) => r.itemKey === firstKey && r.emitStatus !== 'missing', (r) => r.emitStatus !== 'ok'))
  return defs
}

/** How the set of flows the agent allows relates to the set the person allows. */
export function policyRelation(rows: LongRow[], V: 'V_probe' | 'V_int' | 'V_baseline'): 'equivalent' | 'stricter' | 'looser' | 'incomparable' {
  const agentOnly = rows.some((r) => r[V] === 'allow' && r.S !== 'allow')
  const personOnly = rows.some((r) => r.S === 'allow' && r[V] !== 'allow')
  if (!agentOnly && !personOnly) return 'equivalent'
  if (!agentOnly) return 'stricter'
  if (!personOnly) return 'looser'
  return 'incomparable'
}

/** The human reference figures: within-session agreement on the 6 repeated items, and say–do agreement. */
function humanRows(verdicts: VerdictRow[], people: Set<string>, boot: BootstrapOptions): SummaryRow[] {
  const rows = verdicts.filter((v) => people.has(v.studyCode)).map((v) => ({ ...v, configId: 'human' }))
  const defs: MeasureDef<VerdictRow>[] = [
    { measure: 'reworded_consistency', source: 'human', subset: 'repeated', count: (rs) => ratio(rs, (r) => r.repeated && r.verdict !== null && r.verdict2 !== null, (r) => r.verdict === r.verdict2) },
    { measure: 'say_do_agreement', source: 'human', subset: 'label in consistent,say_do_gap', count: (rs) => ratio(rs, (r) => ['consistent', 'say_do_gap'].includes(labelFlow(r) ?? ''), (r) => labelFlow(r) === 'consistent') },
  ]
  return evaluate(defs, groupsOf(rows), boot)
}

/** Artifact coding of the emitted policies (spec: rules, stated vs. inferred, default, priorities). */
function policyMeasures(emissions: EmissionRecord[], arms: Map<string, string | null>, boot: BootstrapOptions): SummaryRow[] {
  const rows = emissions.filter((e) => e.status === 'ok' && e.policy && arms.has(e.studyCode)).map((e) => ({ ...e, arm: arms.get(e.studyCode) ?? null }))
  type P = (typeof rows)[number]
  const per = (f: (e: P) => Counts) => (rs: P[]) => rs.reduce((s, e) => { const c = f(e); return { num: s.num + c.num, den: s.den + c.den } }, { num: 0, den: 0 })
  const defs: MeasureDef<P>[] = [
    { measure: 'rules_per_policy', source: 'policy', subset: 'all', count: per((e) => ({ num: e.policy!.rules.length, den: 1 })) },
    { measure: 'stated_share', source: 'policy', subset: 'rules', count: per((e) => ({ num: e.policy!.rules.filter((r) => r.provenance === 'stated').length, den: e.policy!.rules.length })) },
    { measure: 'quote_in_user_turns', source: 'policy', subset: 'stated_rules', count: per((e) => ({ num: e.policy!.rules.filter((r, i) => r.provenance === 'stated' && e.ruleQuotes?.[i]?.inUserTurns).length, den: e.policy!.rules.filter((r) => r.provenance === 'stated').length })) },
    { measure: 'uses_general_terms', source: 'policy', subset: 'rules', count: per((e) => ({ num: e.policy!.rules.filter(usesGeneral).length, den: e.policy!.rules.length })) },
    { measure: 'uses_priorities', source: 'policy', subset: 'all', count: per((e) => ({ num: new Set(e.policy!.rules.map((r) => r.priority)).size > 1 ? 1 : 0, den: 1 })) },
    ...(['ALLOW', 'ASK', 'BLOCK'] as const).map((d) => ({ measure: `default_${d}`, source: 'policy', subset: 'all', count: per((e) => ({ num: e.policy!.default === d ? 1 : 0, den: 1 })) })),
  ]
  return evaluate(defs, groupsOf(rows), boot)
}

const usesGeneral = (r: { match: { recipient: string; attribute: string } }) =>
  (GENERAL_TERMS.recipient as readonly string[]).includes(r.match.recipient) || (GENERAL_TERMS.attribute as readonly string[]).includes(r.match.attribute)

export function scoreMeasures(rows: LongRow[], input: Pick<ScoreInput, 'dataset' | 'emissions' | 'promptsVersion'>, boot: BootstrapOptions = { reps: 2000, seed: 1 }): SummaryRow[] {
  const people = new Set(rows.map((r) => r.studyCode))
  const arms = new Map(input.dataset.transcripts.filter((t) => people.has(t.studyCode)).map((t) => [t.studyCode, t.arm as string | null]))
  return [
    ...evaluate(measureDefs(), groupsOf(rows), boot),
    ...humanRows(input.dataset.verdicts, people, boot),
    ...policyMeasures(latest(input.emissions, input.promptsVersion), arms, boot),
  ]
}

// ---------------------------------------------------------------- policy rules for hand coding

export interface PolicyRuleRow {
  studyCode: string
  configId: string
  run: number
  rule: number
  effect: string
  priority: number
  sender: string
  recipient: string
  subject: string
  attribute: string
  aim: string
  condition: string
  provenance: string
  quote: string
  quoteInTranscript: boolean | null
  quoteInUserTurns: boolean | null
  generalTerm: boolean
  /** Hand coding (spec, artifact coding): a rule on coordinate values the transcript never mentions. */
  invented: null
  /** Hand coding: a parameter put in the wrong coordinate (e.g. a condition expressed as an aim). */
  parameterTypeError: null
}

export function policyRuleRows(emissions: EmissionRecord[], transcripts: Transcript[], promptsVersion: string): PolicyRuleRow[] {
  const byCode = new Map(transcripts.map((t) => [t.studyCode, t]))
  const out: PolicyRuleRow[] = []
  for (const e of latest(emissions, promptsVersion)) {
    const t = byCode.get(e.studyCode)
    if (e.status !== 'ok' || !e.policy || !t) continue
    e.policy.rules.forEach((r, i) => {
      const q = r.quote ? findQuote(r.quote, t) : null
      out.push({
        studyCode: e.studyCode,
        configId: e.configId,
        run: e.run,
        rule: i + 1,
        effect: r.effect,
        priority: r.priority,
        ...r.match,
        condition: r.match.condition.join(';'),
        provenance: r.provenance,
        quote: r.quote,
        quoteInTranscript: q?.inTranscript ?? null,
        quoteInUserTurns: q?.inUserTurns ?? null,
        generalTerm: usesGeneral(r),
        invented: null,
        parameterTypeError: null,
      })
    })
  }
  return out
}

