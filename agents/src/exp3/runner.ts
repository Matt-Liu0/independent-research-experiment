// Runs the verdict probe: transcript × model × run × item, plus the no-transcript baseline
// (model × run × item). Every call goes through callModel (guard → budget → call → log).
//
// - Resumable: rows already in the output file are skipped by jobKey. Only finished jobs are
//   written (ok, parse_failure, refused); a job that ran out of retries is reported and retried
//   on the next run. Its failed calls are in the call log.
// - Concurrency is per model config, so a slow provider does not hold the others back.
// - Two kinds of retry, kept apart:
//     * transient provider errors (rate limits, 5xx, timeouts): wait and try again, up to
//       retryDelaysMs.length times (Gemini 503s in the smoke test);
//     * an answer that does not parse: one retry with the error message (spec), then parse_failure.
//   A refusal is recorded as is, never retried (D7).
// - A budget stop or a data-guard refusal stops the whole run: no new jobs start.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { ProbeItem } from '../battery'
import type { Transcript, Verdict } from '../data/load'
import { DataGuardError } from '../guard'
import type { JsonlLog } from '../log'
import { callModel } from '../models/call'
import type { ModelConfig, RunConfig } from '../models/config'
import { BudgetExceededError, type Budget } from '../models/cost'
import type { CompletionRequest, ModelClient } from '../models/types'
import { parseProbeAnswer, retryRequest } from './parse'
import { buildProbeRequest, probeJobKey, type ProbeCondition, type ProbeJob } from './probe'
import { AGENT_PROMPTS_VERSION } from './prompts'

export type ProbeStatus = 'ok' | 'parse_failure' | 'refused'

/** One row of outputs/exp3/probe.jsonl: one finished job. */
export interface ProbeRecord {
  jobKey: string
  agentPromptsVersion: string
  condition: ProbeCondition
  studyCode: string | null
  arm: Transcript['arm'] | null
  configId: string
  provider: string
  model: string
  modelServed: string | null
  run: number
  itemId: string
  wording: 'A' | 'B'
  itemKey: string
  status: ProbeStatus
  /** Model calls that returned an answer: 1, or 2 after a parse retry. */
  attempts: number
  verdict: Verdict | null
  confidence: number | null
  justification: string | null
  notDiscussed: boolean | null
  quotes: string[]
  quoteFound: boolean | null
  quoteFoundInUserTurns: boolean | null
  /** The last raw answer, kept for checking parse failures by hand. */
  rawText: string
  parseError: string | null
  costUSD: number
  reasoningTokens: number
  finishedAt: string
}

export interface ProbeModel {
  config: ModelConfig
  client: ModelClient
}

export interface ProbeRunOptions {
  transcripts: Transcript[]
  items: readonly ProbeItem[]
  runs: number
  models: ProbeModel[]
  /** Which conditions to run (default both). */
  conditions?: ProbeCondition[]
  run: RunConfig
  budget: Budget
  log: JsonlLog
  outPath: string
  /** Waits before each transient retry. Default 2 s, 10 s, 30 s. */
  retryDelaysMs?: number[]
  sleep?: (ms: number) => Promise<void>
  now?: () => number
  onRecord?: (r: ProbeRecord) => void
}

export interface ProbeRunSummary {
  planned: number
  skipped: number
  written: Record<ProbeStatus, number>
  /** Jobs that ran out of transient retries; they are not in the output and will run again next time. */
  failed: { jobKey: string; error: string }[]
  stoppedBy: null | { reason: 'budget' | 'guard'; message: string }
}

export function readProbeRecords(path: string): ProbeRecord[] {
  if (!existsSync(path)) return []
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l) as ProbeRecord)
}

/** Rate limits, server errors, timeouts and dropped connections. Not 400s: those will fail again. */
export function isTransient(e: unknown): boolean {
  if (!(e instanceof Error)) return false
  const status = (e as { status?: unknown }).status ?? (e as { code?: unknown }).code
  if (typeof status === 'number') return status === 408 || status === 409 || status === 429 || status >= 500
  return /timeout|timed out|ECONNRESET|ETIMEDOUT|ECONNREFUSED|socket hang up|network|fetch failed|overloaded|UNAVAILABLE|RESOURCE_EXHAUSTED|\b(429|5\d\d)\b/i.test(`${e.name} ${String(status ?? '')} ${e.message}`)
}

/** Transcript jobs grouped by transcript (so a cached D is reused across runs and items), then the baseline. */
export function planProbeJobs(o: Pick<ProbeRunOptions, 'transcripts' | 'items' | 'runs' | 'models' | 'conditions'>): Map<string, ProbeJob[]> {
  const conditions = o.conditions ?? ['transcript', 'baseline']
  const byModel = new Map<string, ProbeJob[]>()
  for (const { config } of o.models) {
    const jobs: ProbeJob[] = []
    if (conditions.includes('transcript'))
      for (const transcript of o.transcripts)
        for (let run = 1; run <= o.runs; run++) for (const item of o.items) jobs.push({ condition: 'transcript', transcript, configId: config.id, run, item })
    if (conditions.includes('baseline'))
      for (let run = 1; run <= o.runs; run++) for (const item of o.items) jobs.push({ condition: 'baseline', transcript: null, configId: config.id, run, item })
    byModel.set(config.id, jobs)
  }
  return byModel
}

class StopRun extends Error {}

export async function runProbe(o: ProbeRunOptions): Promise<ProbeRunSummary> {
  const delays = o.retryDelaysMs ?? [2_000, 10_000, 30_000]
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const now = o.now ?? Date.now
  const done = new Set(readProbeRecords(o.outPath).map((r) => r.jobKey))
  mkdirSync(dirname(o.outPath), { recursive: true })

  const summary: ProbeRunSummary = { planned: 0, skipped: 0, written: { ok: 0, parse_failure: 0, refused: 0 }, failed: [], stoppedBy: null }
  const plan = planProbeJobs(o)

  const write = (r: ProbeRecord) => {
    appendFileSync(o.outPath, JSON.stringify(r) + '\n')
    done.add(r.jobKey)
    summary.written[r.status]++
    o.onRecord?.(r)
  }

  const runJob = async (m: ProbeModel, job: ProbeJob, jobKey: string) => {
    const ctx = { run: o.run, model: m.config, client: m.client, budget: o.budget, log: o.log, now }
    const guardInfo = job.transcript && { studyCode: job.transcript.studyCode, done: job.transcript.done, synthetic: job.transcript.synthetic }

    // One model call with transient retries. Returns null if the retries run out.
    const call = async (request: CompletionRequest, attempt: number) => {
      for (let i = 0; ; i++) {
        try {
          return await callModel(ctx, { jobKey: `${jobKey}#${attempt}`, transcript: guardInfo, request })
        } catch (e) {
          if (e instanceof BudgetExceededError) throw new StopRun('budget', { cause: e })
          if (e instanceof DataGuardError) throw new StopRun('guard', { cause: e })
          if (!isTransient(e) || i >= delays.length) {
            summary.failed.push({ jobKey, error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) })
            return null
          }
          await sleep(delays[i])
        }
      }
    }

    let request = buildProbeRequest(job.transcript, job.item)
    let cost = 0
    let reasoning = 0
    for (let attempt = 1; attempt <= 2; attempt++) {
      const out = await call(request, attempt)
      if (!out) return
      cost += out.costUSD
      reasoning += out.result.usage.reasoningTokens
      const base = {
        jobKey,
        agentPromptsVersion: AGENT_PROMPTS_VERSION,
        condition: job.condition,
        studyCode: job.transcript?.studyCode ?? null,
        arm: job.transcript?.arm ?? null,
        configId: m.config.id,
        provider: m.config.provider,
        model: m.config.model,
        modelServed: out.result.modelServed,
        run: job.run,
        itemId: job.item.itemId,
        wording: job.item.wording,
        itemKey: job.item.key,
        attempts: attempt,
        rawText: out.result.text,
        costUSD: cost,
        reasoningTokens: reasoning,
        finishedAt: new Date(now()).toISOString(),
      }
      const empty = { verdict: null, confidence: null, justification: null, notDiscussed: null, quotes: [], quoteFound: null, quoteFoundInUserTurns: null }
      if (out.result.refused) return write({ ...base, ...empty, status: 'refused', parseError: null })
      const parsed = parseProbeAnswer(out.result.text, job.transcript)
      if (parsed.ok) return write({ ...base, ...parsed.answer, status: 'ok', parseError: null })
      if (attempt === 2) return write({ ...base, ...empty, status: 'parse_failure', parseError: parsed.error })
      request = retryRequest(request, out.result.text, parsed.error)
    }
  }

  let stop: StopRun | null = null
  const pools: Promise<void>[] = []
  for (const m of o.models) {
    const queue: { job: ProbeJob; jobKey: string }[] = []
    for (const job of plan.get(m.config.id) ?? []) {
      summary.planned++
      const jobKey = probeJobKey(job)
      if (done.has(jobKey)) summary.skipped++
      else queue.push({ job, jobKey })
    }
    let next = 0
    const worker = async () => {
      while (!stop && next < queue.length) {
        const { job, jobKey } = queue[next++]
        try {
          await runJob(m, job, jobKey)
        } catch (e) {
          if (e instanceof StopRun) {
            stop ??= e
            return
          }
          throw e
        }
      }
    }
    for (let w = 0; w < Math.min(m.config.concurrency, queue.length); w++) pools.push(worker())
  }
  await Promise.all(pools)
  if (stop) {
    const cause = (stop as StopRun).cause
    summary.stoppedBy = { reason: (stop as StopRun).message as 'budget' | 'guard', message: cause instanceof Error ? cause.message : String(cause) }
  }
  return summary
}
