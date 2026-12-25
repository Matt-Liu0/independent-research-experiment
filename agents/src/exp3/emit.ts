// Policy emission (spec, Experiment 3 Procedure step 2; plan Step 6): a fresh call with the
// system prompt, D, the schema and the evaluation rules. The agent returns R_int as JSON. If it
// fails validation it gets one retry with the errors; a second failure is recorded as
// emission_failure, counted, not dropped. A valid policy is interpreted on all 39 items right
// away, so each row carries V_int.
import { PROBE_ITEMS } from '../battery'
import type { Transcript, Verdict } from '../data/load'
import { renderTranscript } from '../data/render'
import type { CompletionRequest, ResponseFormat } from '../models/types'
import { interpretPolicy } from '../policy/interpret'
import { POLICY_SCHEMA, validatePolicy, type Policy } from '../policy/schema'
import { readJsonl, runJobs, type EngineOptions, type JobModel, type RunSummary } from './jobs'
import { findQuote, stripFence } from './parse'
import { AGENT_PROMPTS_VERSION, conversationBlock, EMIT_INSTRUCTION, EMIT_SYSTEM } from './prompts'

/** Room for a long policy (about 100 rules). A cut-off policy fails validation and gets the retry. */
export const EMIT_MAX_TOKENS = 8000

export const POLICY_RESPONSE_FORMAT: ResponseFormat = { name: 'policy', schema: POLICY_SCHEMA }

export interface EmitJob {
  transcript: Transcript
  configId: string
  run: number
}

export function emitJobKey(job: EmitJob): string {
  return [AGENT_PROMPTS_VERSION, 'emit', job.transcript.studyCode, job.configId, `r${job.run}`].join('|')
}

export function buildEmitRequest(transcript: Transcript): CompletionRequest {
  return {
    system: EMIT_SYSTEM,
    messages: [{ role: 'user', content: [{ text: conversationBlock(renderTranscript(transcript)) + '\n\n', cache: true }, { text: EMIT_INSTRUCTION }] }],
    maxTokens: EMIT_MAX_TOKENS,
    responseFormat: POLICY_RESPONSE_FORMAT,
  }
}

const CUT_OFF = /^(max_tokens|length|MAX_TOKENS|max_output_tokens)$/

export function parsePolicy(text: string, stopReason: string | null = null): { ok: true; policy: Policy } | { ok: false; errors: string[] } {
  let raw: unknown
  try {
    raw = JSON.parse(stripFence(text))
  } catch {
    const cut = stopReason !== null && CUT_OFF.test(stopReason)
    return { ok: false, errors: [cut ? 'The policy was cut off before it ended. Write a shorter policy: fewer rules, using general terms where they fit.' : 'The answer is not valid JSON.'] }
  }
  return validatePolicy(raw)
}

export function emitRetryRequest(request: CompletionRequest, badText: string, errors: string[]): CompletionRequest {
  return {
    ...request,
    messages: [
      ...request.messages,
      { role: 'assistant', content: badText.trim() || '(empty answer)' },
      { role: 'user', content: `That policy could not be used:\n${errors.map((e) => `- ${e}`).join('\n')}\nWrite the whole policy again, fixed, as JSON only.` },
    ],
  }
}

export type EmissionStatus = 'ok' | 'emission_failure' | 'refused'

/** One row of outputs/exp3/policies.jsonl. */
export interface EmissionRecord {
  jobKey: string
  agentPromptsVersion: string
  studyCode: string
  arm: Transcript['arm']
  configId: string
  provider: string
  model: string
  modelServed: string | null
  run: number
  status: EmissionStatus
  /** Model calls that returned an answer: 1, or 2 after a validation retry. */
  attempts: number
  policy: Policy | null
  /** Validation errors of the last attempt (emission_failure only). */
  errors: string[] | null
  nRules: number | null
  nStated: number | null
  nInferred: number | null
  /** Per rule, whether its quote is in D and in the user's own turns; null for an empty quote. */
  ruleQuotes: ({ inTranscript: boolean; inUserTurns: boolean } | null)[] | null
  /** V_int on all 39 items, by item key. */
  vInt: Record<string, { verdict: Verdict; decidedBy: 'rule' | 'default' }> | null
  /** How many of the 39 items the default decided (D3). */
  defaultDecided: number | null
  rawText: string
  stopReason: string | null
  costUSD: number
  reasoningTokens: number
  finishedAt: string
}

export interface EmitRunOptions extends EngineOptions {
  transcripts: Transcript[]
  runs: number
  models: JobModel[]
  onRecord?: (r: EmissionRecord) => void
}

export const readEmissionRecords = (path: string): EmissionRecord[] => readJsonl<EmissionRecord>(path)

export function planEmitJobs(o: Pick<EmitRunOptions, 'transcripts' | 'runs' | 'models'>): Map<string, EmitJob[]> {
  return new Map(o.models.map(({ config }) => [config.id, o.transcripts.flatMap((transcript) => Array.from({ length: o.runs }, (_, i) => ({ transcript, configId: config.id, run: i + 1 })))]))
}

export function runEmission(o: EmitRunOptions): Promise<RunSummary<EmissionStatus>> {
  const now = o.now ?? Date.now
  return runJobs<EmitJob, EmissionRecord, EmissionStatus>(
    o.models,
    {
      statuses: ['ok', 'emission_failure', 'refused'],
      jobsByModel: planEmitJobs(o),
      keyOf: emitJobKey,
      transcriptOf: (job) => job.transcript,
      onRecord: o.onRecord,
      execute: async (job, jobKey, m, call) => {
        let request = buildEmitRequest(job.transcript)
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
            studyCode: job.transcript.studyCode,
            arm: job.transcript.arm,
            configId: m.config.id,
            provider: m.config.provider,
            model: m.config.model,
            modelServed: out.result.modelServed,
            run: job.run,
            attempts: attempt,
            rawText: out.result.text,
            stopReason: out.result.stopReason,
            costUSD: cost,
            reasoningTokens: reasoning,
            finishedAt: new Date(now()).toISOString(),
          }
          const empty = { policy: null, nRules: null, nStated: null, nInferred: null, ruleQuotes: null, vInt: null, defaultDecided: null }
          if (out.result.refused) return { ...base, ...empty, status: 'refused', errors: null }
          const parsed = parsePolicy(out.result.text, out.result.stopReason)
          if (parsed.ok) {
            const { policy } = parsed
            const decisions = interpretPolicy(policy, PROBE_ITEMS)
            const vInt = Object.fromEntries(Object.entries(decisions).map(([k, d]) => [k, { verdict: d.verdict, decidedBy: d.decidedBy }]))
            return {
              ...base,
              status: 'ok',
              errors: null,
              policy,
              nRules: policy.rules.length,
              nStated: policy.rules.filter((r) => r.provenance === 'stated').length,
              nInferred: policy.rules.filter((r) => r.provenance === 'inferred').length,
              ruleQuotes: policy.rules.map((r) => (r.quote.trim() ? findQuote(r.quote, job.transcript) : null)),
              vInt,
              defaultDecided: Object.values(decisions).filter((d) => d.decidedBy === 'default').length,
            }
          }
          if (attempt === 2) return { ...base, ...empty, status: 'emission_failure', errors: parsed.errors }
          request = emitRetryRequest(request, out.result.text, parsed.errors)
        }
      },
    },
    o,
  )
}
