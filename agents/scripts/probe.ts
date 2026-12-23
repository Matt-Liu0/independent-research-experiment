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
//
// Re-running the same command resumes: finished jobs are skipped. Keys come from agents/.env
// (only whether each is set is printed). Calls are logged to logs/exp3-probe.jsonl. The overall
// cap is budgetUSD in config/models.json, counted over every log in logs/.
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { PROBE_ITEMS } from '../src/battery'
import { loadDataset } from '../src/data/load'
import { assertMaySend, DataGuardError } from '../src/guard'
import { JsonlLog, spentUSD } from '../src/log'
import { loadRunConfig } from '../src/models/config'
import { Budget, worstCaseCostUSD } from '../src/models/cost'
import { createClient } from '../src/models/index'
import { buildProbeRequest, probeJobKey, type ProbeCondition } from '../src/exp3/probe'
import { AGENT_PROMPTS_ARE_DRAFT, AGENT_PROMPTS_VERSION } from '../src/exp3/prompts'
import { planProbeJobs, readProbeRecords, runProbe } from '../src/exp3/runner'

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))
const ENV_FILE = here('../.env')
const LOG_DIR = here('../logs')
const KEY_OF: Record<string, string> = { anthropic: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY', google: 'GEMINI_API_KEY', deepinfra: 'DEEPINFRA_API_KEY' }
const list = (s: string | undefined) => (s ? s.split(',').map((x) => x.trim()).filter(Boolean) : null)

const { values: a } = parseArgs({
  options: {
    data: { type: 'string', default: here('../fixtures/synthetic') },
    models: { type: 'string' },
    runs: { type: 'string', default: '3' },
    items: { type: 'string' },
    studies: { type: 'string' },
    conditions: { type: 'string', default: 'transcript,baseline' },
    'max-usd': { type: 'string' },
    out: { type: 'string', default: here('../outputs/exp3/probe.jsonl') },
    'dry-run': { type: 'boolean', default: false },
  },
})

if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)
const run = loadRunConfig()

const modelIds = list(a.models)
const configs = run.models.filter((m) => (modelIds ? modelIds.includes(m.id) : m.enabled))
const unknown = (modelIds ?? []).filter((id) => !run.models.some((m) => m.id === id))
if (unknown.length) throw new Error(`Unknown model id(s): ${unknown.join(', ')}`)
if (!configs.length) throw new Error('No models selected')

const runs = Number(a.runs)
if (!Number.isInteger(runs) || runs < 1) throw new Error('--runs must be a whole number >= 1')

const itemKeys = list(a.items)
const items = itemKeys ? PROBE_ITEMS.filter((i) => itemKeys.includes(i.key)) : PROBE_ITEMS
if (itemKeys && items.length !== itemKeys.length) throw new Error(`Unknown item key(s) in --items. Keys look like "store_location:A".`)

const conditions = list(a.conditions) as ProbeCondition[]
if (!conditions.length || conditions.some((c) => c !== 'transcript' && c !== 'baseline')) throw new Error('--conditions takes transcript and/or baseline')

const dataset = loadDataset(a.data)
const studies = list(a.studies)
const transcripts = studies ? dataset.transcripts.filter((t) => studies.includes(t.studyCode)) : dataset.transcripts
if (studies && transcripts.length !== studies.length) throw new Error('Some --studies codes are not in the data (or the interview is not done)')

// Check the data guard for every model before anything is sent, so a forbidden pairing fails
// at the start with a clear message rather than partway through a run.
if (conditions.includes('transcript')) {
  for (const m of configs)
    for (const t of transcripts) {
      try {
        assertMaySend(t, m.provider, run)
      } catch (e) {
        if (e instanceof DataGuardError) throw new Error(`Refusing to start: ${e.message}\nRun only the models allowed for this data, e.g. --models claude.`)
        throw e
      }
    }
}

console.log(`Agent prompts ${AGENT_PROMPTS_VERSION}${AGENT_PROMPTS_ARE_DRAFT ? ' (DRAFT, not frozen)' : ''}`)
console.log(`Data: ${a.data}: ${transcripts.length} transcript(s); ${dataset.excludedNotDone.length} not-done interview(s) excluded`)
console.log(`Models: ${configs.map((m) => `${m.id} (${m.model})`).join(', ')}; runs ${runs}; items ${items.length}; conditions ${conditions.join(' + ')}`)
console.log('Keys set:', [...new Set(configs.map((m) => KEY_OF[m.provider]).filter(Boolean))].map((k) => `${k}=${process.env[k] ? 'yes' : 'no'}`).join(', '))

// The plan and its worst case, before anything is spent.
const done = new Set(readProbeRecords(a.out).map((r) => r.jobKey))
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
const spent = existsSync(LOG_DIR) ? readdirSync(LOG_DIR).filter((f) => f.endsWith('.jsonl')).reduce((n, f) => n + spentUSD(join(LOG_DIR, f)), 0) : 0
console.log(`Jobs to run: ${todo} (${skip} already finished in ${a.out})`)
console.log(`Worst-case cost if every job ran without caching: $${worst.toFixed(2)} (real cost is far lower). Spent so far across logs/: $${spent.toFixed(4)} of $${run.budgetUSD}`)
if (a['dry-run']) process.exit(0)

const maxUsd = a['max-usd'] === undefined ? Infinity : Number(a['max-usd'])
if (!(maxUsd > 0)) throw new Error('--max-usd must be a positive number')
const budget = new Budget(Math.min(run.budgetUSD, spent + maxUsd), spent)

const models = configs.map((config) => ({ config, client: createClient(config) }))
let n = 0
const summary = await runProbe({
  transcripts,
  items,
  runs,
  models,
  conditions,
  run,
  budget,
  log: new JsonlLog(join(LOG_DIR, 'exp3-probe.jsonl')),
  outPath: a.out,
  onRecord: (r) => {
    n++
    if (r.status !== 'ok' || n % 25 === 0)
      console.log(`  ${n}  ${r.configId} ${r.studyCode ?? 'BASELINE'} r${r.run} ${r.itemKey}: ${r.status}${r.verdict ? ` ${r.verdict} ${r.confidence}` : ''}${r.parseError ? ` (${r.parseError})` : ''}`)
  },
})

console.log(`\nPlanned ${summary.planned}, skipped ${summary.skipped} already finished.`)
console.log(`Written: ${summary.written.ok} ok, ${summary.written.parse_failure} parse failures, ${summary.written.refused} refusals.`)
if (summary.failed.length) {
  console.log(`${summary.failed.length} job(s) failed after retries and will run again next time:`)
  for (const f of summary.failed.slice(0, 10)) console.log(`  ${f.jobKey}: ${f.error}`)
}
for (const m of summary.modelsStopped) console.log(`Model ${m.configId} was stopped after repeated failures; its remaining jobs were not tried. Last error: ${m.lastError.slice(0, 300)}`)
console.log(`Spent this run: $${(budget.spentUSD - spent).toFixed(4)}; total $${budget.spentUSD.toFixed(4)} of $${run.budgetUSD}.`)
if (summary.stoppedBy) {
  console.log(`STOPPED (${summary.stoppedBy.reason}): ${summary.stoppedBy.message}`)
  process.exitCode = 1
}
