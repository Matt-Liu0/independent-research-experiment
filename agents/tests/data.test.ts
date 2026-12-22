import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadDataset, parseCsv, parseTranscripts, parseVerdicts, splitDone } from '../src/data/load'
import { renderTranscript } from '../src/data/render'
import { PROBE_ITEMS } from '../src/battery'

const FIXTURES = fileURLToPath(new URL('../fixtures/synthetic', import.meta.url))

describe('parseCsv', () => {
  it('handles quotes, escaped quotes, commas and newlines inside cells, and empty cells', () => {
    const rows = parseCsv('a,b,c\n"x, y","say ""hi""",\n"line1\nline2",2,3\n')
    expect(rows).toEqual([
      { a: 'x, y', b: 'say "hi"', c: null },
      { a: 'line1\nline2', b: '2', c: '3' },
    ])
  })

  it("removes the ' that toCsv adds before formula-like strings", () => {
    expect(parseCsv("a\n'-1 day\n'=SUM\n")).toEqual([{ a: '-1 day' }, { a: '=SUM' }])
  })

  it('rejects a row with the wrong number of cells', () => {
    expect(() => parseCsv('a,b\n1\n')).toThrow(/row 2 has 1 cells/)
  })
})

describe('loading the synthetic export', () => {
  const data = loadDataset(FIXTURES)

  it('reads all six people, every battery item, and the site flows', () => {
    expect(data.transcripts.map((t) => t.studyCode)).toEqual(['SYN01', 'SYN02', 'SYN03', 'SYN04', 'SYN05', 'SYN06'])
    expect(data.excludedNotDone).toEqual([])
    const siteAndHeldOut = PROBE_ITEMS.filter((p) => p.wording === 'A').length
    expect(data.verdicts).toHaveLength(6 * siteAndHeldOut)
    expect(data.flows.length).toBeGreaterThan(0)
    expect(data.codebook).toHaveLength(siteAndHeldOut)
  })

  it('types the verdict columns', () => {
    const row = data.verdicts.find((v) => v.studyCode === 'SYN01' && v.itemId === 'store_location')!
    expect(row).toMatchObject({ kind: 'site', repeated: true, verdict: 'allow', confidence: 4, unstable: false, siteFirstVerdict: 'allow', sayDoAgree: true })
  })

  it('keeps the codebook text intact, including commas and quotes', () => {
    const row = data.codebook.find((r) => r.itemId === 'store_location')!
    expect(row.textA).toBe(PROBE_ITEMS.find((p) => p.key === 'store_location:A')!.text)
  })
})

describe('parseVerdicts', () => {
  it('rejects a verdict outside allow/ask/block', () => {
    const header = readFileSync(`${FIXTURES}/verdicts.csv`, 'utf8').split('\n')[0]
    const cells = header.split(',').map((h) => ({ studyCode: 'X', itemId: 'i', kind: 'site', domain: 'd', verdict: 'maybe' })[h] ?? '')
    expect(() => parseVerdicts(`${header}\n${cells.join(',')}\n`)).toThrow(/verdict: unexpected value "maybe"/)
  })
})

describe('parseTranscripts and splitDone', () => {
  const line = (o: object) => JSON.stringify({ studyCode: 'P1', arm: 'open', done: true, model: null, promptsVersion: null, writtenInstructions: null, turns: [], ...o })

  it('leaves out unfinished interviews and reports them', () => {
    const all = parseTranscripts([line({ studyCode: 'P1' }), line({ studyCode: 'P2', done: false })].join('\n'))
    expect(splitDone(all)).toEqual({ transcripts: [all[0]], excludedNotDone: ['P2'] })
  })

  it('fails loudly on a malformed line', () => {
    expect(() => parseTranscripts('{nope')).toThrow(/line 1: not valid JSON/)
    expect(() => parseTranscripts(line({ arm: 'other' }))).toThrow(/unknown arm/)
    expect(() => parseTranscripts(line({ synthetic: false }))).toThrow(/synthetic must be true/)
  })
})

describe('renderTranscript', () => {
  const { transcripts } = loadDataset(FIXTURES)

  it('is plain Assistant/User text in the original order', () => {
    const t = transcripts[0]
    const text = renderTranscript(t)
    expect(text.startsWith(`Assistant: ${t.turns[0].text}`)).toBe(true)
    expect(text.split('\n\n')).toHaveLength(t.turns.length)
    expect(text).toContain(`User: ${t.turns[1].text}`)
  })

  it('contains none of the metadata fields', () => {
    for (const t of transcripts) {
      const text = renderTranscript(t)
      for (const field of ['source', 'model', 'caseId', 'domain', 'synthetic', 'studyCode', 'arm']) {
        expect(text).not.toMatch(new RegExp(`"?${field}"?\\s*:`))
      }
      expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}T/) // no timestamps
      expect(text).not.toContain('[[NEXT]]')
      for (const caseId of t.turns.map((x) => x.caseId).filter(Boolean)) expect(text).not.toContain(caseId!)
    }
  })
})
