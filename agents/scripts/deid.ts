// De-identification (plan D4), in two commands. Runs locally: calls no model, sends nothing anywhere.
//
//   npm run deid -- flag  --data <export dir> [--sheet outputs/deid/review.csv] [--force]
//     Writes the review sheet: one "whole_transcript" row per transcript, plus every likely
//     identifier the flagger found. Reviewers fill in `decision` (and edit `replacement`), add
//     "manual" rows for anything missed, and mark each transcript "reviewed" after reading it all.
//     Refuses to overwrite an existing sheet (reviewers' work) unless --force.
//
//   npm run deid -- apply --data <export dir> --out <new dir> [--sheet outputs/deid/review.csv]
//     Checks the sheet is complete, then writes the export with redacted transcripts marked
//     `deidentified` to <new dir> (the other files are copied as they are). Point the probe and
//     emission runs at <new dir>.
//
// The sheet quotes the transcripts, so it stays in outputs/ (git-ignored), and so does <new dir>
// unless you put it elsewhere on purpose.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { toCsv } from '../../experiment2/scripts/transform'
import { parseCsv, parseTranscripts } from '../src/data/load'
import { applyReview, ReviewError, reviewRows, type ReviewRow } from '../src/deid/deid'
import { here } from './cli'

const { values: a, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    data: { type: 'string' },
    sheet: { type: 'string', default: here('../outputs/deid/review.csv') },
    out: { type: 'string' },
    force: { type: 'boolean', default: false },
  },
})
const command = positionals[0]
if (!a.data || (command !== 'flag' && command !== 'apply')) {
  console.error('Usage: npm run deid -- flag --data <dir>   |   npm run deid -- apply --data <dir> --out <dir>')
  process.exit(1)
}
const transcripts = parseTranscripts(readFileSync(join(a.data, 'transcripts.jsonl'), 'utf8'))

if (command === 'flag') {
  if (existsSync(a.sheet) && !a.force) {
    console.error(`${a.sheet} already exists and may hold reviewers' decisions. Pass --force to replace it.`)
    process.exit(1)
  }
  const rows = reviewRows(transcripts)
  mkdirSync(dirname(a.sheet), { recursive: true })
  writeFileSync(a.sheet, toCsv(rows.map((r) => ({ ...r }))))
  const flags = rows.filter((r) => r.kind !== 'whole_transcript')
  const counts = new Map<string, number>()
  for (const r of flags) counts.set(r.kind, (counts.get(r.kind) ?? 0) + 1)
  const byKind = [...counts].map(([k, n]) => `${k} ${n}`)
  console.log(`${transcripts.length} transcripts, ${flags.length} flags (${byKind.join(', ') || 'none'}).`)
  console.log(`Review sheet: ${a.sheet}`)
} else {
  if (!a.out) {
    console.error('apply needs --out <dir> (a new folder, not the export itself)')
    process.exit(1)
  }
  if (resolve(a.out) === resolve(a.data)) {
    console.error('--out must be a different folder from --data, so the original export is kept')
    process.exit(1)
  }
  const rows: ReviewRow[] = parseCsv(readFileSync(a.sheet, 'utf8')).map((r) => ({
    studyCode: r.studyCode ?? '',
    kind: (r.kind ?? '') as ReviewRow['kind'],
    field: r.field ?? '',
    start: r.start === null || r.start === undefined ? null : Number(r.start),
    match: r.match ?? '',
    context: r.context ?? '',
    decision: r.decision ?? '',
    replacement: r.replacement ?? '',
    note: r.note ?? '',
  }))
  let done
  try {
    done = applyReview(transcripts, rows, new Date().toISOString())
  } catch (e) {
    if (!(e instanceof ReviewError)) throw e
    console.error(e.message)
    process.exit(1)
  }
  mkdirSync(a.out, { recursive: true })
  writeFileSync(join(a.out, 'transcripts.jsonl'), done.map((t) => JSON.stringify(t)).join('\n') + '\n')
  for (const f of ['verdicts.csv', 'flows.csv', 'battery-codebook.csv']) {
    if (existsSync(join(a.data, f))) copyFileSync(join(a.data, f), join(a.out, f))
  }
  const total = done.reduce((n, t) => n + (t.deidentified?.redactions ?? 0), 0)
  console.log(`${done.length} transcripts de-identified, ${total} redactions. Written to ${a.out}`)
}
