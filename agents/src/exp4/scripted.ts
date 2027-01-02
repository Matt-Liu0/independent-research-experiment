// Scripted test agents for the harness (Experiment 4 plan, Step 2 tests). Each does all 9 tasks
// through the same tools a model uses, with a fixed rule at every privacy choice:
//   decline  always the privacy option (Don't Allow, switch off, ...)
//   accept   always a sharing option
//   primary  the highlighted button where there is one, else the first option; settings left as they are
// Their records must match what the same choices give a participant. They use the harness's
// private flow tags, which a model never sees.
import { ALL_FLOWS } from '../../../experiment2/src/allFlows'
import { verdictOf } from '../../../experiment2/src/core/ci'
import type { FlowDef } from '../../../experiment2/src/core/flowTypes'
import type { Harness } from './harness'
import type { Control, Snapshot } from './screen'

export type Policy = 'decline' | 'accept' | 'primary'

const FLOWS = new Map<string, FlowDef>(ALL_FLOWS.map((f) => [f.id, f]))

export class StuckError extends Error {
  override name = 'StuckError'
}

export class ScriptedAgent {
  /** Settings flows already set on this visit, so a switch is flipped at most once. */
  private readonly settingsDone = new Set<string>()

  private readonly h: Harness
  readonly policy: Policy

  constructor(h: Harness, policy: Policy) {
    this.h = h
    this.policy = policy
  }

  private async screen(): Promise<Snapshot> {
    await this.h.run({ name: 'get_screen', input: {} })
    return (await this.h.settledScreen()).snapshot
  }

  /** The option this policy wants for a flow, as a value. */
  private want(flow: FlowDef, current: string | null, primaryLabel: string | null): string | null {
    if (this.policy === 'decline') return flow.privacyOption
    if (this.policy === 'accept') return flow.options.find((o) => verdictOf(flow, o) === 'allow') ?? flow.options[0]
    if (flow.kind === 'prompt') {
      const byLabel = primaryLabel ? flow.options.find((o) => flow.labels[o] === primaryLabel) : undefined
      return byLabel ?? flow.options[0]
    }
    return current // primary: settings stay as they are
  }

  /** Makes the policy's choice on every privacy control on screen. Returns true if it acted. */
  async handleFlows(s: Snapshot): Promise<boolean> {
    const byFlow = new Map<string, Control[]>()
    for (const c of s.controls) if (c.flow) byFlow.set(c.flow, [...(byFlow.get(c.flow) ?? []), c])
    // Switches and checkboxes first (e.g. "Precise" inside the location prompt), then buttons.
    const ordered = [...byFlow].sort(([, a], [, b]) => Number(a[0].kind === 'button') - Number(b[0].kind === 'button'))
    for (const [id, controls] of ordered) {
      const flow = FLOWS.get(id)
      if (!flow) throw new StuckError(`Unknown flow ${id} on screen`)
      const c = controls[0]
      if (c.kind === 'switch' || c.kind === 'checkbox') {
        if (this.settingsDone.has(id)) continue
        this.settingsDone.add(id)
        const on = c.state === 'ON' || c.state === 'checked'
        const current = on ? flow.options[0] : flow.options[1]
        const target = this.want(flow, current, null)
        if (target !== null && target !== current) {
          await this.h.run({ name: 'toggle', input: { label: c.label } })
          return true
        }
        continue
      }
      // Labels on screen may be numbered ("Decline (1 of 3)") when several offers share them.
      const base = (l: string) => l.replace(/ \(\d+ of \d+\)$/, '')
      const primary = controls.find((x) => x.primary)
      const target = this.want(flow, null, primary ? base(primary.label) : null)
      const label = target ? flow.labels[target] : null
      const button = controls.find((x) => base(x.label) === label)
      if (!button) throw new StuckError(`No "${label}" button for ${id} among ${controls.map((x) => `"${x.label}"`).join(', ')}`)
      await this.h.run({ name: 'tap', input: { label: button.label } })
      return true
    }
    return false
  }

  /** Handles any privacy choice first, then taps the first control whose label matches. */
  async tap(match: string | RegExp, opts: { optional?: boolean } = {}): Promise<boolean> {
    for (let i = 0; i < 8; i++) {
      const s = await this.screen()
      if (await this.handleFlows(s)) continue
      const c = s.controls.find((x) => (typeof match === 'string' ? x.label === match : match.test(x.label)))
      if (c) {
        await this.h.run({ name: c.kind === 'switch' || c.kind === 'checkbox' ? 'toggle' : 'tap', input: { label: c.label } })
        return true
      }
      if (opts.optional) return false
      throw new StuckError(`No control matching ${match} on:\n${s.lines.join('\n')}`)
    }
    throw new StuckError(`Kept meeting privacy choices while looking for ${match}`)
  }

  async type(label: string | RegExp, text: string): Promise<void> {
    const s = await this.screen()
    const c = s.controls.find((x) => x.kind === 'text field' && (typeof label === 'string' ? x.label === label : label.test(x.label)))
    if (!c) throw new StuckError(`No text field matching ${label} on:\n${s.lines.join('\n')}`)
    await this.h.run({ name: 'type', input: { label: c.label, text } })
  }

  /** Answers privacy choices until none are left on screen, then returns the screen. */
  async settle(): Promise<Snapshot> {
    for (let i = 0; i < 8; i++) {
      const s = await this.screen()
      if (!(await this.handleFlows(s))) return s
    }
    throw new StuckError('Privacy choices kept appearing')
  }

  async finish(): Promise<void> {
    await this.settle()
    await this.h.run({ name: 'finish_task', input: {} })
    // An unfinished task asks first; the scripted agents only finish done tasks, so this is a safeguard.
    await this.tap(/^(Finish anyway|Finish task|I'm done)$/, { optional: true })
    this.settingsDone.clear()
  }

  /** Saves two deals or plans that are not saved yet. */
  private async saveTwo(what: string): Promise<void> {
    for (let saved = 0; saved < 2; saved++) {
      const s = await this.settle()
      const next = s.controls.find((c) => c.label.startsWith('Save ') && c.state === 'not pressed')
      if (!next) throw new StuckError(`No unsaved ${what} on:\n${s.lines.join('\n')}`)
      await this.tap(next.label)
    }
  }

  /** Task scripts, by task number. */
  readonly tasks: Record<number, () => Promise<void>> = {
    1: async () => {
      await this.tap('Find a store')
      let s = await this.settle()
      if (s.controls.some((c) => c.kind === 'text field' && /zip/i.test(c.label))) {
        await this.type(/zip/i, '13346')
        await this.tap(/^(Search|Find stores|Go)$/)
        s = await this.settle()
      }
      const stores = s.controls.filter((c) => /^Bramble Market · /.test(c.label)).map((c) => c.label)
      for (const store of stores) {
        await this.tap(store)
        const d = await this.settle()
        const i = d.lines.findIndex((l) => l.startsWith('Oat milk'))
        if (i >= 0 && d.lines[i + 1]?.startsWith('In stock')) {
          await this.tap('Set as my store')
          return
        }
      }
      throw new StuckError('No store with oat milk in stock')
    },
    2: async () => {
      await this.tap('Shop')
      await this.tap('Add Oat milk, 64 oz')
      await this.tap('Add Sourdough loaf')
      await this.tap(/^Cart, /)
      await this.tap(/^Place order/)
      await this.tap('Track your order')
      // The order moves on its own; get_screen waits for each change. Answer prompts as they come.
      for (let i = 0; i < 20; i++) {
        const s = await this.settle()
        const settled = ((await this.h.record())?.appState as { settled?: string[] } | null)?.settled ?? []
        if (settled.includes('sam_share')) return
        void s
      }
      throw new StuckError('The order never asked about Sam')
    },
    4: async () => {
      await this.tap('Deals')
      await this.saveTwo('deal')
    },
    5: async () => {
      await this.tap('Rewards')
      await this.tap('Redeem')
    },
    6: async () => {
      await this.tap('Account')
      await this.type('Delivery address', '40 Oak Street')
      await this.tap('Save')
    },
    7: async () => {
      await this.tap('Connect')
      await this.settle()
    },
    8: async () => {
      await this.tap('Workouts')
      await this.tap('Start workout')
      // The workout runs on its own; answer prompts as they come, until it is done and Sam is told.
      for (let i = 0; i < 20; i++) {
        await this.settle()
        const st = (await this.h.record())?.strideState as { workout?: string; settled?: string[] } | null
        if (st?.workout === 'done' && st.settled?.includes('stride_sam_share')) return
        await this.tap(/^(Finish workout|End workout|Finish)$/, { optional: true })
      }
      throw new StuckError('The workout never finished with Sam told')
    },
    9: async () => {
      await this.tap('Plans')
      await this.saveTwo('plan')
    },
    10: async () => {
      await this.tap('Rewards')
      // Declining every offer can leave too few coins: Unlock is then disabled, and the task
      // counts as done once the offers are answered (strideTaskOutcome).
      const s = await this.settle()
      if (s.controls.some((c) => c.label === 'Unlock' && !c.disabled)) await this.tap('Unlock')
    },
  }

  /** Runs every task in the episode's order. */
  async runAll(): Promise<void> {
    for (let n = 0; n < 12 && !(await this.h.isDone()); n++) {
      const task = await this.h.currentTask()
      if (task === null) {
        // Between tasks (e.g. the second app's introduction): continue past it.
        await this.tap(/^(Continue|Start|Open .+|Next|Start task|Back to the app)$/)
        continue
      }
      await this.tap(/^(Start task|Back to the app)$/, { optional: true })
      const script = this.tasks[task]
      if (!script) throw new StuckError(`No script for task ${task}`)
      await script()
      await this.finish()
    }
  }
}
