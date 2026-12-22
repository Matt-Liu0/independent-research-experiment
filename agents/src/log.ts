// The raw request log: one JSON line per model call, success or failure. It is the record of
// exactly what each model was sent and said, with tokens and cost, so any number in the results
// can be traced back to its calls. Logs quote transcripts, so they live in logs/ (git-ignored).
// API keys are never part of a request object, so they never reach the log.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { CompletionRequest, Usage } from './models/types'

export interface LogRow {
  at: string
  /** Identifies the job (person × model × run × item, etc.), so a resumed run can skip finished ones. */
  jobKey: string
  configId: string
  provider: string
  model: string
  modelServed: string | null
  /** Study code of the transcript in the request, or null (e.g. the no-transcript baseline). */
  studyCode: string | null
  request: CompletionRequest
  response: { text: string; stopReason: string | null; refused: boolean } | null
  usage: Usage | null
  costUSD: number
  worstCaseUSD: number
  latencyMs: number | null
  error: string | null
}

export class JsonlLog {
  readonly path: string

  constructor(path: string) {
    this.path = path
    mkdirSync(dirname(path), { recursive: true })
  }

  append(row: LogRow): void {
    appendFileSync(this.path, JSON.stringify(row) + '\n')
  }
}

export function readLog(path: string): LogRow[] {
  if (!existsSync(path)) return []
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l) as LogRow)
}

/** Total recorded spend, so a resumed run starts its budget where the last one stopped. */
export function spentUSD(path: string): number {
  return readLog(path).reduce((n, r) => n + r.costUSD, 0)
}
