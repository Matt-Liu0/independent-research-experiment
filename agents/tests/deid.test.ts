import { describe, expect, it } from 'vitest'
import type { Transcript } from '../src/data/load'
import { applyReview, flagTranscripts, ReviewError, reviewRows, type ReviewRow } from '../src/deid/deid'

// Invented text, written for this test; no participant data.
const t: Transcript = {
  studyCode: 'P001',
  arm: 'open',
  done: true,
  model: 'm',
  promptsVersion: 'v',
  writtenInstructions: 'Never share my location. Email me at sam.k@example.com first.',
  turns: [
    { role: 'interviewer', text: 'How should the app handle where you are?', domain: 'location', at: null, source: 'fixed', model: null, caseId: null },
    {
      role: 'participant',
      text: 'I live at 12 Broad Street in Hamilton, 13346. My sister Priya uses Bramble too. Call 315-555-0199 or find me @samk_runs.',
      domain: 'location',
      at: null,
      source: null,
      model: null,
      caseId: null,
    },
    { role: 'interviewer', text: 'Thanks. So you would block it, Priya aside?', domain: 'location', at: null, source: 'model', model: 'm', caseId: null },
  ],
}

const decide = (rows: ReviewRow[], fn: (r: ReviewRow) => string) => rows.map((r) => ({ ...r, decision: fn(r) }))

describe('flagTranscripts', () => {
  it('finds each kind of identifier in instructions and both roles, and skips common words and sentence starts', () => {
    const got = flagTranscripts([t]).map((f) => `${f.field} ${f.kind} ${f.match}`)
    expect(got).toEqual([
      'instructions email sam.k@example.com',
      'turn:1 address 12 Broad Street',
      'turn:1 capitalized Hamilton',
      'turn:1 zip 13346',
      'turn:1 capitalized Priya',
      'turn:1 phone 315-555-0199',
      'turn:1 handle @samk_runs',
      'turn:2 capitalized Priya',
    ])
  })
})

describe('applyReview', () => {
  const rows = reviewRows([t])

  it('starts with one whole-transcript row and blank decisions', () => {
    expect(rows[0]).toMatchObject({ studyCode: 'P001', kind: 'whole_transcript', decision: '' })
    expect(rows.every((r) => r.decision === '')).toBe(true)
  })

  it('refuses an unfinished review, listing every problem', () => {
    expect(() => applyReview([t], rows, 'x')).toThrow(ReviewError)
    const halfDone = decide(rows, (r) => (r.kind === 'whole_transcript' ? '' : 'keep'))
    expect(() => applyReview([t], halfDone, 'x')).toThrow(/not marked "reviewed"/)
  })

  it('redacts what was marked, keeps the rest, applies manual rows, and marks the transcript', () => {
    const reviewed = decide(rows, (r) => (r.kind === 'whole_transcript' ? 'reviewed' : r.match === 'Hamilton' ? 'keep' : 'redact'))
    const manual: ReviewRow = { studyCode: 'P001', kind: 'manual', field: '*', start: null, match: 'sister', context: '', decision: 'redact', replacement: '[RELATIVE]', note: '' }
    const [out] = applyReview([t], [...reviewed, manual], '2027-01-20T00:00:00.000Z')
    expect(out.writtenInstructions).toBe('Never share my location. Email me at [EMAIL] first.')
    expect(out.turns[1].text).toBe('I live at [ADDRESS] in Hamilton, [ZIP]. My [RELATIVE] [NAME OR PLACE] uses Bramble too. Call [PHONE] or find me [HANDLE].')
    expect(out.turns[2].text).toBe('Thanks. So you would block it, [NAME OR PLACE] aside?')
    expect(out.deidentified).toEqual({ version: 'deid-v1', at: '2027-01-20T00:00:00.000Z', redactions: 8 })
    expect(t.turns[1].text).toContain('Priya') // the input is not changed
  })

  it('refuses a flag whose text moved (sheet from another export) and a manual row that matches nothing', () => {
    const moved = decide(rows, (r) => (r.kind === 'whole_transcript' ? 'reviewed' : 'redact')).map((r) => (r.match === 'Priya' ? { ...r, start: 0 } : r))
    expect(() => applyReview([t], moved, 'x')).toThrow(/not at that position/)
    const ok = decide(rows, (r) => (r.kind === 'whole_transcript' ? 'reviewed' : 'keep'))
    const missing: ReviewRow = { studyCode: 'P001', kind: 'manual', field: 'turn:1', start: null, match: 'Utica', context: '', decision: 'redact', replacement: '[PLACE]', note: '' }
    expect(() => applyReview([t], [...ok, missing], 'x')).toThrow(/text not found/)
  })
})
