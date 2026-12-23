// One small interface over every provider. Adapters translate it into each SDK's request and
// back; nothing outside src/models/ knows which provider it is talking to.

/** A piece of message text. `cache: true` marks the end of a prefix worth caching (the transcript D). */
export interface TextPart {
  text: string
  cache?: boolean
}

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string | TextPart[]
}

/** Ask for JSON matching this schema (structured output where the provider supports it). */
export interface ResponseFormat {
  name: string
  schema: Record<string, unknown>
}

export interface CompletionRequest {
  system: string
  messages: ChatMessage[]
  maxTokens: number
  responseFormat?: ResponseFormat
}

export interface Usage {
  /** Input tokens billed at the full rate (not read from or written to a cache). */
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  /** The part of outputTokens spent on thinking/reasoning, as the provider reports it (D7 says off, so this should be ~0). */
  reasoningTokens: number
}

export interface CompletionResult {
  text: string
  usage: Usage
  /** The model version the provider says answered, which may be more specific than the alias requested. */
  modelServed: string
  stopReason: string | null
  /** The provider declined to answer (a safety refusal). Recorded as a failure, never retried on another model. */
  refused: boolean
}

export interface ModelClient {
  /** Used by the data guard, so it must be the real provider: "anthropic", "openai", "google", "deepinfra" or "fake". */
  readonly provider: string
  readonly model: string
  complete(request: CompletionRequest): Promise<CompletionResult>
}

export const textOf = (content: ChatMessage['content']): string =>
  typeof content === 'string' ? content : content.map((p) => p.text).join('')
