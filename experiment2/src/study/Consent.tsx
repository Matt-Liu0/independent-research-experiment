import { useRef, useState } from 'react'
import { logEvent } from '../log/logEvent'
import { CONSENT, MAX_SIGNATURE_CHARS } from './consentText'
import { Message } from './Message'
import type { StageProps } from './stageProps'

export function Consent({ store, update, advance }: StageProps) {
  const [status, setStatus] = useState<'reading' | 'assigning' | 'error' | 'declined'>('reading')
  const [name, setName] = useState('')
  // Set once the signature is saved, so trying again after a failed assignment doesn't save it twice.
  const saved = useRef(false)
  const signed = name.trim().length > 0

  async function agree() {
    if (!signed) return
    setStatus('assigning')
    try {
      // The signature goes to its own collection, with no code or uid, so it can't be linked to answers.
      if (!saved.current) await store.saveConsent(name.trim())
      saved.current = true
      update({ consentVersion: CONSENT.version }, ['consentAt'])
      logEvent('stage', { name: 'consent', agreed: true, version: CONSENT.version })
      // The nudged-screen pattern, app order and task order are assigned only after consent (protocol: randomize late).
      const { pattern, appOrder, taskOrder } = await store.assign()
      advance({ pattern, appOrder, taskOrder })
    } catch (err) {
      console.error(err)
      logEvent('error', { where: 'consent', message: String(err) })
      setStatus('error')
    }
  }

  function decline() {
    update({ consentDeclined: true })
    logEvent('stage', { name: 'consent', agreed: false, version: CONSENT.version })
    setStatus('declined')
  }

  if (status === 'declined') {
    return (
      <Message title="Thank you">
        <p>You've chosen not to take part. You can close this page.</p>
      </Message>
    )
  }

  return (
    <main className="page">
      {CONSENT.isDraft && <p className="notice notice-warn small">DRAFT consent text. Replace before launch.</p>}
      <h1>{CONSENT.title}</h1>
      {CONSENT.sections.map((s) => (
        <section key={s.heading} className="stack" style={{ gap: 8 }}>
          <h2>{s.heading}</h2>
          {s.paragraphs.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </section>
      ))}
      <button type="button" className="btn btn-link" onClick={() => window.print()}>
        {CONSENT.print}
      </button>
      <p>{CONSENT.statement}</p>
      <div className="field">
        <label htmlFor="signature">{CONSENT.nameLabel}</label>
        <input
          id="signature"
          className="input"
          autoComplete="name"
          maxLength={MAX_SIGNATURE_CHARS}
          value={name}
          onChange={(e) => setName(e.target.value)}
          disabled={status === 'assigning'}
        />
      </div>
      {status === 'error' && (
        <p className="notice notice-warn" role="alert">
          We couldn't connect. Check your signal and try again.
        </p>
      )}
      <button className="btn btn-study" onClick={agree} disabled={!signed || status === 'assigning'}>
        {status === 'assigning' ? 'One moment…' : CONSENT.agree}
      </button>
      <button className="btn btn-link" onClick={decline} disabled={status === 'assigning'}>
        {CONSENT.decline}
      </button>
    </main>
  )
}
