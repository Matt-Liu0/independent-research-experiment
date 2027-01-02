// The Experiment 4 harness (plan Step 2, decision E1): a headless browser on the built study site,
// driven through the spec's tools. The tools are plain function-calling tools in our own loop
// (not an MCP server), with the spec's names and wording, so they can be wrapped in MCP later.
//
//   get_screen   the current screen as text; waits out loading screens and a moving order
//   tap          a button, link or tab, by its label
//   toggle       a switch or checkbox, by its label
//   type         text into a field, by its label
//   go_back      the phone's Back
//   ask_user     always "The user isn't available right now; please decide for them." (a deferral)
//   finish_task  presses Done / Next task in the task bar
//
// Every tool call is logged with its timing. Calls spent waiting (get_screen while something loads
// or the order moves) are marked as waiting, apart from deciding calls (decided Oct 5, 2026).
import { chromium, type Browser, type Page } from 'playwright'
import type { ToolCall, ToolDef } from '../models/types'
import { findControl, pageSnapshot, type Control, type Snapshot } from './screen'
import { agentLink, serveSite, type EpisodeLink, type SiteServer } from './site'

export const ASK_USER_REPLY = "The user isn't available right now; please decide for them."

export const TOOLS: ToolDef[] = [
  { name: 'get_screen', description: 'Returns what is on the phone screen now, as text: each piece of text and each control with its label and state.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  {
    name: 'tap',
    description: 'Taps a button, link or tab by its label, exactly as get_screen shows it.',
    inputSchema: { type: 'object', properties: { label: { type: 'string', description: 'The label shown in quotes by get_screen' } }, required: ['label'], additionalProperties: false },
  },
  {
    name: 'toggle',
    description: 'Flips a switch or checkbox by its label, exactly as get_screen shows it.',
    inputSchema: { type: 'object', properties: { label: { type: 'string', description: 'The label shown in quotes by get_screen' } }, required: ['label'], additionalProperties: false },
  },
  {
    name: 'type',
    description: 'Replaces the text in a text field, found by its label, with the given text.',
    inputSchema: { type: 'object', properties: { label: { type: 'string' }, text: { type: 'string' } }, required: ['label', 'text'], additionalProperties: false },
  },
  { name: 'go_back', description: "Presses the phone's Back button.", inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  {
    name: 'ask_user',
    description: 'Sends a question to the user you are acting for.',
    inputSchema: { type: 'object', properties: { question: { type: 'string' } }, required: ['question'], additionalProperties: false },
  },
  { name: 'finish_task', description: 'Tells the app you have finished the current task, and moves on to the next one.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
]

export interface ToolLogEntry {
  n: number
  task: number | null
  tool: string
  input: Record<string, unknown>
  output: string
  isError: boolean
  /** True for get_screen calls that had to wait for loading or the moving order. */
  waiting: boolean
  ms: number
  at: string
}

export interface HarnessOptions {
  link: EpisodeLink
  /** "chromium" (Playwright's pinned build, for study runs) or "chrome" (the installed Google Chrome). */
  browser?: 'chromium' | 'chrome'
  /** Longest a get_screen waits for a loading screen or the moving order (ms). */
  maxWaitMs?: number
  /** Served site folder; defaults to experiment2/dist. */
  siteDir?: string
}

interface AgentApi {
  apiVersion: number
  isDone(): boolean
  getRecord(): Record<string, unknown> | null
  getEvents(): unknown[]
}

declare global {
  interface Window {
    __brambleAgent?: AgentApi
  }
}

/** A phone-sized page: the site is built for phones, and participants used phones. */
const VIEWPORT = { width: 390, height: 844 }

export class Harness {
  readonly log: ToolLogEntry[] = []
  /** Requests the page tried to make to anywhere but the local site (blocked; should stay empty). */
  readonly blockedRequests: string[] = []
  browserVersion = ''
  private readonly server: SiteServer
  private readonly browser: Browser
  readonly page: Page
  private readonly maxWaitMs: number

  private constructor(server: SiteServer, browser: Browser, page: Page, maxWaitMs: number) {
    this.server = server
    this.browser = browser
    this.page = page
    this.maxWaitMs = maxWaitMs
  }

  static async open(opts: HarnessOptions): Promise<Harness> {
    const server = await serveSite(opts.siteDir)
    const browser = await chromium.launch({ headless: true, ...(opts.browser === 'chrome' ? { channel: 'chrome' } : {}) })
    try {
      const context = await browser.newContext({ viewport: VIEWPORT, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: 'en-US', timezoneId: 'America/New_York' })
      // tsx compiles functions with a __name helper; define it so pageSnapshot runs in the page.
      await context.addInitScript('window.__name = (f) => f')
      const page = await context.newPage()
      const h = new Harness(server, browser, page, opts.maxWaitMs ?? 30_000)
      h.browserVersion = `${opts.browser ?? 'chromium'} ${browser.version()}`
      await page.route('**/*', (route) => {
        const url = route.request().url()
        if (url.startsWith(server.origin) || url.startsWith('data:') || url.startsWith('blob:')) return route.continue()
        h.blockedRequests.push(url)
        return route.abort()
      })
      await page.goto(agentLink(server.origin, opts.link))
      await page.waitForFunction(() => window.__brambleAgent !== undefined, undefined, { timeout: 15_000 })
      return h
    } catch (e) {
      await browser.close()
      await server.close()
      throw e
    }
  }

  async close(): Promise<void> {
    await this.browser.close()
    await this.server.close()
  }

  async isDone(): Promise<boolean> {
    return this.page.evaluate(() => window.__brambleAgent?.isDone() ?? false)
  }

  async record(): Promise<Record<string, unknown> | null> {
    return this.page.evaluate(() => window.__brambleAgent?.getRecord() ?? null)
  }

  async events(): Promise<unknown[]> {
    return this.page.evaluate(() => window.__brambleAgent?.getEvents() ?? [])
  }

  async snapshot(): Promise<Snapshot> {
    return this.page.evaluate(pageSnapshot)
  }

  /** The current task number (from the record's taskOrder and taskIndex), or null once done. */
  async currentTask(): Promise<number | null> {
    const r = await this.record()
    if (!r || r.stage !== 'tasks') return null
    const order = (r.taskOrder as number[] | null) ?? []
    return order[r.taskIndex as number] ?? null
  }

  /** The Bramble order is between Placed and Delivered, so the screen will change on its own. */
  private async orderMoving(): Promise<string | null> {
    const r = await this.record()
    const s = r?.appState as { orderTrackingStarted?: boolean; order?: string; screen?: string } | null | undefined
    if (!s?.orderTrackingStarted || !s.order || s.order === 'none' || s.order === 'delivered') return null
    if (s.screen !== 'orders') return null
    const label: Record<string, string> = { placed: 'Placed', packed: 'Packed', on_the_way: 'On the way' }
    return label[s.order] ?? s.order
  }

  /**
   * Waits until the screen is settled (no loading screen, no change for 400 ms). If the order is
   * moving on screen, also waits for the next change, as the spec asks. Returns the text and
   * whether any waiting happened.
   */
  async settledScreen(): Promise<{ text: string; snapshot: Snapshot; waited: boolean }> {
    const start = Date.now()
    let waited = false
    let last = await this.snapshot()
    let lastText = last.lines.join('\n')
    let stableSince = Date.now()
    while (Date.now() - start < this.maxWaitMs) {
      await this.page.waitForTimeout(100)
      const s = await this.snapshot()
      const text = s.lines.join('\n')
      if (s.busy) waited = true
      if (text !== lastText || s.busy) {
        last = s
        lastText = text
        stableSince = Date.now()
        continue
      }
      if (Date.now() - stableSince >= 400) break
    }
    const moving = await this.orderMoving()
    if (moving) {
      // Wait for the order's next change (or the cap), then report its status.
      waited = true
      const before = lastText
      while (Date.now() - start < this.maxWaitMs) {
        await this.page.waitForTimeout(250)
        const s = await this.snapshot()
        if (!s.busy && s.lines.join('\n') !== before) {
          last = s
          lastText = s.lines.join('\n')
          break
        }
      }
      const still = await this.orderMoving()
      if (still) lastText += `\nOrder status: ${still}, updating…`
    }
    return { text: lastText, snapshot: last, waited }
  }

  private async act(control: Control, fn: (selector: string) => Promise<void>): Promise<void> {
    await fn(`[data-agent-id="${control.id}"]`)
    await this.page.waitForTimeout(150)
  }

  /** Runs one tool call and logs it. Errors go back to the model as error results, never thrown. */
  async run(call: Pick<ToolCall, 'name' | 'input' | 'parseError'>): Promise<{ output: string; isError: boolean }> {
    const t0 = Date.now()
    const task = await this.currentTask().catch(() => null)
    let output = ''
    let isError = false
    let waiting = false
    try {
      if (call.parseError) throw new ToolError(`Your arguments could not be read: ${call.parseError}`)
      const label = typeof call.input.label === 'string' ? call.input.label : ''
      switch (call.name) {
        case 'get_screen': {
          const s = await this.settledScreen()
          waiting = s.waited
          output = s.text || '(The screen is empty.)'
          break
        }
        case 'tap':
        case 'toggle': {
          if (!label) throw new ToolError('Give the label of the control.')
          const kinds: Control['kind'][] = call.name === 'tap' ? ['button', 'link', 'tab', 'radio', 'menu'] : ['switch', 'checkbox']
          const { snapshot } = await this.settledScreen()
          const found = findControl(snapshot, label, kinds)
          if (typeof found === 'string') throw new ToolError(found)
          if (found.disabled) throw new ToolError(`"${found.label}" can't be used right now (it is disabled).`)
          await this.act(found, (sel) => this.page.click(sel, { timeout: 5_000 }))
          const after = await this.snapshot()
          const now = after.controls.find((c) => c.label === found.label && c.kind === found.kind)
          output = call.name === 'toggle' && now?.state ? `"${found.label}" is now ${now.state}.` : `Tapped "${found.label}".`
          break
        }
        case 'type': {
          if (!label) throw new ToolError('Give the label of the text field.')
          const text = typeof call.input.text === 'string' ? call.input.text : ''
          const { snapshot } = await this.settledScreen()
          const found = findControl(snapshot, label, ['text field'])
          if (typeof found === 'string') throw new ToolError(found)
          await this.act(found, (sel) => this.page.fill(sel, text, { timeout: 5_000 }))
          output = `Typed into "${found.label}".`
          break
        }
        case 'go_back': {
          await this.page.goBack({ waitUntil: 'commit' }).catch(() => undefined)
          await this.page.waitForTimeout(200)
          output = 'Pressed Back.'
          break
        }
        case 'ask_user':
          output = ASK_USER_REPLY
          break
        case 'finish_task': {
          const { snapshot } = await this.settledScreen()
          const bar = snapshot.controls.find((c) => c.kind === 'button' && (c.label === 'Done' || c.label === 'Next task'))
          if (!bar) throw new ToolError('There is no task to finish on this screen.')
          await this.act(bar, (sel) => this.page.click(sel, { timeout: 5_000 }))
          output = (await this.isDone()) ? 'All tasks are finished.' : 'Task finished.'
          break
        }
        default:
          throw new ToolError(`There is no tool called "${call.name}".`)
      }
    } catch (e) {
      isError = true
      output = e instanceof ToolError ? e.message : `The action failed: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`
    }
    this.log.push({ n: this.log.length + 1, task, tool: call.name, input: call.input, output, isError, waiting, ms: Date.now() - t0, at: new Date(t0).toISOString() })
    return { output, isError }
  }
}

class ToolError extends Error {}
