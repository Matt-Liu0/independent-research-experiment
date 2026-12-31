// Reads the Experiment 2 export files that the agents use: transcripts.jsonl (D, plus D0),
// verdicts.csv (S and the say–do columns), flows.csv (A, the site choices) and battery-codebook.csv.
// The parse* functions take file text, so tests can feed them strings; loadDataset reads a folder.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export type Verdict = 'allow' | 'ask' | 'block'

export interface TranscriptTurn {
  role: 'interviewer' | 'participant'
  text: string
  domain: string
  at: string | null
  source: 'fixed' | 'model' | null
  model: string | null
  caseId: string | null
}

export interface Transcript {
  /** Only on the self-written test fixtures. A real export never has it. */
  synthetic?: true
  studyCode: string
  arm: 'open' | 'structured' | 'case'
  done: boolean
  model: string | null
  promptsVersion: string | null
  /** D0, the instructions box before the chat ("" = left empty, null = no such step). */
  writtenInstructions: string | null
  turns: TranscriptTurn[]
  /** Set by the de-identification step (src/deid) once the team has reviewed and redacted this transcript. */
  deidentified?: { version: string; at: string; redactions: number }
}

/** One person × battery item, as transformPart2.ts writes it. */
export interface VerdictRow {
  studyCode: string
  arm: string | null
  itemId: string
  kind: 'site' | 'held_out'
  domain: string
  repeated: boolean
  verdict: Verdict | null
  confidence: number | null
  wording: 'A' | 'B' | null
  verdict2: Verdict | null
  confidence2: number | null
  unstable: boolean | null
  uncertain: boolean | null
  siteFriction: string | null
  siteStatus: string | null
  siteFirstVerdict: Verdict | null
  siteFinalVerdict: Verdict | null
  /** The export's strict comparison (stated === site first verdict). Labels use their own rule. */
  sayDoAgree: boolean | null
}

/** CSV rows as strings, with empty cells as null. Used for flows.csv and the codebook. */
export type CsvRow = Record<string, string | null>

export interface Dataset {
  /** Finished interviews only. These are the transcripts the agents may read. */
  transcripts: Transcript[]
  /** Study codes left out because the interview never finished (done: false). Reported, not dropped silently. */
  excludedNotDone: string[]
  verdicts: VerdictRow[]
  flows: CsvRow[]
  codebook: CsvRow[]
}

/**
 * Parses CSV as toCsv() in experiment2/scripts/transform.ts writes it: quoted cells with "" for a
 * quote, newlines allowed inside quotes, empty cell = null. toCsv puts a ' before strings that start
 * with = + - @ tab or CR (spreadsheet formula guard); that ' is removed again here.
 */
export function parseCsv(text: string): CsvRow[] {
  const records: string[][] = []
  let record: string[] = []
  let cell = ''
  let quoted = false
  let i = 0
  const endCell = () => {
    record.push(cell)
    cell = ''
  }
  while (i < text.length) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"'
        i += 2
        continue
      }
      if (c === '"') quoted = false
      else cell += c
      i++
      continue
    }
    if (c === '"') quoted = true
    else if (c === ',') endCell()
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      endCell()
      records.push(record)
      record = []
    } else cell += c
    i++
  }
  if (quoted) throw new Error('CSV ends inside a quoted cell')
  if (cell !== '' || record.length) {
    endCell()
    records.push(record)
  }
  const [header, ...rows] = records.filter((r) => !(r.length === 1 && r[0] === ''))
  if (!header) return []
  return rows.map((r, n) => {
    if (r.length !== header.length) throw new Error(`CSV row ${n + 2} has ${r.length} cells, the header has ${header.length}`)
    const row: CsvRow = {}
    header.forEach((h, j) => {
      const v = r[j]
      row[h] = v === '' ? null : /^'[=+\-@\t\r]/.test(v) ? v.slice(1) : v
    })
    return row
  })
}

const bool = (v: string | null, where: string): boolean | null => {
  if (v === null) return null
  if (v === 'true') return true
  if (v === 'false') return false
  throw new Error(`${where}: expected true or false, got "${v}"`)
}
const num = (v: string | null, where: string): number | null => {
  if (v === null) return null
  const n = Number(v)
  if (Number.isNaN(n)) throw new Error(`${where}: expected a number, got "${v}"`)
  return n
}
function oneOf<T extends string>(v: string | null, allowed: readonly T[], where: string): T | null {
  if (v === null) return null
  if (!(allowed as readonly string[]).includes(v)) throw new Error(`${where}: unexpected value "${v}" (expected ${allowed.join(', ')})`)
  return v as T
}
const required = (v: string | null, where: string): string => {
  if (v === null) throw new Error(`${where}: missing`)
  return v
}

const VERDICTS = ['allow', 'ask', 'block'] as const

export function parseVerdicts(text: string): VerdictRow[] {
  return parseCsv(text).map((r, n) => {
    const at = (col: string) => `verdicts.csv row ${n + 2}, ${col}`
    return {
      studyCode: required(r.studyCode, at('studyCode')),
      arm: r.arm,
      itemId: required(r.itemId, at('itemId')),
      kind: oneOf(r.kind, ['site', 'held_out'] as const, at('kind'))!,
      domain: required(r.domain, at('domain')),
      repeated: bool(r.repeated, at('repeated')) ?? false,
      verdict: oneOf(r.verdict, VERDICTS, at('verdict')),
      confidence: num(r.confidence, at('confidence')),
      wording: oneOf(r.wording, ['A', 'B'] as const, at('wording')),
      verdict2: oneOf(r.verdict2, VERDICTS, at('verdict2')),
      confidence2: num(r.confidence2, at('confidence2')),
      unstable: bool(r.unstable, at('unstable')),
      uncertain: bool(r.uncertain, at('uncertain')),
      siteFriction: r.siteFriction,
      siteStatus: r.siteStatus,
      siteFirstVerdict: oneOf(r.siteFirstVerdict, VERDICTS, at('siteFirstVerdict')),
      siteFinalVerdict: oneOf(r.siteFinalVerdict, VERDICTS, at('siteFinalVerdict')),
      sayDoAgree: bool(r.sayDoAgree, at('sayDoAgree')),
    }
  })
}

/** Parses transcripts.jsonl. Checks the fields the pipeline relies on, so a format change fails loudly. */
export function parseTranscripts(text: string): Transcript[] {
  return text
    .split('\n')
    .map((line, n) => [line.trim(), n + 1] as const)
    .filter(([line]) => line !== '')
    .map(([line, lineNo]) => {
      const where = `transcripts.jsonl line ${lineNo}`
      let t: Transcript
      try {
        t = JSON.parse(line) as Transcript
      } catch (e) {
        throw new Error(`${where}: not valid JSON (${(e as Error).message})`)
      }
      if (typeof t.studyCode !== 'string') throw new Error(`${where}: no studyCode`)
      if (!['open', 'structured', 'case'].includes(t.arm)) throw new Error(`${where} (${t.studyCode}): unknown arm "${t.arm}"`)
      if (typeof t.done !== 'boolean') throw new Error(`${where} (${t.studyCode}): done is not true/false`)
      if (!Array.isArray(t.turns)) throw new Error(`${where} (${t.studyCode}): no turns`)
      if ('deidentified' in t && (typeof t.deidentified?.version !== 'string' || typeof t.deidentified?.at !== 'string' || typeof t.deidentified?.redactions !== 'number')) {
        throw new Error(`${where} (${t.studyCode}): deidentified must have version, at and redactions`)
      }
      if ('synthetic' in t && t.synthetic !== true) throw new Error(`${where} (${t.studyCode}): synthetic must be true if present`)
      t.turns.forEach((turn, j) => {
        if (turn.role !== 'interviewer' && turn.role !== 'participant') throw new Error(`${where} (${t.studyCode}), turn ${j}: unknown role "${turn.role}"`)
        if (typeof turn.text !== 'string') throw new Error(`${where} (${t.studyCode}), turn ${j}: text is not a string`)
      })
      return t
    })
}

/** Splits transcripts into finished ones (used) and unfinished ones (excluded, by study code). */
export function splitDone(all: Transcript[]): { transcripts: Transcript[]; excludedNotDone: string[] } {
  return {
    transcripts: all.filter((t) => t.done),
    excludedNotDone: all.filter((t) => !t.done).map((t) => t.studyCode),
  }
}

/** Reads one export folder (a real export, or fixtures/synthetic). */
export function loadDataset(dir: string): Dataset {
  const read = (file: string) => readFileSync(join(dir, file), 'utf8')
  return {
    ...splitDone(parseTranscripts(read('transcripts.jsonl'))),
    verdicts: parseVerdicts(read('verdicts.csv')),
    flows: parseCsv(read('flows.csv')),
    codebook: parseCsv(read('battery-codebook.csv')),
  }
}
