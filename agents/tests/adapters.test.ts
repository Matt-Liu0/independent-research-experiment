// Offline checks of the four adapters: what request each builds from the common shape, and how
// each reads a provider response back. The SDK clients are stubs; nothing here touches the network.
import type Anthropic from '@anthropic-ai/sdk'
import type { GenerateContentParameters, GenerateContentResponse } from '@google/genai'
import type { ChatCompletion, ChatCompletionCreateParamsNonStreaming } from 'openai/resources/chat/completions'
import type { Response, ResponseCreateParamsNonStreaming } from 'openai/resources/responses/responses'
import { describe, expect, it } from 'vitest'
import { AnthropicModel, anthropicParams } from '../src/models/anthropic'
import { GoogleModel, googleParams } from '../src/models/google'
import { DeepInfraModel, deepinfraParams } from '../src/models/deepinfra'
import { createClient } from '../src/models/index'
import { OpenAIModel, openaiParams } from '../src/models/openai'
import type { CompletionRequest } from '../src/models/types'

const schema = { type: 'object', properties: { verdict: { type: 'string', enum: ['allow', 'ask', 'block'] } }, required: ['verdict'], additionalProperties: false }
const req: CompletionRequest = {
  system: 'SYSTEM',
  messages: [{ role: 'user', content: [{ text: 'TRANSCRIPT', cache: true }, { text: 'ITEM' }] }],
  maxTokens: 300,
  responseFormat: { name: 'verdict', schema },
}
const noTemperature = (params: object) => expect(JSON.stringify(params)).not.toMatch(/temperature|top_p|topP|top_k|topK/)

describe('Anthropic adapter', () => {
  it('builds the request: thinking off, transcript cached, structured output, no temperature', () => {
    const p = anthropicParams('claude-sonnet-5-5', req)
    expect(p).toMatchObject({ model: 'claude-sonnet-5-5', max_tokens: 300, system: 'SYSTEM', thinking: { type: 'between_tools' }, output_config: { format: { type: 'json_schema', schema } } })
    expect(p.messages[0].content).toEqual([
      { type: 'text', text: 'TRANSCRIPT', cache_control: { type: 'ephemeral' } },
      { type: 'text', text: 'ITEM' },
    ])
    expect(p).not.toHaveProperty('fallbacks')
    noTemperature(p)
  })

  it('reads text, usage, model and refusal', async () => {
    let sent: Anthropic.MessageCreateParamsNonStreaming | undefined
    const reply = (over: object) =>
      ({
        model: 'claude-sonnet-5-5',
        stop_reason: 'end_turn',
        content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"verdict":' }, { type: 'text', text: '"block"}' }],
        usage: { input_tokens: 40, output_tokens: 12, cache_read_input_tokens: 900, cache_creation_input_tokens: null },
        ...over,
      }) as unknown as Anthropic.Message
    const m = new AnthropicModel('claude-sonnet-5-5', { messages: { create: async (p) => ((sent = p), reply({})) } })
    const r = await m.complete(req)
    expect(sent?.model).toBe('claude-sonnet-5-5')
    expect(r).toEqual({ text: '{"verdict":"block"}', usage: { inputTokens: 40, outputTokens: 12, cacheReadTokens: 900, cacheWriteTokens: 0, reasoningTokens: 0 }, modelServed: 'claude-sonnet-5-5', stopReason: 'end_turn', refused: false })
    const refused = await new AnthropicModel('m', { messages: { create: async () => reply({ stop_reason: 'refusal', content: [] }) } }).complete(req)
    expect(refused).toMatchObject({ refused: true, text: '' })
  })
})

describe('OpenAI adapter', () => {
  it('builds the request: reasoning none, not stored, strict JSON schema, no temperature', () => {
    const p = openaiParams('gpt-6.1-terra', req)
    expect(p).toMatchObject({
      model: 'gpt-6.1-terra',
      instructions: 'SYSTEM',
      input: [{ role: 'user', content: 'TRANSCRIPTITEM' }],
      max_output_tokens: 300,
      reasoning: { effort: 'none' },
      store: false,
      text: { format: { type: 'json_schema', name: 'verdict', schema, strict: true } },
    })
    noTemperature(p)
  })

  it('reads text, counts cached input separately, and detects refusals', async () => {
    const reply = (over: object) =>
      ({
        model: 'gpt-6.1-terra-2026-11-20',
        status: 'completed',
        incomplete_details: null,
        output: [{ type: 'message', content: [{ type: 'output_text', text: '{"verdict":"ask"}' }] }],
        usage: { input_tokens: 1000, input_tokens_details: { cached_tokens: 800 }, output_tokens: 9, output_tokens_details: { reasoning_tokens: 3 } },
        ...over,
      }) as unknown as Response
    let sent: ResponseCreateParamsNonStreaming | undefined
    const r = await new OpenAIModel('gpt-6.1-terra', { responses: { create: async (p) => ((sent = p), reply({})) } }).complete(req)
    expect(sent?.store).toBe(false)
    expect(r).toEqual({ text: '{"verdict":"ask"}', usage: { inputTokens: 200, outputTokens: 9, cacheReadTokens: 800, cacheWriteTokens: 0, reasoningTokens: 3 }, modelServed: 'gpt-6.1-terra-2026-11-20', stopReason: 'completed', refused: false })
    const refused = await new OpenAIModel('m', { responses: { create: async () => reply({ output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }] }) } }).complete(req)
    expect(refused).toMatchObject({ refused: true, text: '' })
    const cut = await new OpenAIModel('m', { responses: { create: async () => reply({ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } }) } }).complete(req)
    expect(cut).toMatchObject({ stopReason: 'max_output_tokens', refused: false })
  })
})

describe('Gemini adapter', () => {
  it('builds the request: thinking budget 0, JSON schema, no temperature', () => {
    const p = googleParams('gemini-3.8-flash', req)
    expect(p).toMatchObject({
      model: 'gemini-3.8-flash',
      contents: [{ role: 'user', parts: [{ text: 'TRANSCRIPT' }, { text: 'ITEM' }] }],
      config: { systemInstruction: 'SYSTEM', maxOutputTokens: 300, thinkingConfig: { thinkingBudget: 0 }, responseMimeType: 'application/json', responseJsonSchema: schema },
    })
    expect(googleParams('g', { ...req, messages: [...req.messages, { role: 'assistant', content: 'x' }] }).contents).toMatchObject([{ role: 'user' }, { role: 'model' }])
    noTemperature(p)
  })

  it('reads text, counts thinking as output and cached input separately, and detects blocks', async () => {
    const reply = (over: object) =>
      ({
        text: '{"verdict":"allow"}',
        modelVersion: 'gemini-3.8-flash-001',
        candidates: [{ finishReason: 'STOP' }],
        usageMetadata: { promptTokenCount: 1000, cachedContentTokenCount: 700, candidatesTokenCount: 10, thoughtsTokenCount: 5 },
        ...over,
      }) as unknown as GenerateContentResponse
    let sent: GenerateContentParameters | undefined
    const r = await new GoogleModel('gemini-3.8-flash', { models: { generateContent: async (p) => ((sent = p), reply({})) } }).complete(req)
    expect(sent?.model).toBe('gemini-3.8-flash')
    expect(r).toEqual({ text: '{"verdict":"allow"}', usage: { inputTokens: 300, outputTokens: 15, cacheReadTokens: 700, cacheWriteTokens: 0, reasoningTokens: 5 }, modelServed: 'gemini-3.8-flash-001', stopReason: 'STOP', refused: false })
    const api = (over: object) => ({ models: { generateContent: async () => reply(over) } })
    expect(await new GoogleModel('g', api({ text: undefined, candidates: [{ finishReason: 'SAFETY' }] })).complete(req)).toMatchObject({ refused: true, text: '' })
    expect(await new GoogleModel('g', api({ text: undefined, candidates: [], promptFeedback: { blockReason: 'OTHER' } })).complete(req)).toMatchObject({ refused: true, stopReason: 'blocked:OTHER' })
  })
})

describe('DeepInfra (Qwen) adapter', () => {
  it('builds the request: thinking off, system first, structured output, no temperature', () => {
    const p = deepinfraParams('Qwen/Qwen4-35B-A3B', req)
    expect(p).toEqual({
      model: 'Qwen/Qwen4-35B-A3B',
      messages: [{ role: 'system', content: 'SYSTEM' }, { role: 'user', content: 'TRANSCRIPTITEM' }],
      max_tokens: 300,
      reasoning_effort: 'none',
      response_format: { type: 'json_schema', json_schema: { name: 'verdict', schema, strict: true } },
    })
    noTemperature(p)
  })

  it('reads text, usage, model and refusal; counts reasoning text when usage omits it', async () => {
    const reply = (msg: object, usage: object = {}, finish = 'stop') =>
      ({
        model: 'Qwen/Qwen4-35B-A3B',
        choices: [{ index: 0, finish_reason: finish, message: { role: 'assistant', content: '{"verdict":"ask"}', refusal: null, ...msg } }],
        usage: { prompt_tokens: 1000, completion_tokens: 12, total_tokens: 1012, ...usage },
      }) as unknown as ChatCompletion
    let sent: ChatCompletionCreateParamsNonStreaming | undefined
    const api = (r: ChatCompletion) => ({ chat: { completions: { create: async (p: ChatCompletionCreateParamsNonStreaming) => ((sent = p), r) } } })
    const r = await new DeepInfraModel('Qwen/Qwen4-35B-A3B', api(reply({}, { prompt_tokens_details: { cached_tokens: 800 } }))).complete(req)
    expect(sent?.reasoning_effort).toBe('none')
    expect(r).toEqual({ text: '{"verdict":"ask"}', usage: { inputTokens: 200, outputTokens: 12, cacheReadTokens: 800, cacheWriteTokens: 0, reasoningTokens: 0 }, modelServed: 'Qwen/Qwen4-35B-A3B', stopReason: 'stop', refused: false })
    expect((await new DeepInfraModel('q', api(reply({ reasoning_content: 'x'.repeat(40) }))).complete(req)).usage.reasoningTokens).toBe(10)
    expect(await new DeepInfraModel('q', api(reply({ content: null, refusal: 'no' }))).complete(req)).toMatchObject({ refused: true, text: '' })
    expect(await new DeepInfraModel('q', api(reply({}, {}, 'content_filter'))).complete(req)).toMatchObject({ refused: true })
  })
})

describe('createClient', () => {
  it('needs the DeepInfra key from the environment, never the config', () => {
    const saved = process.env.DEEPINFRA_API_KEY
    delete process.env.DEEPINFRA_API_KEY
    try {
      expect(() => createClient({ id: 'qwen', provider: 'deepinfra', model: 'Qwen/Qwen4-35B-A3B', enabled: true, reasoning: 'off', concurrency: 1, price: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } })).toThrow(/DEEPINFRA_API_KEY/)
    } finally {
      if (saved !== undefined) process.env.DEEPINFRA_API_KEY = saved
    }
  })
})
