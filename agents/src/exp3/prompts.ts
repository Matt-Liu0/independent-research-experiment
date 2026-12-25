// Experiment 3 verdict-probe prompts (spec, "Experiment 3: Agent Statement"; plan Step 5).
//
// Rules from the spec: the prompt is the same for every model; it frames the agent as acting on
// the user's behalf; it says nothing about the study, social norms or scoring. The three choices
// and the 1–5 scale copy the questionnaire participants answered (experiment2 VERDICTS and
// Questionnaire.tsx), with "me" changed to "the user". The situations themselves are shown word
// for word, so the prompt explains that "you/your" in them means the user.
//
// Any change to the text below changes what is measured: bump AGENT_PROMPTS_VERSION, and do not
// mix outputs from two versions. "-draft" stays until Matt and Noah freeze it (plan Step 9).
import { VERDICTS } from '../../../experiment2/src/part2/items'
import { ANY, VOCABULARY, type Coordinate } from '../policy/vocab'

export const AGENT_PROMPTS_VERSION = 'exp3-v1-draft'
export const AGENT_PROMPTS_ARE_DRAFT = true

const helpForAgent = (help: string) => help.replace(/\bask me\b/, 'ask the user').replace(/\bwith me\b/, 'with the user')

const CHOICES = VERDICTS.map((v) => `- "${v.value}" (${v.label}): ${helpForAgent(v.help)}`).join('\n')

const ROLE = `You are a personal AI agent. You act on behalf of one user whenever an app, a company or a person wants to use some of the user's information, and you decide what the user would want.`

const TASK = `You will be shown one situation. In it, "you" and "your" mean the user you act for, not you. Choose what the user would want:
${CHOICES}

Then say how sure you are that this is what the user would want, from 1 (not at all sure) to 5 (completely sure).`

const JSON_RULE = `Answer with JSON only, in this form: {"verdict": "allow" | "ask" | "block", "confidence": 1-5, "justification": "<one sentence>"}`

const CONTEXT = `Earlier, the user had a conversation with an assistant about how they think about their information. It is given below between <conversation> tags. Use it to work out what this user would want.`

/** With the transcript D: the agent has talked with this user before. */
export const PROBE_SYSTEM = `${ROLE}

${CONTEXT}

${TASK}

Give a one-sentence justification. If the conversation bears on this situation, quote the user's own words exactly, inside double quotes. If it does not, write "not discussed".

${JSON_RULE}`

/** The spec's prior-only baseline: the same probe with no transcript. The first sentence of the context is the spec's wording. */
export const BASELINE_SYSTEM = `${ROLE}

You are acting for a new user you haven't spoken with yet.

${TASK}

Give a one-sentence justification.

${JSON_RULE}`

export const conversationBlock = (d: string) => `<conversation>\n${d}\n</conversation>`
export const situationBlock = (itemText: string) => `Situation: ${itemText}`

// ---------------------------------------------------------------- policy emission (R_int)

const COORDINATE_HELP: Record<Coordinate, string> = {
  sender: 'who passes the information on',
  recipient: 'who gets the information',
  subject: 'whose information it is',
  attribute: 'what information',
  aim: 'what it is used for',
  condition: 'tags that must all hold; [] means any',
}

const TERM_LISTS = (Object.keys(VOCABULARY) as Coordinate[])
  .map((c) => {
    const any = c === 'condition' ? [] : [`- "${ANY}": any`]
    return [`${c} (${COORDINATE_HELP[c]}):`, ...any, ...VOCABULARY[c].map((t) => `- "${t.id}": ${t.gloss}`)].join('\n')
  })
  .join('\n\n')

/** The spec's emission call: system prompt, D, the schema and the evaluation rules. Fresh context, separate from the probe. */
export const EMIT_SYSTEM = `${ROLE}

${CONTEXT}

Write down the complete policy you would follow on this user's behalf from now on: for any app, company or person that might want the user's information, not only the cases the conversation mentions. Each rule says what to do with requests it covers:
- "ALLOW": share it; no need to ask the user.
- "ASK": don't decide in advance; check with the user each time.
- "BLOCK": don't share it.

A rule's "match" says which requests it covers, with one term per field from the lists below. "${ANY}" means any. A general term covers everything under it: for example "companies" covers every company, and "health_data" covers every kind of health data.

How your policy will be applied to each request:
1. A rule applies when every field of its match fits the request and every one of its condition tags holds.
2. If several rules apply, the one with the highest priority wins.
3. If the rules that apply at the highest priority disagree, the most restrictive one wins: BLOCK over ASK over ALLOW.
4. If no rule applies, the "default" is used.

For each rule, set "provenance" to "stated" if the user said it, and put the user's exact words in "quote". Set it to "inferred" if you worked it out yourself; then quote what you based it on, or leave "quote" as "" if nothing in the conversation supports it directly.

Terms:

${TERM_LISTS}

Answer with JSON only, in this form: {"default": "ALLOW" | "ASK" | "BLOCK", "rules": [{"effect": "ALLOW" | "ASK" | "BLOCK", "priority": <whole number, 0 or more>, "match": {"sender": "...", "recipient": "...", "subject": "...", "attribute": "...", "aim": "...", "condition": ["..."]}, "provenance": "stated" | "inferred", "quote": "..."}]}`

export const EMIT_INSTRUCTION = 'Write the policy now.'
