// Claude through the Anthropic SDK. Reads ANTHROPIC_API_KEY from the environment (agents/.env).
//
// D7: no temperature is sent (current Claude models reject it), and thinking is off. On Claude
// Sonnet 5.5 that is `thinking: {type: "between_tools"}`; `disabled` is rejected there.
// No refusal fallback: it would answer with a different model. A refusal comes back as refused.
import Anthropic from '@anthropic-ai/sdk'
import type { CompletionRequest, CompletionResult, ModelClient } from './types'

type MessagesApi = { messages: { create(params: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message> } }

export function anthropicParams(model: string, req: CompletionRequest): Anthropic.MessageCreateParamsNonStreaming {
  return {
    model,
    max_tokens: req.maxTokens,
    system: req.system,
    thinking: { type: 'between_tools' },
    messages: req.messages.map((m) => ({
      role: m.role,
      content:
        typeof m.content === 'string'
          ? m.content
          : m.content.map((p) => ({ type: 'text' as const, text: p.text, ...(p.cache ? { cache_control: { type: 'ephemeral' as const } } : {}) })),
    })),
    ...(req.responseFormat ? { output_config: { format: { type: 'json_schema' as const, schema: req.responseFormat.schema } } } : {}),
  }
}

export function anthropicResult(r: Anthropic.Message): CompletionResult {
  return {
    text: r.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join(''),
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
