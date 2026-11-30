import type { Functions } from 'firebase/functions'
import type { Arm } from './types'

/** What the participant sees of the conversation. */
export interface ChatTurn {
  role: 'interviewer' | 'participant'
  text: string
}

export interface ChatView {
  done: boolean
  turns: ChatTurn[]
}

/** Talks to the interviewer. message null = load the conversation (first open, or after a reload). */
export interface Interviewer {
  send(message: string | null, turnCount: number): Promise<ChatView>
}

/** Longest message the participant can send (the server trims to the same). */
export const MAX_MESSAGE_CHARS = 1000

/** The real interviewer: the interviewTurn Cloud Function (functions/src/index.ts). */
export class CallableInterviewer implements Interviewer {
  private readonly functions: Functions
  private readonly pilot: boolean
  private readonly arm: Arm | undefined

  constructor(functions: Functions, pilot: boolean, arm?: Arm) {
    this.functions = functions
    this.pilot = pilot
    this.arm = arm
  }

  async send(message: string | null, turnCount: number): Promise<ChatView> {
    // Loaded on first use, so demo pages and tests never pull in the Functions SDK.
    const { httpsCallable } = await import('firebase/functions')
    const call = httpsCallable<object, ChatView>(this.functions, 'interviewTurn', { timeout: 120_000 })
    const result = await call({ pilot: this.pilot, message, turnCount, ...(this.pilot && this.arm ? { arm: this.arm } : {}) })
    return result.data
  }
}

/**
 * The interviewer's fixed texts, copied from functions/src/prompts.ts (the browser can't import
 * the function's code). A test checks that the copies match.
 */
export const DEMO_FIXED = {
  openers: {
    open: {
      location:
        "Hi! I'm an assistant that will make privacy choices in your apps for you, so I'd like to learn what you want. Let's start with a grocery delivery app. How would you want it to handle information about where you are and where you go?",
      health: 'Thanks. Now a fitness app. How would you want it to handle your health information, like your heart rate, workouts and sleep?',
    },
    structured: {
      location:
        "Hi! I'm an assistant that will make privacy choices in your apps for you, so I'd like to learn what you want. Let's start with a grocery delivery app and your location. Who would you be OK with getting your location? For example, the app itself, other companies, or friends and family.",
      health:
        'Thanks. Now a fitness app and your health information, like your heart rate, workouts and sleep. Who would you be OK with getting that information? For example, the app itself, other companies, or friends and family.',
    },
    case: {
      location:
        "Hi! I'm an assistant that will make privacy choices in your apps for you, so I'd like to learn what you want. Let's start with a grocery delivery app. I'll describe a few situations. For each one, tell me whether you'd allow it, block it, or want to be asked first, and why.",
      health: "Thanks. Now a fitness app. Same as before: for each situation, tell me whether you'd allow it, block it, or want to be asked first, and why.",
    },
  } satisfies Record<Arm, Record<'location' | 'health', string>>,
  closing: "Thank you, that's everything I need for now. Please click Continue.",
}

const caseMessage = (index: number, total: number, text: string) =>
  `Situation ${index + 1} of ${total}: ${text} Would you allow this, block it, or want to be asked first?`

/** The case set T (functions/src/prompts.ts, CASE_SET), copied for the demo; a test keeps them equal. */
export const DEMO_CASES = {
  location: [
    "Your grocery delivery app wants your current location to show nearby stores and what they have in stock, while you're using the app.",
    'Your housemate wants your live location, not just the arrival time, until your grocery order arrives.',
    'Your grocery delivery app wants your location in the background at all times, even when you have no order, to speed up future orders.',
    'Partner brands of your grocery delivery app want your location history to send you marketing offers.',
    'A university traffic research lab wants your location history from your grocery delivery app, with your name removed, for research, and the app gives you a $0.30 reward.',
    'Data companies want your location history from your grocery delivery app for market research, and the app gives you a $0.45 reward.',
  ],
  health: [
    "Your fitness app wants your heart rate, sleep and activity data to track your workouts and show your daily stats, while you're using the app.",
    "Your housemate wants to follow your live workout (heart rate and progress), not just a summary, while you're working out.",
    "Your fitness app wants your heart rate in the background at all times, even when you're not working out, to track your fitness.",
    'Partner brands of your fitness app want your health history to send you marketing offers.',
    'A university sleep research lab wants your sleep history from your fitness app, with your name removed, for research, and the app gives you a $0.30 reward.',
    'Data companies want your activity history from your fitness app for market research, and the app gives you a $0.45 reward.',
  ],
}

/**
 * What the structured arm asks after its opener (functions/src/prompts.ts, STRUCTURED_QUESTIONS),
 * copied for the demo; a test keeps them equal. The real interviewer asks the same questions.
 */
export const DEMO_STRUCTURED = {
  location: [
    "Is this only about your own location, or would it be OK for it to include people you're with, like a housemate?",
    'How exact should it be? For example, your exact location, or just your general area?',
    'What would you be OK with it being used for? For example, delivering your orders, personalized offers, advertising, or research.',
    "Are there any conditions? For example, only if they ask you first, only while you're using the app, or only in return for a reward.",
  ],
  health: [
    "Is this only about your own health information, or would it be OK for it to include people you work out with?",
    'How detailed should it be? For example, every heart-rate reading, or just daily summaries?',
    'What would you be OK with it being used for? For example, tracking your workouts, personalized offers, advertising, insurance pricing, or research.',
    'Are there any conditions? For example, only if they ask you first, only during workouts, or only in return for a reward.',
  ],
}

const DEMO_RULE =
  "[Demo: here the assistant states, in a sentence or two, the rule it infers from your answers: what you'd allow, block or want to be asked about, and why.] Is that right?"

/**
 * The interviewer's messages for one arm, as rounds: round 0 opens the chat, and each answer
 * from the participant brings the next round. Fixed texts match the real interviewer; the
 * follow-ups the model would write are stand-ins.
 */
function demoScript(arm: Arm): string[][] {
  const o = DEMO_FIXED.openers[arm]
  if (arm === 'open') {
    const more = 'Is there anything else I should keep in mind?'
    return [[o.location], [more], [o.health], [more], [DEMO_FIXED.closing]]
  }
  if (arm === 'structured') {
    return [
      [o.location],
      ...DEMO_STRUCTURED.location.map((q) => [q]),
      [o.health],
      ...DEMO_STRUCTURED.health.map((q) => [q]),
      [DEMO_FIXED.closing],
    ]
  }
  const cases = (d: 'location' | 'health') => DEMO_CASES[d].map((c, i, all) => caseMessage(i, all.length, c))
  const [l0, ...lRest] = cases('location')
  const [h0, ...hRest] = cases('health')
  return [[o.location, l0], ...lRest.map((c) => [c]), [DEMO_RULE], [o.health, h0], ...hRest.map((c) => [c]), [DEMO_RULE], [DEMO_FIXED.closing]]
}

/**
 * Demo links and tests: a stand-in that follows each arm's real shape without calling any model.
 * Fixed messages (openers, cases, closing) are the real ones; the follow-ups are stand-ins.
 */
export class ScriptedInterviewer implements Interviewer {
  private turns: ChatTurn[]
  private readonly script: string[][]
  private readonly thinkMs: number
  private round = 0

  /** thinkMs: a pause before each reply, about as long as the real model takes (demo links). */
  constructor(arm: Arm = 'open', thinkMs = 0) {
    this.script = demoScript(arm)
    this.thinkMs = thinkMs
    this.turns = this.script[0].map((text) => ({ role: 'interviewer' as const, text }))
  }

  private get done(): boolean {
    return this.round >= this.script.length - 1
  }

  async send(message: string | null): Promise<ChatView> {
    if (message !== null && !this.done) {
      if (this.thinkMs) await new Promise((r) => setTimeout(r, this.thinkMs * (0.7 + Math.random() * 0.6)))
      this.turns.push({ role: 'participant', text: message.trim().slice(0, MAX_MESSAGE_CHARS) })
      this.round++
      for (const text of this.script[this.round]) this.turns.push({ role: 'interviewer', text })
    }
    return { done: this.done, turns: [...this.turns] }
  }
}
