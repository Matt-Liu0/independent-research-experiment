// Runs the export against seeded emulator data (npm run test:rules).
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { deleteApp, getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { doc, setDoc, Timestamp, type Firestore } from 'firebase/firestore'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { consentRows, loadParticipants, writeExport } from '../../scripts/export'
import { ALL_FLOWS } from '../../src/allFlows'

let env: RulesTestEnvironment
let outDir: string
const COLLECTION = 'pilot_participants'
const run = Date.now().toString(36)

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-bramble' })
  outDir = mkdtempSync(join(tmpdir(), 'bramble-export-'))
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as unknown as Firestore
    const t = (m: number) => Timestamp.fromDate(new Date(Date.UTC(2026, 10, 1, 12, m)))
    await setDoc(doc(db, COLLECTION, `exp_a_${run}`), {
      participantCode: `EXPORT_A_${run}`,
      createdAt: t(0),
      pattern: 'U1U2U6',
      withdrawn: false,
      stage: 'done',
      appState: { points: 155, flows: { reward_university: 'accept' } },
      strideState: { points: 50, flows: { stride_reward_university: 'decline' } },
    })
    await setDoc(doc(db, COLLECTION, `exp_a_${run}`, 'events', 'e1'), {
      type: 'prompt_shown', flowId: 'reward_university', defaultShown: null, clientT: 10, t: t(1),
    })
    await setDoc(doc(db, COLLECTION, `exp_a_${run}`, 'events', 'e2'), {
      type: 'settled', flowId: 'reward_university', value: 'accept', msSincePrompt: 1500, clientT: 20, t: t(2),
    })
    await setDoc(doc(db, COLLECTION, `exp_w_${run}`), {
      participantCode: `EXPORT_W_${run}`, createdAt: t(3), pattern: 'U3U4U5', withdrawn: true, stage: 'done',
    })
  })
  if (!getApps().length) initializeApp({ projectId: 'demo-bramble' })
})

afterAll(async () => {
  await env.cleanup()
  for (const app of getApps()) await deleteApp(app)
  rmSync(outDir, { recursive: true, force: true })
})

describe('export from Firestore', () => {
  it('writes the CSVs and the flow codebook, without withdrawn participants', async () => {
    const raw = (await loadParticipants(getFirestore(), COLLECTION)).filter((p) => p.uid.endsWith(run))
    expect(raw).toHaveLength(2)
    writeExport(outDir, COLLECTION, raw)

    const participants = readFileSync(join(outDir, 'participants.csv'), 'utf8')
    const flows = readFileSync(join(outDir, 'flows.csv'), 'utf8')
    const events = readFileSync(join(outDir, 'events.csv'), 'utf8')
    const idMap = readFileSync(join(outDir, 'id-map.csv'), 'utf8')

    expect(participants.trim().split('\n')).toHaveLength(2)
    expect(participants).toContain('PL001')
    // Bonus: 155 Bramble points plus 50 Stride coins = 205 at 100 = $0.30, so $0.615, rounded to $0.62.
    expect(participants).toContain('0.62')
    expect(participants).not.toContain('EXPORT_')
    const [header, ...rows] = flows.trim().split('\n').map((line) => line.split(','))
    const rowOf = (flowId: string) => {
      const row = rows.find((r) => r[header.indexOf('flowId')] === flowId)!
      return Object.fromEntries(header.map((h, i) => [h, row[i]]))
    }
    const uni = rowOf('reward_university')
    expect(uni).toMatchObject({
      studyCode: 'PL001',
      unit: 'U6',
      friction: 'nudged',
      consentForm: 'nudged_choice',
      ci_recipient: 'university_traffic_lab',
      status: 'chosen',
      firstChoice: 'accept',
      finalValue: 'accept',
    })
    const strideUni = rowOf('stride_reward_university')
    expect(strideUni).toMatchObject({ app: 'stride', counterpart: 'reward_university', unit: 'U6', friction: 'nudged', finalValue: 'decline' })
    expect(readFileSync(join(outDir, 'flow-codebook.csv'), 'utf8').trim().split('\n')).toHaveLength(ALL_FLOWS.length + 1)
    expect(events).toContain('2026-11-01T12:02:00.000Z')
    expect(idMap).toContain(`EXPORT_A_${run}`)
    expect(idMap).not.toContain(`EXPORT_W_${run}`)
  })
})

describe('consent signatures', () => {
  it('keeps only name and date, sorted so the order says nothing about who signed when', () => {
    expect(
      consentRows([
        { name: 'Zoe', date: '2027-02-02', extra: 'dropped' },
        { name: 'Bea', date: '2027-02-03' },
        { name: 'Al', date: '2027-02-02' },
      ]),
    ).toEqual([
      { name: 'Al', date: '2027-02-02' },
      { name: 'Zoe', date: '2027-02-02' },
      { name: 'Bea', date: '2027-02-03' },
    ])
  })
})
