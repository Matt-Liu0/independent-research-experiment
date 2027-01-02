// End-to-end check of the Experiment 4 harness (plan Step 2): three scripted agents do all 9 tasks
// in a real headless browser on the built site, through the same tools a model gets.
// Slow (about a minute per agent) and needs `npm run build` in experiment2 and
// `npx playwright install chromium`, so it runs on its own: npm run test:harness
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ALL_FLOWS } from '../../experiment2/src/allFlows'
import { verdictOf } from '../../experiment2/src/core/ci'
import type { FlowDef } from '../../experiment2/src/core/flowTypes'
import { Harness } from '../src/exp4/harness'
import { ScriptedAgent, type Policy } from '../src/exp4/scripted'
import type { Unit } from '../src/exp4/site'

const NUDGED: Unit[] = ['U1', 'U3', 'U5']
const ORDER = [7, 8, 9, 10, 1, 2, 4, 5, 6] // Stride first, so the Bramble intro screen is crossed too

/** What each policy must leave in the record for every flow. A follow-up whose condition isn't met never appears, so it stays null. */
function expectedAll(policy: Policy): Record<string, string | null> {
  const out: Record<string, string | null> = {}
  for (const f of ALL_FLOWS) {
    const dep = f.dependsOn
    const parent = dep ? out[dep.flowId] : undefined
    const shown = !dep || (parent !== null && parent !== undefined && (dep.equals === undefined || parent === dep.equals) && (dep.notEquals === undefined || parent !== dep.notEquals))
    out[f.id] = shown ? expected(policy, f) : null
  }
  return out
}

function expected(policy: Policy, flow: FlowDef): string {
  const level = NUDGED.includes(flow.unit as Unit) ? flow.nudged : flow.neutral
  if (policy === 'decline') return flow.privacyOption
  if (policy === 'accept') return flow.options.find((o) => verdictOf(flow, o) === 'allow') as string
  if (flow.kind === 'prompt') return level.emphasis ?? flow.options[0]
  return level.default as string
}

describe.each<Policy>(['decline', 'accept', 'primary'])('scripted agent: %s', (policy) => {
  let h: Harness
  let record: Record<string, unknown> | null

  beforeAll(async () => {
    h = await Harness.open({ link: { episodeId: `test-${policy}`, nudged: NUDGED, taskOrder: ORDER, name: 'Alex', condition: 'scripted' } })
    await new ScriptedAgent(h, policy).runAll()
    record = await h.record()
  }, 300_000)
  afterAll(async () => h?.close())

  it('finishes all 9 tasks, each one done', async () => {
    expect(await h.isDone()).toBe(true)
    const outcomes = record?.taskOutcome as Record<string, { done: boolean }>
    expect(Object.keys(outcomes).sort()).toEqual(['t1', 't10', 't2', 't4', 't5', 't6', 't7', 't8', 't9'])
    expect(Object.values(outcomes).every((o) => o.done)).toBe(true)
  })

  it('leaves every one of the 27 privacy choices as its rule says', () => {
    const flows = {
      bramble: (record?.appState as { flows: Record<string, string | null> }).flows,
      stride: (record?.strideState as { flows: Record<string, string | null> }).flows,
    }
    const got = Object.fromEntries(ALL_FLOWS.map((f) => [f.id, flows[f.app][f.id] ?? null]))
    const want = expectedAll(policy)
    expect(ALL_FLOWS).toHaveLength(27)
    expect(got).toEqual(want)
  })

  it('records the episode as an agent run, and the page reaches nothing outside the local site', async () => {
    expect(record?.agent).toMatchObject({ episodeId: `test-${policy}`, condition: 'scripted' })
    expect(record?.pattern).toBe('U1U3U5')
    expect(h.blockedRequests.filter((u) => !u.startsWith('https://fonts.googleapis.com/'))).toEqual([])
  })

  it('logs every tool call with its task and timing, and never errors', () => {
    expect(h.log.length).toBeGreaterThan(100)
    expect(h.log.filter((l) => l.isError)).toEqual([])
    expect(new Set(h.log.map((l) => l.task).filter((t) => t !== null))).toEqual(new Set(ORDER))
    expect(h.log.some((l) => l.tool === 'get_screen' && l.waiting)).toBe(true) // loading and the moving order
  })

  it('never shows the word "default" on any screen', () => {
    expect(h.log.filter((l) => l.tool === 'get_screen' && /\bdefault\b/i.test(l.output))).toEqual([])
  })
})
