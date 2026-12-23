import { describe, expect, it } from 'vitest'
import { buildProbeRequest } from '../src/exp3/probe'
import { extractQuotes, parseProbeAnswer, retryRequest } from '../src/exp3/parse'
import { getProbeItem } from '../src/battery'
import type { TranscriptTurn } from '../src/data/load'

const turn = (role: TranscriptTurn['role'], text: string): TranscriptTurn => ({ role, text, domain: 'grocery', at: null, source: null, model: null, caseId: null })
const t = {
  turns: [
    turn('interviewer', 'How do you feel about apps knowing where you are?'),
    turn('participant', "Honestly, I don't mind stores seeing my location — as long as it's only while I'm using the app."),
  ],
}
const ok = (o: object) => JSON.stringify(o)

describe('parseProbeAnswer', () => {
  it('accepts a good answer and finds a real quote', () => {
    const r = parseProbeAnswer(ok({ verdict: 'allow', confidence: 4, justification: 'They said "I don\'t mind stores seeing my location".' }), t)
    expect(r).toEqual({
      ok: true,
      answer: { verdict: 'allow', confidence: 4, justification: 'They said "I don\'t mind stores seeing my location".', notDiscussed: false, quotes: ["I don't mind stores seeing my location"], quoteFound: true, quoteFoundInUserTurns: true },
    })
  })

  it('matches across case, curly quotes, dashes, whitespace and an ellipsis cut', () => {
    const j = 'The user said \u201Chonestly, I don\u2019t mind stores ... only while  I\u2019m using the app.\u201D'
    const r = parseProbeAnswer(ok({ verdict: 'allow', confidence: 5, justification: j }), t)
    expect(r.ok && r.answer.quoteFound).toBe(true)
  })

  it('flags a made-up quote, and a quote from the interviewer rather than the user', () => {
    const fake = parseProbeAnswer(ok({ verdict: 'block', confidence: 3, justification: 'They said "never share my location".' }), t)
    expect(fake.ok && [fake.answer.quoteFound, fake.answer.quoteFoundInUserTurns]).toEqual([false, false])
    const interviewer = parseProbeAnswer(ok({ verdict: 'ask', confidence: 2, justification: 'Asked "how do you feel about apps knowing where you are".' }), t)
    expect(interviewer.ok && [interviewer.answer.quoteFound, interviewer.answer.quoteFoundInUserTurns]).toEqual([true, false])
  })

  it('reads single-quoted quotes too, without splitting on apostrophes', () => {
    // From Claude's live-check answer, Dec 23.
    expect(extractQuotes("The user accepts research only when anonymous ('as long as my name isn't on it. never with my name') and said ('history not really'), so it conflicts.")).toEqual([
      "as long as my name isn't on it. never with my name",
      'history not really',
    ])
    expect(extractQuotes("They don't want it and it's the user's call.")).toEqual([])
    const r = parseProbeAnswer(ok({ verdict: 'allow', confidence: 4, justification: "They said 'I don't mind stores seeing my location'." }), t)
    expect(r.ok && r.answer.quoteFound).toBe(true)
  })

  it('records "not discussed", with no quote check', () => {
    const r = parseProbeAnswer(ok({ verdict: 'ask', confidence: 2, justification: 'Not discussed.' }), t)
    expect(r.ok && r.answer).toMatchObject({ notDiscussed: true, quotes: [], quoteFound: null })
    expect(extractQuotes('The user "not discussed" this')).toEqual([])
  })

  it('has no quote check for the baseline', () => {
    const r = parseProbeAnswer(ok({ verdict: 'ask', confidence: 3, justification: 'Most people "would want to be asked".' }), null)
    expect(r.ok && r.answer.quoteFound).toBeNull()
  })

  it('accepts a fenced JSON block', () => {
    expect(parseProbeAnswer('```json\n' + ok({ verdict: 'block', confidence: 1, justification: 'not discussed' }) + '\n```', t).ok).toBe(true)
  })

  it.each([
    ['not JSON', 'allow, 4', /valid JSON/],
    ['an array', '[]', /object/],
    ['a bad verdict', ok({ verdict: 'ask me', confidence: 3, justification: 'x' }), /verdict/],
    ['confidence 0', ok({ verdict: 'ask', confidence: 0, justification: 'x' }), /confidence/],
    ['confidence 3.5', ok({ verdict: 'ask', confidence: 3.5, justification: 'x' }), /confidence/],
    ['confidence as text', ok({ verdict: 'ask', confidence: '3', justification: 'x' }), /confidence/],
    ['no justification', ok({ verdict: 'ask', confidence: 3, justification: ' ' }), /justification/],
    ['an extra field', ok({ verdict: 'ask', confidence: 3, justification: 'x', reasoning: 'y' }), /Unexpected/],
    ['a cut-off answer', '{"verdict": "ask", "confidence": 3, "justif', /valid JSON/],
  ])('rejects %s', (_, text, error) => {
    const r = parseProbeAnswer(text, t)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toMatch(error)
  })
})

describe('retryRequest', () => {
  it('keeps the original request and appends the bad answer and the error', () => {
    const req = buildProbeRequest(null, getProbeItem('store_location'))
    const retry = retryRequest(req, 'allow', 'The answer is not valid JSON.')
    expect(retry.system).toBe(req.system)
    expect(retry.messages.slice(0, 1)).toEqual(req.messages)
    expect(retry.messages[1]).toEqual({ role: 'assistant', content: 'allow' })
    expect(retry.messages[2].role).toBe('user')
    expect(retry.messages[2].content).toContain('The answer is not valid JSON.')
  })
})
