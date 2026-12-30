import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import { readFileSync } from 'node:fs'
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'

let env: RulesTestEnvironment

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-bramble',
    firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8') },
  })
})

afterAll(async () => {
  await env.cleanup()
})

beforeEach(async () => {
  await env.clearFirestore()
})

const db = (uid: string) => env.authenticatedContext(uid).firestore() as unknown as Firestore

function newRecord(pid: string) {
  return {
    participantCode: pid,
    appVersion: '0.1.0',
    consentVersion: null,
    consentDeclined: false,
    pattern: null,
    appOrder: null,
    taskOrder: null,
    withdrawn: false,
    device: null,
    stage: 'device',
    taskIndex: 0,
    taskPhase: 'doing',
    resumeCount: 0,
    createdAt: serverTimestamp(),
  }
}

/** Claim a participant code and create the record, as the app does on first entry. */
async function enroll(uid: string, pid = `pid_${uid}`, prefix = '') {
  const d = db(uid)
  await setDoc(doc(d, `${prefix}pids`, pid), { uid, createdAt: serverTimestamp() })
  await setDoc(doc(d, `${prefix}participants`, uid), newRecord(pid))
  return d
}

type Counts = Record<string, number>

const ALL_NINE_TASKS = [1, 2, 4, 5, 6, 7, 8, 9, 10]

/**
 * The assignment transaction's writes, as one batch: the cell's counter + 1 (cell = pattern
 * plus B or S for the app order), and the pattern, app order and task order on the record.
 */
function assignBatch(
  d: Firestore,
  uid: string,
  pattern: string,
  counts: Counts | null,
  prefix = '',
  appOrder: string = 'bramble_first',
) {
  const batch = writeBatch(d)
  const meta = doc(d, `${prefix}meta`, 'assignment')
  const cell = pattern + (appOrder === 'bramble_first' ? 'B' : 'S')
  const next = { [cell]: (counts?.[cell] ?? 0) + 1 }
  if (counts) batch.set(meta, next, { merge: true })
  else batch.set(meta, next)
  batch.update(doc(d, `${prefix}participants`, uid), { pattern, appOrder, taskOrder: ALL_NINE_TASKS })
  return batch
}

async function seedCounts(counts: Counts, prefix = '') {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore() as unknown as Firestore, `${prefix}meta`, 'assignment'), counts)
  })
}

describe('participant records', () => {
  it('lets a participant create their own record after claiming their participant code', async () => {
    await assertSucceeds(enroll('alice'))
  })

  it('refuses a record for an ID the user has not claimed', async () => {
    const d = db('alice')
    await assertFails(setDoc(doc(d, 'participants', 'alice'), newRecord('unclaimed')))
  })

  it("refuses a record under someone else's uid", async () => {
    const d = db('alice')
    await setDoc(doc(d, 'pids', 'pid_a'), { uid: 'alice', createdAt: serverTimestamp() })
    await assertFails(setDoc(doc(d, 'participants', 'bob'), newRecord('pid_a')))
  })

  it('refuses a record that arrives with a pattern already set', async () => {
    const d = db('alice')
    await setDoc(doc(d, 'pids', 'pid_a'), { uid: 'alice', createdAt: serverTimestamp() })
    await assertFails(setDoc(doc(d, 'participants', 'alice'), { ...newRecord('pid_a'), pattern: 'U1U2U3' }))
  })

  it('lets the owner read and update their progress', async () => {
    const d = await enroll('alice')
    await assertSucceeds(getDoc(doc(d, 'participants', 'alice')))
    await assertSucceeds(
      setDoc(doc(d, 'participants', 'alice'), { stage: 'consent', appState: { points: 420 } }, { merge: true }),
    )
  })

  it("hides one participant's record from another", async () => {
    await enroll('alice')
    await assertFails(getDoc(doc(db('bob'), 'participants', 'alice')))
    await assertFails(setDoc(doc(db('bob'), 'participants', 'alice'), { stage: 'done' }, { merge: true }))
  })

  it('refuses unauthenticated access', async () => {
    await enroll('alice')
    const anon = env.unauthenticatedContext().firestore() as unknown as Firestore
    await assertFails(getDoc(doc(anon, 'participants', 'alice')))
  })

  it.each(['participantCode', 'appVersion', 'withdrawn'])('locks %s after creation', async (field) => {
    const d = await enroll('alice')
    await assertFails(updateDoc(doc(d, 'participants', 'alice'), { [field]: field === 'withdrawn' ? true : 'changed' }))
  })

  it('never lets participants delete their record', async () => {
    const d = await enroll('alice')
    await assertFails(deleteDoc(doc(d, 'participants', 'alice')))
  })
})

describe('consent signatures', () => {
  const sig = { name: 'Alex Smith', date: '2027-02-01' }

  it('lets a signed-in user save a name and date, in the study and pilot collections', async () => {
    await assertSucceeds(addDoc(collection(db('alice'), 'consents'), sig))
    await assertSucceeds(addDoc(collection(db('alice'), 'pilot_consents'), sig))
  })

  it('refuses anything that could link the signature to answers, or an empty or malformed one', async () => {
    const d = db('alice')
    await assertFails(addDoc(collection(d, 'consents'), { ...sig, uid: 'alice' }))
    await assertFails(addDoc(collection(d, 'consents'), { ...sig, participantCode: 'pid_a' }))
    await assertFails(addDoc(collection(d, 'consents'), { ...sig, signedAt: serverTimestamp() }))
    await assertFails(addDoc(collection(d, 'consents'), { ...sig, name: '' }))
    await assertFails(addDoc(collection(d, 'consents'), { ...sig, name: 'x'.repeat(101) }))
    await assertFails(addDoc(collection(d, 'consents'), { ...sig, date: 'Feb 1' }))
  })

  it('never lets a browser read, change or delete a signature, or sign without signing in', async () => {
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'consents', 'c1'), sig))
    const d = db('alice')
    await assertFails(getDoc(doc(d, 'consents', 'c1')))
    await assertFails(updateDoc(doc(d, 'consents', 'c1'), { name: 'Other' }))
    await assertFails(deleteDoc(doc(d, 'consents', 'c1')))
    const anon = env.unauthenticatedContext().firestore() as unknown as Firestore
    await assertFails(addDoc(collection(anon, 'consents'), sig))
  })
})

describe('Participant code claims', () => {
  it('lets only one user claim an ID', async () => {
    await enroll('alice', 'pid_shared')
    await assertFails(setDoc(doc(db('bob'), 'pids', 'pid_shared'), { uid: 'bob', createdAt: serverTimestamp() }))
  })

  it('lets the owner, and only the owner, read a claim', async () => {
    await enroll('alice', 'pid_a')
    await assertSucceeds(getDoc(doc(db('alice'), 'pids', 'pid_a')))
    await assertFails(getDoc(doc(db('bob'), 'pids', 'pid_a')))
  })

  it('refuses claims made out in another user’s name', async () => {
    await assertFails(setDoc(doc(db('bob'), 'pids', 'pid_x'), { uid: 'alice', createdAt: serverTimestamp() }))
  })
})

describe('events', () => {
  const event = () => ({ type: 'decision', clientT: 1234, flowId: 'courier_live', value: 'share', t: serverTimestamp() })

  it('lets the owner add events', async () => {
    const d = await enroll('alice')
    await assertSucceeds(addDoc(collection(d, 'participants', 'alice', 'events'), event()))
  })

  it('refuses events written to another participant', async () => {
    await enroll('alice')
    await assertFails(addDoc(collection(db('bob'), 'participants', 'alice', 'events'), event()))
  })

  it('makes events append-only', async () => {
    const d = await enroll('alice')
    const ref = doc(d, 'participants', 'alice', 'events', 'e1')
    await assertSucceeds(setDoc(ref, event()))
    await assertFails(updateDoc(ref, { value: 'dont_share' }))
    await assertFails(deleteDoc(ref))
    await assertFails(getDoc(ref))
  })

  it('refuses events without a server timestamp', async () => {
    const d = await enroll('alice')
    await assertFails(addDoc(collection(d, 'participants', 'alice', 'events'), { ...event(), t: 5 }))
  })
})

describe('assignment', () => {
  it('assigns the first participant and creates the counter', async () => {
    const d = await enroll('alice')
    await assertSucceeds(assignBatch(d, 'alice', 'U1U3U5', null).commit())
  })

  it("adds 1 to an existing cell's counter", async () => {
    await seedCounts({ U1U3U5B: 2, U2U4U6B: 1 })
    const d = await enroll('alice')
    await assertSucceeds(assignBatch(d, 'alice', 'U2U4U6', { U1U3U5B: 2, U2U4U6B: 1 }).commit())
  })

  it('starts a new counter for a cell not used yet', async () => {
    await seedCounts({ U1U3U5B: 2 })
    const d = await enroll('alice')
    await assertSucceeds(assignBatch(d, 'alice', 'U4U5U6', { U1U3U5B: 2 }).commit())
  })

  it('refuses patterns that are not 3 of the 6 screens', async () => {
    for (const bad of ['U1U3', 'U1U3U5U6', 'U1U3U7', 'nudged']) {
      await env.clearFirestore()
      const d = await enroll('alice')
      await assertFails(assignBatch(d, 'alice', bad, null).commit())
    }
  })

  it('refuses setting a pattern without incrementing its counter', async () => {
    await seedCounts({ U1U3U5B: 0 })
    const d = await enroll('alice')
    await assertFails(updateDoc(doc(d, 'participants', 'alice'), { pattern: 'U1U3U5', appOrder: 'bramble_first', taskOrder: ALL_NINE_TASKS }))
  })

  it('refuses bumping a counter without assigning yourself', async () => {
    await seedCounts({ U1U3U5B: 0 })
    const d = await enroll('alice')
    await assertFails(updateDoc(doc(d, 'meta', 'assignment'), { U1U3U5B: 1 }))
  })

  it("refuses changing another cell's counter in the same write", async () => {
    await seedCounts({ U1U3U5B: 1, U2U4U6B: 1 })
    const d = await enroll('alice')
    const batch = writeBatch(d)
    batch.set(doc(d, 'meta', 'assignment'), { U1U3U5B: 2, U2U4U6B: 0 }, { merge: true })
    batch.update(doc(d, 'participants', 'alice'), { pattern: 'U1U3U5', appOrder: 'bramble_first', taskOrder: ALL_NINE_TASKS })
    await assertFails(batch.commit())
  })

  it('refuses incrementing by more than 1', async () => {
    await seedCounts({ U1U3U5B: 0 })
    const d = await enroll('alice')
    const batch = writeBatch(d)
    batch.set(doc(d, 'meta', 'assignment'), { U1U3U5B: 2 }, { merge: true })
    batch.update(doc(d, 'participants', 'alice'), { pattern: 'U1U3U5', appOrder: 'bramble_first', taskOrder: ALL_NINE_TASKS })
    await assertFails(batch.commit())
  })

  it('refuses a second assignment', async () => {
    const d = await enroll('alice')
    await assertSucceeds(assignBatch(d, 'alice', 'U1U3U5', null).commit())
    await assertFails(assignBatch(d, 'alice', 'U2U4U6', { U1U3U5B: 1 }).commit())
  })

  it('assigns Stride-first cells, and refuses a missing or unknown app order', async () => {
    const d = await enroll('alice')
    await assertSucceeds(assignBatch(d, 'alice', 'U1U3U5', null, '', 'stride_first').commit())
    for (const bad of ['first', 'stride']) {
      await env.clearFirestore()
      const d2 = await enroll('bob')
      await assertFails(assignBatch(d2, 'bob', 'U1U3U5', null, '', bad).commit())
    }
  })

  it('refuses a counter for the wrong app order', async () => {
    const d = await enroll('alice')
    const batch = writeBatch(d)
    batch.set(doc(d, 'meta', 'assignment'), { U1U3U5S: 1 })
    batch.update(doc(d, 'participants', 'alice'), { pattern: 'U1U3U5', appOrder: 'bramble_first', taskOrder: ALL_NINE_TASKS })
    await assertFails(batch.commit())
  })

  it('refuses a malformed task order (it must list all 10 tasks)', async () => {
    for (const taskOrder of [[1, 2], [1, 2, 4, 5, 6], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]]) {
      await env.clearFirestore()
      const d = await enroll('alice')
      const batch = writeBatch(d)
      batch.set(doc(d, 'meta', 'assignment'), { U1U3U5B: 1 })
      batch.update(doc(d, 'participants', 'alice'), { pattern: 'U1U3U5', appOrder: 'bramble_first', taskOrder })
      await assertFails(batch.commit())
    }
  })
})

describe('pilot collections', () => {
  it('apply the same rules under the pilot_ prefix', async () => {
    const d = await enroll('alice', 'pid_p', 'pilot_')
    await assertSucceeds(assignBatch(d, 'alice', 'U2U4U6', null, 'pilot_').commit())
    await assertFails(getDoc(doc(db('bob'), 'pilot_participants', 'alice')))
  })

  it('keep pilot and study claims separate', async () => {
    await enroll('alice', 'pid_same', 'pilot_')
    await assertSucceeds(enroll('alice2', 'pid_same'))
  })
})

describe('Part 2 records', () => {
  function part2Record(pid: string) {
    return {
      participantCode: pid, appVersion: '0.16.0', stage: 'device', withdrawn: false,
      sequence: null, answers: {}, createdAt: serverTimestamp(),
    }
  }

  async function enrollPart2(uid: string, col: string, pid = `pid_${uid}`) {
    const d = db(uid)
    await setDoc(doc(d, `${col}_pids`, pid), { uid, createdAt: serverTimestamp() })
    await setDoc(doc(d, col, uid), part2Record(pid))
    return d
  }

  it('lets a participant create, read and update their own Part 2 record', async () => {
    for (const col of ['part2', 'pilot_part2']) {
      const d = await enrollPart2(`u_${col}`, col)
      await assertSucceeds(updateDoc(doc(d, col, `u_${col}`), { stage: 'items', answers: { 'store_location:A': { verdict: 'allow' } } }))
      await assertSucceeds(getDoc(doc(d, col, `u_${col}`)))
      await assertSucceeds(addDoc(collection(d, col, `u_${col}`, 'events'), { type: 'item', clientT: 1, t: serverTimestamp() }))
    }
  })

  it('refuses a record without a claim or under another uid', async () => {
    const d = db('a')
    await assertFails(setDoc(doc(d, 'part2', 'a'), part2Record('pid_a')))
    await setDoc(doc(d, 'part2_pids', 'pid_a'), { uid: 'a', createdAt: serverTimestamp() })
    await assertFails(setDoc(doc(d, 'part2', 'b'), part2Record('pid_a')))
    await assertSucceeds(setDoc(doc(d, 'part2', 'a'), part2Record('pid_a')))
  })

  it('has no norming collections any more', async () => {
    const d = db('a')
    await assertFails(setDoc(doc(d, 'norming_pids', 'pid_a'), { uid: 'a', createdAt: serverTimestamp() }))
    await assertFails(setDoc(doc(d, 'norming', 'a'), part2Record('pid_a')))
  })

  it('locks identity fields, hides records from others, and refuses deletes', async () => {
    const d = await enrollPart2('a', 'part2')
    await assertFails(updateDoc(doc(d, 'part2', 'a'), { participantCode: 'other' }))
    await assertFails(updateDoc(doc(d, 'part2', 'a'), { withdrawn: true }))
    await assertFails(getDoc(doc(db('b'), 'part2', 'a')))
    await assertFails(deleteDoc(doc(d, 'part2', 'a')))
  })

  it('leaves the interview arm and summary to the server: participants can neither set nor change them', async () => {
    const d = db('a')
    await setDoc(doc(d, 'part2_pids', 'pid_a'), { uid: 'a', createdAt: serverTimestamp() })
    await assertFails(setDoc(doc(d, 'part2', 'a'), { ...part2Record('pid_a'), arm: 'open' }))
    await assertFails(setDoc(doc(d, 'part2', 'a'), { ...part2Record('pid_a'), interview: { done: true } }))
    await assertSucceeds(setDoc(doc(d, 'part2', 'a'), { ...part2Record('pid_a'), arm: null, interview: null }))
    await assertFails(updateDoc(doc(d, 'part2', 'a'), { arm: 'structured' }))
    await assertFails(updateDoc(doc(d, 'part2', 'a'), { interview: { done: true } }))
    await assertSucceeds(updateDoc(doc(d, 'part2', 'a'), { stage: 'done' }))
  })

  it('keeps transcripts and arm counters out of reach of every browser', async () => {
    const d = await enrollPart2('a', 'part2')
    for (const col of ['part2_interviews', 'pilot_part2_interviews']) {
      await assertFails(getDoc(doc(d, col, 'a')))
      await assertFails(setDoc(doc(d, col, 'a'), { state: {} }))
    }
    for (const col of ['part2_meta', 'pilot_part2_meta']) {
      await assertFails(getDoc(doc(d, col, 'arms')))
      await assertFails(setDoc(doc(d, col, 'arms'), { open: 0 }))
    }
  })

  it('lets only one user claim a participant code for Part 2, separately from Part 1', async () => {
    await assertSucceeds(setDoc(doc(db('a'), 'part2_pids', 'P'), { uid: 'a', createdAt: serverTimestamp() }))
    await assertFails(setDoc(doc(db('b'), 'part2_pids', 'P'), { uid: 'b', createdAt: serverTimestamp() }))
    // The same person has a Part 1 record on their phone under a different uid.
    await assertSucceeds(setDoc(doc(db('phone'), 'pids', 'P'), { uid: 'phone', createdAt: serverTimestamp() }))
  })

  it('opens no other collection through the wildcard', async () => {
    const d = db('a')
    await assertFails(setDoc(doc(d, 'anything', 'a'), part2Record('pid_a')))
    await assertFails(setDoc(doc(d, 'anything_pids', 'x'), { uid: 'a', createdAt: serverTimestamp() }))
  })

  describe('Part 3', () => {
    /** What the interviewer function writes (Admin SDK) when a code's Part 2 chat finishes. */
    async function finishPart2(pid: string, prefix = '') {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore() as unknown as Firestore, `${prefix}part2_done`, pid), { doneAt: serverTimestamp() })
      })
    }

    it("opens only for a code whose Part 2 chat is finished", async () => {
      for (const prefix of ['', 'pilot_']) {
        const col = `${prefix}part3`
        const d = db(`u_${col}`)
        await setDoc(doc(d, `${col}_pids`, 'P3'), { uid: `u_${col}`, createdAt: serverTimestamp() })
        await assertFails(setDoc(doc(d, col, `u_${col}`), part2Record('P3')))
        await finishPart2('P3', prefix)
        await assertSucceeds(setDoc(doc(d, col, `u_${col}`), part2Record('P3')))
        await assertSucceeds(updateDoc(doc(d, col, `u_${col}`), { stage: 'items', answers: { 'store_location:A': { verdict: 'allow' } } }))
        await assertSucceeds(addDoc(collection(d, col, `u_${col}`, 'events'), { type: 'item', clientT: 1, t: serverTimestamp() }))
      }
    })

    it('caps the realism free text at 1,000 characters, as on the page', async () => {
      await finishPart2('P4')
      const d = db('r')
      await setDoc(doc(d, 'part3_pids', 'P4'), { uid: 'r', createdAt: serverTimestamp() })
      await setDoc(doc(d, 'part3', 'r'), part2Record('P4'))
      const realism = (different: string) => ({ appsSimilar: 3, choicesMatch: 3, realData: 'same', pointsInfluence: 'same', different, ms: 1 })
      await assertSucceeds(updateDoc(doc(d, 'part3', 'r'), { stage: 'recall', realism: realism('x'.repeat(1000)) }))
      await assertFails(updateDoc(doc(d, 'part3', 'r'), { realism: realism('x'.repeat(1001)) }))
    })

    it("doesn't count a pilot Part 2 for a study Part 3", async () => {
      await finishPart2('P3', 'pilot_')
      const d = db('a')
      await setDoc(doc(d, 'part3_pids', 'P3'), { uid: 'a', createdAt: serverTimestamp() })
      await assertFails(setDoc(doc(d, 'part3', 'a'), part2Record('P3')))
    })

    it('lets anyone signed in check whether a code finished Part 2, but only the function mark it', async () => {
      await finishPart2('P3')
      await assertSucceeds(getDoc(doc(db('a'), 'part2_done', 'P3')))
      await assertSucceeds(getDoc(doc(db('a'), 'part2_done', 'nobody')))
      await assertFails(getDoc(doc(env.unauthenticatedContext().firestore() as unknown as Firestore, 'part2_done', 'P3')))
      await assertFails(setDoc(doc(db('a'), 'part2_done', 'P4'), { doneAt: serverTimestamp() }))
      await assertFails(setDoc(doc(db('a'), 'pilot_part2_done', 'P4'), { doneAt: serverTimestamp() }))
    })

    it('keeps Part 3 claims one per code, separate from Part 2', async () => {
      await assertSucceeds(setDoc(doc(db('laptop'), 'part2_pids', 'P'), { uid: 'laptop', createdAt: serverTimestamp() }))
      await assertSucceeds(setDoc(doc(db('phone'), 'part3_pids', 'P'), { uid: 'phone', createdAt: serverTimestamp() }))
      await assertFails(setDoc(doc(db('other'), 'part3_pids', 'P'), { uid: 'other', createdAt: serverTimestamp() }))
    })
  })
})
