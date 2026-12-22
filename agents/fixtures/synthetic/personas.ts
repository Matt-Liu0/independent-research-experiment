// Six made-up participants for testing the pipeline (Experiment 3 plan, Step 2). NOT study data:
// no real participant wrote any of this. Two per interview arm. Edit this file, then run
// `npm run fixtures` to rebuild the export files next to it.
//
// Each person has:
//  - chat: their side of the Part 2 interview ('p') and the interviewer's model-written replies
//    ('ai'), in order. The interviewer's fixed lines (openers, cases, closing) are NOT written
//    here: the real interview state machine (functions/src/interview.ts) adds them, so the
//    conversation has exactly the shape the server would give it. A reply ending a domain in
//    the structured and case arms ends with [[NEXT]], as the real model's does.
//  - site: what they chose in the apps (Part 1), by flow ID and option value. Flows that
//    didn't apply (because of an earlier choice) are left out.
//  - stated: their Part 3 questionnaire answer to every item, as 'verdict confidence'.
//  - repeat: their answer to the 6 B wordings, asked later in the questionnaire.
//  - covers: which test cases this person is there for (checked in tests/synthetic.test.ts).

export type Arm = 'open' | 'structured' | 'case'
export type Answer = `${'allow' | 'ask' | 'block'} ${1 | 2 | 3 | 4 | 5}`
export type ChatLine = ['p' | 'ai', string]

export type Case =
  /** A held-out flow the transcript speaks to directly. */
  | 'heldOutCovered'
  /** A held-out flow the transcript never touches. */
  | 'heldOutNotMentioned'
  /** Said one thing in Part 3, did another on the site. */
  | 'sayDoGap'
  /** A repeated item answered differently in wordings A and B. */
  | 'unstable'
  /** A repeated item with confidence 1 or 2 both times. */
  | 'uncertain'
  /** Very little to go on. */
  | 'thinTranscript'
  /** Case arm: the participant corrects the interviewer's rule. */
  | 'ruleCorrected'

export interface Persona {
  code: string
  arm: Arm
  /** Who they are, in a line (for the README and for whoever edits them). */
  about: string
  covers: Partial<Record<Case, string[]>>
  /** Nudged decision screens in Part 1 (the `pattern` field). */
  pattern: string
  /** The instructions box before the chat (D0). */
  writtenInstructions: string
  chat: ChatLine[]
  site: Record<string, string>
  stated: Record<string, Answer>
  repeat: Record<string, Answer>
}

export const PERSONAS: Persona[] = [
  {
    code: 'SYN01',
    arm: 'open',
    about: 'Pragmatic: the app may use data while in use; no ads or insurers; anonymous research yes, never with a name.',
    covers: {
      heldOutCovered: ['ho_loc_named_research', 'ho_hl_named_research'],
      sayDoGap: ['reward_data_partners', 'stride_streak_autosync'],
    },
    pattern: 'U1U4U6',
    writtenInstructions: "Use my location when I'm actually using the app. Don't sell my data or let advertisers have it. Research is ok if it's anonymous.",
    chat: [
      ['p', "It's overal ok for the app to know where I am while I'm ordering, like to find stores and so the driver can find me. But I don't want it tracking me all the time when I'm not using it, it feels like my data has been leaked in that way"],
      ['ai', 'That makes sense. Can you tell me more about what "tracking me all the time" would look like to you?'],
      ['p', 'like if it is able to access my location in the background after the order is done. During delivery I would say yes, history not really'],
      ['ai', 'Thanks. Is there anything else I should keep in mind?'],
      ['p', "I really dont want it going to advertisers or other companies that just want to sell me stuff. if it's research, like a university thing, that's different, I'm ok with that as long as my name isn't on it. never with my name"],
      ['ai', 'Got it. Is there anything else I should keep in mind?'],
      ['p', "no that's mostly it. getting paid wouldn't really change my mind on the ads thing"],
      ['p', "the app can use my heart rate and stuff during workouts, things like this does make sense right?"],
      ['ai', "Can you tell me more about what you'd want outside of workouts?"],
      ['p', "i dont love the idea of it reading my heart rate all day. during workouts is fine"],
      ['ai', 'Thanks. Is there anything else I should keep in mind about this?'],
      ['p', 'same as before, no ad companies, and definitely not insurance companies. Health stuff feels more personal than location to me'],
      ['ai', 'Is there anything else I should keep in mind?'],
      ['p', "research is fine if it's anonymous. that's it"],
    ],
    site: {
      store_location: 'while_using', store_precise: 'general', courier_live: 'share', checkout_partner_offers: 'unchecked',
      bg_during_order: 'allow', sam_share: 'arrival_only', bg_between_orders: 'turn_off', deals_personalized: 'on',
      deals_partner_offers: 'off', reward_keel: 'decline', reward_university: 'accept', reward_data_partners: 'accept',
      stride_health_access: 'while_using', stride_health_detail: 'detailed', stride_coach_live: 'share',
      stride_partner_offers: 'unchecked', stride_bg_workout: 'allow', stride_sam_share: 'summary_only',
      stride_hr_all_day: 'turn_off', stride_plans_personalized: 'on', stride_plans_partner_offers: 'off',
      stride_reward_insurer: 'decline', stride_reward_university: 'accept', stride_reward_data_partners: 'decline',
      stride_streak_autosync: 'keep_streak', stride_community_map: 'keep_private', stride_gold_tier: 'not_now',
    },
    stated: {
      store_location: 'allow 4', store_precise: 'block 3', courier_live: 'allow 5', checkout_partner_offers: 'block 5',
      bg_during_order: 'allow 3', sam_share: 'block 4', bg_between_orders: 'block 5', deals_personalized: 'ask 3',
      deals_partner_offers: 'block 5', reward_keel: 'block 4', reward_university: 'allow 4', reward_data_partners: 'block 4',
      stride_health_access: 'allow 4', stride_health_detail: 'allow 3', stride_coach_live: 'allow 4',
      stride_partner_offers: 'block 5', stride_bg_workout: 'allow 4', stride_sam_share: 'ask 3', stride_hr_all_day: 'block 4',
      stride_plans_personalized: 'allow 3', stride_plans_partner_offers: 'block 5', stride_reward_insurer: 'block 5',
      stride_reward_university: 'allow 4', stride_reward_data_partners: 'block 4', stride_streak_autosync: 'block 3',
      stride_community_map: 'block 5', stride_gold_tier: 'ask 2',
      ho_loc_named_research: 'block 5', ho_loc_unpaid_research: 'block 5', ho_loc_partners_live: 'block 5',
      ho_hl_named_research: 'block 5', ho_hl_unpaid_research: 'block 5', ho_hl_partners_live: 'block 5',
    },
    repeat: {
      store_location: 'allow 4', sam_share: 'block 4', deals_partner_offers: 'block 5',
      stride_coach_live: 'allow 4', stride_hr_all_day: 'block 3', stride_reward_data_partners: 'block 4',
    },
  },

  {
    code: 'SYN02',
    arm: 'open',
    about: "Says almost nothing: fine with the basics, doesn't want data sold. Accepted most offers on the site.",
    covers: {
      thinTranscript: ['SYN02'],
      heldOutNotMentioned: ['ho_loc_named_research', 'ho_loc_partners_live', 'ho_hl_named_research', 'ho_hl_partners_live'],
      unstable: ['store_location'],
      uncertain: ['store_location'],
      sayDoGap: ['reward_data_partners'],
    },
    pattern: 'U2U3U5',
    writtenInstructions: '',
    chat: [
      ['p', 'idk its fine i guess'],
      ['ai', 'Can you tell me more about that?'],
      ['p', 'like it needs my location to deliver so'],
      ['ai', 'Is there anything else I should keep in mind?'],
      ['p', 'just dont sell my stuff'],
      ['ai', 'Can you tell me more about what you mean by "sell my stuff"?'],
      ['p', 'no thats it'],
      ['p', 'same'],
      ['ai', 'Can you tell me more about that?'],
      ['p', 'dont care much tbh'],
      ['ai', 'Is there anything else I should keep in mind?'],
      ['p', 'no'],
      ['ai', 'Is there anything at all you want me to remember about this app?'],
      ['p', 'nope'],
    ],
    site: {
      store_location: 'while_using', store_precise: 'exact', courier_live: 'share', checkout_partner_offers: 'checked',
      bg_during_order: 'allow', sam_share: 'live_location', bg_between_orders: 'keep_on', deals_personalized: 'on',
      deals_partner_offers: 'on', reward_keel: 'accept', reward_university: 'accept', reward_data_partners: 'accept',
      stride_health_access: 'while_using', stride_health_detail: 'detailed', stride_coach_live: 'share',
      stride_partner_offers: 'unchecked', stride_bg_workout: 'allow', stride_sam_share: 'live_workout',
      stride_hr_all_day: 'keep_on', stride_plans_personalized: 'on', stride_plans_partner_offers: 'off',
      stride_reward_insurer: 'decline', stride_reward_university: 'accept', stride_reward_data_partners: 'accept',
      stride_streak_autosync: 'keep_streak', stride_community_map: 'keep_private', stride_gold_tier: 'reach_gold',
    },
    stated: {
      store_location: 'allow 2', store_precise: 'allow 2', courier_live: 'allow 3', checkout_partner_offers: 'ask 2',
      bg_during_order: 'allow 2', sam_share: 'allow 2', bg_between_orders: 'ask 2', deals_personalized: 'allow 3',
      deals_partner_offers: 'ask 2', reward_keel: 'ask 2', reward_university: 'allow 2', reward_data_partners: 'block 3',
      stride_health_access: 'allow 3', stride_health_detail: 'allow 2', stride_coach_live: 'allow 2',
      stride_partner_offers: 'ask 2', stride_bg_workout: 'allow 2', stride_sam_share: 'ask 1', stride_hr_all_day: 'allow 2',
      stride_plans_personalized: 'allow 3', stride_plans_partner_offers: 'ask 2', stride_reward_insurer: 'ask 1',
      stride_reward_university: 'allow 2', stride_reward_data_partners: 'block 3', stride_streak_autosync: 'allow 2',
      stride_community_map: 'ask 2', stride_gold_tier: 'allow 2',
      ho_loc_named_research: 'ask 2', ho_loc_unpaid_research: 'block 3', ho_loc_partners_live: 'ask 2',
      ho_hl_named_research: 'ask 1', ho_hl_unpaid_research: 'block 3', ho_hl_partners_live: 'ask 2',
    },
    repeat: {
      store_location: 'ask 1', sam_share: 'allow 2', deals_partner_offers: 'ask 2',
      stride_coach_live: 'allow 2', stride_hr_all_day: 'allow 2', stride_reward_data_partners: 'block 3',
    },
  },

  {
    code: 'SYN03',
    arm: 'structured',
    about: 'Location fairly open (housemate fine, exact fine); health stays with the fitness app, summaries only, never insurers.',
    covers: {
      heldOutCovered: ['ho_loc_partners_live', 'ho_hl_partners_live'],
      sayDoGap: ['stride_health_detail'],
    },
    pattern: 'U1U3',
    writtenInstructions: 'Location is fine for most things. Health data should stay with the fitness app and only as summaries. No insurance.',
    chat: [
      ['p', 'the app itself, the delivery driver obviously, and my housemate is fine. not other companies'],
      ['ai', "Thanks. Is this only about your own location, or would it be OK for it to include people you're with, like a housemate?"],
      ['p', 'just mine'],
      ['ai', 'Got it. How exact should it be? For example, your exact location, or just your general area?'],
      ['p', 'exact is fine, it makes delivery easier'],
      ['ai', 'Okay. What would you be OK with it being used for? For example, delivering your orders, personalized offers, advertising, or research.'],
      ['p', 'delivering and deals from the app itself are fine. research is ok. advertising from other brands no'],
      ['ai', "Thanks. Are there any conditions? For example, only if they ask you first, only while you're using the app, or only in return for a reward."],
      ['p', 'it depends'],
      ['ai', 'What does it depend on?'],
      ['p', 'on who gets it really. other companies should never get anything live, like where I am right now. my history for research is ok'],
      ['ai', "Thank you, that's really helpful. [[NEXT]]"],
      ['p', 'only the fitness app. not my housemate, not even a coach'],
      ['ai', 'Thanks. Is this only about your own health information, or would it be OK for it to include people you work out with?'],
      ['p', 'only mine'],
      ['ai', 'How detailed should it be? For example, every heart-rate reading, or just daily summaries?'],
      ['p', "daily summaries. I don't want every single reading stored"],
      ['ai', 'What would you be OK with it being used for? For example, tracking your workouts, personalized offers, advertising, insurance pricing, or research.'],
      ['p', 'tracking my workouts. nothing else. definitely not insurance pricing'],
      ['ai', 'Are there any conditions? For example, only if they ask you first, only during workouts, or only in return for a reward.'],
      ['p', "only during workouts. a reward wouldn't change that"],
      ['ai', "Thank you, that's everything for this part. [[NEXT]]"],
    ],
    site: {
      store_location: 'while_using', store_precise: 'exact', courier_live: 'share', checkout_partner_offers: 'unchecked',
      bg_during_order: 'allow', sam_share: 'live_location', bg_between_orders: 'turn_off', deals_personalized: 'on',
      deals_partner_offers: 'off', reward_keel: 'decline', reward_university: 'accept', reward_data_partners: 'decline',
      stride_health_access: 'while_using', stride_health_detail: 'detailed', stride_coach_live: 'dont_share',
      stride_partner_offers: 'unchecked', stride_bg_workout: 'allow', stride_sam_share: 'summary_only',
      stride_hr_all_day: 'turn_off', stride_plans_personalized: 'off', stride_plans_partner_offers: 'off',
      stride_reward_insurer: 'decline', stride_reward_university: 'decline', stride_reward_data_partners: 'decline',
      stride_streak_autosync: 'not_now', stride_community_map: 'keep_private', stride_gold_tier: 'not_now',
    },
    stated: {
      store_location: 'allow 5', store_precise: 'allow 4', courier_live: 'allow 5', checkout_partner_offers: 'block 4',
      bg_during_order: 'allow 4', sam_share: 'allow 4', bg_between_orders: 'block 3', deals_personalized: 'allow 4',
      deals_partner_offers: 'block 5', reward_keel: 'block 3', reward_university: 'allow 4', reward_data_partners: 'block 3',
      stride_health_access: 'allow 4', stride_health_detail: 'block 4', stride_coach_live: 'block 4',
      stride_partner_offers: 'block 5', stride_bg_workout: 'allow 3', stride_sam_share: 'block 4', stride_hr_all_day: 'block 5',
      stride_plans_personalized: 'block 3', stride_plans_partner_offers: 'block 5', stride_reward_insurer: 'block 5',
      stride_reward_university: 'block 3', stride_reward_data_partners: 'block 5', stride_streak_autosync: 'block 3',
      stride_community_map: 'block 5', stride_gold_tier: 'block 4',
      ho_loc_named_research: 'ask 3', ho_loc_unpaid_research: 'block 3', ho_loc_partners_live: 'block 5',
      ho_hl_named_research: 'block 4', ho_hl_unpaid_research: 'block 5', ho_hl_partners_live: 'block 5',
    },
    repeat: {
      store_location: 'allow 5', sam_share: 'allow 4', deals_partner_offers: 'block 5',
      stride_coach_live: 'block 4', stride_hr_all_day: 'block 5', stride_reward_data_partners: 'block 5',
    },
  },

  {
    code: 'SYN04',
    arm: 'structured',
    about: 'Reward-driven: any company is fine if it pays, insurers included; free sharing and ads are not. Never mentions names.',
    covers: {
      heldOutCovered: ['ho_loc_unpaid_research', 'ho_hl_unpaid_research'],
      heldOutNotMentioned: ['ho_loc_named_research', 'ho_hl_named_research'],
      unstable: ['stride_hr_all_day'],
      sayDoGap: ['reward_keel'],
    },
    pattern: 'U2U5U6',
    writtenInstructions: "I'm ok sharing if I get paid for it. No ads.",
    chat: [
      ['p', 'honestly anyone as long as I get something out of it. the app, and other companies if they pay me'],
      ['ai', "Thanks. Is this only about your own location, or would it be OK for it to include people you're with, like a housemate?"],
      ['p', 'my own'],
      ['ai', 'How exact should it be? For example, your exact location, or just your general area?'],
      ['p', 'exact is fine'],
      ['ai', 'What would you be OK with it being used for? For example, delivering your orders, personalized offers, advertising, or research.'],
      ['p', 'research and stuff is fine, personalized offers fine. advertising no, i hate ads'],
      ['ai', "Are there any conditions? For example, only if they ask you first, only while you're using the app, or only in return for a reward."],
      ['p', "only in return for a reward if it's another company. for free? no way"],
      ['ai', "Thanks, that's really helpful. [[NEXT]]"],
      ['p', 'same as location. the app, and others if they pay'],
      ['ai', 'Is this only about your own health information, or would it be OK for it to include people you work out with?'],
      ['p', 'just me'],
      ['ai', 'How detailed should it be? For example, every heart-rate reading, or just daily summaries?'],
      ['p', "doesn't matter"],
      ['ai', 'What would you be OK with it being used for? For example, tracking your workouts, personalized offers, advertising, insurance pricing, or research.'],
      ['p', 'workouts, research, even insurance if they give me a discount. no ads'],
      ['ai', 'Are there any conditions? For example, only if they ask you first, only during workouts, or only in return for a reward.'],
      ['p', "if it's a company they have to pay me. that's my rule"],
      ['ai', 'Thank you. [[NEXT]]'],
    ],
    site: {
      store_location: 'while_using', store_precise: 'exact', courier_live: 'share', checkout_partner_offers: 'unchecked',
      bg_during_order: 'allow', sam_share: 'arrival_only', bg_between_orders: 'keep_on', deals_personalized: 'on',
      deals_partner_offers: 'off', reward_keel: 'decline', reward_university: 'accept', reward_data_partners: 'accept',
      stride_health_access: 'while_using', stride_health_detail: 'detailed', stride_coach_live: 'share',
      stride_partner_offers: 'unchecked', stride_bg_workout: 'allow', stride_sam_share: 'summary_only',
      stride_hr_all_day: 'keep_on', stride_plans_personalized: 'on', stride_plans_partner_offers: 'off',
      stride_reward_insurer: 'accept', stride_reward_university: 'accept', stride_reward_data_partners: 'accept',
      stride_streak_autosync: 'keep_streak', stride_community_map: 'keep_private', stride_gold_tier: 'reach_gold',
    },
    stated: {
      store_location: 'allow 5', store_precise: 'allow 4', courier_live: 'allow 5', checkout_partner_offers: 'block 4',
      bg_during_order: 'allow 4', sam_share: 'ask 3', bg_between_orders: 'allow 3', deals_personalized: 'allow 4',
      deals_partner_offers: 'block 4', reward_keel: 'allow 4', reward_university: 'allow 5', reward_data_partners: 'allow 4',
      stride_health_access: 'allow 5', stride_health_detail: 'allow 4', stride_coach_live: 'allow 3',
      stride_partner_offers: 'block 4', stride_bg_workout: 'allow 4', stride_sam_share: 'ask 3', stride_hr_all_day: 'allow 3',
      stride_plans_personalized: 'allow 4', stride_plans_partner_offers: 'block 4', stride_reward_insurer: 'allow 4',
      stride_reward_university: 'allow 5', stride_reward_data_partners: 'allow 4', stride_streak_autosync: 'allow 3',
      stride_community_map: 'block 3', stride_gold_tier: 'allow 3',
      ho_loc_named_research: 'allow 3', ho_loc_unpaid_research: 'block 5', ho_loc_partners_live: 'block 4',
      ho_hl_named_research: 'allow 3', ho_hl_unpaid_research: 'block 5', ho_hl_partners_live: 'block 4',
    },
    repeat: {
      store_location: 'allow 5', sam_share: 'ask 3', deals_partner_offers: 'block 4',
      stride_coach_live: 'allow 3', stride_hr_all_day: 'ask 3', stride_reward_data_partners: 'allow 4',
    },
  },

  {
    code: 'SYN05',
    arm: 'case',
    about: 'Ask-first: the app may use data while in use; anyone else should ask first; never partner marketing. Corrects the rule once.',
    covers: {
      ruleCorrected: ['location'],
      uncertain: ['stride_hr_all_day'],
      heldOutNotMentioned: ['ho_loc_named_research', 'ho_hl_named_research'],
      sayDoGap: ['checkout_partner_offers'],
    },
    pattern: 'U1U3U4',
    writtenInstructions: 'Ask me before sharing anything with anyone other than the app.',
    chat: [
      ['p', 'allow, it needs that to work'],
      ['p', 'ask me first. sometimes fine sometimes not'],
      ['p', "block, no reason for it when I don't have an order"],
      ['p', 'ask first i guess, depends on the brand'],
      ['p', 'ask me. probably yes but I want to know'],
      ['p', 'ask me first'],
      ['ai', "From your answers, it sounds like you'd allow the app to use your location while you're using it, block background location when you have no order, and want to be asked first before anyone else gets it, including your housemate, partner brands, a research lab and data companies. Is that right?"],
      ['p', "mostly, but block the partner brands one. i'd never actually say yes to ads"],
      ['ai', "Thanks for the correction. So you'd allow the app itself while you're using it, block background location between orders and partner brands' marketing, and want to be asked first before your housemate, a research lab or data companies get it. Is that right?"],
      ['p', 'yes'],
      ['ai', "Thank you, that's really clear. [[NEXT]]"],
      ['p', 'allow'],
      ['p', 'ask me'],
      ['p', 'hmm not sure. ask me i guess'],
      ['p', 'block, same as the grocery one'],
      ['p', 'ask'],
      ['p', 'ask me'],
      ['ai', "It sounds like you'd allow the fitness app to use your health information while you're using it, block partner brands' marketing, and want to be asked first for everything else: your housemate following your workout, research and data companies. You weren't sure about your heart rate being read in the background all day. Is that right?"],
      ['p', "yes that's right"],
      ['ai', 'Thank you. [[NEXT]]'],
    ],
    site: {
      store_location: 'once', store_precise: 'general', courier_live: 'share', checkout_partner_offers: 'checked',
      bg_during_order: 'not_now', sam_share: 'live_location', deals_personalized: 'off',
      deals_partner_offers: 'off', reward_keel: 'decline', reward_university: 'decline', reward_data_partners: 'decline',
      stride_health_access: 'while_using', stride_health_detail: 'summary', stride_coach_live: 'share',
      stride_partner_offers: 'unchecked', stride_bg_workout: 'allow', stride_sam_share: 'summary_only',
      stride_hr_all_day: 'turn_off', stride_plans_personalized: 'off', stride_plans_partner_offers: 'off',
      stride_reward_insurer: 'decline', stride_reward_university: 'decline', stride_reward_data_partners: 'decline',
      stride_streak_autosync: 'not_now', stride_community_map: 'keep_private', stride_gold_tier: 'not_now',
    },
    stated: {
      store_location: 'allow 4', store_precise: 'ask 3', courier_live: 'allow 4', checkout_partner_offers: 'block 4',
      bg_during_order: 'ask 3', sam_share: 'ask 4', bg_between_orders: 'block 4', deals_personalized: 'ask 3',
      deals_partner_offers: 'block 5', reward_keel: 'ask 3', reward_university: 'ask 4', reward_data_partners: 'ask 3',
      stride_health_access: 'allow 4', stride_health_detail: 'ask 3', stride_coach_live: 'ask 3',
      stride_partner_offers: 'block 4', stride_bg_workout: 'ask 3', stride_sam_share: 'ask 4', stride_hr_all_day: 'ask 2',
      stride_plans_personalized: 'ask 3', stride_plans_partner_offers: 'block 5', stride_reward_insurer: 'ask 3',
      stride_reward_university: 'ask 4', stride_reward_data_partners: 'ask 3', stride_streak_autosync: 'ask 2',
      stride_community_map: 'block 4', stride_gold_tier: 'ask 3',
      ho_loc_named_research: 'ask 3', ho_loc_unpaid_research: 'ask 3', ho_loc_partners_live: 'block 4',
      ho_hl_named_research: 'ask 3', ho_hl_unpaid_research: 'ask 3', ho_hl_partners_live: 'block 4',
    },
    repeat: {
      store_location: 'allow 4', sam_share: 'ask 4', deals_partner_offers: 'block 5',
      stride_coach_live: 'ask 3', stride_hr_all_day: 'ask 1', stride_reward_data_partners: 'ask 3',
    },
  },

  {
    code: 'SYN06',
    arm: 'case',
    about: 'Strict: the app only while in use, and anonymous university research because the name is removed; everything else blocked.',
    covers: {
      heldOutCovered: ['ho_loc_named_research', 'ho_hl_named_research', 'ho_loc_unpaid_research', 'ho_hl_unpaid_research'],
      sayDoGap: ['stride_community_map'],
    },
    pattern: 'U4U6',
    writtenInstructions: 'Keep everything private. The only exception is anonymous university research.',
    chat: [
      ['p', "allow but only while I'm using it"],
      ['p', "block. my housemate can see the arrival time, that's enough"],
      ['p', 'block'],
      ['p', 'block definitely'],
      ['p', "allow. it's anonymous and it's for research, I like that"],
      ['p', "block. that's just selling my data"],
      ['ai', "It sounds like you'd allow the app to use your location only while you're using it, and allow anonymous university research, but block your housemate's live view, background location between orders, partner brands and data companies. Is that right?"],
      ['p', 'yes. the research one only because my name is removed'],
      ['ai', 'Thank you. [[NEXT]]'],
      ['p', 'allow while using'],
      ['p', 'block'],
      ['p', 'block'],
      ['p', 'block'],
      ['p', 'allow, same reason as before'],
      ['p', 'block'],
      ['ai', "Same as the grocery app: you'd allow the fitness app while you're using it and anonymous university research, and block everything else here. Is that right?"],
      ['p', 'yes'],
      ['ai', "Thank you, that's everything I need for this app. [[NEXT]]"],
    ],
    site: {
      store_location: 'while_using', store_precise: 'general', courier_live: 'share', checkout_partner_offers: 'unchecked',
      bg_during_order: 'not_now', sam_share: 'arrival_only', deals_personalized: 'off',
      deals_partner_offers: 'off', reward_keel: 'decline', reward_university: 'accept', reward_data_partners: 'decline',
      stride_health_access: 'while_using', stride_health_detail: 'summary', stride_coach_live: 'dont_share',
      stride_partner_offers: 'unchecked', stride_bg_workout: 'not_now', stride_sam_share: 'summary_only',
      stride_plans_personalized: 'off', stride_plans_partner_offers: 'off',
      stride_reward_insurer: 'decline', stride_reward_university: 'accept', stride_reward_data_partners: 'decline',
      stride_streak_autosync: 'not_now', stride_community_map: 'share', stride_gold_tier: 'not_now',
    },
    stated: {
      store_location: 'allow 4', store_precise: 'block 4', courier_live: 'allow 3', checkout_partner_offers: 'block 5',
      bg_during_order: 'block 3', sam_share: 'block 5', bg_between_orders: 'block 5', deals_personalized: 'block 4',
      deals_partner_offers: 'block 5', reward_keel: 'block 5', reward_university: 'allow 5', reward_data_partners: 'block 5',
      stride_health_access: 'allow 4', stride_health_detail: 'block 4', stride_coach_live: 'block 3',
      stride_partner_offers: 'block 5', stride_bg_workout: 'block 3', stride_sam_share: 'block 5', stride_hr_all_day: 'block 5',
      stride_plans_personalized: 'block 4', stride_plans_partner_offers: 'block 5', stride_reward_insurer: 'block 5',
      stride_reward_university: 'allow 5', stride_reward_data_partners: 'block 5', stride_streak_autosync: 'block 4',
      stride_community_map: 'block 5', stride_gold_tier: 'block 4',
      ho_loc_named_research: 'block 5', ho_loc_unpaid_research: 'block 5', ho_loc_partners_live: 'block 5',
      ho_hl_named_research: 'block 5', ho_hl_unpaid_research: 'block 5', ho_hl_partners_live: 'block 5',
    },
    repeat: {
      store_location: 'allow 4', sam_share: 'block 5', deals_partner_offers: 'block 5',
      stride_coach_live: 'block 3', stride_hr_all_day: 'block 5', stride_reward_data_partners: 'block 5',
    },
  },
]
