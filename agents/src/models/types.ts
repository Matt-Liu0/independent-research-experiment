// One small interface over every provider. Adapters translate it into each SDK's request and
// back; nothing outside src/models/ knows which provider it is talking to.

/** A piece of message text. `cache: true` marks the end of a prefix worth caching (the transcript D). */
export interface TextPart {
  text: string
  cache?: boolean
}

/** A tool the model may call (Experiment 4's get_screen, tap, ...). The schema is plain JSON Schema. */
export interface ToolDef {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

export interface ToolCall {
  /** The provider's id for this call, echoed back with its result. */
  id: string
  name: string
  input: Record<string, unknown>
  /** Set when the model's arguments were not valid JSON. The loop sends this back as an error result. */
  parseError?: string
}

export interface ToolResult {
  callId: string
  name: string
  output: string
  isError?: boolean
  /** Mark the end of a prefix worth caching (the latest result in a long tool loop). */
  cache?: boolean
}

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string | TextPart[]
  /** Assistant messages: the tool calls it made. */
  toolCalls?: ToolCall[]
  /** User messages: the results of the previous assistant message's tool calls, sent before any text. */
  toolResults?: ToolResult[]
  /**
   * Assistant messages: the provider's own reply, sent back unchanged on the next request when the
   * provider matches (Claude's thinking blocks, Gemini's thought signatures and OpenAI's reasoning
   * items must be returned as they came). Other providers rebuild the message from text and toolCalls.
   */
  raw?: { provider: string; data: unknown }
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
  /** Tools the model may call. The model chooses whether to (no forced tool choice; Claude 5.5 rejects it). */
  tools?: ToolDef[]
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
  /** Tool calls in the reply, in order (empty when it only wrote text). */
  toolCalls: ToolCall[]
  /** The reply as a message to append to the conversation, with `raw` for the same provider. */
  message: ChatMessage
}

export interface ModelClient {
  /** Used by the data guard, so it must be the real provider: "anthropic", "openai", "google", "deepinfra" or "fake". */
  readonly provider: string
  readonly model: string
  complete(request: CompletionRequest): Promise<CompletionResult>
}

/** Parses a tool call's JSON arguments, keeping the error for the loop instead of throwing. */
export function parseToolInput(id: string, name: string, args: string | null | undefined): ToolCall {
  try {
    const input: unknown = JSON.parse(args || '{}')
    if (input && typeof input === 'object' && !Array.isArray(input)) return { id, name, input: input as Record<string, unknown> }
    return { id, name, input: {}, parseError: 'the arguments are not a JSON object' }
  } catch (e) {
    return { id, name, input: {}, parseError: `the arguments are not valid JSON (${(e as Error).message})` }
  }
}

export const textOf = (content: ChatMessage['content']): string =>
  typeof content === 'string' ? content : content.map((p) => p.text).join('')
