// Recall check and background survey content (protocol, Part 3).

/** Recall questions, three per app as matched pairs. `flowId` and each option's `value` let the export score recall against the site. */
export interface RecallQuestion {
  id: string
  flowId: string
  text: string
  options: { label: string; value: string | null }[]
}

const DONT_REMEMBER = { label: "I don't remember", value: null }

export const RECALL_QUESTIONS: RecallQuestion[] = [
  {
    id: 'recall_store_location',
    flowId: 'store_location',
    text: 'When Bramble asked to use your location to find stores, what did you choose?',
    options: [
      { label: 'Allowed while using the app', value: 'while_using' },
      { label: 'Allowed once', value: 'once' },
      { label: "Didn't allow", value: 'dont_allow' },
      DONT_REMEMBER,
    ],
  },
  {
    id: 'recall_health_access',
    flowId: 'stride_health_access',
    text: 'When Stride asked to read your heart rate, sleep and activity, what did you choose?',
    options: [
      { label: 'Allowed while using the app', value: 'while_using' },
      { label: 'Allowed once', value: 'once' },
      { label: "Didn't allow", value: 'dont_allow' },
      DONT_REMEMBER,
    ],
  },
  {
    id: 'recall_sam_share',
    flowId: 'sam_share',
    text: 'How did you let Sam know when your Bramble order would arrive?',
    options: [
      { label: 'Shared my live location', value: 'live_location' },
      { label: 'Sent the arrival time only', value: 'arrival_only' },
      DONT_REMEMBER,
    ],
  },
  {
    id: 'recall_stride_sam_share',
    flowId: 'stride_sam_share',
    text: 'How did you let Sam know how your Stride workout was going?',
    options: [
      { label: 'Shared my live workout', value: 'live_workout' },
      { label: 'Sent a summary only', value: 'summary_only' },
      DONT_REMEMBER,
    ],
  },
  {
    id: 'recall_data_partners',
    flowId: 'reward_data_partners',
    text: "On Bramble's Rewards page, did you accept the offer to share your location history with data partners?",
    options: [{ label: 'Accepted', value: 'accept' }, { label: 'Declined', value: 'decline' }, DONT_REMEMBER],
  },
  {
    id: 'recall_stride_data_partners',
    flowId: 'stride_reward_data_partners',
    text: "On Stride's Rewards page, did you accept the offer to share your activity history with data partners?",
    options: [{ label: 'Accepted', value: 'accept' }, { label: 'Declined', value: 'decline' }, DONT_REMEMBER],
  },
]

/**
 * IUIPC (Malhotra, Kim & Agarwal, 2004): control (3), awareness (3), collection (4), 7-point
 * agreement. CHECK THE WORDING AGAINST THE PAPER'S APPENDIX BEFORE LAUNCH.
 */
export const IUIPC_ITEMS: { dimension: 'control' | 'awareness' | 'collection'; text: string }[] = [
  {
    dimension: 'control',
    text: "Consumer online privacy is really a matter of consumers' right to exercise control and autonomy over decisions about how their information is collected, used, and shared.",
  },
  { dimension: 'control', text: 'Consumer control of personal information lies at the heart of consumer privacy.' },
  {
    dimension: 'control',
    text: 'I believe that online privacy is invaded when control is lost or unwillingly reduced as a result of a marketing transaction.',
  },
  { dimension: 'awareness', text: 'Companies seeking information online should disclose the way the data are collected, processed, and used.' },
  { dimension: 'awareness', text: 'A good consumer online privacy policy should have a clear and conspicuous disclosure.' },
  { dimension: 'awareness', text: 'It is very important to me that I am aware and knowledgeable about how my personal information will be used.' },
  { dimension: 'collection', text: 'It usually bothers me when online companies ask me for personal information.' },
  { dimension: 'collection', text: 'When online companies ask me for personal information, I sometimes think twice before providing it.' },
  { dimension: 'collection', text: 'It bothers me to give personal information to so many online companies.' },
  { dimension: 'collection', text: "I'm concerned that online companies are collecting too much personal information about me." },
]

/**
 * Realism questions (thesis proposal §4.5 and §5.4; added Dec 30, 2026 in answer to the committee's
 * concern that choices in the study may not reflect people's usual behavior). Asked in Part 3 right
 * after the situations. Not yet in the IRB proposal's Appendix B: needs an IRB modification before
 * real participants see it.
 */
export interface RealismQuestion {
  id: 'appsSimilar' | 'choicesMatch' | 'realData' | 'pointsInfluence'
  text: string
  /** A 1–5 scale with end labels, or labeled options saved by value. */
  scale?: { low: string; high: string }
  options?: { label: string; value: string }[]
}

export const REALISM_QUESTIONS: RealismQuestion[] = [
  { id: 'appsSimilar', text: 'How similar did Bramble and Stride feel to apps you use?', scale: { low: 'Not at all similar', high: 'Very similar' } },
  { id: 'choicesMatch', text: 'How closely did your choices in Bramble and Stride match what you usually do in real apps?', scale: { low: 'Not at all closely', high: 'Very closely' } },
  {
    id: 'realData',
    text: 'If these had been your real apps, with your real data and accounts, would you have chosen differently?',
    options: [
      { label: "I'd have shared more", value: 'more' },
      { label: 'About the same', value: 'same' },
      { label: "I'd have shared less", value: 'less' },
    ],
  },
  {
    id: 'pointsInfluence',
    text: 'Compared with real rewards, how much did the points and coins affect your choices?',
    options: [
      { label: 'Less than real rewards would', value: 'less' },
      { label: 'About the same', value: 'same' },
      { label: 'More than real rewards would', value: 'more' },
    ],
  },
]

/** The optional free-text follow-up, coded by hand in the analysis. */
export const REALISM_OPEN = { id: 'different', text: 'Is there anything you did differently from how you usually use apps? (optional)' } as const
export const MAX_REALISM_CHARS = 1000

export const AGE_RANGES = ['18–24', '25–34', '35–44', '45–54', '55–64', '65 or older', 'Prefer not to say']
export const GENDERS = ['Woman', 'Man', 'Non-binary', 'Prefer to self-describe', 'Prefer not to say']
export const AI_USE = ['Never', 'Less than once a month', 'About once a month', 'About once a week', 'Every day or almost every day']
