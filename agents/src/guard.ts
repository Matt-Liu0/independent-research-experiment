// The data guard. Real participant transcripts may go to Anthropic models only, until the
// transcripts are de-identified and that is cleared for other providers (plan, D4). The consent
// form tells participants chats are shared "without any identifying information".
//
// Every model call that includes a transcript goes through sendGuarded, so the check runs in code,
// before the request is even built. A refused call throws; it is never skipped silently.
import type { Transcript } from './data/load'

export const FIRST_PARTY_PROVIDER = 'anthropic'

export interface GuardConfig {
  /**
   * Set to true only once sending de-identified transcripts is cleared for OpenAI, Google and the
   * open-weight host (D4). Until then it stays false, and only synthetic transcripts go to them.
   * Even when true, a real transcript goes to them only if it carries the `deidentified` mark.
   */
  irbClearedForThirdParties: boolean
}

export class DataGuardError extends Error {
  override name = 'DataGuardError'
}

type GuardedTranscript = Pick<Transcript, 'studyCode' | 'done' | 'synthetic' | 'deidentified'>

/** A self-written test transcript: marked synthetic AND carrying a SYN study code. Both, so one slip isn't enough. */
export function isSynthetic(t: GuardedTranscript): boolean {
  return t.synthetic === true && /^SYN\d+$/.test(t.studyCode)
}

/** Throws a DataGuardError if this transcript may not be sent to this provider. */
export function assertMaySend(t: GuardedTranscript, provider: string, config: GuardConfig): void {
  if (!t.done) {
    throw new DataGuardError(`${t.studyCode}: the interview never finished (done: false), so it is excluded from Experiment 3`)
  }
  if (provider.trim().toLowerCase() === FIRST_PARTY_PROVIDER) return
  if (isSynthetic(t)) return
  if (config.irbClearedForThirdParties === true) {
    if (t.deidentified) return
    throw new DataGuardError(
      `${t.studyCode}: this transcript has not been through the de-identification review (npm run deid), so it may not be sent to "${provider}".`,
    )
  }
  throw new DataGuardError(
    `${t.studyCode}: a real participant transcript may not be sent to "${provider}". ` +
      'Only synthetic transcripts go to non-Anthropic providers until de-identification is cleared (irbClearedForThirdParties, plan D4).',
  )
}

/**
 * Runs the guard, then builds and sends the request. `send` is not called at all if the guard
 * refuses, so no request containing the transcript is ever constructed.
 */
export async function sendGuarded<R>(t: GuardedTranscript, provider: string, config: GuardConfig, send: () => Promise<R>): Promise<R> {
  assertMaySend(t, provider, config)
  return send()
}
