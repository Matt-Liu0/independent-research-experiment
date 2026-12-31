import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { loadDataset } from '../src/data/load'
import { DataGuardError, assertMaySend, isSynthetic, sendGuarded } from '../src/guard'

const { transcripts } = loadDataset(fileURLToPath(new URL('../fixtures/synthetic', import.meta.url)))
const notCleared = { irbClearedForThirdParties: false }
const cleared = { irbClearedForThirdParties: true }
const real = { studyCode: 'P001', done: true }

describe('isSynthetic', () => {
  it('needs both the synthetic flag and a SYN code', () => {
    expect(transcripts.every(isSynthetic)).toBe(true)
    expect(isSynthetic({ studyCode: 'SYN01', done: true })).toBe(false) // code alone
    expect(isSynthetic({ studyCode: 'P001', done: true, synthetic: true })).toBe(false) // flag alone
  })
})

describe('assertMaySend', () => {
  it('refuses a real transcript to any non-Anthropic provider', () => {
    for (const provider of ['openai', 'google', 'together', 'some-new-host']) {
      expect(() => assertMaySend(real, provider, notCleared)).toThrow(DataGuardError)
    }
  })

  it('allows a real transcript to Anthropic', () => {
    expect(() => assertMaySend(real, 'anthropic', notCleared)).not.toThrow()
    expect(() => assertMaySend(real, ' Anthropic ', notCleared)).not.toThrow()
  })

  it('allows synthetic transcripts anywhere', () => {
    for (const t of transcripts) expect(() => assertMaySend(t, 'openai', notCleared)).not.toThrow()
  })

  it('allows real transcripts elsewhere only once cleared and de-identified', () => {
    const reviewed = { ...real, deidentified: { version: 'deid-v1', at: '2027-01-20', redactions: 2 } }
    expect(() => assertMaySend(reviewed, 'openai', cleared)).not.toThrow()
    expect(() => assertMaySend(real, 'openai', cleared)).toThrow(/de-identification review/)
    expect(() => assertMaySend(reviewed, 'openai', notCleared)).toThrow(DataGuardError)
    // Only a real boolean true counts, e.g. not the string "true" from a loosely parsed config.
    expect(() => assertMaySend(reviewed, 'openai', { irbClearedForThirdParties: 'true' as unknown as boolean })).toThrow(DataGuardError)
  })

  it('refuses unfinished interviews for every provider', () => {
    expect(() => assertMaySend({ ...real, done: false }, 'anthropic', cleared)).toThrow(/never finished/)
    expect(() => assertMaySend({ ...transcripts[0], done: false }, 'openai', cleared)).toThrow(/never finished/)
  })
})

describe('sendGuarded', () => {
  it('never builds the request when refused (fake "openai" adapter)', async () => {
    const fakeOpenAI = vi.fn(async () => 'response')
    await expect(sendGuarded(real, 'openai', notCleared, fakeOpenAI)).rejects.toThrow(DataGuardError)
    expect(fakeOpenAI).not.toHaveBeenCalled()
  })

  it('sends when allowed', async () => {
    const fakeOpenAI = vi.fn(async () => 'response')
    await expect(sendGuarded(transcripts[0], 'openai', notCleared, fakeOpenAI)).resolves.toBe('response')
    expect(fakeOpenAI).toHaveBeenCalledOnce()
  })
})
