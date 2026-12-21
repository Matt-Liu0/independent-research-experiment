// Builds the synthetic export (transcripts.jsonl, verdicts.csv, flows.csv, battery-codebook.csv)
// from fixtures/synthetic/personas.ts, using experiment2's own interview state machine and export
// code, so the files have exactly the shape of a real `npm run export`.
//
//   npm run fixtures            rebuild the files in fixtures/synthetic/
//
// Every transcript line carries "synthetic": true, and every study code starts with SYN, so these
// can never be mistaken for study data.
import { writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { PERSONAS, type Answer, type Persona } from '../fixtures/synthetic/personas'
import {
  addFixed,
  addModelReply,
  addParticipant,
  finish,
  startInterview,
  startNextDomain,
  step,
  type InterviewState,
} from '../../experiment2/functions/src/interview'
import { PROMPTS_VERSION } from '../../experiment2/functions/src/prompts'
import { buildExport, toCsv, type RawParticipant, type Row } from '../../experiment2/scripts/transform'
import { batteryCodebook, buildPart2Export, buildTranscripts, mergePart3 } from '../../experiment2/scripts/transformPart2'
import { ALL_FLOWS } from '../../experiment2/src/allFlows'
import { ATTENTION_ITEMS, ATTENTION_POSITIONS, BATTERY, REPEATED_ITEMS } from '../../experiment2/src/part2/items'

/** The interviewer model recorded on the synthetic transcripts. Nothing called it. */
const MODEL = 'synthetic'
const DAY = 86_400_000
const T0 = Date.UTC(2026, 11, 1, 15, 0) // Dec 1, 2026

/**
 * Plays one persona's chat through the real interview state machine, doing what the server
 * (functions/src/index.ts) does after each participant message. Fixed lines come from the state
 * machine; model replies come from the persona, in order. Throws if the two disagree.
 */
export function runInterview(persona: Persona, start: number): InterviewState {
  let now = start
  const tick = () => (now += 20_000)
  const lines = [...persona.chat]
  const where = () => `${persona.code}, chat line ${persona.chat.length - lines.length}`
  let s = startInterview(persona.arm, now)
  while (!s.done) {
    const line = lines.shift()
    if (!line) throw new Error(`${persona.code}: the chat ends before the interview does (it expects another participant message)`)
    if (line[0] !== 'p') throw new Error(`${where()}: expected a participant message here, got an interviewer reply: "${line[1]}"`)
    const withMessage = addParticipant(s, line[1], tick())
    if (!withMessage) throw new Error(`${where()}: message refused (empty?)`)
    s = withMessage
    const next = step(s, now)
    if (next.kind === 'fixed') s = addFixed(s, next.turn, tick())
    else if (next.kind === 'next_domain') s = startNextDomain(s, tick())
    else if (next.kind === 'finish') s = finish(s, tick())
    else {
      const reply = lines.shift()
      if (!reply || reply[0] !== 'ai') {
        throw new Error(`${where()}: the interviewer replies here (model turn), but the chat has ${reply ? `a participant message: "${reply[1]}"` : 'nothing left'}`)
      }
      const { state, domainDone } = addModelReply(s, reply[1], MODEL, tick())
      s = state
      if (domainDone) s = s.domainIndex < 1 ? startNextDomain(s, tick()) : finish(s, tick())
    }
  }
  if (lines.length) throw new Error(`${persona.code}: ${lines.length} chat line(s) left after the interview ended: "${lines[0][1]}"`)
  return s
}

function parseAnswer(code: string, itemId: string, answer: Answer | undefined) {
  if (!answer) throw new Error(`${code}: no answer for ${itemId}`)
  const [verdict, confidence] = answer.split(' ')
  return { verdict: verdict as 'allow' | 'ask' | 'block', confidence: Number(confidence) }
}

/** Checks that the persona's site choices are valid options and cover exactly the flows that apply. */
function checkSite(p: Persona) {
  for (const id of Object.keys(p.site)) {
    if (!ALL_FLOWS.some((f) => f.id === id)) throw new Error(`${p.code}: unknown site flow ${id}`)
  }
  for (const flow of ALL_FLOWS) {
    const value = p.site[flow.id]
    let applies = true
    if (flow.dependsOn) {
      const parent = p.site[flow.dependsOn.flowId]
      applies =
        parent !== undefined &&
        (flow.dependsOn.equals !== undefined ? parent === flow.dependsOn.equals : parent !== flow.dependsOn.notEquals)
    }
    if (applies && value === undefined) throw new Error(`${p.code}: no site choice for ${flow.id}`)
    if (!applies && value !== undefined) throw new Error(`${p.code}: ${flow.id} doesn't apply after ${flow.dependsOn!.flowId}, so leave it out`)
    if (value !== undefined && !flow.options.includes(value)) {
      throw new Error(`${p.code}: ${flow.id} has no option "${value}" (options: ${flow.options.join(', ')})`)
    }
  }
}

function checkAnswers(p: Persona) {
  for (const id of Object.keys(p.stated)) if (!BATTERY.some((b) => b.id === id)) throw new Error(`${p.code}: unknown item ${id}`)
  for (const id of Object.keys(p.repeat)) if (!REPEATED_ITEMS.includes(id)) throw new Error(`${p.code}: ${id} is not a repeated item`)
  for (const id of REPEATED_ITEMS) if (!p.repeat[id]) throw new Error(`${p.code}: no B-wording answer for ${id}`)
}

/** Part 1: one "settled" event per chosen flow, and the final values in each app's state. */
function part1Record(p: Persona, i: number): RawParticipant {
  const start = T0 + i * DAY
  const flows = (app: string) =>
    Object.fromEntries(ALL_FLOWS.filter((f) => f.app === app && p.site[f.id] !== undefined).map((f) => [f.id, p.site[f.id]]))
  return {
    uid: `${p.code}-part1`,
    data: {
      participantCode: p.code,
      createdAt: new Date(start),
      consentAt: new Date(start),
      completedAt: new Date(start + 40 * 60_000),
      pattern: p.pattern,
      stage: 'done',
      withdrawn: false,
      appState: { flows: flows('bramble') },
      strideState: { flows: flows('stride') },
    },
    events: ALL_FLOWS.filter((f) => p.site[f.id] !== undefined).map((f, seq) => ({
      type: 'settled',
      flowId: f.id,
      value: p.site[f.id],
      pageLoadAt: 1,
      seq: seq + 1,
    })),
  }
}

/** Part 3 questionnaire pages: the 33 items in wording A, then the 6 B wordings, with the attention items at their positions. */
function answers(p: Persona) {
  const pages: { itemId: string; wording: 'A' | 'B' | null }[] = [
    ...BATTERY.map((b) => ({ itemId: b.id, wording: 'A' as const })),
    ...REPEATED_ITEMS.map((id) => ({ itemId: id, wording: 'B' as const })),
  ]
  ATTENTION_POSITIONS.forEach((pos, k) => pages.splice(pos - 1, 0, { itemId: ATTENTION_ITEMS[k].id, wording: null }))
  const out: Record<string, unknown> = {}
  pages.forEach((page, idx) => {
    const attention = ATTENTION_ITEMS.find((a) => a.id === page.itemId)
    const { verdict, confidence } = attention
      ? attention
      : parseAnswer(p.code, page.itemId, page.wording === 'B' ? p.repeat[page.itemId] : p.stated[page.itemId])
    const slot = page.wording ? `${page.itemId}:${page.wording}` : page.itemId
    out[slot] = { itemId: page.itemId, wording: page.wording, position: idx + 1, verdict, confidence, ms: 5000, changes: 0 }
  })
  return out
}

export interface SyntheticFiles {
  'transcripts.jsonl': string
  'verdicts.csv': string
  'flows.csv': string
  'battery-codebook.csv': string
}

export function buildSynthetic(personas: Persona[] = PERSONAS): SyntheticFiles {
  const codes = new Set<string>()
  for (const p of personas) {
    if (!/^SYN\d\d$/.test(p.code) || codes.has(p.code)) throw new Error(`Bad or repeated synthetic code: ${p.code}`)
    codes.add(p.code)
    checkSite(p)
    checkAnswers(p)
  }

  // Part 1, then replace the export's own study codes (P001…) with the SYN codes.
  const part1 = buildExport('participants', personas.map(part1Record))
  const synOf = new Map(part1.idMap.map((r) => [r.studyCode as string, r.participantCode as string]))
  const recode = (rows: Row[]) => rows.map((r) => ({ ...r, studyCode: synOf.get(r.studyCode as string) ?? r.studyCode }))
  for (const key of ['participants', 'flows', 'idMap', 'events'] as const) part1[key] = recode(part1[key])

  const interviews = personas.map((p, i) => ({ p, state: runInterview(p, T0 + i * DAY + 3 * DAY) }))
  const part2 = personas.map((p, i): RawParticipant => {
    const { state } = interviews[i]
    const mine = state.turns.filter((t) => t.role === 'participant')
    return {
      uid: `${p.code}-part2`,
      events: [],
      data: {
        participantCode: p.code,
        stage: 'done',
        withdrawn: false,
        withdrawRequested: false,
        createdAt: new Date(state.startedAt - 5 * 60_000),
        arm: p.arm,
        device: { os: 'other', passedCheck: true },
        writtenInstructions: { text: p.writtenInstructions, chars: p.writtenInstructions.length, ms: 60_000 },
        interview: {
          done: state.done,
          turns: state.turns.length,
          participantTurns: mine.length,
          participantChars: mine.reduce((n, t) => n + t.text.length, 0),
          startedAt: state.startedAt,
          endedAt: state.endedAt,
          minutes: Math.round(((state.endedAt! - state.startedAt) / 60_000) * 10) / 10,
        },
      },
    }
  })
  const part3 = personas.map((p, i): RawParticipant => {
    const start = interviews[i].state.endedAt! + 2.5 * DAY
    return {
      uid: `${p.code}-part3`,
      events: [],
      data: {
        participantCode: p.code,
        stage: 'done',
        withdrawn: false,
        withdrawRequested: false,
        createdAt: new Date(start),
        startedItemsAt: new Date(start + 3 * 60_000),
        debriefAt: new Date(start + 30 * 60_000),
        device: { os: 'ios' },
        comprehension: { attempts: ['ask'], passed: true },
        answers: answers(p),
        recall: {},
        background: { iuipc: [5, 5, 5, 5, 5, 5, 5, 5, 5, 5], ageRange: '18–24', gender: null, aiUse: 'Sometimes' },
      },
    }
  })
  const out = buildPart2Export(mergePart3(part2, part3), false, part1)

  const transcripts = buildTranscripts(
    interviews.map(({ p, state }) => ({
      uid: `${p.code}-part2`,
      data: { state, model: MODEL, promptsVersion: PROMPTS_VERSION },
    })),
    out.idMap,
    new Map(personas.map((p) => [`${p.code}-part2`, p.writtenInstructions])),
  )
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.stringify({ synthetic: true, ...JSON.parse(line) }))
    .join('\n')

  return {
    'transcripts.jsonl': `${transcripts}\n`,
    'verdicts.csv': toCsv(out.verdicts),
    'flows.csv': toCsv(part1.flows),
    'battery-codebook.csv': toCsv(batteryCodebook()),
  }
}

export const FIXTURE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../fixtures/synthetic')

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = buildSynthetic()
  for (const [name, content] of Object.entries(files)) writeFileSync(resolve(FIXTURE_DIR, name), content)
  console.log(`Wrote ${Object.keys(files).join(', ')} for ${PERSONAS.length} synthetic participants to ${FIXTURE_DIR}`)
}
