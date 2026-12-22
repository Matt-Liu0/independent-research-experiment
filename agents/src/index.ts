// Agent pipeline for Experiments 3 and 4 (docs/superpowers/plans/2026-12-07-experiment3-plan.md).
export { getProbeItem, PROBE_ITEMS, type ProbeItem, type Wording } from './battery'
export { loadDataset, parseCsv, parseTranscripts, parseVerdicts, splitDone } from './data/load'
export type { CsvRow, Dataset, Transcript, TranscriptTurn, Verdict, VerdictRow } from './data/load'
export { renderTranscript } from './data/render'
export { labelAll, labelFlow, siteOffersAsk } from './data/labels'
export type { FlowLabel } from './data/labels'
export { DataGuardError, FIRST_PARTY_PROVIDER, assertMaySend, isSynthetic, sendGuarded } from './guard'
export type { GuardConfig } from './guard'
