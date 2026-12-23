// Reads and checks config/models.json (plan D5, D7, D8). A typo here would silently change which
// model runs or how much may be spent, so every field is checked.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const PROVIDERS = ['anthropic', 'openai', 'google', 'deepinfra', 'fake'] as const
export type Provider = (typeof PROVIDERS)[number]

/** USD per million tokens. */
export interface Price {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

export interface ModelConfig {
  id: string
  provider: Provider
  model: string
  enabled: boolean
  reasoning: 'off'
  concurrency: number
  price: Price
}

export interface RunConfig {
  budgetUSD: number
  irbClearedForThirdParties: boolean
  models: ModelConfig[]
}

export const DEFAULT_CONFIG_PATH = fileURLToPath(new URL('../../config/models.json', import.meta.url))

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

function nonNegative(v: unknown, where: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new Error(`${where}: expected a number >= 0, got ${JSON.stringify(v)}`)
  return v
}

export function parseRunConfig(raw: unknown): RunConfig {
  if (!isObj(raw)) throw new Error('models.json: expected an object')
  if (typeof raw.irbClearedForThirdParties !== 'boolean') throw new Error('models.json: irbClearedForThirdParties must be true or false')
  if (!Array.isArray(raw.models)) throw new Error('models.json: models must be a list')
  const ids = new Set<string>()
  const models = raw.models.map((m, i): ModelConfig => {
    const at = `models.json, models[${i}]`
    if (!isObj(m)) throw new Error(`${at}: expected an object`)
    if (typeof m.id !== 'string' || !m.id) throw new Error(`${at}: id missing`)
    if (ids.has(m.id)) throw new Error(`${at}: duplicate id "${m.id}"`)
    ids.add(m.id)
    if (!(PROVIDERS as readonly unknown[]).includes(m.provider)) throw new Error(`${at} (${m.id}): unknown provider ${JSON.stringify(m.provider)}`)
    if (typeof m.model !== 'string' || !m.model) throw new Error(`${at} (${m.id}): model missing`)
    if (typeof m.enabled !== 'boolean') throw new Error(`${at} (${m.id}): enabled must be true or false`)
    if (m.reasoning !== 'off') throw new Error(`${at} (${m.id}): reasoning must be "off" (D7)`)
    if (!Number.isInteger(m.concurrency) || (m.concurrency as number) < 1) throw new Error(`${at} (${m.id}): concurrency must be a whole number >= 1`)
    if (!isObj(m.price)) throw new Error(`${at} (${m.id}): price missing`)
    const price: Price = {
      input: nonNegative(m.price.input, `${at} (${m.id}) price.input`),
      output: nonNegative(m.price.output, `${at} (${m.id}) price.output`),
      cacheRead: nonNegative(m.price.cacheRead, `${at} (${m.id}) price.cacheRead`),
      cacheWrite: nonNegative(m.price.cacheWrite, `${at} (${m.id}) price.cacheWrite`),
    }
    return { id: m.id, provider: m.provider as Provider, model: m.model, enabled: m.enabled, reasoning: 'off', concurrency: m.concurrency as number, price }
  })
  return { budgetUSD: nonNegative(raw.budgetUSD, 'models.json budgetUSD'), irbClearedForThirdParties: raw.irbClearedForThirdParties, models }
}

export function loadRunConfig(path = DEFAULT_CONFIG_PATH): RunConfig {
  return parseRunConfig(JSON.parse(readFileSync(path, 'utf8')))
}
