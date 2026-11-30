import { describe, expect, it } from 'vitest'
import { newTesterCode, parseEntry, testerSearch } from './entry'

describe('tester links (?test=1)', () => {
  it('gives a visit with no code a fresh pilot code, keeping the other parameters', () => {
    const search = testerSearch('?test=1&anydevice=1', () => 0)
    expect(search).toBe('?test=1&anydevice=1&code=TAAAAAAAA&pilot=1')
    const entry = parseEntry(search!)
    expect(entry.mode).toBe('pilot')
    expect(entry.params).toEqual({ participantCode: 'TAAAAAAAA' })
  })

  it('leaves the address alone once the code is in it, so a reload resumes the same session', () => {
    expect(testerSearch('?test=1&code=TAAAAAAAA&pilot=1')).toBeNull()
  })

  it('does nothing for participant, pilot and demo links', () => {
    expect(testerSearch('?code=S0123')).toBeNull()
    expect(testerSearch('?code=S9001&pilot=1')).toBeNull()
    expect(testerSearch('?demo=nudged')).toBeNull()
    expect(testerSearch('')).toBeNull()
  })

  it('makes different codes on different visits, without look-alike characters', () => {
    const codes = new Set(Array.from({ length: 200 }, () => newTesterCode()))
    expect(codes.size).toBe(200)
    for (const code of codes) expect(code).toMatch(/^T[A-HJKMNP-Z2-9]{8}$/)
  })

  it('always goes to the pilot collections, even if pilot=1 is missing', () => {
    expect(parseEntry('?test=1&code=TAAAAAAAA').mode).toBe('pilot')
  })
})

describe('parseEntry', () => {
  it('reads the participant code', () => {
    expect(parseEntry('?code=S0123')).toEqual({ mode: 'study', params: { participantCode: 'S0123' } })
  })

  it('switches to pilot mode with ?pilot=1', () => {
    expect(parseEntry('?code=S0123&pilot=1').mode).toBe('pilot')
  })

  it('returns no params without a code', () => {
    expect(parseEntry('').params).toBeNull()
    expect(parseEntry('?code=').params).toBeNull()
    // Old Prolific links no longer work.
    expect(parseEntry('?PROLIFIC_PID=abc&STUDY_ID=s&SESSION_ID=x').params).toBeNull()
  })

  it('rejects codes that are unsafe as document IDs', () => {
    expect(parseEntry('?code=a/b').params).toBeNull()
  })

  it('supports demo links that set every screen to one level, or mix them, with no participant code', () => {
    const neutral = parseEntry('?demo=neutral')
    expect(neutral.mode).toBe('demo')
    expect(neutral.demoPattern).toBe('')
    expect(neutral.params).not.toBeNull()
    expect(parseEntry('?demo=nudged').demoPattern).toBe('U1U2U3U4U5U6')
    expect(parseEntry('?demo=mixed').demoPattern).toBeNull()
  })

  it('ignores unknown demo levels', () => {
    expect(parseEntry('?demo=high').mode).toBe('study')
  })
})
