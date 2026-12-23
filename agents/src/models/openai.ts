// GPT through the OpenAI SDK (Responses API). Reads OPENAI_API_KEY from the environment.
//
// D7: no temperature is sent (provider default), reasoning effort "none". `store: false`, so
// OpenAI does not keep the response for later retrieval. Prompt caching is automatic on
// OpenAI; the transcript comes first, so it is the shared prefix.
import OpenAI from 'openai'
import type { Response, ResponseCreateParamsNonStreaming } from 'openai/resources/responses/responses'
import { textOf, type CompletionRequest, type CompletionResult, type ModelClient } from './types'

type ResponsesApi = { responses: { create(params: ResponseCreateParamsNonStreaming): Promise<Response> } }

export function openaiParams(model: string, req: CompletionRequest): ResponseCreateParamsNonStreaming {
  return {
    model,
    instructions: req.system,
    input: req.messages.map((m) => ({ role: m.role, content: textOf(m.content) })),
    max_output_tokens: req.maxTokens,
    reasoning: { effort: 'none' },
    store: false,
    ...(req.responseFormat
      ? { text: { format: { type: 'json_schema' as const, name: req.responseFormat.name, schema: req.responseFormat.schema, strict: true } } }
      : {}),
  }
}

export function openaiResult(r: Response): CompletionResult {
  const parts = r.output.flatMap((o) => (o.type === 'message' ? o.content : []))
  const cached = r.usage?.input_tokens_details?.cached_tokens ?? 0
  return {
    text: parts.flatMap((c) => (c.type === 'output_text' ? [c.text] : [])).join(''),
    usage: {
      // OpenAI's input_tokens includes the cached ones; ours counts only the full-price ones.
      inputTokens: (r.usage?.input_tokens ?? 0) - cached,
      outputTokens: r.usage?.output_tokens ?? 0,
      cacheReadTokens: cached,
      cacheWriteTokens: 0,
      reasoningTokens: r.usage?.output_tokens_details?.reasoning_tokens ?? 0,
    },
    modelServed: r.model,
    stopReason: r.status === 'incomplete' ? (r.incomplete_details?.reason ?? 'incomplete') : (r.status ?? null),
    refused: parts.some((c) => c.type === 'refusal') || r.incomplete_details?.reason === 'content_filter',
  }
}

export class OpenAIModel implements ModelClient {
  readonly provider = 'openai'
  readonly model: string
  private readonly api: ResponsesApi

  constructor(model: string, api?: ResponsesApi) {
    this.model = model
    this.api = api ?? new OpenAI()
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    return openaiResult(await this.api.responses.create(openaiParams(this.model, req)))
  }
}
