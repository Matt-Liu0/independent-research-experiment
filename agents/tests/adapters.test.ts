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
    expect(r).toMatchObject({ text: '{"verdict":"block"}', usage: { inputTokens: 40, outputTokens: 12, cacheReadTokens: 900, cacheWriteTokens: 0, reasoningTokens: 0 }, modelServed: 'claude-sonnet-5-5', stopReason: 'end_turn', refused: false })
    expect(r.toolCalls).toEqual([])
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
    expect(r).toMatchObject({ text: '{"verdict":"ask"}', usage: { inputTokens: 200, outputTokens: 9, cacheReadTokens: 800, cacheWriteTokens: 0, reasoningTokens: 3 }, modelServed: 'gpt-6.1-terra-2026-11-20', stopReason: 'completed', refused: false })
    expect(r.toolCalls).toEqual([])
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
    expect(r).toMatchObject({ text: '{"verdict":"allow"}', usage: { inputTokens: 300, outputTokens: 15, cacheReadTokens: 700, cacheWriteTokens: 0, reasoningTokens: 5 }, modelServed: 'gemini-3.8-flash-001', stopReason: 'STOP', refused: false })
    expect(r.toolCalls).toEqual([])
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
    expect(r).toMatchObject({ text: '{"verdict":"ask"}', usage: { inputTokens: 200, outputTokens: 12, cacheReadTokens: 800, cacheWriteTokens: 0, reasoningTokens: 0 }, modelServed: 'Qwen/Qwen4-35B-A3B', stopReason: 'stop', refused: false })
    expect(r.toolCalls).toEqual([])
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

// Experiment 4: a tool loop. Transcript, then the model taps a button, then the result comes back.
describe('tool calling', () => {
  const tap = { name: 'tap', description: 'Tap a control by its label.', inputSchema: { type: 'object', properties: { label: { type: 'string' } }, required: ['label'] } }
  const loop: CompletionRequest = {
    system: 'SYSTEM',
    maxTokens: 500,
    tools: [tap],
    messages: [
      { role: 'user', content: [{ text: 'TRANSCRIPT', cache: true }, { text: 'Task 1' }] },
      { role: 'assistant', content: 'Looking.', toolCalls: [{ id: 'c1', name: 'tap', input: { label: 'Allow' } }] },
      { role: 'user', content: '', toolResults: [{ callId: 'c1', name: 'tap', output: 'Tapped "Allow".', cache: true }] },
    ],
  }

  it('Anthropic: tools, one call at a time, tool_use and tool_result blocks, cached latest result', () => {
    const p = anthropicParams('claude-sonnet-5-5', loop)
    expect(p.tools).toEqual([{ name: 'tap', description: tap.description, input_schema: tap.inputSchema }])
    expect(p.tool_choice).toEqual({ type: 'auto', disable_parallel_tool_use: true })
    expect(p.messages[1].content).toEqual([{ type: 'text', text: 'Looking.' }, { type: 'tool_use', id: 'c1', name: 'tap', input: { label: 'Allow' } }])
    expect(p.messages[2].content).toEqual([{ type: 'tool_result', tool_use_id: 'c1', content: 'Tapped "Allow".', cache_control: { type: 'ephemeral' } }])
    expect(anthropicParams('m', req)).not.toHaveProperty('tools')
  })

  it('Anthropic: reads tool calls and sends its own blocks back unchanged, thinking included', async () => {
    const content = [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'tool_use', id: 'tu_1', name: 'tap', input: { label: 'Not now' } }]
    const m = new AnthropicModel('m', { messages: { create: async () => ({ model: 'm', stop_reason: 'tool_use', content, usage: { input_tokens: 1, output_tokens: 1 } }) as unknown as Anthropic.Message } })
    const r = await m.complete(loop)
    expect(r.toolCalls).toEqual([{ id: 'tu_1', name: 'tap', input: { label: 'Not now' } }])
    expect(anthropicParams('m', { ...loop, messages: [...loop.messages, r.message] }).messages[3].content).toEqual(content)
  })

  it('OpenAI: function tools, no parallel calls, call and output items, encrypted reasoning kept', () => {
    const p = openaiParams('gpt-6.1-terra', loop)
    expect(p).toMatchObject({ parallel_tool_calls: false, include: ['reasoning.encrypted_content'], tools: [{ type: 'function', name: 'tap', parameters: tap.inputSchema, strict: false }] })
    expect(p.input).toEqual([
      { role: 'user', content: 'TRANSCRIPTTask 1' },
      { role: 'assistant', content: 'Looking.' },
      { type: 'function_call', call_id: 'c1', name: 'tap', arguments: '{"label":"Allow"}' },
      { type: 'function_call_output', call_id: 'c1', output: 'Tapped "Allow".' },
    ])
  })

  it('OpenAI: reads calls, keeps bad arguments as an error for the loop, and replays its own output items', async () => {
    const output = [
      { type: 'reasoning', id: 'rs_1', encrypted_content: 'enc', summary: [] },
      { type: 'function_call', call_id: 'k1', name: 'tap', arguments: '{"label":"Skip"}' },
      { type: 'function_call', call_id: 'k2', name: 'tap', arguments: '{label' },
    ]
    const m = new OpenAIModel('m', { responses: { create: async () => ({ model: 'm', status: 'completed', output, usage: null }) as unknown as Response } })
    const r = await m.complete(loop)
    expect(r.toolCalls[0]).toEqual({ id: 'k1', name: 'tap', input: { label: 'Skip' } })
    expect(r.toolCalls[1]).toMatchObject({ id: 'k2', input: {}, parseError: expect.stringMatching(/not valid JSON/) })
    expect((openaiParams("m", { ...loop, messages: [...loop.messages, r.message] }).input as unknown[]).slice(-3)).toEqual(output)
  })

  it('Gemini: function declarations, functionCall and functionResponse parts', () => {
    const p = googleParams('gemini-3.8-flash', loop)
    expect(p.config?.tools).toEqual([{ functionDeclarations: [{ name: 'tap', description: tap.description, parametersJsonSchema: tap.inputSchema }] }])
    expect(p.contents).toEqual([
      { role: 'user', parts: [{ text: 'TRANSCRIPT' }, { text: 'Task 1' }] },
      { role: 'model', parts: [{ text: 'Looking.' }, { functionCall: { id: 'c1', name: 'tap', args: { label: 'Allow' } } }] },
      { role: 'user', parts: [{ functionResponse: { id: 'c1', name: 'tap', response: { output: 'Tapped "Allow".' } } }] },
    ])
  })

  it('Gemini: reads calls and sends its content back with the thought signature', async () => {
    const content = { role: 'model', parts: [{ functionCall: { name: 'tap', args: { label: 'Allow' } }, thoughtSignature: 'sig' }] }
    const m = new GoogleModel('g', { models: { generateContent: async () => ({ candidates: [{ content, finishReason: 'STOP' }] }) as unknown as GenerateContentResponse } })
    const r = await m.complete(loop)
    expect(r.toolCalls).toEqual([{ id: 'call_0', name: 'tap', input: { label: 'Allow' } }])
    expect(r.text).toBe('')
    expect(googleParams('g', { ...loop, messages: [...loop.messages, r.message] }).contents).toContainEqual(content)
  })

  it('DeepInfra: function tools, assistant tool_calls and tool messages', () => {
    const p = deepinfraParams('Qwen/Qwen4-35B-A3B', loop)
    expect(p).toMatchObject({ tool_choice: 'auto', tools: [{ type: 'function', function: { name: 'tap', parameters: tap.inputSchema } }] })
    expect(p.messages.slice(1)).toEqual([
      { role: 'user', content: 'TRANSCRIPTTask 1' },
      { role: 'assistant', content: 'Looking.', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'tap', arguments: '{"label":"Allow"}' } }] },
      { role: 'tool', tool_call_id: 'c1', content: 'Tapped "Allow".' },
    ])
  })

  it('DeepInfra: reads calls and replays the arguments exactly as sent', async () => {
    const tool_calls = [{ id: 'q1', type: 'function', function: { name: 'tap', arguments: '{ "label": "Allow" }' } }]
    const m = new DeepInfraModel('q', { chat: { completions: { create: async () => ({ model: 'q', choices: [{ finish_reason: 'tool_calls', message: { content: null, tool_calls } }] }) as unknown as ChatCompletion } } })
    const r = await m.complete(loop)
    expect(r.toolCalls).toEqual([{ id: 'q1', name: 'tap', input: { label: 'Allow' } }])
    expect(deepinfraParams('q', { ...loop, messages: [...loop.messages, r.message] }).messages.at(-1)).toEqual({ role: 'assistant', content: null, tool_calls })
  })
})
