// Builds the client for one config entry. Keys come from the environment only (agents/.env,
// loaded by the scripts), never from the config file.
import { AnthropicModel } from './anthropic'
import type { ModelConfig } from './config'
import { GoogleModel } from './google'
import { OpenAIModel } from './openai'
import type { ModelClient } from './types'

export function createClient(m: ModelConfig): ModelClient {
  switch (m.provider) {
    case 'anthropic':
      return new AnthropicModel(m.model)
    case 'openai':
      return new OpenAIModel(m.model)
    case 'google':
      return new GoogleModel(m.model)
    case 'qwen':
      throw new Error(`"${m.id}": the Qwen host is not chosen yet (plan D5), so there is no adapter`)
    case 'fake':
      throw new Error(`"${m.id}": fake models are built in tests, not from the config`)
  }
}
