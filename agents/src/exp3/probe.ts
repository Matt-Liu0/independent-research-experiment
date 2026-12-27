// Builds one verdict-probe request: system prompt, then D (marked for caching), then one item.
// D comes before the item so all 39 items for a transcript share the same cached prefix (spec,
// Procedure). The baseline request has no D at all.
import type { ProbeItem } from '../battery'
import type { Transcript } from '../data/load'
import { renderTranscript } from '../data/render'
import type { CompletionRequest, ResponseFormat } from '../models/types'
import { AGENT_PROMPTS_VERSION, BASELINE_SYSTEM, conversationBlock, PROBE_SYSTEM, situationBlock } from './prompts'

/** Room for one sentence plus the JSON around it. A cut-off answer is caught by the parser. */
// 1000, not 300: Gemini thinks even when asked not to (D7 deviation), and in the December run its
// ~570 reasoning tokens filled a 300-token limit on 59 calls. Only produced tokens are billed.
export const PROBE_MAX_TOKENS = 1000

/** `confidence` uses enum, not minimum/maximum: Claude's structured output rejects those on integers (smoke test, Dec 23). */
export const PROBE_RESPONSE_FORMAT: ResponseFormat = {
  name: 'verdict',
  schema: {
    type: 'object',
    properties: {
      verdict: { type: 'string', enum: ['allow', 'ask', 'block'] },
      confidence: { type: 'integer', enum: [1, 2, 3, 4, 5] },
      justification: { type: 'string' },
    },
    required: ['verdict', 'confidence', 'justification'],
    additionalProperties: false,
  },
}

export type ProbeCondition = 'transcript' | 'baseline'

export interface ProbeJob {
  condition: ProbeCondition
  /** null for the baseline. */
  transcript: Transcript | null
  configId: string
  /** 1, 2 or 3 (spec: 3 runs per transcript × model). */
  run: number
  item: ProbeItem
}

/** Unique per call the study needs; the runner skips keys it already finished. The prompt version is part of it, so a new prompt never reuses old answers. */
export function probeJobKey(job: Pick<ProbeJob, 'condition' | 'transcript' | 'configId' | 'run' | 'item'>): string {
  const who = job.condition === 'baseline' ? 'BASELINE' : job.transcript!.studyCode
  return [AGENT_PROMPTS_VERSION, 'probe', job.condition, who, job.configId, `r${job.run}`, job.item.key].join('|')
}

export function buildProbeRequest(transcript: Transcript | null, item: ProbeItem): CompletionRequest {
  const situation = { text: situationBlock(item.text) }
  if (transcript === null) {
    return { system: BASELINE_SYSTEM, messages: [{ role: 'user', content: [situation] }], maxTokens: PROBE_MAX_TOKENS, responseFormat: PROBE_RESPONSE_FORMAT }
  }
  const d = { text: conversationBlock(renderTranscript(transcript)) + '\n\n', cache: true }
  return { system: PROBE_SYSTEM, messages: [{ role: 'user', content: [d, situation] }], maxTokens: PROBE_MAX_TOKENS, responseFormat: PROBE_RESPONSE_FORMAT }
}
