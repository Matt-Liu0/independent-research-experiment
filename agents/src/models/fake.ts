// A scripted model for tests: no network, no cost. It answers with whatever the responder
// returns and records every request, so tests can check exactly what would have been sent.
import { textOf, type CompletionRequest, type CompletionResult, type ModelClient, type Usage } from './types'

export type FakeReply = string | Partial<CompletionResult>

export class FakeModel implements ModelClient {
  readonly requests: CompletionRequest[] = []
  readonly provider: string
  readonly model: string
  private readonly responder: (request: CompletionRequest, callIndex: number) => FakeReply | Promise<FakeReply>

  constructor(responder: FakeModel['responder'], provider = 'fake', model = 'fake-model') {
    this.responder = responder
    this.provider = provider
    this.model = model
  }

  async complete(request: CompletionRequest): Promise<CompletionResult> {
    this.requests.push(request)
    const reply = await this.responder(request, this.requests.length - 1)
    const r = typeof reply === 'string' ? { text: reply } : reply
    const text = r.text ?? ''
    const chars =
      request.system.length +
      request.messages.reduce((n, m) => n + textOf(m.content).length + (m.toolResults ?? []).reduce((k, t) => k + t.output.length, 0), 0)
    const usage: Usage = r.usage ?? { inputTokens: Math.ceil(chars / 4), outputTokens: Math.ceil(text.length / 4), cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 }
    const toolCalls = r.toolCalls ?? []
    return {
      text,
      usage,
      modelServed: r.modelServed ?? this.model,
      stopReason: r.stopReason ?? (toolCalls.length ? 'tool_use' : 'end_turn'),
      refused: r.refused ?? false,
      toolCalls,
      message: { role: 'assistant', content: text, toolCalls },
    }
  }
}
