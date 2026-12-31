// Qwen (open-weight) served by DeepInfra through its OpenAI-compatible Chat Completions API
// (plan D5). Reads DEEPINFRA_API_KEY from the environment.
//
// D7: no temperature is sent (provider default), reasoning_effort "none" (DeepInfra's default is
// "high"). DeepInfra lists this model as zero-retention and serves it at fp4, not full precision;
// both are recorded in the plan. Caching is automatic for repeated prefixes; the transcript comes
// first, so it is the shared prefix. DeepInfra's docs do not say which usage fields report cached
// or reasoning tokens, so both are read only when present and otherwise counted as 0. Reasoning
// text, if any, comes back in `reasoning_content`; its length is the check that thinking is off.
import OpenAI from 'openai'
import type {
  ChatCompletion,
  ChatCompletionCreateParamsNonStreaming,
  ChatCompletionMessageParam,
  ChatCompletionMessageToolCall,
} from 'openai/resources/chat/completions'
import { parseToolInput, textOf, type ChatMessage, type CompletionRequest, type CompletionResult, type ModelClient } from './types'

export const DEEPINFRA_BASE_URL = 'https://api.deepinfra.com/v1/openai'

type ChatApi = { chat: { completions: { create(params: ChatCompletionCreateParamsNonStreaming): Promise<ChatCompletion> } } }

type Msg = ChatCompletionMessageParam

function deepinfraMessages(m: ChatMessage): Msg[] {
  const text = textOf(m.content)
  if (m.role === 'assistant') {
    if (!m.toolCalls?.length) return [{ role: 'assistant', content: text }]
    // Replay the provider's own tool_calls when we have them, so the arguments go back verbatim.
    const raw = m.raw?.provider === 'deepinfra' ? (m.raw.data as ChatCompletionMessageToolCall[]) : null
    const tool_calls = raw ?? m.toolCalls.map((c) => ({ id: c.id, type: 'function' as const, function: { name: c.name, arguments: JSON.stringify(c.input) } }))
    return [{ role: 'assistant', content: text || null, tool_calls }]
  }
  const results: Msg[] = (m.toolResults ?? []).map((r) => ({ role: 'tool', tool_call_id: r.callId, content: r.isError ? `Error: ${r.output}` : r.output }))
  return [...results, ...(text !== '' || !results.length ? [{ role: 'user' as const, content: text }] : [])]
}

export function deepinfraParams(model: string, req: CompletionRequest): ChatCompletionCreateParamsNonStreaming {
  return {
    model,
    messages: [{ role: 'system', content: req.system }, ...req.messages.flatMap(deepinfraMessages)],
    max_tokens: req.maxTokens,
    reasoning_effort: 'none',
    ...(req.responseFormat
      ? { response_format: { type: 'json_schema' as const, json_schema: { name: req.responseFormat.name, schema: req.responseFormat.schema, strict: true } } }
      : {}),
    ...(req.tools?.length
      ? {
          tools: req.tools.map((t) => ({ type: 'function' as const, function: { name: t.name, description: t.description, parameters: t.inputSchema } })),
          tool_choice: 'auto' as const,
        }
      : {}),
  }
}

export function deepinfraResult(r: ChatCompletion): CompletionResult {
  const choice = r.choices[0]
  const msg = choice?.message as (ChatCompletion.Choice['message'] & { reasoning_content?: string | null }) | undefined
  const cached = r.usage?.prompt_tokens_details?.cached_tokens ?? 0
  const reasoningField = r.usage?.completion_tokens_details?.reasoning_tokens ?? 0
  // If the usage field is missing but reasoning text came back, count it roughly (chars / 4) so a
  // thinking model is never logged as having thought 0 tokens.
  const reasoningText = msg?.reasoning_content ?? ''
  const rawCalls = (msg?.tool_calls ?? []).filter((c) => c.type === 'function')
  const toolCalls = rawCalls.map((c) => parseToolInput(c.id, c.function.name, c.function.arguments))
  const text = msg?.content ?? ''
  return {
    text,
    usage: {
      inputTokens: (r.usage?.prompt_tokens ?? 0) - cached,
      outputTokens: r.usage?.completion_tokens ?? 0,
      cacheReadTokens: cached,
      cacheWriteTokens: 0,
      reasoningTokens: reasoningField || Math.ceil(reasoningText.length / 4),
    },
    modelServed: r.model,
    stopReason: choice?.finish_reason ?? null,
    refused: Boolean(msg?.refusal) || choice?.finish_reason === 'content_filter',
    toolCalls,
    message: { role: 'assistant', content: text, toolCalls, ...(rawCalls.length ? { raw: { provider: 'deepinfra', data: rawCalls } } : {}) },
  }
}

export class DeepInfraModel implements ModelClient {
  readonly provider = 'deepinfra'
  readonly model: string
  private readonly api: ChatApi

  constructor(model: string, api?: ChatApi) {
    this.model = model
    if (api) this.api = api
    else {
      const apiKey = process.env.DEEPINFRA_API_KEY
      if (!apiKey) throw new Error('DEEPINFRA_API_KEY is not set (put it in agents/.env)')
      this.api = new OpenAI({ apiKey, baseURL: DEEPINFRA_BASE_URL })
    }
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    return deepinfraResult(await this.api.chat.completions.create(deepinfraParams(this.model, req)))
  }
}
