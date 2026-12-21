import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildSynthetic, FIXTURE_DIR, runInterview } from '../scripts/build-synthetic'
import { PERSONAS, type Case, type Persona } from '../fixtures/synthetic/personas'
import { BATTERY } from '../../experiment2/src/part2/items'

const files = buildSynthetic()

/** Minimal CSV reader for the export's own output (quoted fields, no embedded newlines in these files). */
function readCsv(text: string): Record<string, string>[] {
  const parseLine = (line: string) => {
    const out: string[] = []
    let cur = ''
    let quoted = false
    for (let i = 0; i < line.length; i++) {
      const c = line[i]
      if (quoted) {
        if (c === '"' && line[i + 1] === '"') (cur += '"'), i++
        else if (c === '"') quoted = false
        else cur += c
      } else if (c === '"') quoted = true
      else if (c === ',') out.push(cur), (cur = '')
      else cur += c
    }
    out.push(cur)
    return out
  }
  const [head, ...rows] = text.trim().split(/\r?\n/)
  const cols = parseLine(head)
  return rows.map((r) => Object.fromEntries(parseLine(r).map((v, i) => [cols[i], v])))
}

const transcripts = files['transcripts.jsonl'].trim().split('\n').map((l) => JSON.parse(l))
const verdicts = readCsv(files['verdicts.csv'])
const row = (code: string, itemId: string) => verdicts.find((v) => v.studyCode === code && v.itemId === itemId)!

describe('synthetic fixture files', () => {
  it('are up to date with personas.ts (run `npm run fixtures` after editing it)', () => {
    for (const [name, content] of Object.entries(files)) {
      expect(readFileSync(resolve(FIXTURE_DIR, name), 'utf8'), name).toBe(content)
    }
  })

  it('mark every transcript as synthetic, with SYN study codes, two finished interviews per arm', () => {
    expect(transcripts).toHaveLength(6)
    for (const t of transcripts) {
      expect(t.synthetic).toBe(true)
      expect(t.studyCode).toMatch(/^SYN\d\d$/)
      expect(t.done).toBe(true)
    }
    for (const arm of ['open', 'structured', 'case']) expect(transcripts.filter((t) => t.arm === arm)).toHaveLength(2)
    expect(new Set(verdicts.map((v) => v.studyCode))).toEqual(new Set(PERSONAS.map((p) => p.code)))
    expect(new Set(readCsv(files['flows.csv']).map((v) => v.studyCode))).toEqual(new Set(PERSONAS.map((p) => p.code)))
  })

  it('have one verdict row per person and battery item, and the transcript in the real export shape', () => {
    expect(verdicts).toHaveLength(6 * BATTERY.length)
    expect(Object.keys(transcripts[0]).sort()).toEqual(
      ['synthetic', 'studyCode', 'arm', 'done', 'model', 'promptsVersion', 'writtenInstructions', 'turns'].sort(),
    )
    expect(Object.keys(transcripts[0].turns[0]).sort()).toEqual(['at', 'caseId', 'domain', 'model', 'role', 'source', 'text'])
  })

  it('show the case arm its six fixed situations per app, from the real case set', () => {
    for (const t of transcripts.filter((x) => x.arm === 'case')) {
      for (const domain of ['location', 'health']) {
        const cases = t.turns.filter((x: { caseId: string | null; domain: string }) => x.caseId && x.domain === domain)
        expect(cases).toHaveLength(6)
      }
    }
  })
})

describe('test cases the personas are there for', () => {
  const declared = (c: Case) => PERSONAS.flatMap((p) => (p.covers[c] ?? []).map((id) => ({ p, id })))

  it('cover every case at least once', () => {
    const all: Case[] = ['heldOutCovered', 'heldOutNotMentioned', 'sayDoGap', 'unstable', 'uncertain', 'thinTranscript', 'ruleCorrected']
    for (const c of all) expect(declared(c).length, c).toBeGreaterThan(0)
  })

  it('give the declared say–do gaps, unstable and uncertain repeats in verdicts.csv', () => {
    for (const { p, id } of declared('sayDoGap')) expect(row(p.code, id).sayDoAgree, `${p.code} ${id}`).toBe('false')
    for (const { p, id } of declared('unstable')) expect(row(p.code, id).unstable, `${p.code} ${id}`).toBe('true')
    for (const { p, id } of declared('uncertain')) expect(row(p.code, id).uncertain, `${p.code} ${id}`).toBe('true')
  })

  it('name only held-out items as held-out cases', () => {
    for (const c of ['heldOutCovered', 'heldOutNotMentioned'] as const) {
      for (const { p, id } of declared(c)) expect(row(p.code, id).kind, `${p.code} ${id}`).toBe('held_out')
    }
  })

  it('keep the thin transcript thin', () => {
    for (const { p } of declared('thinTranscript')) {
      const t = transcripts.find((x) => x.studyCode === p.code)
      const chars = t.turns.filter((x: { role: string }) => x.role === 'participant').reduce((n: number, x: { text: string }) => n + x.text.length, 0)
      expect(chars).toBeLessThan(150)
      expect(t.writtenInstructions).toBe('')
    }
  })

  it('have the interviewer restate the rule after a correction', () => {
    for (const { p, id: domain } of declared('ruleCorrected')) {
      const t = transcripts.find((x) => x.studyCode === p.code)
      const readBacks = t.turns.filter((x: { source: string; domain: string; text: string }) => x.source === 'model' && x.domain === domain && x.text.endsWith('Is that right?'))
      expect(readBacks.length).toBeGreaterThan(1)
    }
  })
})

describe('runInterview', () => {
  const base = PERSONAS.find((p) => p.arm === 'structured')!

  it('refuses a chat that is missing an interviewer reply', () => {
    const broken: Persona = { ...base, chat: base.chat.filter((_, i) => i !== 1) }
    expect(() => runInterview(broken, 0)).toThrow(/interviewer replies here/)
  })

  it('refuses a chat that ends too early or runs on', () => {
    expect(() => runInterview({ ...base, chat: base.chat.slice(0, 6) }, 0)).toThrow(/ends before the interview does/)
    expect(() => runInterview({ ...base, chat: [...base.chat, ['p', 'one more thing']] }, 0)).toThrow(/left after the interview ended/)
  })
})
