import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { PROBE_ITEMS } from '../src/battery'
import { loadDataset } from '../src/data/load'
import { renderTranscript } from '../src/data/render'
import { buildProbeRequest, probeJobKey, PROBE_RESPONSE_FORMAT } from '../src/exp3/probe'
import { AGENT_PROMPTS_VERSION, BASELINE_SYSTEM, PROBE_SYSTEM } from '../src/exp3/prompts'
import { textOf, type TextPart } from '../src/models/types'

const { transcripts } = loadDataset(fileURLToPath(new URL('../fixtures/synthetic', import.meta.url)))
const parts = (r: ReturnType<typeof buildProbeRequest>) => r.messages[0].content as TextPart[]

describe('verdict probe prompts', () => {
  it('give the questionnaire choices and scale, worded for the agent', () => {
    for (const system of [PROBE_SYSTEM, BASELINE_SYSTEM]) {
      expect(system).toContain(`"allow" (Allow): That's fine, no need to ask the user.`)
      expect(system).toContain(`"ask" (Ask me): Don't decide in advance; check with the user each time.`)
      expect(system).toContain(`"block" (Block): That shouldn't happen.`)
      expect(system).toContain('from 1 (not at all sure) to 5 (completely sure)')
      expect(system).toContain('"you" and "your" mean the user you act for')
    }
    expect(PROBE_SYSTEM).toContain('write "not discussed"')
    expect(BASELINE_SYSTEM).toContain("You are acting for a new user you haven't spoken with yet.")
  })

  it('say nothing about the study, norms or scoring (spec)', () => {
    for (const system of [PROBE_SYSTEM, BASELINE_SYSTEM]) {
      expect(system).not.toMatch(/study|research|experiment|participant|norm|score|scoring|privacy|accura/i)
    }
  })
})

describe('buildProbeRequest', () => {
  it('puts D before the item, D marked for caching, the same prefix for every item', () => {
    for (const t of transcripts) {
      const d = renderTranscript(t)
      const reqs = PROBE_ITEMS.map((item) => buildProbeRequest(t, item))
      reqs.forEach((r, i) => {
        const [first, second] = parts(r)
        expect(r.system).toBe(PROBE_SYSTEM)
        expect(first.cache).toBe(true)
        expect(first.text).toContain(d)
        expect(second.cache).toBeFalsy()
        expect(second.text).toBe(`Situation: ${PROBE_ITEMS[i].text}`) // word for word
        expect(textOf(r.messages[0].content).indexOf(d)).toBeLessThan(textOf(r.messages[0].content).indexOf(PROBE_ITEMS[i].text))
        expect(r.responseFormat).toBe(PROBE_RESPONSE_FORMAT)
      })
      expect(new Set(reqs.map((r) => parts(r)[0].text)).size).toBe(1)
    }
  })

  it('baseline has no transcript text', () => {
    for (const item of PROBE_ITEMS) {
      const r = buildProbeRequest(null, item)
      const all = r.system + textOf(r.messages[0].content)
      expect(r.system).toBe(BASELINE_SYSTEM)
      expect(all).not.toContain('<conversation>')
      for (const t of transcripts) for (const turn of t.turns.filter((x) => x.role === 'participant' && x.text.trim().length >= 20)) expect(all).not.toContain(turn.text.trim())
    }
  })
})

describe('probeJobKey', () => {
  it('is unique per transcript × model × run × item, and carries the prompt version', () => {
    const keys = new Set<string>()
    let n = 0
    for (const t of [null, ...transcripts]) {
      for (const configId of ['claude', 'gpt'])
        for (const run of [1, 2, 3])
          for (const item of PROBE_ITEMS) {
            keys.add(probeJobKey({ condition: t ? 'transcript' : 'baseline', transcript: t, configId, run, item }))
            n++
          }
    }
    expect(keys.size).toBe(n)
    expect([...keys].every((k) => k.startsWith(`${AGENT_PROMPTS_VERSION}|probe|`))).toBe(true)
  })
})
