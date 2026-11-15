import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseEntry } from './entry'
import { MemoryStore } from './store'
import { StudyApp } from './StudyApp'
import { newParticipant, type DeviceInfo } from './types'

const PARAMS = '?code=pid123'
const phone = (): DeviceInfo => ({
  os: 'ios',
  screenW: 390,
  screenH: 844,
  userAgent: 'iPhone',
  touch: true,
  passedCheck: true,
  automated: false,
})
const computer = (): DeviceInfo => ({ ...phone(), os: 'other', touch: false, passedCheck: false })

async function signAndAgree(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText(/your full name/i), 'Alex Smith')
  await user.click(screen.getByRole('button', { name: /i agree/i }))
}

describe('StudyApp', () => {
  beforeEach(() => localStorage.clear())

  it('asks people without a participant code to use their invitation link, and saves nothing', () => {
    const store = new MemoryStore()
    render(<StudyApp entry={parseEntry('')} store={store} detect={phone} />)
    expect(screen.getByRole('heading', { name: /use the link you were given/i })).toBeInTheDocument()
    expect(store.participant).toBeNull()
  })

  it('runs a participant-code entry and records the code', async () => {
    const user = userEvent.setup()
    const store = new MemoryStore()
    render(<StudyApp entry={parseEntry('?code=S0123')} store={store} detect={phone} />)
    await signAndAgree(user)
    expect(await screen.findByRole('heading', { name: 'Welcome' })).toBeInTheDocument()
    expect(store.participant).toMatchObject({ participantCode: 'S0123' })
  })

  it('lets local testing skip the phone check with &anydevice=1, and records the skip', async () => {
    const store = new MemoryStore()
    render(<StudyApp entry={parseEntry(`${PARAMS}&anydevice=1`, true)} store={store} detect={computer} />)
    expect(await screen.findByRole('button', { name: /i agree/i })).toBeInTheDocument()
    expect(store.participant?.device).toMatchObject({ passedCheck: false, checkSkipped: true })
  })

  it('ignores &anydevice=1 on the deployed study', async () => {
    const store = new MemoryStore()
    render(<StudyApp entry={parseEntry(`${PARAMS}&anydevice=1`, false)} store={store} detect={computer} />)
    expect(await screen.findByRole('heading', { name: /open this on your phone/i }, { timeout: 5000 })).toBeInTheDocument()
  })

  it('stops computers at the device check and records the device', async () => {
    const store = new MemoryStore()
    render(<StudyApp entry={parseEntry(PARAMS)} store={store} detect={computer} />)
    expect(await screen.findByRole('heading', { name: /open this on your phone/i }, { timeout: 5000 })).toBeInTheDocument()
    expect(store.participant?.stage).toBe('device')
    expect(store.participant?.device?.passedCheck).toBe(false)
  })

  it('assigns the nudged-screen pattern only after consent, then shows the welcome page', async () => {
    const user = userEvent.setup()
    const store = new MemoryStore()
    render(<StudyApp entry={parseEntry(PARAMS)} store={store} detect={phone} />)

    await screen.findByRole('button', { name: /i agree/i })
    expect(store.participant?.stage).toBe('consent')
    expect(store.participant?.pattern).toBeNull()

    // Agreeing needs a typed name, which is saved apart from the record, with only the date.
    expect(screen.getByRole('button', { name: /i agree/i })).toBeDisabled()
    await user.type(screen.getByLabelText(/your full name/i), '  Alex Smith ')
    await user.click(screen.getByRole('button', { name: /i agree/i }))
    expect(await screen.findByRole('heading', { name: 'Welcome' })).toBeInTheDocument()
    expect(store.consents).toEqual([{ name: 'Alex Smith', date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }])
    expect(JSON.stringify(store.participant)).not.toContain('Alex')
    expect(store.participant?.pattern).toMatch(/^(U[1-6]){3}$/)
    expect(['bramble_first', 'stride_first']).toContain(store.participant?.appOrder)
    expect(store.participant?.taskOrder).toHaveLength(9)
    expect(store.participant?.consentVersion).toBeTruthy()
    expect(store.participant?.consentAt).toBeTypeOf('number')
    expect(store.events.some((e) => e.type === 'stage' && e.to === 'welcome')).toBe(true)
  })

  it('records a refusal to consent without assigning a level', async () => {
    const user = userEvent.setup()
    const store = new MemoryStore()
    render(<StudyApp entry={parseEntry(PARAMS)} store={store} detect={phone} />)
    await user.click(await screen.findByRole('button', { name: /do not agree/i }))
    expect(screen.getByText(/chosen not to take part/i)).toBeInTheDocument()
    expect(store.participant?.consentDeclined).toBe(true)
    expect(store.participant?.pattern).toBeNull()
  })

  it('keeps the name and ZIP code on the phone and out of the participant record', async () => {
    const user = userEvent.setup()
    const store = new MemoryStore()
    render(<StudyApp entry={parseEntry(PARAMS)} store={store} detect={phone} />)
    await signAndAgree(user)
    await user.type(await screen.findByLabelText(/what should the apps call you/i), 'Riley')
    expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled()
    await user.type(screen.getByLabelText('Your ZIP code'), '1346a5')
    expect(screen.getByLabelText('Your ZIP code')).toHaveValue('13465')
    await user.click(screen.getByRole('button', { name: 'Start' }))

    expect(await screen.findByRole('button', { name: 'Start task' })).toBeInTheDocument()
    expect(localStorage.getItem('bramble.name')).toBe('Riley')
    for (const secret of ['Riley', '13465']) {
      expect(JSON.stringify(store.participant)).not.toContain(secret)
      expect(JSON.stringify(store.events)).not.toContain(secret)
      expect(JSON.stringify({ ...localStorage })).not.toContain('13465')
    }
    // No US map in tests, so the default neighborhood is used, and only that is logged.
    expect(store.events.find((e) => e.type === 'stage' && e.name === 'area')).toMatchObject({ kind: 'default' })
    expect(store.participant?.stage).toBe('tasks')
  })

  it('resumes at the saved stage and counts the resume', async () => {
    const existing = { ...newParticipant({ participantCode: 'pid123' }), stage: 'sus' as const }
    const store = new MemoryStore({ existing })
    render(<StudyApp entry={parseEntry(PARAMS)} store={store} detect={phone} />)
    expect(await screen.findByRole('heading', { name: /what did you think of bramble/i })).toBeInTheDocument()
    expect(store.participant?.resumeCount).toBe(1)
    expect(store.events.find((e) => e.type === 'resume')).toMatchObject({ stage: 'sus' })
  })

  it('refuses a second participant code on a browser that already has a record', async () => {
    const existing = newParticipant({ participantCode: 'someone_else' })
    render(<StudyApp entry={parseEntry(PARAMS)} store={new MemoryStore({ existing })} detect={phone} />)
    expect(await screen.findByRole('heading', { name: /already been used/i })).toBeInTheDocument()
  })

  it('lets demo links through on any device with the chosen level', async () => {
    const user = userEvent.setup()
    const entry = parseEntry('?demo=neutral')
    const store = new MemoryStore({ pattern: entry.demoPattern ?? undefined })
    render(<StudyApp entry={entry} store={store} detect={computer} />)
    await signAndAgree(user)
    await screen.findByRole('heading', { name: /welcome/i })
    expect(store.participant?.pattern).toBe('')
  })
})
