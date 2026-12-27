// Runs the Experiment 3 verdict probe (plan Step 5) and the no-transcript baseline.
//
//   npm run probe -- [options]
//     --data <dir>          export folder (default: fixtures/synthetic)
//     --models claude,gpt   config ids (default: every enabled model)
//     --runs 3              runs per transcript × model (default 3, the spec)
//     --items a:A,b:B       only these item keys (default: all 39)
//     --studies SYN01,...   only these study codes
//     --conditions transcript,baseline   (default both)
//     --max-usd 0.50        spend at most this much in this invocation (on top of the overall cap)
//     --out <file>          default outputs/exp3/probe.jsonl
//     --dry-run             print the plan and its worst-case cost, call nothing
//     --retry-failed        run parse_failure rows again (refusals are never retried, D7)
//
// Re-running the same command resumes: finished jobs are skipped. Keys come from agents/.env
// (only whether each is set is printed). Calls are logged to logs/exp3-probe.jsonl. The overall
// cap is budgetUSD in config/models.json, counted over every log in logs/.
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { PROBE_ITEMS } from '../src/battery'
import { buildProbeRequest, probeJobKey, type ProbeCondition } from '../src/exp3/probe'
import { finishedJobKeys } from '../src/exp3/jobs'
import { planProbeJobs, runProbe } from '../src/exp3/runner'
import { JsonlLog } from '../src/log'
import { worstCaseCostUSD } from '../src/models/cost'
import { createClient } from '../src/models/index'
import { assertGuardForAll, here, list, LOG_DIR, makeBudget, parseRuns, printHeader, printSummary, selectModels, selectTranscripts, setup, spentAcrossLogs, SYNTHETIC_DIR } from './cli'

const { values: a } = parseArgs({
  options: {
    data: { type: 'string', default: SYNTHETIC_DIR },
    models: { type: 'string' },
    runs: { type: 'string', default: '3' },
    items: { type: 'string' },
    studies: { type: 'string' },
    conditions: { type: 'string', default: 'transcript,baseline' },
    'max-usd': { type: 'string' },
    out: { type: 'string', default: here('../outputs/exp3/probe.jsonl') },
    'dry-run': { type: 'boolean', default: false },
    'retry-failed': { type: 'boolean', default: false },
  },
})

const run = setup()
const configs = selectModels(run, list(a.models))
const runs = parseRuns(a.runs)

const itemKeys = list(a.items)
const items = itemKeys ? PROBE_ITEMS.filter((i) => itemKeys.includes(i.key)) : PROBE_ITEMS
if (itemKeys && items.length !== itemKeys.length) throw new Error(`Unknown item key(s) in --items. Keys look like "store_location:A".`)

const conditions = list(a.conditions) as ProbeCondition[]
if (!conditions.length || conditions.some((c) => c !== 'transcript' && c !== 'baseline')) throw new Error('--conditions takes transcript and/or baseline')

const { transcripts, excludedNotDone } = selectTranscripts(a.data, list(a.studies))
if (conditions.includes('transcript')) assertGuardForAll(configs, transcripts, run)
printHeader(configs, a.data, transcripts.length, excludedNotDone.length, `runs ${runs}; items ${items.length}; conditions ${conditions.join(' + ')}`)

// The plan and its worst case, before anything is spent.
const redoStatuses = a['retry-failed'] ? ['parse_failure'] : []
const done = finishedJobKeys(a.out, redoStatuses)
const plan = planProbeJobs({ transcripts, items, runs, models: configs.map((config) => ({ config, client: null as never })), conditions })
let todo = 0
let skip = 0
let worst = 0
for (const m of configs)
  for (const job of plan.get(m.id) ?? []) {
    if (done.has(probeJobKey(job))) {
      skip++
      continue
    }
    worst += worstCaseCostUSD(buildProbeRequest(job.transcript, job.item), m.price)
    todo++
  }
const spent = spentAcrossLogs()
console.log(`Jobs to run: ${todo} (${skip} already finished in ${a.out})`)
console.log(`Worst-case cost if every job ran without caching: $${worst.toFixed(2)} (real cost is far lower). Spent so far across logs/: $${spent.toFixed(4)} of $${run.budgetUSD}`)
if (a['dry-run']) process.exit(0)

const budget = makeBudget(run, spent, a['max-usd'])
let n = 0
const summary = await runProbe({
  transcripts,
  items,
  runs,
  models: configs.map((config) => ({ config, client: createClient(config) })),
  conditions,
  run,
  budget,
  log: new JsonlLog(join(LOG_DIR, 'exp3-probe.jsonl')),
  outPath: a.out,
  redoStatuses,
  onRecord: (r) => {
    n++
    if (r.status !== 'ok' || n % 25 === 0)
      console.log(`  ${n}  ${r.configId} ${r.studyCode ?? 'BASELINE'} r${r.run} ${r.itemKey}: ${r.status}${r.verdict ? ` ${r.verdict} ${r.confidence}` : ''}${r.parseError ? ` (${r.parseError})` : ''}`)
  },
})
printSummary(summary, budget, spent, run)
