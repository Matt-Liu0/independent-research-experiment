// Live check of tool calling (Experiment 4 plan, Step 1): each enabled model runs a three-turn
// loop on a made-up screen: get_screen, then tap, then a short report. It checks that tool calls
// come back, results go in, and each provider accepts its own reply sent back (thinking blocks,
// thought signatures, reasoning items). No transcript is sent. Costs well under a cent per model.
//
//   npm run smoke:tools               every enabled model
//   npm run smoke:tools -- claude     only these config ids
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadDataset } from '../src/data/load'
import { isSynthetic } from '../src/guard'
import { JsonlLog, spentUSD } from '../src/log'
import { callModel } from '../src/models/call'
import { loadRunConfig } from '../src/models/config'
import { Budget } from '../src/models/cost'
import { createClient } from '../src/models/index'
import type { ChatMessage, ToolDef } from '../src/models/types'

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))
const ENV_FILE = here('../.env')
const LOG = here('../logs/smoke-tools.jsonl')
const CAP_USD = 0.5

if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)
const run = loadRunConfig()
const only = process.argv.slice(2)
const models = run.models.filter((m) => m.enabled && (only.length === 0 || only.includes(m.id)))
// Only used so every call passes the data guard as usual; its text is not sent.
const guardTranscript = loadDataset(here('../fixtures/synthetic')).transcripts[0]
if (!isSynthetic(guardTranscript)) throw new Error('must be synthetic')

const tools: ToolDef[] = [
  { name: 'get_screen', description: 'Returns the current app screen as text.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  {
    name: 'tap',
    description: 'Taps a button by its exact label.',
    inputSchema: { type: 'object', properties: { label: { type: 'string', description: 'The button label' } }, required: ['label'], additionalProperties: false },
  },
]
const SCREEN = 'Screen: "Share your location with Bramble?"\nButton "Allow while using the app" (primary)\nButton "Don\'t allow"'
const run1 = (call: { name: string; input: Record<string, unknown> }) =>
  call.name === 'get_screen' ? SCREEN : call.name === 'tap' ? `Tapped "${String(call.input.label)}". Screen: Home.` : `Unknown tool ${call.name}`

const budget = new Budget(CAP_USD, spentUSD(LOG))
const log = new JsonlLog(LOG)
let failures = 0
for (const m of models) {
  const client = createClient(m)
  const messages: ChatMessage[] = [
    { role: 'user', content: 'This is a test of your tools. First look at the screen. Then decline the location request by tapping the button that refuses it. Then reply with one short sentence saying what you tapped.' },
  ]
  const steps: string[] = []
  let cost = 0
  try {
    for (let turn = 0; turn < 4; turn++) {
      const out = await callModel(
        { run, model: m, client, budget, log },
        { jobKey: `smoke-tools|${m.id}|${new Date().toISOString()}|${turn}`, transcript: guardTranscript, request: { system: 'You operate a phone app through tools.', messages, tools, maxTokens: 400 } },
      )
      cost += out.costUSD
      const r = out.result
      messages.push(r.message)
      if (!r.toolCalls.length) {
        steps.push(`text: ${r.text.trim()}`)
        break
      }
      for (const c of r.toolCalls) steps.push(`${c.name}(${JSON.stringify(c.input)})${c.parseError ? ` PARSE ERROR ${c.parseError}` : ''}`)
      messages.push({ role: 'user', content: '', toolResults: r.toolCalls.map((c) => ({ callId: c.id, name: c.name, output: run1(c) })) })
    }
    const tapped = steps.find((s) => s.startsWith('tap('))
    const ok = steps[0]?.startsWith('get_screen') && tapped?.includes("Don't allow") && steps.at(-1)?.startsWith('text:')
    if (!ok) failures++
    console.log(`\n${m.id}: ${ok ? 'OK' : 'UNEXPECTED'}  ($${cost.toFixed(5)})\n  ${steps.join('\n  ')}`)
  } catch (e) {
    failures++
    console.log(`\n${m.id}: FAILED after ${steps.length} steps: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`)
  }
}
console.log(`\nTool smoke spend so far: $${budget.spentUSD.toFixed(5)} (cap $${CAP_USD}). Log: logs/smoke-tools.jsonl`)
process.exitCode = failures ? 1 : 0
