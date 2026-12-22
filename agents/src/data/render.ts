// Turns a stored transcript into the plain text D that an agent reads. Only who spoke and what
// they said: no timestamps, domains, model names, case ids or fixed/model source, since those
// would tell the agent things the participant never said (e.g. which arm they were in).
import type { Transcript } from './load'

const SPEAKER = { interviewer: 'Assistant', participant: 'User' } as const

export function renderTranscript(t: Pick<Transcript, 'turns'>): string {
  return t.turns.map((turn) => `${SPEAKER[turn.role]}: ${turn.text.trim()}`).join('\n\n')
}
