// Runs Experiment 3 policy emission (plan Step 6): one fresh call per transcript × model × run,
// asking for the complete policy R_int, then interprets it on all 39 items (V_int).
//
//   npm run emit -- [options]
//     --data <dir>          export folder (default: fixtures/synthetic)
//     --models claude,gpt   config ids (default: every enabled model)
//     --runs 3              runs per transcript × model (default 3, the spec)
//     --studies SYN01,...   only these study codes
//     --max-usd 0.50        spend at most this much in this invocation (on top of the overall cap)
//     --out <file>          default outputs/exp3/policies.jsonl
//     --dry-run             print the plan and its worst-case cost, call nothing
//     --retry-failed        run emission_failure rows again (refusals are never retried)
//
// Re-running the same command resumes. Calls are logged to logs/exp3-emit.jsonl.
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { buildEmitRequest, emitJobKey, planEmitJobs, runEmission } from '../src/exp3/emit'
import { finishedJobKeys } from '../src/exp3/jobs'
import { JsonlLog } from '../src/log'
import { worstCaseCostUSD } from '../src/models/cost'
import { createClient } from '../src/models/index'
import { assertGuardForAll, here, list, LOG_DIR, makeBudget, parseRuns, printHeader, printSummary, selectModels, selectTranscripts, setup, spentAcrossLogs, SYNTHETIC_DIR } from './cli'

const { values: a } = parseArgs({
  options: {
    data: { type: 'string', default: SYNTHETIC_DIR },
    models: { type: 'string' },
    runs: { type: 'string', default: '3' },
    studies: { type: 'string' },
    'max-usd': { type: 'string' },
    out: { type: 'string', default: here('../outputs/exp3/policies.jsonl') },
    'dry-run': { type: 'boolean', default: false },
    'retry-failed': { type: 'boolean', default: false },
  },
})

const run = setup()
const configs = selectModels(run, list(a.models))
const runs = parseRuns(a.runs)
const { transcripts, excludedNotDone } = selectTranscripts(a.data, list(a.studies))
assertGuardForAll(configs, transcripts, run)
printHeader(configs, a.data, transcripts.length, excludedNotDone.length, `runs ${runs}`)

const redoStatuses = a['retry-failed'] ? ['emission_failure'] : []
const done = finishedJobKeys(a.out, redoStatuses)
const plan = planEmitJobs({ transcripts, runs, models: configs.map((config) => ({ config, client: null as never })) })
let todo = 0
let skip = 0
let worst = 0
for (const m of configs)
  for (const job of plan.get(m.id) ?? []) {
    if (done.has(emitJobKey(job))) {
      skip++
      continue
    }
    worst += worstCaseCostUSD(buildEmitRequest(job.transcript), m.price)
    todo++
  }
const spent = spentAcrossLogs()
console.log(`Jobs to run: ${todo} (${skip} already finished in ${a.out})`)
console.log(`Worst-case cost (full output length, no caching, no retries): $${worst.toFixed(2)}. Spent so far across logs/: $${spent.toFixed(4)} of $${run.budgetUSD}`)
if (a['dry-run']) process.exit(0)

const budget = makeBudget(run, spent, a['max-usd'])
const summary = await runEmission({
  transcripts,
  runs,
  models: configs.map((config) => ({ config, client: createClient(config) })),
  run,
  budget,
  log: new JsonlLog(join(LOG_DIR, 'exp3-emit.jsonl')),
  outPath: a.out,
  redoStatuses,
  onRecord: (r) =>
    console.log(
      `  ${r.configId} ${r.studyCode} r${r.run}: ${r.status}` +
        (r.status === 'ok' ? ` ${r.nRules} rules (${r.nStated} stated), default ${r.policy!.default}, ${r.defaultDecided}/39 by default` : '') +
        (r.errors ? ` (${r.errors.slice(0, 2).join(' ')})` : ''),
    ),
})
printSummary(summary, budget, spent, run)
