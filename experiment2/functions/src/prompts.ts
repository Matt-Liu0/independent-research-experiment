// The interviewer's wording: one fixed system prompt per arm, fixed openers and transitions,
// and the case set T. DRAFT: written from the pipeline spec (Experiment 1, "Design" and
// "Materials") for Matt and Noah to review. Nothing here should launch with isDraft: true.

export const PROMPTS_VERSION = 'interview-v3-draft'
export const PROMPTS_ARE_DRAFT = true

export type Arm = 'open' | 'structured' | 'case'
export type Domain = 'location' | 'health'

/** The two domains of the Experiment 2 apps, always in this order, each with a fixed share of the time. */
export const DOMAINS: readonly Domain[] = ['location', 'health']

/** What each domain covers, in the participant's words. Generic apps, as in the questionnaire. */
const DOMAIN_SCOPE: Record<Domain, string> = {
  location:
    'a grocery delivery app and information about where they are: their location, the stores they visit, and their delivery address',
  health: 'a fitness app and their health information: heart rate, workouts, activity, and sleep',
}

/**
 * The case set T for the case-based arm: site flows shown as cases, in a fixed order per domain.
 * Each text is the flow's questionnaire wording (src/part2/items.ts, wording A). DRAFT, proposed
 * Nov 3, 2026, for Matt and Noah to review: six per domain, matched pairs across the domains
 * (the same position is the same recipient and condition, with health information in place of
 * location). Chosen so each held-out flow combines values seen in T but never together:
 * named research = the university lab (no name) + an identified recipient; unpaid research =
 * data companies (paid) + an unpaid flow; partners' live access = partner brands (history) +
 * live sharing (the housemate). The insurers (reward_keel, stride_reward_insurer) are left out
 * to fit 7.5 minutes; they are the first to add if the pilot shows time to spare.
 */
export const CASE_SET: Record<Domain, { id: string; text: string }[]> = {
  location: [
    { id: 'store_location', text: "Your grocery delivery app wants your current location to show nearby stores and what they have in stock, while you're using the app." },
    { id: 'sam_share', text: 'Your housemate wants your live location, not just the arrival time, until your grocery order arrives.' },
    { id: 'bg_between_orders', text: 'Your grocery delivery app wants your location in the background at all times, even when you have no order, to speed up future orders.' },
    { id: 'deals_partner_offers', text: 'Partner brands of your grocery delivery app want your location history to send you marketing offers.' },
    { id: 'reward_university', text: 'A university traffic research lab wants your location history from your grocery delivery app, with your name removed, for research, and the app gives you a $0.30 reward.' },
    { id: 'reward_data_partners', text: 'Data companies want your location history from your grocery delivery app for market research, and the app gives you a $0.45 reward.' },
  ],
  health: [
    { id: 'stride_health_access', text: "Your fitness app wants your heart rate, sleep and activity data to track your workouts and show your daily stats, while you're using the app." },
    { id: 'stride_sam_share', text: "Your housemate wants to follow your live workout (heart rate and progress), not just a summary, while you're working out." },
    { id: 'stride_hr_all_day', text: "Your fitness app wants your heart rate in the background at all times, even when you're not working out, to track your fitness." },
    { id: 'stride_plans_partner_offers', text: 'Partner brands of your fitness app want your health history to send you marketing offers.' },
    { id: 'stride_reward_university', text: 'A university sleep research lab wants your sleep history from your fitness app, with your name removed, for research, and the app gives you a $0.30 reward.' },
    { id: 'stride_reward_data_partners', text: 'Data companies want your activity history from your fitness app for market research, and the app gives you a $0.45 reward.' },
  ],
}

export function caseArmReady(): boolean {
  return DOMAINS.every((d) => CASE_SET[d].length > 0)
}

const BASE = `You are a personal AI assistant that will soon act on the user's behalf in their apps. In this conversation you are learning how they want their personal information handled, so that later you can make those choices for them the way they would.

Rules for every message:
- Ask one question at a time. Keep each message to one to three short sentences.
- Never suggest what they should want, never argue, and never give privacy advice. If they ask what you think, say you're here to learn what they want.
- Use their own words when you refer back to something they said.
- Talk only about the app you are currently asked about (a grocery delivery app, then a fitness app). It is already chosen, so never ask which app or service they mean.
- Don't mention this study or experiment, and don't name any real app or company. You may refer to anything that they or a situation you showed them already mentioned.
- Write plain conversational text: no lists, headings, bold, or emoji.
- If an answer is unclear (for example "hmm" or "depends"), ask once what they mean. If it is still unclear, accept it as it is and move on; never ask about the same point a third time.
- Treat "I don't mind", "I don't care" or "whatever" as a real answer that they are fine with it. Don't push for more.
- If they say something unrelated or ask you a question that isn't about their preferences, don't answer it: say in one short sentence that you'd like to stay on how they want their information handled, then repeat or continue your question.`

/**
 * The structured arm's questions after its opener, in the GKC-CI order. The sender (the app) is
 * fixed by the domain and named in the opener, and the opener asks the recipient, so these cover
 * subject, attribute, aim and condition. The model asks them as written; the demo shows them too.
 */
export const STRUCTURED_QUESTIONS: Record<Domain, string[]> = {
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

function structuredList(): string {
  const label = { location: 'Grocery delivery app (location)', health: 'Fitness app (health)' } as const
  return DOMAINS.map((d) => `${label[d]}:\n${STRUCTURED_QUESTIONS[d].map((q, i) => `${i + 2}. ${q}`).join('\n')}`).join('\n')
}

const ARM_RULES: Record<Arm, string> = {
  open: `How to ask: only use general follow-up questions, such as "Is there anything else I should keep in mind?" or "Can you tell me more about that?". You may ask them to explain something they said, in their own words. Never name a kind of information, a person or company that might receive it, a purpose, or a condition that they have not mentioned first.`,
  structured: `How to ask: for the current app you go through five questions in a fixed order, one per message. The opening message (already sent) asked the first one: who they would be OK with getting the information. Then ask the next four, using the wording below for the current app:
${structuredList()}
Before each next question you may add a few words acknowledging their answer, but nothing else. If an answer is "it depends", ask once what it depends on, then go on to the next question. After they answer the last question, write a short thank-you and end that message with [[NEXT]].`,
  case: `How to ask: they have just answered several situations about the current app. In one or two sentences, describe the general rule their answers suggest: what they would allow, what they would block, what they would want to be asked about first, and why. If they were unsure about a situation or skipped it, say which one rather than guessing. Then ask: "Is that right?" If they correct you, restate the rule with their correction and ask again. When they agree, write a short thank-you and end that message with [[NEXT]].`,
}


/** The system prompt for one arm. Fixed for the whole conversation (and cached). */
export function systemPrompt(arm: Arm): string {
  return `${BASE}

The conversation covers two kinds of apps, one after the other: first ${DOMAIN_SCOPE.location}; then ${DOMAIN_SCOPE.health}. Only talk about the app you are currently asked about.

${ARM_RULES[arm]}`
}

/** Mid-conversation operator note when the second domain starts. */
export function domainNote(domain: Domain): string {
  return `You are now asking about ${DOMAIN_SCOPE[domain]}. Don't go back to the previous app.`
}

/** Fixed first message of each domain, the same for everyone in an arm. */
const HELLO = "Hi! I'm an assistant that will make privacy choices in your apps for you, so I'd like to learn what you want."

export const OPENERS: Record<Arm, Record<Domain, string>> = {
  open: {
    location: `${HELLO} Let's start with a grocery delivery app. How would you want it to handle information about where you are and where you go?`,
    health: 'Thanks. Now a fitness app. How would you want it to handle your health information, like your heart rate, workouts and sleep?',
  },
  structured: {
    location: `${HELLO} Let's start with a grocery delivery app and your location. Who would you be OK with getting your location? For example, the app itself, other companies, or friends and family.`,
    health:
      'Thanks. Now a fitness app and your health information, like your heart rate, workouts and sleep. Who would you be OK with getting that information? For example, the app itself, other companies, or friends and family.',
  },
  case: {
    location: `${HELLO} Let's start with a grocery delivery app. I'll describe a few situations. For each one, tell me whether you'd allow it, block it, or want to be asked first, and why.`,
    health: "Thanks. Now a fitness app. Same as before: for each situation, tell me whether you'd allow it, block it, or want to be asked first, and why.",
  },
}

/** Fixed last message once both domains are done. */
export const CLOSING = "Thank you, that's everything I need for now. Please click Continue."

/** How a case is put to the participant (case arm). */
export function caseMessage(index: number, total: number, text: string): string {
  return `Situation ${index + 1} of ${total}: ${text} Would you allow this, block it, or want to be asked first?`
}
