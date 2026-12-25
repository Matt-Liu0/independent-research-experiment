// Runs the verdict probe: transcript × model × run × item, plus the no-transcript baseline
// (model × run × item), on the shared job engine (jobs.ts: resume, concurrency, transient
// retries, per-model and whole-run stops).
//
// Probe-specific: an answer that does not parse gets the spec's one retry with the error
// message, then is recorded as parse_failure. A refusal is recorded as is, never retried (D7).
import type { ProbeItem } from '../battery'
import type { Transcript, Verdict } from '../data/load'
import { readJsonl, runJobs, type EngineOptions, type JobModel, type RunSummary } from './jobs'
import { parseProbeAnswer, retryRequest } from './parse'
import { buildProbeRequest, probeJobKey, type ProbeCondition, type ProbeJob } from './probe'
import { AGENT_PROMPTS_VERSION } from './prompts'

export { isLongQuota, isTransient } from './jobs'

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

export type ProbeModel = JobModel

export interface ProbeRunOptions extends EngineOptions {
  transcripts: Transcript[]
  items: readonly ProbeItem[]
  runs: number
  models: ProbeModel[]
  /** Which conditions to run (default both). */
  conditions?: ProbeCondition[]
  onRecord?: (r: ProbeRecord) => void
}

export type ProbeRunSummary = RunSummary<ProbeStatus>

export const readProbeRecords = (path: string): ProbeRecord[] => readJsonl<ProbeRecord>(path)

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

export function runProbe(o: ProbeRunOptions): Promise<ProbeRunSummary> {
  const now = o.now ?? Date.now
  return runJobs<ProbeJob, ProbeRecord, ProbeStatus>(
    o.models,
    {
      statuses: ['ok', 'parse_failure', 'refused'],
      jobsByModel: planProbeJobs(o),
      keyOf: probeJobKey,
      transcriptOf: (job) => job.transcript,
      onRecord: o.onRecord,
      execute: async (job, jobKey, m, call) => {
        let request = buildProbeRequest(job.transcript, job.item)
        let cost = 0
        let reasoning = 0
        for (let attempt = 1; ; attempt++) {
          const out = await call(request, attempt)
          if (!out) return null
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
          if (out.result.refused) return { ...base, ...empty, status: 'refused', parseError: null }
          const parsed = parseProbeAnswer(out.result.text, job.transcript)
          if (parsed.ok) return { ...base, ...parsed.answer, status: 'ok', parseError: null }
          if (attempt === 2) return { ...base, ...empty, status: 'parse_failure', parseError: parsed.error }
          request = retryRequest(request, out.result.text, parsed.error)
        }
      },
    },
    o,
  )
}
