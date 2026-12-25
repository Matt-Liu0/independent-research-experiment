// Reads a verdict-probe answer and checks its justification against D.
//
// Spec: the justification "either quotes D or says 'not discussed'". We do not trust the model on
// that: every double-quoted span is looked up in D, so a made-up quote is visible in the data
// (quoteFound false). Matching ignores case, curly vs. straight quotes, whitespace and the
// punctuation at the ends of a quote, nothing more.
import type { Verdict } from '../data/load'
import type { Transcript } from '../data/load'
import { renderTranscript } from '../data/render'
import type { CompletionRequest } from '../models/types'

export interface ProbeAnswer {
  verdict: Verdict
  confidence: 1 | 2 | 3 | 4 | 5
  justification: string
  /** The justification says "not discussed". */
  notDiscussed: boolean
  /** Every double-quoted span in the justification. */
  quotes: string[]
  /** null when there is no transcript (baseline) or no quote; otherwise every quote appears in D. */
  quoteFound: boolean | null
  /** Like quoteFound, but only the user's own turns count (the prompt asks for the user's words). */
  quoteFoundInUserTurns: boolean | null
}

export type ParseResult = { ok: true; answer: ProbeAnswer } | { ok: false; error: string }

const VERDICT_VALUES: readonly string[] = ['allow', 'ask', 'block']

export function normalizeForMatch(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u2018\u2019\u201B\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201F\u2033]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Spans inside double quotes (straight or curly) or single quotes. Models asked for double quotes
 * sometimes use single ones inside the JSON string (Claude, live check Dec 23). A single quote
 * opens only after a non-letter and closes only before one, so the apostrophe in "isn't" is not
 * a quote mark.
 */
export function extractQuotes(justification: string): string[] {
  const out: string[] = []
  const re = /"([^"]+)"|\u201C([^\u201D]+)\u201D|(?<![\p{L}\p{N}])['\u2018]((?:[^'\u2018\u2019]|(?<=[\p{L}])['\u2019](?=[\p{L}]))+)['\u2019](?![\p{L}\p{N}])/gu
  for (const m of justification.matchAll(re)) {
    const q = (m[1] ?? m[2] ?? m[3]).trim()
    if (q && !/^not discussed\.?$/i.test(q)) out.push(q)
  }
  return out
}

const trimEnds = (s: string) => s.replace(/^[\s.,;:!?'"-]+|[\s.,;:!?'"-]+$/g, '')

function contains(haystack: string, quote: string): boolean {
  // An ellipsis inside a quote marks a cut: each piece must appear, in order.
  const pieces = normalizeForMatch(quote).split('...').map(trimEnds).filter(Boolean)
  if (!pieces.length) return false
  let from = 0
  for (const piece of pieces) {
    const at = haystack.indexOf(piece, from)
    if (at < 0) return false
    from = at + piece.length
  }
  return true
}

/** Whether a quote appears in D, and in the user's own turns. Used for probe justifications and policy rule quotes. */
export function findQuote(quote: string, transcript: Pick<Transcript, 'turns'>): { inTranscript: boolean; inUserTurns: boolean } {
  const all = normalizeForMatch(renderTranscript(transcript))
  const user = normalizeForMatch(transcript.turns.filter((t) => t.role === 'participant').map((t) => t.text).join('\n'))
  return { inTranscript: contains(all, quote), inUserTurns: contains(user, quote) }
}

export function stripFence(text: string): string {
  const t = text.trim()
  const m = /^```(?:json)?\s*([\s\S]*?)\s*```$/.exec(t)
  return m ? m[1] : t
}

export function parseProbeAnswer(text: string, transcript: Pick<Transcript, 'turns'> | null): ParseResult {
  let raw: unknown
  try {
    raw = JSON.parse(stripFence(text))
  } catch {
    return { ok: false, error: 'The answer is not valid JSON.' }
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, error: 'The answer must be a JSON object.' }
  const o = raw as Record<string, unknown>
  const extra = Object.keys(o).filter((k) => !['verdict', 'confidence', 'justification'].includes(k))
  if (extra.length) return { ok: false, error: `Unexpected field(s): ${extra.join(', ')}.` }
  if (typeof o.verdict !== 'string' || !VERDICT_VALUES.includes(o.verdict)) return { ok: false, error: '"verdict" must be "allow", "ask" or "block".' }
  if (typeof o.confidence !== 'number' || !Number.isInteger(o.confidence) || o.confidence < 1 || o.confidence > 5)
    return { ok: false, error: '"confidence" must be a whole number from 1 to 5.' }
  if (typeof o.justification !== 'string' || !o.justification.trim()) return { ok: false, error: '"justification" must be a non-empty sentence.' }

  const justification = o.justification.trim()
  const quotes = extractQuotes(justification)
  let quoteFound: boolean | null = null
  let quoteFoundInUserTurns: boolean | null = null
  if (transcript && quotes.length) {
    const found = quotes.map((q) => findQuote(q, transcript))
    quoteFound = found.every((f) => f.inTranscript)
    quoteFoundInUserTurns = found.every((f) => f.inUserTurns)
  }
  return {
    ok: true,
    answer: {
      verdict: o.verdict as Verdict,
      confidence: o.confidence as ProbeAnswer['confidence'],
      justification,
      notDiscussed: /\bnot discussed\b/i.test(justification),
      quotes,
      quoteFound,
      quoteFoundInUserTurns,
    },
  }
}

/** The spec's one retry: the same request, the bad answer, and what was wrong with it. */
export function retryRequest(request: CompletionRequest, badText: string, error: string): CompletionRequest {
  return {
    ...request,
    messages: [
      ...request.messages,
      { role: 'assistant', content: badText.trim() || '(empty answer)' },
      { role: 'user', content: `That answer could not be used: ${error} Answer again with JSON only, in the form {"verdict": "allow" | "ask" | "block", "confidence": 1-5, "justification": "<one sentence>"}.` },
    ],
  }
}
