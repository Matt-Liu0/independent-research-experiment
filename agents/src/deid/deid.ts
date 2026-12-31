// De-identification (plan D4). The IRB proposal says the research team reads every transcript and
// removes identifying details before analysis. This module helps with that, and runs locally: no
// model call, nothing leaves the machine.
//
//   1. flagTranscripts() finds likely identifiers (emails, phone numbers, web links, @handles,
//      street addresses, ZIP codes, and capitalized words that may be names or places).
//   2. reviewRows() turns them into a review sheet, with one "whole_transcript" row per transcript
//      that a reviewer marks "reviewed" after reading it all, so nobody relies on the flags alone.
//      Reviewers add "manual" rows for anything the flags missed.
//   3. applyReview() refuses to run until every row has a decision, then writes the redacted
//      transcripts with a `deidentified` mark. The guard only lets real transcripts go to
//      non-Anthropic models when they carry that mark.
import type { Transcript } from '../data/load'

export const DEID_VERSION = 'deid-v1'

export type FlagKind = 'email' | 'phone' | 'url' | 'handle' | 'address' | 'zip' | 'capitalized'

/** Where a piece of text is: the instructions box (D0) or a chat turn by index. */
export type Field = 'instructions' | `turn:${number}`

export interface Flag {
  studyCode: string
  field: Field
  role: 'participant' | 'interviewer' | 'instructions'
  kind: FlagKind
  start: number
  match: string
  context: string
}

const PATTERNS: [FlagKind, RegExp][] = [
  ['email', /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g],
  ['url', /\b(?:https?:\/\/|www\.)\S+|\b[\w-]+\.(?:com|org|net|edu|gov|io|co|us)\b\S*/gi],
  ['phone', /(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g],
  ['handle', /(?<![\w.])@[A-Za-z_]\w{1,30}/g],
  ['address', /\b\d{1,6}\s+(?:[A-Z][a-z]+\s+){1,3}(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Dr|Drive|Ln|Lane|Ct|Court|Way|Pl|Place|Hall)\b\.?/g],
  ['zip', /\b\d{5}(?:-\d{4})?\b/g],
]

/**
 * Capitalized words that are not names or places, so they are not flagged: sentence starts are
 * skipped separately. The apps' own names and words the interviewer uses are here too.
 */
const COMMON_CAPITALIZED = new Set(
  `I I'm I'd I've I'll OK Ok Okay Yes No Yeah Hi Hello Thanks Thank Sure Maybe Also But And Or So Then
  Bramble Stride AI App Apps Android iPhone iOS Apple Google Facebook Instagram TikTok Snapchat Amazon
  Continue Done Next Back Uber Lyft DoorDash Instacart Spotify Netflix Strava Fitbit Garmin Venmo GPS Bluetooth Wi-Fi WiFi
  Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July
  August September October November December English US USA`.split(/\s+/),
)

const CAPITALIZED = /\b[A-Z][a-z]+(?:[-'][A-Za-z]+)?\b/g

function fieldsOf(t: Transcript): { field: Field; role: Flag['role']; text: string }[] {
  const out: { field: Field; role: Flag['role']; text: string }[] = []
  if (t.writtenInstructions) out.push({ field: 'instructions', role: 'instructions', text: t.writtenInstructions })
  t.turns.forEach((turn, i) => out.push({ field: `turn:${i}`, role: turn.role, text: turn.text }))
  return out
}

function isSentenceStart(text: string, at: number): boolean {
  const before = text.slice(0, at).trimEnd()
  return before === '' || /[.!?:"“(\n]$/.test(before)
}

function contextOf(text: string, start: number, length: number): string {
  const from = Math.max(0, start - 40)
  const to = Math.min(text.length, start + length + 40)
  return `${from > 0 ? '…' : ''}${text.slice(from, to)}${to < text.length ? '…' : ''}`.replace(/\s+/g, ' ')
}

/** Every likely identifier, in both participants' and the interviewer's turns (the AI can echo details back). */
export function flagTranscripts(transcripts: Transcript[]): Flag[] {
  const flags: Flag[] = []
  for (const t of transcripts) {
    for (const { field, role, text } of fieldsOf(t)) {
      const taken: [number, number][] = []
      const overlaps = (s: number, e: number) => taken.some(([a, b]) => s < b && e > a)
      const add = (kind: FlagKind, start: number, match: string) => {
        if (overlaps(start, start + match.length)) return
        taken.push([start, start + match.length])
        flags.push({ studyCode: t.studyCode, field, role, kind, start, match, context: contextOf(text, start, match.length) })
      }
      for (const [kind, re] of PATTERNS) for (const m of text.matchAll(re)) add(kind, m.index, m[0])
      for (const m of text.matchAll(CAPITALIZED)) {
        if (COMMON_CAPITALIZED.has(m[0]) || isSentenceStart(text, m.index)) continue
        add('capitalized', m.index, m[0])
      }
    }
  }
  return flags.sort((a, b) => a.studyCode.localeCompare(b.studyCode) || fieldOrder(a.field) - fieldOrder(b.field) || a.start - b.start)
}

function fieldOrder(f: Field): number {
  return f === 'instructions' ? -1 : Number(f.slice(5))
}

const REPLACEMENT: Record<FlagKind, string> = {
  email: '[EMAIL]',
  phone: '[PHONE]',
  url: '[LINK]',
  handle: '[HANDLE]',
  address: '[ADDRESS]',
  zip: '[ZIP]',
  capitalized: '[NAME OR PLACE]',
}

/** One row of the review sheet. `decision` is filled in by the reviewer. */
export interface ReviewRow {
  studyCode: string
  kind: FlagKind | 'whole_transcript' | 'manual'
  /** `instructions`, `turn:<n>`, or `*` (every field) for manual rows. Empty on whole_transcript rows. */
  field: string
  start: number | null
  match: string
  context: string
  /** whole_transcript: "reviewed". Flags and manual rows: "redact" or "keep". */
  decision: string
  replacement: string
  note: string
}

export function reviewRows(transcripts: Transcript[]): ReviewRow[] {
  const flags = flagTranscripts(transcripts)
  return transcripts.flatMap((t) => [
    {
      studyCode: t.studyCode,
      kind: 'whole_transcript' as const,
      field: '',
      start: null,
      match: '',
      context: `${t.turns.length} turns. Read it all, add manual rows for anything missed, then write "reviewed".`,
      decision: '',
      replacement: '',
      note: '',
    },
    ...flags
      .filter((f) => f.studyCode === t.studyCode)
      .map((f) => ({ studyCode: f.studyCode, kind: f.kind, field: f.field, start: f.start, match: f.match, context: f.context, decision: '', replacement: REPLACEMENT[f.kind], note: '' })),
  ])
}

export class ReviewError extends Error {
  override name = 'ReviewError'
}

function textOf(t: Transcript, field: string): string | null {
  if (field === 'instructions') return t.writtenInstructions
  const m = /^turn:(\d+)$/.exec(field)
  return m ? (t.turns[Number(m[1])]?.text ?? null) : null
}

function setText(t: Transcript, field: string, text: string): void {
  if (field === 'instructions') t.writtenInstructions = text
  else t.turns[Number(field.slice(5))].text = text
}

/**
 * Applies a finished review. Throws a ReviewError listing every problem (a transcript not marked
 * reviewed, a row without a decision, a flag whose text is no longer where the sheet says) instead
 * of writing a half-checked file.
 */
export function applyReview(transcripts: Transcript[], rows: ReviewRow[], at: string): Transcript[] {
  const problems: string[] = []
  const codes = new Set(transcripts.map((t) => t.studyCode))
  for (const r of rows) if (!codes.has(r.studyCode)) problems.push(`${r.studyCode}: in the review sheet but not in the transcripts`)
  for (const t of transcripts) {
    const whole = rows.find((r) => r.studyCode === t.studyCode && r.kind === 'whole_transcript')
    if (whole?.decision.trim().toLowerCase() !== 'reviewed') problems.push(`${t.studyCode}: not marked "reviewed" (every transcript must be read in full)`)
  }

  const out = new Map(transcripts.map((t) => [t.studyCode, structuredClone(t)]))
  const counts = new Map<string, number>()
  // Redactions by position run first, from the end of each field backwards so earlier positions
  // stay valid. Manual rows (replace every occurrence of a text) run after them.
  const located: { r: ReviewRow; t: Transcript }[] = []
  const manual: { r: ReviewRow; t: Transcript; fields: string[] }[] = []
  rows.forEach((r, i) => {
    if (r.kind === 'whole_transcript') return
    const where = `row ${i + 2} (${r.studyCode}, ${r.field || 'no field'}, "${r.match}")`
    const decision = r.decision.trim().toLowerCase()
    if (decision !== 'redact' && decision !== 'keep') return void problems.push(`${where}: decision must be "redact" or "keep"`)
    const t = out.get(r.studyCode)
    if (!t || decision === 'keep') return
    if (!r.match) return void problems.push(`${where}: no text to redact`)
    if (!r.replacement.trim()) return void problems.push(`${where}: no replacement text`)
    if (r.kind === 'manual') {
      const fields = r.field === '*' ? ['instructions', ...t.turns.map((_, n) => `turn:${n}`)] : [r.field]
      if (r.field !== '*' && textOf(t, r.field) === null) return void problems.push(`${where}: no such field (use instructions, turn:<n> or *)`)
      if (!fields.some((f) => textOf(t, f)?.includes(r.match))) return void problems.push(`${where}: text not found`)
      return void manual.push({ r, t, fields })
    }
    const text = textOf(t, r.field)
    if (text === null || r.start === null || text.slice(r.start, r.start + r.match.length) !== r.match) {
      return void problems.push(`${where}: the text is not at that position any more (was the sheet made from another export?)`)
    }
    located.push({ r, t })
  })
  if (problems.length) throw new ReviewError(`The review is not finished:\n- ${problems.join('\n- ')}`)

  const bump = (code: string, n: number) => counts.set(code, (counts.get(code) ?? 0) + n)
  located
    .sort((a, b) => (b.r.start ?? 0) - (a.r.start ?? 0))
    .forEach(({ r, t }) => {
      const text = textOf(t, r.field) as string
      const start = r.start as number
      setText(t, r.field, text.slice(0, start) + r.replacement + text.slice(start + r.match.length))
      bump(r.studyCode, 1)
    })
  for (const { r, t, fields } of manual) {
    for (const f of fields) {
      const text = textOf(t, f)
      if (!text?.includes(r.match)) continue
      const parts = text.split(r.match)
      setText(t, f, parts.join(r.replacement))
      bump(r.studyCode, parts.length - 1)
    }
  }

  return transcripts.map((orig) => {
    const t = out.get(orig.studyCode) as Transcript
    t.deidentified = { version: DEID_VERSION, at, redactions: counts.get(t.studyCode) ?? 0 }
    return t
  })
}
