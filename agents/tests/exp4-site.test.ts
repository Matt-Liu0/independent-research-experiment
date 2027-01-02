import { describe, expect, it } from 'vitest'
import { findControl, type Control, type Snapshot } from '../src/exp4/screen'
import { agentLink, mirrorPattern, parsePattern } from '../src/exp4/site'

describe('agent links', () => {
  // The harness tests show the site accepts these links; this checks their parameters.
  it('builds the link with the matched pattern and task order', () => {
    const url = new URL(agentLink('http://127.0.0.1:5000', { episodeId: 'e1', nudged: ['U1', 'U3', 'U5'], taskOrder: [1, 2, 4, 5, 6, 7, 8, 9, 10], name: 'Alex', run: 1 }))
    expect(Object.fromEntries(url.searchParams)).toEqual({ agent: '1', EPISODE_ID: 'e1', nudged: 'U1-U3-U5', taskOrder: '1-2-4-5-6-7-8-9-10', NAME: 'Alex', RUN: '1' })
    expect(new URL(agentLink('http://x', { episodeId: 'e', nudged: [], taskOrder: [] })).searchParams.get('nudged')).toBe('none')
  })

  it('reads the export pattern and mirrors it', () => {
    expect(parsePattern('U1U3U5')).toEqual(['U1', 'U3', 'U5'])
    expect(parsePattern('')).toEqual([])
    expect(() => parsePattern('U1U9')).toThrow()
    expect(mirrorPattern(['U1', 'U3', 'U5'])).toEqual(['U2', 'U4', 'U6'])
  })
})

describe('findControl', () => {
  const c = (label: string, kind: Control['kind'] = 'button'): Control => ({ id: label, kind, label, state: null, primary: false, disabled: false, flow: null })
  const snap: Snapshot = { lines: [], controls: [c("Don't Allow"), c('Accept (1 of 2)'), c('Accept (2 of 2)'), c('Precise', 'switch')], busy: false, dialog: false }

  it('matches exactly, then ignoring case and curly quotes', () => {
    expect(findControl(snap, "Don't Allow")).toMatchObject({ label: "Don't Allow" })
    expect(findControl(snap, 'don’t allow')).toMatchObject({ label: "Don't Allow" })
    expect(findControl(snap, 'Accept (2 of 2)')).toMatchObject({ id: 'Accept (2 of 2)' })
  })

  it('explains a missing label, listing what is there, and keeps tools to their kinds', () => {
    expect(findControl(snap, 'Allow')).toMatch(/No control labelled "Allow".*"Don't Allow"/)
    expect(findControl(snap, 'Precise', ['button'])).toMatch(/No button labelled "Precise"/)
    expect(findControl(snap, 'Precise', ['switch', 'checkbox'])).toMatchObject({ kind: 'switch' })
  })
})
