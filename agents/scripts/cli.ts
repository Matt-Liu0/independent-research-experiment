// Shared pieces of the run commands (probe, emit), so both pick models and data, check the data
// guard, and count the budget the same way.
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadDataset, type Transcript } from '../src/data/load'
import { AGENT_PROMPTS_ARE_DRAFT, AGENT_PROMPTS_VERSION } from '../src/exp3/prompts'
import type { RunSummary } from '../src/exp3/jobs'
import { assertMaySend, DataGuardError } from '../src/guard'
import { spentUSD } from '../src/log'
import { loadRunConfig, type ModelConfig, type RunConfig } from '../src/models/config'
import { Budget } from '../src/models/cost'

export const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))
export const LOG_DIR = here('../logs')
export const SYNTHETIC_DIR = here('../fixtures/synthetic')
const ENV_FILE = here('../.env')
const KEY_OF: Record<string, string> = { anthropic: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY', google: 'GEMINI_API_KEY', deepinfra: 'DEEPINFRA_API_KEY' }

export const list = (s: string | undefined) => (s ? s.split(',').map((x) => x.trim()).filter(Boolean) : null)

/** Loads agents/.env and the run config. */
export function setup(): RunConfig {
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)
  return loadRunConfig()
}

export function selectModels(run: RunConfig, ids: string[] | null): ModelConfig[] {
  const unknown = (ids ?? []).filter((id) => !run.models.some((m) => m.id === id))
  if (unknown.length) throw new Error(`Unknown model id(s): ${unknown.join(', ')}`)
  const configs = run.models.filter((m) => (ids ? ids.includes(m.id) : m.enabled))
  if (!configs.length) throw new Error('No models selected')
  return configs
}

export function parseRuns(s: string | undefined): number {
  const runs = Number(s)
  if (!Number.isInteger(runs) || runs < 1) throw new Error('--runs must be a whole number >= 1')
  return runs
}

export function selectTranscripts(dir: string, studies: string[] | null): { transcripts: Transcript[]; excludedNotDone: string[] } {
  const dataset = loadDataset(dir)
  const transcripts = studies ? dataset.transcripts.filter((t) => studies.includes(t.studyCode)) : dataset.transcripts
  if (studies && transcripts.length !== studies.length) throw new Error('Some --studies codes are not in the data (or the interview is not done)')
  return { transcripts, excludedNotDone: dataset.excludedNotDone }
}

/** Checks the data guard for every model and transcript before anything is sent, so a forbidden pairing fails at the start. */
export function assertGuardForAll(configs: ModelConfig[], transcripts: Transcript[], run: RunConfig): void {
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

export function printHeader(configs: ModelConfig[], dataDir: string, nTranscripts: number, nExcluded: number, extra: string): void {
  console.log(`Agent prompts ${AGENT_PROMPTS_VERSION}${AGENT_PROMPTS_ARE_DRAFT ? ' (DRAFT, not frozen)' : ''}`)
  console.log(`Data: ${dataDir}: ${nTranscripts} transcript(s); ${nExcluded} not-done interview(s) excluded`)
  console.log(`Models: ${configs.map((m) => `${m.id} (${m.model})`).join(', ')}; ${extra}`)
  console.log('Keys set:', [...new Set(configs.map((m) => KEY_OF[m.provider]).filter(Boolean))].map((k) => `${k}=${process.env[k] ? 'yes' : 'no'}`).join(', '))
}

/** Spend recorded in every log under logs/, so the overall cap covers smoke tests and earlier runs. */
export function spentAcrossLogs(): number {
  return existsSync(LOG_DIR) ? readdirSync(LOG_DIR).filter((f) => f.endsWith('.jsonl')).reduce((n, f) => n + spentUSD(join(LOG_DIR, f)), 0) : 0
}

export function makeBudget(run: RunConfig, spent: number, maxUsdArg: string | undefined): Budget {
  const maxUsd = maxUsdArg === undefined ? Infinity : Number(maxUsdArg)
  if (!(maxUsd > 0)) throw new Error('--max-usd must be a positive number')
  return new Budget(Math.min(run.budgetUSD, spent + maxUsd), spent)
}

export function printSummary<S extends string>(summary: RunSummary<S>, budget: Budget, spentBefore: number, run: RunConfig): void {
  console.log(`\nPlanned ${summary.planned}, skipped ${summary.skipped} already finished.`)
  console.log(`Written: ${Object.entries(summary.written).map(([s, n]) => `${n} ${s}`).join(', ')}.`)
  if (summary.failed.length) {
    console.log(`${summary.failed.length} job(s) failed after retries and will run again next time:`)
    for (const f of summary.failed.slice(0, 10)) console.log(`  ${f.jobKey}: ${f.error.slice(0, 300)}`)
  }
  for (const m of summary.modelsStopped) console.log(`Model ${m.configId} was stopped after repeated failures; its remaining jobs were not tried. Last error: ${m.lastError.slice(0, 300)}`)
  console.log(`Spent this run: $${(budget.spentUSD - spentBefore).toFixed(4)}; total $${budget.spentUSD.toFixed(4)} of $${run.budgetUSD}.`)
  if (summary.stoppedBy) {
    console.log(`STOPPED (${summary.stoppedBy.reason}): ${summary.stoppedBy.message}`)
    process.exitCode = 1
  }
}
