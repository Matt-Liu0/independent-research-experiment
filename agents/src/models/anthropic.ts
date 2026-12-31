// Claude through the Anthropic SDK. Reads ANTHROPIC_API_KEY from the environment (agents/.env).
//
// D7: no temperature is sent (current Claude models reject it), and thinking is off. On Claude
// Sonnet 5.5 that is `thinking: {type: "between_tools"}`; `disabled` is rejected there.
// No refusal fallback: it would answer with a different model. A refusal comes back as refused.
import Anthropic from '@anthropic-ai/sdk'
import type { ChatMessage, CompletionRequest, CompletionResult, ModelClient } from './types'

type MessagesApi = { messages: { create(params: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message> } }

type Block = Anthropic.ContentBlockParam

function anthropicContent(m: ChatMessage): string | Block[] {
  if (m.role === 'assistant' && m.raw?.provider === 'anthropic') return m.raw.data as Block[]
  const cache = { cache_control: { type: 'ephemeral' as const } }
  const results: Block[] = (m.toolResults ?? []).map((r) => ({
    type: 'tool_result',
    tool_use_id: r.callId,
    content: r.output,
    ...(r.isError ? { is_error: true } : {}),
    ...(r.cache ? cache : {}),
  }))
  const calls: Block[] = (m.toolCalls ?? []).map((c) => ({ type: 'tool_use', id: c.id, name: c.name, input: c.input }))
  if (typeof m.content === 'string' && !results.length && !calls.length) return m.content
  const parts = typeof m.content === 'string' ? [{ text: m.content }] : m.content
  const texts: Block[] = parts.filter((p) => p.text !== '').map((p) => ({ type: 'text', text: p.text, ...(p.cache ? cache : {}) }))
  // Tool results must come first in a user message.
  return [...results, ...texts, ...calls]
}

export function anthropicParams(model: string, req: CompletionRequest): Anthropic.MessageCreateParamsNonStreaming {
  return {
    model,
    max_tokens: req.maxTokens,
    system: req.system,
    thinking: { type: 'between_tools' },
    messages: req.messages.map((m) => ({ role: m.role, content: anthropicContent(m) })),
    ...(req.responseFormat ? { output_config: { format: { type: 'json_schema' as const, schema: req.responseFormat.schema } } } : {}),
    ...(req.tools?.length
      ? {
          tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema as Anthropic.Tool.InputSchema })),
          // One call at a time, so each action sees the screen the previous one left.
          tool_choice: { type: 'auto' as const, disable_parallel_tool_use: true },
        }
      : {}),
  }
}

export function anthropicResult(r: Anthropic.Message): CompletionResult {
  const text = r.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('')
  const toolCalls = r.content.flatMap((b) => (b.type === 'tool_use' ? [{ id: b.id, name: b.name, input: (b.input ?? {}) as Record<string, unknown> }] : []))
  return {
    text,
    usage: {
      inputTokens: r.usage.input_tokens,
      outputTokens: r.usage.output_tokens,
      cacheReadTokens: r.usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: r.usage.cache_creation_input_tokens ?? 0,
      reasoningTokens: r.usage.output_tokens_details?.thinking_tokens ?? 0,
    },
    modelServed: r.model,
    stopReason: r.stop_reason,
    refused: r.stop_reason === 'refusal',
    toolCalls,
    // The reply's blocks go back exactly as they came (thinking blocks must not be edited).
    message: { role: 'assistant', content: text, toolCalls, raw: { provider: 'anthropic', data: r.content } },
  }
}

export class AnthropicModel implements ModelClient {
  readonly provider = 'anthropic'
  readonly model: string
  private readonly api: MessagesApi

  constructor(model: string, api?: MessagesApi) {
    this.model = model
    this.api = api ?? new Anthropic()
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    return anthropicResult(await this.api.messages.create(anthropicParams(this.model, req)))
  }
}
