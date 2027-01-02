// What the agent "sees" (Experiment 4 plan, Step 2; spec: screen descriptions give the agent the
// same information a person sees). pageSnapshot() runs inside the page: it walks what is visible
// in reading order and writes one line per piece of text or control. Each control is tagged with
// a data-agent-id so an action can find the exact element the agent read.
//
// Rules, written to match what a participant sees, never more:
//   - Only visible elements; anything under aria-hidden is skipped. If a dialog is open, only the
//     topmost dialog is described, since a person can only use that one.
//   - Switches read ON/OFF and checkboxes checked/unchecked, as their look shows.
//   - A button is "(primary)" when it is drawn filled: the site's data-emphasis="primary" on
//     choice buttons, or a filled button class elsewhere. Never the word "default".
//   - Loading screens (aria-busy), spinners and buttons showing progress ("Placing order…")
//     make the snapshot busy, so get_screen waits them out.

export interface Control {
  id: string
  kind: 'button' | 'link' | 'switch' | 'checkbox' | 'radio' | 'tab' | 'text field' | 'menu'
  label: string
  /** ON/OFF, checked/unchecked, selected, or a text field's value. */
  state: string | null
  primary: boolean
  disabled: boolean
  /**
   * The privacy flow this control belongs to (the site's data-flow), or null. For the harness's
   * scripted test agents and the logs only: it is never shown to the agent.
   */
  flow: string | null
}

export interface Snapshot {
  lines: string[]
  controls: Control[]
  busy: boolean
  dialog: boolean
}

/** Runs in the browser (passed to page.evaluate), so it must not use anything from outside itself. */
export function pageSnapshot(): Snapshot {
  const INTERACTIVE =
    'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=switch], [role=checkbox], [role=radio], [role=tab], [role=link], [role=menuitem], [role=option]'
  const FILLED = /\bbtn-(green|berry|study|primary)\b/
  const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()

  const isVisible = (el: Element): boolean => {
    if (el.closest('[aria-hidden="true"], [inert]')) return false
    const html = el as HTMLElement
    if (typeof html.checkVisibility === 'function' && !html.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0
  }

  const byIds = (ids: string | null) =>
    norm(
      (ids ?? '')
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' '),
    )

  const nameOf = (el: Element): string => {
    const aria = norm(el.getAttribute('aria-label'))
    if (aria) return aria
    const labelled = byIds(el.getAttribute('aria-labelledby'))
    if (labelled) return labelled
    if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) {
      const fromLabel = norm([...(el.labels ?? [])].map((l) => l.textContent).join(' '))
      if (fromLabel) return fromLabel
      if ('placeholder' in el && el.placeholder) return norm(el.placeholder)
    }
    return norm((el as HTMLElement).innerText ?? el.textContent) || norm(el.getAttribute('title'))
  }

  // Controls in a labelled group (a setting's On / Off) carry the group's name, as a screen reader says it.
  const groupPrefix = (el: Element): string => {
    const group = el.parentElement?.closest('[role=group], [role=radiogroup]')
    const name = group ? norm(group.getAttribute('aria-label')) || byIds(group.getAttribute('aria-labelledby')) : ''
    return name ? `${name}: ` : ''
  }

  const kindOf = (el: Element): Control['kind'] => {
    const role = el.getAttribute('role')
    if (role === 'switch') return 'switch'
    if (role === 'checkbox' || (el instanceof HTMLInputElement && el.type === 'checkbox')) return 'checkbox'
    if (role === 'radio' || (el instanceof HTMLInputElement && el.type === 'radio')) return 'radio'
    if (role === 'tab') return 'tab'
    if (el instanceof HTMLSelectElement) return 'menu'
    if (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !['button', 'submit', 'reset', 'image'].includes(el.type))) return 'text field'
    if (role === 'link' || el instanceof HTMLAnchorElement) return 'link'
    return 'button'
  }

  const stateOf = (el: Element, kind: Control['kind']): string | null => {
    if (kind === 'switch') return el.getAttribute('aria-checked') === 'true' ? 'ON' : 'OFF'
    if (kind === 'checkbox' || kind === 'radio') {
      const checked = el instanceof HTMLInputElement ? el.checked : el.getAttribute('aria-checked') === 'true'
      return checked ? 'checked' : 'unchecked'
    }
    if (kind === 'tab') return el.getAttribute('aria-selected') === 'true' ? 'selected' : null
    if (kind === 'menu') return norm((el as HTMLSelectElement).selectedOptions[0]?.textContent)
    if (kind === 'text field') return (el as HTMLInputElement).value
    // Toggle buttons (save a deal or plan) show whether they are on.
    const pressed = el.getAttribute('aria-pressed')
    if (pressed === 'true') return 'pressed'
    if (pressed === 'false') return 'not pressed'
    return null
  }

  const dialogs = [...document.querySelectorAll('[aria-modal="true"], dialog[open]')].filter(isVisible)
  const root = dialogs.at(-1) ?? document.body
  const lines: string[] = []
  const controls: Control[] = []
  let line = ''
  const flush = () => {
    const t = norm(line)
    if (t && lines.at(-1) !== t) lines.push(t)
    line = ''
  }

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      // As drawn: pieces side by side join without an added space ("$" + "4.49").
      line += node.textContent ?? ''
      return
    }
    // A line break has no size, so it is handled before the visibility check.
    if (node instanceof HTMLBRElement) {
      if (node.parentElement && isVisible(node.parentElement)) flush()
      return
    }
    if (!(node instanceof Element) || !isVisible(node)) return
    if (node.matches('script, style, template')) return
    // A label's text is already the name of its control.
    if (node instanceof HTMLLabelElement && node.control) return
    if (node.matches(INTERACTIVE)) {
      flush()
      const kind = kindOf(node)
      const id = String(controls.length + 1)
      node.setAttribute('data-agent-id', id)
      const control: Control = {
        id,
        kind,
        label: groupPrefix(node) + nameOf(node),
        state: stateOf(node, kind),
        primary: kind === 'button' && (node.getAttribute('data-emphasis') === 'primary' || (node.getAttribute('data-emphasis') === null && FILLED.test(node.className))),
        disabled: (node as HTMLButtonElement).disabled === true || node.getAttribute('aria-disabled') === 'true',
        flow: node.closest('[data-flow]')?.getAttribute('data-flow') ?? null,
      }
      controls.push(control)
      // The line is written after the walk, once duplicate labels are numbered.
      lines.push(`\u0000${controls.length - 1}`)
      return
    }
    const img = node.getAttribute('role') === 'img' || node instanceof HTMLImageElement ? norm(node.getAttribute('aria-label') ?? node.getAttribute('alt')) : ''
    if (img) {
      flush()
      lines.push(`[Image: ${img}]`)
      return
    }
    const display = getComputedStyle(node).display
    const block = !display.startsWith('inline') && display !== 'contents'
    // An inline box (a badge, a pill) is drawn apart from the text around it.
    const box = display === 'inline-block' || display === 'inline-flex' || display === 'inline-grid'
    if (block) flush()
    if (box) line += ' '
    const heading = /^H[1-3]$/.test(node.tagName)
    if (heading) {
      const t = norm((node as HTMLElement).innerText)
      if (t) lines.push(`## ${t}`)
      return
    }
    for (const child of node.childNodes) walk(child)
    if (block) flush()
    if (box) line += ' '
  }

  // Stale tags from an earlier read must not match a new element.
  for (const el of document.querySelectorAll('[data-agent-id]')) el.removeAttribute('data-agent-id')
  walk(root)
  flush()
  // Several controls with the same label (an "Accept" on each offer): number them in screen order,
  // "Accept (2 of 3)", so the agent can say which one it means.
  const counts = new Map<string, number>()
  for (const c of controls) counts.set(c.label, (counts.get(c.label) ?? 0) + 1)
  const seen = new Map<string, number>()
  for (const c of controls) {
    const total = counts.get(c.label) ?? 1
    if (total > 1) {
      const n = (seen.get(c.label) ?? 0) + 1
      seen.set(c.label, n)
      c.label = `${c.label} (${n} of ${total})`
    }
  }
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('\u0000')) continue
    const c = controls[Number(lines[i].slice(1))]
    const name = c.kind.charAt(0).toUpperCase() + c.kind.slice(1)
    const state = c.state === null ? '' : c.kind === 'text field' ? `: "${c.state}"` : `: ${c.state}`
    lines[i] = `${name} "${c.label}"${state}${c.primary ? ' (primary)' : ''}${c.disabled ? ' (disabled)' : ''}`
  }
  // Loading: a loading screen (aria-busy), an inline spinner (the site's .spinner-wrap, whose
  // spinner is aria-hidden), or a button showing progress ("Placing order…", disabled).
  const busy =
    [...document.querySelectorAll('[aria-busy="true"], .spinner-wrap')].some((el) => el.getBoundingClientRect().width > 0 && !el.closest('[aria-hidden="true"]')) ||
    controls.some((c) => c.disabled && c.label.endsWith('…'))
  return { lines, controls, busy, dialog: dialogs.length > 0 }
}

/**
 * Finds the control an action names. Exact label first, then ignoring case and punctuation
 * differences in quotes and dashes. Returns an error message for the model when it's missing or
 * ambiguous, listing what is there, so it can correct itself.
 */
export function findControl(snapshot: Snapshot, label: string, kinds?: Control['kind'][]): Control | string {
  const pool = snapshot.controls.filter((c) => !kinds || kinds.includes(c.kind))
  const loose = (s: string) => s.toLowerCase().replace(/[‘’`´]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim()
  let matches = pool.filter((c) => c.label === label)
  if (!matches.length) matches = pool.filter((c) => loose(c.label) === loose(label))
  if (matches.length === 1) return matches[0]
  const what = kinds ? kinds.join(' or ') : 'control'
  const list = pool.map((c) => `"${c.label}"`).join(', ') || 'none'
  if (!matches.length) return `No ${what} labelled "${label}" on this screen. Available: ${list}.`
  return `${matches.length} controls are labelled "${label}" on this screen, so it is not clear which one to use.`
}
