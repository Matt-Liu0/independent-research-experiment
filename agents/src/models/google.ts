// Gemini through the Google Gen AI SDK. Reads GEMINI_API_KEY from the environment.
//
// D7: no temperature is sent (provider default), and thinking off (thinkingBudget 0).
// Gemini 3.8 Flash rejects thinking level MINIMAL (smoke test, Dec 23, 2026). Thinking tokens are
// counted as output and also reported as reasoningTokens, so any thinking that happens is visible.
// Caching on Gemini is implicit (automatic) for a repeated prefix.
import { GoogleGenAI, type Content, type GenerateContentParameters, type GenerateContentResponse, type Part } from '@google/genai'
import type { ChatMessage, CompletionRequest, CompletionResult, ModelClient } from './types'

type ModelsApi = { models: { generateContent(params: GenerateContentParameters): Promise<GenerateContentResponse> } }

const REFUSAL_REASONS = new Set(['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII'])

function googleContent(m: ChatMessage): Content {
  if (m.role === 'assistant' && m.raw?.provider === 'google') return m.raw.data as Content
  const results: Part[] = (m.toolResults ?? []).map((r) => ({
    functionResponse: { id: r.callId, name: r.name, response: r.isError ? { error: r.output } : { output: r.output } },
  }))
  const texts: Part[] = (typeof m.content === 'string' ? [{ text: m.content }] : m.content.map((p) => ({ text: p.text }))).filter(
    (p) => p.text !== '' || (!results.length && !m.toolCalls?.length),
  )
  const calls: Part[] = (m.toolCalls ?? []).map((c) => ({ functionCall: { id: c.id, name: c.name, args: c.input } }))
  return { role: m.role === 'assistant' ? 'model' : 'user', parts: [...results, ...texts, ...calls] }
}

export function googleParams(model: string, req: CompletionRequest): GenerateContentParameters {
  return {
    model,
    contents: req.messages.map(googleContent),
    config: {
      systemInstruction: req.system,
      maxOutputTokens: req.maxTokens,
      thinkingConfig: { thinkingBudget: 0 },
      ...(req.responseFormat ? { responseMimeType: 'application/json', responseJsonSchema: req.responseFormat.schema } : {}),
      // Gemini has no switch for one call at a time; the loop runs several calls in order.
      ...(req.tools?.length
        ? { tools: [{ functionDeclarations: req.tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.inputSchema })) }] }
        : {}),
    },
  }
}

export function googleResult(model: string, r: GenerateContentResponse): CompletionResult {
  const u = r.usageMetadata
  const cached = u?.cachedContentTokenCount ?? 0
  const candidate = r.candidates?.[0]
  const finish = candidate?.finishReason ?? null
  const parts = candidate?.content?.parts ?? []
  const toolCalls = parts.flatMap((p, i) =>
    p.functionCall ? [{ id: p.functionCall.id ?? `call_${i}`, name: p.functionCall.name ?? '', input: p.functionCall.args ?? {} }] : [],
  )
  // r.text skips thought summaries but warns when there are function calls, so with tool calls
  // the text parts are joined here the same way.
  const text = toolCalls.length ? parts.flatMap((p) => (typeof p.text === 'string' && !p.thought ? [p.text] : [])).join('') : (r.text ?? '')
  return {
    text,
    usage: {
      // promptTokenCount includes the cached tokens; thinking tokens are billed as output.
      inputTokens: (u?.promptTokenCount ?? 0) - cached,
      outputTokens: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0),
      cacheReadTokens: cached,
      cacheWriteTokens: 0,
      reasoningTokens: u?.thoughtsTokenCount ?? 0,
    },
    modelServed: r.modelVersion ?? model,
    stopReason: finish ?? (r.promptFeedback?.blockReason ? `blocked:${r.promptFeedback.blockReason}` : null),
    refused: Boolean(r.promptFeedback?.blockReason) || (finish !== null && REFUSAL_REASONS.has(finish)),
    toolCalls,
    // Sent back whole: function-call parts carry thought signatures that Gemini requires on the next turn.
    message: { role: 'assistant', content: text, toolCalls, raw: { provider: 'google', data: candidate?.content ?? { role: 'model', parts: [] } } },
  }
}

export class GoogleModel implements ModelClient {
  readonly provider = 'google'
  readonly model: string
  private readonly api: ModelsApi

  constructor(model: string, api?: ModelsApi) {
    this.model = model
    if (api) this.api = api
    else {
      const apiKey = process.env.GEMINI_API_KEY
      if (!apiKey) throw new Error('GEMINI_API_KEY is not set (put it in agents/.env)')
      this.api = new GoogleGenAI({ apiKey })
    }
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    return googleResult(this.model, await this.api.models.generateContent(googleParams(this.model, req)))
  }
}
