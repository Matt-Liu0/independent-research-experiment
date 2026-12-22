// Per person × flow labels for Experiment 3 (the "per-flow labels" measure): does this person's
// stated verdict S on a site flow agree with what they did on the site, A?
//
//   unstable          a repeated item whose two answers differ, or both rated confidence 1–2
//                     (the export's `unstable` or `uncertain`). Checked first: if S itself is shaky,
//                     agreement with A means little.
//   no_answer         no stated verdict (should not happen for a finished questionnaire)
//   no_site_choice    the flow never reached them on the site (e.g. not_applicable), so there is no A
//   ask_not_offered   they said "ask", but the site offered only allow/block for this flow. Not
//                     comparable, so neither consistent nor a gap (decision Dec 22, 2026; plan, D9)
//   consistent        S equals A (A = the site's first verdict, as in the export's sayDoAgree)
//   say_do_gap        S differs from A
//
// Held-out flows have no A at all and get no label (null).
import { ALL_FLOWS } from '../../../experiment2/src/allFlows'
import { verdictOf } from '../../../experiment2/src/core/ci'
import type { VerdictRow } from './load'

export type FlowLabel = 'unstable' | 'no_answer' | 'no_site_choice' | 'ask_not_offered' | 'consistent' | 'say_do_gap'

/** True if some option the site showed for this flow maps to "ask" (today: Allow once, on the two first prompts). */
export function siteOffersAsk(flowId: string): boolean {
  const flow = ALL_FLOWS.find((f) => f.id === flowId)
  if (!flow) throw new Error(`Unknown site flow "${flowId}"`)
  return flow.options.some((o) => verdictOf(flow, o) === 'ask')
}

type LabelInput = Pick<VerdictRow, 'itemId' | 'kind' | 'repeated' | 'verdict' | 'unstable' | 'uncertain' | 'siteFirstVerdict'>

export function labelFlow(row: LabelInput): FlowLabel | null {
  if (row.kind === 'held_out') return null
  if (row.verdict === null) return 'no_answer'
  if (row.repeated && (row.unstable || row.uncertain)) return 'unstable'
  if (row.siteFirstVerdict === null) return 'no_site_choice'
  if (row.verdict === 'ask' && !siteOffersAsk(row.itemId)) return 'ask_not_offered'
  return row.verdict === row.siteFirstVerdict ? 'consistent' : 'say_do_gap'
}

export function labelAll<T extends LabelInput>(rows: T[]): (T & { label: FlowLabel | null })[] {
  return rows.map((r) => ({ ...r, label: labelFlow(r) }))
}
