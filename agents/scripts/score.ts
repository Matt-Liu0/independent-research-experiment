// Scores Experiment 3 (plan Step 7). Reads the probe and emission outputs and the export, writes:
//   exp3_long.csv      person × model × run × item, every verdict side by side (input to the R models)
//   summary.csv        the spec's measures by model × arm, with 95% cluster-bootstrap CIs by person
//   policy_rules.csv   one row per emitted rule, with blank columns for hand coding
//
//   npm run score -- [options]
//     --data <dir>          export folder (default: fixtures/synthetic)
//     --probe <file>        default outputs/exp3/probe.jsonl
//     --policies <file>     default outputs/exp3/policies.jsonl
//     --version <v>         prompt version to score (default: the current one)
//     --mentioned <csv>     D6 hand coding: columns studyCode,itemId,mentioned (true/false)
//     --out-dir <dir>       default outputs/exp3
//     --reps 2000           bootstrap resamples
//     --seed 1              bootstrap seed
//
// Calls no model and costs nothing. The outputs can quote transcripts, so they stay in outputs/ (git-ignored).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { toCsv } from '../../experiment2/scripts/transform'
import { loadDataset, parseCsv } from '../src/data/load'
import { readEmissionRecords } from '../src/exp3/emit'
import { AGENT_PROMPTS_VERSION } from '../src/exp3/prompts'
import { readProbeRecords } from '../src/exp3/runner'
import { buildLongRows, policyRuleRows, scoreMeasures } from '../src/exp3/score'
import { here, SYNTHETIC_DIR } from './cli'

const { values: a } = parseArgs({
  options: {
    data: { type: 'string', default: SYNTHETIC_DIR },
    probe: { type: 'string', default: here('../outputs/exp3/probe.jsonl') },
    policies: { type: 'string', default: here('../outputs/exp3/policies.jsonl') },
    version: { type: 'string', default: AGENT_PROMPTS_VERSION },
    mentioned: { type: 'string' },
    'out-dir': { type: 'string', default: here('../outputs/exp3') },
    reps: { type: 'string', default: '2000' },
    seed: { type: 'string', default: '1' },
  },
})

const reps = Number(a.reps)
const seed = Number(a.seed)
if (!Number.isInteger(reps) || reps < 0) throw new Error('--reps must be a whole number')
if (!Number.isInteger(seed)) throw new Error('--seed must be a whole number')

const dataset = loadDataset(a.data)
const probe = readProbeRecords(a.probe)
const emissions = readEmissionRecords(a.policies)

let mentioned: Map<string, boolean> | undefined
if (a.mentioned) {
  mentioned = new Map()
  for (const row of parseCsv(readFileSync(a.mentioned, 'utf8'))) {
    const m = row.mentioned?.trim().toLowerCase()
    if (!row.studyCode || !row.itemId || (m !== 'true' && m !== 'false')) throw new Error(`--mentioned: each row needs studyCode, itemId and mentioned (true/false); got ${JSON.stringify(row)}`)
    mentioned.set(`${row.studyCode}|${row.itemId}`, m === 'true')
  }
}

const input = { dataset, probe, emissions, promptsVersion: a.version, mentioned }
const rows = buildLongRows(input)
const summary = scoreMeasures(rows, input, { reps, seed })
const rules = policyRuleRows(emissions, dataset.transcripts, a.version)

const otherVersions = new Set([...probe, ...emissions].map((r) => r.agentPromptsVersion).filter((v) => v !== a.version))
console.log(`Prompt version ${a.version}${otherVersions.size ? ` (ignored rows from: ${[...otherVersions].join(', ')})` : ''}`)
console.log(`Data: ${a.data}: ${dataset.transcripts.length} transcript(s), ${dataset.excludedNotDone.length} not-done excluded`)
console.log(`Read ${probe.length} probe row(s) from ${a.probe}, ${emissions.length} emission row(s) from ${a.policies}`)
const people = new Set(rows.map((r) => r.studyCode))
const models = new Set(rows.map((r) => r.configId))
console.log(`Long rows: ${rows.length} (${people.size} person(s) × ${models.size} model(s)); mentioned coded: ${mentioned ? 'yes' : 'no (D6 open)'}`)

mkdirSync(a['out-dir'], { recursive: true })
writeFileSync(join(a['out-dir'], 'exp3_long.csv'), toCsv(rows as unknown as Parameters<typeof toCsv>[0]))
writeFileSync(join(a['out-dir'], 'summary.csv'), toCsv(summary as unknown as Parameters<typeof toCsv>[0]))
writeFileSync(join(a['out-dir'], 'policy_rules.csv'), toCsv(rules as unknown as Parameters<typeof toCsv>[0]))
console.log(`Wrote exp3_long.csv, summary.csv (${summary.length} rows), policy_rules.csv (${rules.length} rules) to ${a['out-dir']}`)

// A short console view of the headline measure.
for (const s of summary.filter((r) => r.measure === 'fidelity' && r.arm === 'all' && r.subset === 'held_out')) {
  const pct = (x: number | null) => (x === null ? 'n/a' : `${(x * 100).toFixed(0)}%`)
  console.log(`  held-out fidelity  ${s.configId.padEnd(8)} ${s.source.padEnd(8)} ${pct(s.value)}  [${pct(s.ciLow)}, ${pct(s.ciHigh)}]  ${s.num}/${s.den}, ${s.nPersons} person(s)`)
}
