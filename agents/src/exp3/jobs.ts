// The job engine shared by the verdict probe and policy emission. It owns everything that must
// behave the same for both:
// - Resumable: rows already in the output file are skipped by jobKey. Only finished jobs are
//   written; a job that ran out of retries is reported and runs again next time. Its failed
//   calls are in the call log. With redoStatuses, rows of those statuses (e.g. parse_failure)
//   count as unfinished and run again; the new row is appended and supersedes the old one (the
//   scorer keeps the latest row per jobKey).
// - Concurrency is per model config, so a slow provider does not hold the others back.
// - Transient provider errors (rate limits, 5xx, timeouts; Gemini 503s in the smoke test) wait
//   and retry, up to retryDelaysMs.length times. A long quota (e.g. a daily limit) is not retried.
// - A model whose jobs fail maxConsecutiveFailures times in a row is stopped on its own, so the
//   other models finish.
// - A budget stop or a data-guard refusal stops the whole run: no new jobs start.
// Every call goes through callModel (guard → budget → call → log).
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Transcript } from '../data/load'
import { DataGuardError } from '../guard'
import type { JsonlLog } from '../log'
import { callModel, type CallOutcome } from '../models/call'
import type { ModelConfig, RunConfig } from '../models/config'
import { BudgetExceededError, type Budget } from '../models/cost'
import type { CompletionRequest, ModelClient } from '../models/types'

export interface JobModel {
  config: ModelConfig
  client: ModelClient
}

export interface EngineOptions {
  run: RunConfig
  budget: Budget
  log: JsonlLog
  outPath: string
  /** Rows with one of these statuses are run again instead of skipped (e.g. ['parse_failure']). */
  redoStatuses?: readonly string[]
  /** A model whose jobs fail this many times in a row (after retries) is stopped; the others go on. Default 5. */
  maxConsecutiveFailures?: number
  /** Waits before each transient retry. Default 2 s, 10 s, 30 s. */
  retryDelaysMs?: number[]
  sleep?: (ms: number) => Promise<void>
  now?: () => number
}

export interface RunSummary<S extends string> {
  planned: number
  skipped: number
  written: Record<S, number>
  /** Jobs that ran out of transient retries; they are not in the output and will run again next time. */
  failed: { jobKey: string; error: string }[]
  /** Models stopped after too many failures in a row (e.g. an exhausted quota). Their remaining jobs were not tried. */
  modelsStopped: { configId: string; lastError: string }[]
  stoppedBy: null | { reason: 'budget' | 'guard'; message: string }
}

/** One model call with transient retries; null if the retries ran out (the job then fails). */
export type Caller = (request: CompletionRequest, attempt: number) => Promise<CallOutcome | null>

export interface JobSpec<J, R extends { jobKey: string; status: S }, S extends string> {
  statuses: readonly S[]
  /** The jobs for each model, by config id, in the order they should run. */
  jobsByModel: Map<string, J[]>
  keyOf: (job: J) => string
  transcriptOf: (job: J) => Transcript | null
  /** Runs one job with `call`; returns the row to write, or null if a call failed after retries. */
  execute: (job: J, jobKey: string, model: JobModel, call: Caller) => Promise<R | null>
  onRecord?: (r: R) => void
}

/** Job keys in an output file that count as finished: every row, except those with a status in redo. */
export function finishedJobKeys(path: string, redo: readonly string[] = []): Set<string> {
  const latest = new Map<string, string>()
  for (const r of readJsonl<{ jobKey: string; status: string }>(path)) latest.set(r.jobKey, r.status)
  return new Set([...latest].filter(([, status]) => !redo.includes(status)).map(([k]) => k))
}

export function readJsonl<T>(path: string): T[] {
  if (!existsSync(path)) return []
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l) as T)
}

/** A quota that resets only after hours (e.g. Gemini's free-tier daily limit). Waiting seconds will not help. */
export function isLongQuota(e: unknown): boolean {
  return e instanceof Error && /per day|PerDay|daily|check your plan and billing|insufficient_quota|credit balance/i.test(e.message)
}

/** Rate limits, server errors, timeouts and dropped connections. Not 400s: those will fail again. Not long quotas. */
export function isTransient(e: unknown): boolean {
  if (!(e instanceof Error) || isLongQuota(e)) return false
  const status = (e as { status?: unknown }).status ?? (e as { code?: unknown }).code
  if (typeof status === 'number') return status === 408 || status === 409 || status === 429 || status >= 500
  return /timeout|timed out|ECONNRESET|ETIMEDOUT|ECONNREFUSED|socket hang up|network|fetch failed|overloaded|UNAVAILABLE|RESOURCE_EXHAUSTED|\b(429|5\d\d)\b/i.test(`${e.name} ${String(status ?? '')} ${e.message}`)
}

class StopRun extends Error {
  readonly reason: 'budget' | 'guard'
  constructor(reason: 'budget' | 'guard', cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause))
    this.reason = reason
  }
}

export async function runJobs<J, R extends { jobKey: string; status: S }, S extends string>(
  models: JobModel[],
  spec: JobSpec<J, R, S>,
  o: EngineOptions,
): Promise<RunSummary<S>> {
  const delays = o.retryDelaysMs ?? [2_000, 10_000, 30_000]
  const maxFailures = o.maxConsecutiveFailures ?? 5
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const now = o.now ?? Date.now
  const done = finishedJobKeys(o.outPath, o.redoStatuses)
  mkdirSync(dirname(o.outPath), { recursive: true })

  const written = Object.fromEntries(spec.statuses.map((s) => [s, 0])) as Record<S, number>
  const summary: RunSummary<S> = { planned: 0, skipped: 0, written, failed: [], modelsStopped: [], stoppedBy: null }

  const write = (r: R) => {
    appendFileSync(o.outPath, JSON.stringify(r) + '\n')
    done.add(r.jobKey)
    summary.written[r.status]++
    spec.onRecord?.(r)
  }

  const callerFor = (m: JobModel, job: J, jobKey: string): Caller => {
    const ctx = { run: o.run, model: m.config, client: m.client, budget: o.budget, log: o.log, now }
    const t = spec.transcriptOf(job)
    const guardInfo = t && { studyCode: t.studyCode, done: t.done, synthetic: t.synthetic }
    return async (request, attempt) => {
      for (let i = 0; ; i++) {
        try {
          return await callModel(ctx, { jobKey: `${jobKey}#${attempt}`, transcript: guardInfo, request })
        } catch (e) {
          if (e instanceof BudgetExceededError) throw new StopRun('budget', e)
          if (e instanceof DataGuardError) throw new StopRun('guard', e)
          if (!isTransient(e) || i >= delays.length) {
            summary.failed.push({ jobKey, error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) })
            return null
          }
          await sleep(delays[i])
        }
      }
    }
  }

  let stop: StopRun | null = null
  const pools: Promise<void>[] = []
  for (const m of models) {
    const queue: { job: J; jobKey: string }[] = []
    for (const job of spec.jobsByModel.get(m.config.id) ?? []) {
      summary.planned++
      const jobKey = spec.keyOf(job)
      if (done.has(jobKey)) summary.skipped++
      else queue.push({ job, jobKey })
    }
    let next = 0
    let failuresInARow = 0
    let modelStopped = false
    const worker = async () => {
      while (!stop && !modelStopped && next < queue.length) {
        const { job, jobKey } = queue[next++]
        try {
          const row = await spec.execute(job, jobKey, m, callerFor(m, job, jobKey))
          if (row) {
            write(row)
            failuresInARow = 0
          } else if (++failuresInARow >= maxFailures && !modelStopped) {
            modelStopped = true
            summary.modelsStopped.push({ configId: m.config.id, lastError: summary.failed[summary.failed.length - 1]?.error ?? '' })
          }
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
  if (stop) summary.stoppedBy = { reason: (stop as StopRun).reason, message: (stop as StopRun).message }
  return summary
}
