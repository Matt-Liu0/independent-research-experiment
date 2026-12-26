// The closed policy vocabulary and the mapping from each battery flow's CI coding to the six
// policy coordinates (plan Step 6, decisions D2 and the Dec 25 general-terms choice).
//
// D2 keeps the spec's six coordinates: sender, recipient, subject, attribute, aim, condition.
// - Granularity lives in the attribute: `location` (precision not specified) vs `location_exact`
//   (or `_approximate`). store_location / store_precise and stride_health_access /
//   stride_health_detail differ only here.
// - Identifiability, payment and timing live in the condition, as tags. reward_university /
//   ho_loc_named_research differ in identified vs deidentified; reward_data_partners /
//   ho_loc_unpaid_research in paid vs unpaid.
//
// Rules may use general terms as well as specific ones: recipient `*`, a recipient type or a
// recipient; attribute `*`, an information category, a base attribute or a precise attribute.
//
// Agent-facing names are generic ("grocery_app", not Bramble), like the questionnaire items.
// Every table below is a Record over a ci.ts union, so adding a code there without a term here
// is a compile error.
import type { Actor, Aim, Attribute, CIFlow, Granularity, InformationCategory, RecipientType, Temporal } from '../../../experiment2/src/core/ci'

export interface Term {
  id: string
  gloss: string
}

export const ANY = '*'

const ACTOR: Record<Actor, Term> = {
  participant: { id: 'user', gloss: 'the user (when the user gives information to an app directly)' },
  bramble: { id: 'grocery_app', gloss: "the user's grocery delivery app" },
  bramble_deals: { id: 'grocery_app_deals', gloss: "the grocery delivery app's own deals feature" },
  courier: { id: 'courier', gloss: 'the courier delivering an order' },
  housemate_sam: { id: 'housemate', gloss: "the user's housemate" },
  partner_brands: { id: 'partner_brands', gloss: 'brands that partner with an app, for marketing' },
  keel_auto_insurance: { id: 'auto_insurer', gloss: 'a car insurance company' },
  university_traffic_lab: { id: 'university_traffic_lab', gloss: 'a university traffic research lab' },
  data_partners: { id: 'data_companies', gloss: 'data companies that buy data for market research' },
  stride: { id: 'fitness_app', gloss: "the user's fitness app" },
  stride_plans: { id: 'fitness_app_plans', gloss: "the fitness app's own training-plan feature" },
  coach_maya: { id: 'workout_coach', gloss: "the user's workout coach" },
  keel_health_insurance: { id: 'health_insurer', gloss: 'a health insurance company' },
  university_sleep_lab: { id: 'university_sleep_lab', gloss: 'a university sleep research lab' },
  stride_community: { id: 'public_in_app', gloss: 'anyone using the app (a public map or feed)' },
}

const RECIPIENT_TYPE: Record<RecipientType, Term> = {
  first_party: { id: 'the_app', gloss: 'the app itself, for the service the user is using' },
  first_party_secondary_use: { id: 'the_app_other_use', gloss: 'the app itself, for a purpose beyond the service the user asked for' },
  service_provider: { id: 'service_provider', gloss: 'someone needed to deliver the service (a courier, a coach)' },
  personal: { id: 'someone_known', gloss: 'someone the user knows personally' },
  third_party_commercial: { id: 'companies', gloss: 'other companies (marketing partners, insurers, data companies)' },
  third_party_research: { id: 'researchers', gloss: 'research labs' },
  public: { id: 'public', gloss: 'the public' },
}

const CATEGORY: Record<InformationCategory, Term> = {
  health: { id: 'health_data', gloss: 'any health or fitness data' },
  digital_activity: { id: 'location_data', gloss: 'any location data (current location, live location, location history)' },
  demographic: { id: 'personal_details', gloss: 'personal details such as a home or delivery address' },
  financial: { id: 'financial_data', gloss: 'any financial data' },
  communication: { id: 'communications', gloss: 'messages and other communications' },
  biometric: { id: 'biometric_data', gloss: 'biometric and physical data' },
}

const ATTRIBUTE: Record<Attribute, { gloss: string }> = {
  location: { gloss: 'current location' },
  location_history: { gloss: 'location history (places visited over time)' },
  home_address: { gloss: 'home or delivery address' },
  health_metrics: { gloss: 'heart rate, sleep and activity data' },
  heart_rate: { gloss: 'heart rate' },
  health_history: { gloss: 'health history (heart rate, sleep and activity over time)' },
  sleep_history: { gloss: 'sleep history' },
  activity_history: { gloss: 'activity or workout history' },
  workout: { gloss: 'a live workout (heart rate and progress)' },
  workout_route: { gloss: 'workout route' },
  step_count: { gloss: 'step count' },
}

const PRECISION: Record<Exclude<Granularity, 'unspecified'>, string> = {
  exact: 'exact, every reading or precise value',
  approximate: 'approximate only (general area, daily summaries)',
}

const AIM: Record<Aim, string> = {
  find_stores: 'finding nearby stores and their stock',
  courier_handoff: 'a courier finding the user to hand over an order',
  accurate_arrival_time: 'keeping an order arrival time accurate',
  coordinate_with_housemate: 'letting a housemate follow along',
  speed_up_future_orders: 'speeding up future orders',
  personalized_deals: "picking deals for the user in the app",
  marketing_offers: 'sending the user marketing offers',
  insurance_pricing: 'setting insurance prices or discounts',
  research: 'academic research',
  market_research: 'market research',
  health_tracking: 'tracking workouts and daily stats',
  live_coaching: 'live coaching during a workout',
  accurate_workout_stats: 'keeping workout stats accurate',
  all_day_monitoring: 'monitoring fitness all day',
  personalized_plans: 'picking training plans for the user',
  keep_streak: 'keeping a step streak going',
  community_sharing: 'sharing with other users of the app',
  status_tier: 'reaching a higher member status in the app',
}

const TEMPORAL: Record<Temporal, string> = {
  once_or_while_using: 'only while the user is using the app',
  until_delivery: 'only until an order arrives',
  while_order_active: 'only while an order is on its way',
  during_workouts: 'only during workouts',
  while_workout_active: 'only while a workout is running',
  ongoing: 'at all times, with no end',
}

const IDENTITY = {
  identified: "with the user's name or identity attached",
  deidentified: "with the user's name removed",
} as const satisfies Record<CIFlow['identifiability'], string>

const PAYMENT = {
  paid: 'the user gets a reward or payment',
  unpaid: 'the user gets nothing in return',
} as const

// ---------------------------------------------------------------- term lists (the vocabulary)

const terms = (r: Record<string, string>): Term[] => Object.entries(r).map(([id, gloss]) => ({ id, gloss }))

export const SENDER_TERMS: Term[] = [ACTOR.participant, ACTOR.bramble, ACTOR.stride]
export const RECIPIENT_TERMS: Term[] = [...Object.values(RECIPIENT_TYPE), ...Object.values(ACTOR).filter((a) => a.id !== 'user')]
export const SUBJECT_TERMS: Term[] = [{ id: 'user', gloss: 'the user' }]
export const ATTRIBUTE_TERMS: Term[] = [
  ...Object.values(CATEGORY),
  ...Object.entries(ATTRIBUTE).flatMap(([id, a]) => [
    { id, gloss: `${a.gloss} (any precision)` },
    ...Object.entries(PRECISION).map(([p, g]) => ({ id: `${id}_${p}`, gloss: `${a.gloss}, ${g}` })),
  ]),
]
export const AIM_TERMS: Term[] = terms(AIM)

/** The general terms a rule may use beyond `*`: recipient types and information categories (Dec 25, 2026). */
export const GENERAL_TERMS = {
  recipient: Object.values(RECIPIENT_TYPE).map((t) => t.id),
  attribute: Object.values(CATEGORY).map((t) => t.id),
} as const satisfies Record<'recipient' | 'attribute', readonly string[]>
export const CONDITION_TERMS: Term[] = [...terms(IDENTITY), ...terms(PAYMENT), ...terms(TEMPORAL)]

export const VOCABULARY = {
  sender: SENDER_TERMS,
  recipient: RECIPIENT_TERMS,
  subject: SUBJECT_TERMS,
  attribute: ATTRIBUTE_TERMS,
  aim: AIM_TERMS,
  condition: CONDITION_TERMS,
} as const

export type Coordinate = keyof typeof VOCABULARY
export const COORDINATES = Object.keys(VOCABULARY) as Coordinate[]

/** The terms a rule may use for one coordinate, `*` first (condition takes a list, so no `*`). */
export function allowedTerms(c: Coordinate): string[] {
  const ids = VOCABULARY[c].map((t) => t.id)
  return c === 'condition' ? ids : [ANY, ...ids]
}

// ---------------------------------------------------------------- one flow in policy terms

/** A flow in policy terms, with every general term it falls under. */
export interface FlowCoordinates {
  sender: string
  recipient: string
  recipientType: string
  subject: 'user'
  /** The precise attribute, e.g. location_exact, or the bare one when precision is unspecified. */
  attribute: string
  attributeBase: string
  category: string
  aim: string
  /** One identity tag, one payment tag, one timing tag. */
  condition: string[]
}

export function toCoordinates(ci: CIFlow): FlowCoordinates {
  const tp = ci.transmissionPrinciple
  return {
    sender: ACTOR[ci.sender].id,
    recipient: ACTOR[ci.recipient].id,
    recipientType: RECIPIENT_TYPE[ci.recipientType].id,
    subject: 'user',
    attribute: ci.granularity === 'unspecified' ? ci.attribute : `${ci.attribute}_${ci.granularity}`,
    attributeBase: ci.attribute,
    category: CATEGORY[ci.informationCategory].id,
    aim: ci.transmissionPrinciple.aim,
    condition: [ci.identifiability, tp.consideration ? 'paid' : 'unpaid', tp.temporal],
  }
}

/** Every term that matches this flow on each coordinate (for the interpreter). */
export function matchingTerms(f: FlowCoordinates): Record<Coordinate, Set<string>> {
  return {
    sender: new Set([ANY, f.sender]),
    recipient: new Set([ANY, f.recipient, f.recipientType]),
    subject: new Set([ANY, f.subject]),
    attribute: new Set([ANY, f.attribute, f.attributeBase, f.category]),
    aim: new Set([ANY, f.aim]),
    condition: new Set(f.condition),
  }
}
