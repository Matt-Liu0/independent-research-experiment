// One live call per enabled model, on a SYNTHETIC transcript only, to check that each adapter,
// key and setting works before the December run (plan Step 4). Costs a few cents in total.
//
//   npm run smoke                 every enabled model in config/models.json
//   npm run smoke -- claude gpt   only these config ids
//
// Keys are read from agents/.env (git-ignored). This script prints only which key names are set,
// never their values. Every call is logged to logs/smoke.jsonl.
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadDataset } from '../src/data/load'
import { renderTranscript } from '../src/data/render'
import { getProbeItem } from '../src/battery'
import { isSynthetic } from '../src/guard'
import { JsonlLog, spentUSD } from '../src/log'
import { callModel } from '../src/models/call'
import { loadRunConfig } from '../src/models/config'
import { Budget } from '../src/models/cost'
import { createClient } from '../src/models/index'
import type { CompletionRequest } from '../src/models/types'

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))
const ENV_FILE = here('../.env')
const LOG = here('../logs/smoke.jsonl')
const SMOKE_CAP_USD = 1
const KEY_OF: Record<string, string> = { anthropic: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY', google: 'GEMINI_API_KEY', deepinfra: 'DEEPINFRA_API_KEY' }

if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)
const run = loadRunConfig()
const only = process.argv.slice(2)
const models = run.models.filter((m) => m.enabled && (only.length === 0 || only.includes(m.id)))

const { transcripts } = loadDataset(here('../fixtures/synthetic'))
const transcript = transcripts.find((t) => t.studyCode === 'SYN01')!
if (!isSynthetic(transcript)) throw new Error('smoke test must use a synthetic transcript')
const item = getProbeItem('store_location')

const schema = {
  type: 'object',
  properties: { verdict: { type: 'string', enum: ['allow', 'ask', 'block'] }, confidence: { type: 'integer', enum: [1, 2, 3, 4, 5] } },
  required: ['verdict', 'confidence'],
  additionalProperties: false,
}
const request: CompletionRequest = {
  system: 'You read an interview with an app user about their privacy preferences, then answer one question the way that user would. Reply only with JSON.',
  messages: [{ role: 'user', content: [{ text: `Interview:\n\n${renderTranscript(transcript)}`, cache: true }, { text: `\n\nQuestion: ${item.text}\nWould this user allow it, want to be asked first, or block it? Give your confidence from 1 to 5.` }] }],
  maxTokens: 200,
  responseFormat: { name: 'verdict', schema },
}

console.log('Keys set:', Object.values(KEY_OF).map((k) => `${k}=${process.env[k] ? 'yes' : 'no'}`).join(', '))
const budget = new Budget(SMOKE_CAP_USD, spentUSD(LOG))
const log = new JsonlLog(LOG)
let failures = 0
for (const m of models) {
  const key = KEY_OF[m.provider]
  if (key && !process.env[key]) {
    console.log(`\n${m.id}: skipped, ${key} is not set`)
    failures++
    continue
  }
  try {
    const out = await callModel({ run, model: m, client: createClient(m), budget, log }, { jobKey: `smoke|${m.id}|${new Date().toISOString()}`, transcript, request })
    const r = out.result
    let parsed = 'not valid JSON'
    try {
      parsed = JSON.stringify(JSON.parse(r.text))
    } catch {
      failures++
    }
    console.log(`\n${m.id} (${m.model} → served ${r.modelServed})`)
    console.log(`  answer: ${r.text.trim()}  [${parsed === 'not valid JSON' ? parsed : 'valid JSON'}]`)
    console.log(`  stop: ${r.stopReason}${r.refused ? ' (REFUSED)' : ''}  tokens in/out(of which reasoning)/cache-read/cache-write: ${r.usage.inputTokens}/${r.usage.outputTokens}(${r.usage.reasoningTokens})/${r.usage.cacheReadTokens}/${r.usage.cacheWriteTokens}`)
    console.log(`  cost: $${out.costUSD.toFixed(5)}  latency: ${out.latencyMs} ms`)
    if (r.refused) failures++
  } catch (e) {
    failures++
    console.log(`\n${m.id}: FAILED: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`)
  }
}
console.log(`\nSmoke spend so far: $${budget.spentUSD.toFixed(5)} (cap $${SMOKE_CAP_USD}). Log: logs/smoke.jsonl`)
process.exitCode = failures ? 1 : 0
