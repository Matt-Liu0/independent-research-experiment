// Gemini through the Google Gen AI SDK. Reads GEMINI_API_KEY from the environment.
//
// D7: no temperature is sent (provider default), and thinking off (thinkingBudget 0).
// Gemini 3.8 Flash rejects thinking level MINIMAL (smoke test, Dec 23, 2026). Thinking tokens are
// counted as output and also reported as reasoningTokens, so any thinking that happens is visible.
// Caching on Gemini is implicit (automatic) for a repeated prefix.
import { GoogleGenAI, type GenerateContentParameters, type GenerateContentResponse } from '@google/genai'
import type { CompletionRequest, CompletionResult, ModelClient } from './types'

type ModelsApi = { models: { generateContent(params: GenerateContentParameters): Promise<GenerateContentResponse> } }

const REFUSAL_REASONS = new Set(['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII'])

export function googleParams(model: string, req: CompletionRequest): GenerateContentParameters {
  return {
    model,
    contents: req.messages.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: typeof m.content === 'string' ? [{ text: m.content }] : m.content.map((p) => ({ text: p.text })),
    })),
    config: {
      systemInstruction: req.system,
      maxOutputTokens: req.maxTokens,
      thinkingConfig: { thinkingBudget: 0 },
      ...(req.responseFormat ? { responseMimeType: 'application/json', responseJsonSchema: req.responseFormat.schema } : {}),
    },
  }
}

export function googleResult(model: string, r: GenerateContentResponse): CompletionResult {
  const u = r.usageMetadata
  const cached = u?.cachedContentTokenCount ?? 0
  const finish = r.candidates?.[0]?.finishReason ?? null
  return {
    text: r.text ?? '',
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
