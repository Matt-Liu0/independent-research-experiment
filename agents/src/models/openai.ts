// GPT through the OpenAI SDK (Responses API). Reads OPENAI_API_KEY from the environment.
//
// D7: no temperature is sent (provider default), reasoning effort "none". `store: false`, so
// OpenAI does not keep the response for later retrieval. Prompt caching is automatic on
// OpenAI; the transcript comes first, so it is the shared prefix.
import OpenAI from 'openai'
import type { Response, ResponseCreateParamsNonStreaming, ResponseInputItem } from 'openai/resources/responses/responses'
import { parseToolInput, textOf, type ChatMessage, type CompletionRequest, type CompletionResult, type ModelClient } from './types'

type ResponsesApi = { responses: { create(params: ResponseCreateParamsNonStreaming): Promise<Response> } }

type InputItem = ResponseInputItem

function openaiItems(m: ChatMessage): InputItem[] {
  if (m.role === 'assistant' && m.raw?.provider === 'openai') return m.raw.data as InputItem[]
  const text = textOf(m.content)
  const results: InputItem[] = (m.toolResults ?? []).map((r) => ({
    type: 'function_call_output',
    call_id: r.callId,
    output: r.isError ? `Error: ${r.output}` : r.output,
  }))
  const calls: InputItem[] = (m.toolCalls ?? []).map((c) => ({ type: 'function_call', call_id: c.id, name: c.name, arguments: JSON.stringify(c.input) }))
  const message: InputItem[] = text !== '' || (!results.length && !calls.length) ? [{ role: m.role, content: text }] : []
  return [...results, ...message, ...calls]
}

export function openaiParams(model: string, req: CompletionRequest): ResponseCreateParamsNonStreaming {
  const tools = req.tools?.length
  return {
    model,
    instructions: req.system,
    input: req.messages.flatMap(openaiItems),
    max_output_tokens: req.maxTokens,
    reasoning: { effort: 'none' },
    store: false,
    ...(req.responseFormat
      ? { text: { format: { type: 'json_schema' as const, name: req.responseFormat.name, schema: req.responseFormat.schema, strict: true } } }
      : {}),
    ...(tools
      ? {
          tools: req.tools!.map((t) => ({ type: 'function' as const, name: t.name, description: t.description, parameters: t.inputSchema, strict: false })),
          parallel_tool_calls: false,
          // With store: false, any reasoning item must come back with its encrypted content.
          include: ['reasoning.encrypted_content' as const],
        }
      : {}),
  }
}

export function openaiResult(r: Response): CompletionResult {
  const parts = r.output.flatMap((o) => (o.type === 'message' ? o.content : []))
  const cached = r.usage?.input_tokens_details?.cached_tokens ?? 0
  const text = parts.flatMap((c) => (c.type === 'output_text' ? [c.text] : [])).join('')
  const toolCalls = r.output.flatMap((o) => (o.type === 'function_call' ? [parseToolInput(o.call_id, o.name, o.arguments)] : []))
  return {
    text,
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
    toolCalls,
    message: { role: 'assistant', content: text, toolCalls, raw: { provider: 'openai', data: r.output } },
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
