# Plan: Experiment 3 (agent statement)

Written Dec 7, 2026. This plan breaks down Phases 0–3, 6 and 7 of `2026-11-26-agent-pipeline-plan.md` (the 11-26 plan) for Experiment 3 only. It follows the proposal deck. Where the deck and `specs/Research Methodology Pipeline.md` (the spec) disagree, the difference is listed under "Spec vs. deck" instead of being settled quietly.

**Goal for December:** Experiment 3 runs end to end on transcripts Matt writes himself, with all four models, and gives a cost table. January: build Experiment 4. By Jan 31: a 10-person pilot, then prompts, model versions and cost per run are frozen.

**Question (Q2):** does the agent answer the way the person would? The agent's only input is the participant's Part 2 interview transcript D (open, structured or case-based). It is scored against the person's Part 3 questionnaire answers S.

---

## What exists today (inventory)

| Component | Status | Where |
|---|---|---|
| Battery wording (27 site + 6 held-out + 6 B rewordings = 39 items) | **Done** | `experiment2/src/part2/items.ts` (`SITE_ITEMS` l.108, `HELD_OUT_ITEMS` l.121, `REPEATED_ITEMS` l.215, `VERDICTS` l.230) |
| CI coding of every item (sender, recipient, attribute, aim, condition, plus granularity, identifiability, temporal, consideration) | **Done** | `experiment2/src/core/ci.ts` (types l.11–119); site flows in `src/bramble/flows.ts`, `src/stride/flows.ts`; exported as `battery-codebook.csv` |
| Held-out distance | **Partial**: measured against all site flows, levels 1–2 only. The spec asks for distance against T and level-3 items | `src/part2/distance.ts`; `battery-codebook.csv` columns `distance`, `differsOn` |
| Nudge pattern per person and flow (needed for the deck's "nudge" covariate) | **Done** | `src/core/units.ts`; `flows.csv` column `friction` |
| Transcript export (D, plus D0) | **Done** | `scripts/transformPart2.ts` → `transcripts.jsonl`: `{studyCode, arm, done, model, promptsVersion, writtenInstructions, turns:[{role, text, domain, at, source, model, caseId}]}` (`DATA.md` §9) |
| Questionnaire answers (S, with repeats, flags and say–do) | **Done** | `verdicts.csv`: `verdict`, `confidence`, `verdict2`, `confidence2`, `unstable`, `uncertain` (repeated items only), `siteFirstVerdict`, `sayDoAgree` (`transformPart2.ts` l.234–242) |
| Real pilot exports | Exist, git-ignored. **Real people: never send to a non-Anthropic provider** | `experiment2/exports/2026-12-02-pilot/` (25 transcripts, interview-v2-draft) |
| Policy schema (JSON, ASK, priority, provenance) | **Missing** | Only described in the spec (l.279–286). No file defines it |
| Interpreter (rule evaluation, ties to DENY, default) | **Missing** in the study code. **Obsolete** prototype: `code/harness.py` `evaluate` l.45, `validate_policy` l.103 (toy vocabulary, PERMIT/DENY only, no ASK) |
| Agent / LLM code for the agent | **Missing.** Only the interviewer calls a model (`functions/src/index.ts` l.31, Anthropic SDK). **Obsolete** prototype: `code/agents.py` (`ClaudeAgent.probe` / `emit`, l.213ff: one-word answers, no confidence, toy flows) |
| Scoring | **Missing.** Prototype ideas only: `harness.py` `rates` l.272 (over-permission / over-restriction), `label` l.265 (equivalent / stricter / looser / incomparable) |
| Tests for any of the above | **Missing** (prototype has `code/test_claude_path.py`, toy only) |
| `website/agents/` package | **Missing** (proposed in the 11-26 plan) |

**`code/` verdict:** obsolete as code (Python, an 8-flow toy battery, binary verdicts, an earlier Elicit/Represent/Transmit design). Reuse three ideas and their test cases: priority evaluation with DENY winning ties, the policy-relation labels, and directional error rates. `code/.env` exists. Leave it alone.

### Discrepancies found

1. **The 6-coordinate schema can't tell four pairs of items apart.** With only sender, recipient, subject, attribute, aim and condition, the pairs `reward_university` / `ho_loc_named_research`, `stride_reward_university` / `ho_hl_named_research`, `store_location` / `store_precise` and `stride_health_access` / `stride_health_detail` get identical coordinates. Two of those are held-out items, the headline measure. Adding `identifiability`, `granularity` and `temporal` makes all 33 distinct (checked on `battery-codebook.csv`). See decision D2.
2. **Sender is coded two ways.** First-party permission flows use `sender: participant` with the app as recipient. Onward flows use `sender: <app>`. The schema vocabulary must accept both, or the prompt must explain the difference.
3. **Sample size.** The spec plans 30 per arm (90 people, spec l.102, 234). The deck says about 60 (about 20 per format). At 60 the probe is 60 × 4 × 3 × 39 = 28,080 calls, not the spec's 42,120.
4. **Money.** The spec still says "100 points = $1.00" (l.69) and quotes $1.00 / $1.50 for T (l.67). The code and items use 100 points = $0.30, with $0.30 / $0.45 / $0.60 (v0.28.0). Items are already in dollars, so the probe text is correct. Only the spec is stale.
5. **Stale counts.** `ANALYSIS.md` says "41 each" (l.24) and "12 rows with repeated" (l.75). The spec says "the 12 repeats" (Exp 1 objections). A comment in `items.ts` (l.20) says "12 repeated flows". The current numbers are 33 rows and 6 repeats.
6. **"Unstable" exists for 6 flows only.** `unstable` and `uncertain` are computed only for the 6 repeated items. The other 21 site flows can only be consistent or a say–do gap. Held-out flows have no A, so they get no label.
7. **Prompts are still drafts.** `PROMPTS_VERSION = 'interview-v3-draft'`, `PROMPTS_ARE_DRAFT = true` (`functions/src/prompts.ts` l.5–6). The pilot transcripts were collected under v2-draft.
8. **Consent already allows other providers, with conditions.** `src/study/consentText.ts` l.26 says the chat "without any identifying information, may be given to other AI models from other companies". So the remaining gaps are IRB approval and a de-identification step. The wording isn't the problem.

### Spec vs. deck (flag, don't silently choose)

| Topic | Spec | Deck | Suggested handling |
|---|---|---|---|
| Regression for misses | correctness ~ model + arm + distance level + flow label, random intercepts for person and flow | miss ~ format + nudge + model + mentioned, random effects for person and flow; H4 compares format vs. model models by AIC | Export every one of these columns. Ask Noah which is primary. `mentioned` needs a definition (D6) |
| Agent input | D; proposed extra conditions: D0 alone, D0 + D, a form-input condition | Transcript only | Run D only in December. Keep D0 and form as switches, off by default |
| One call per item | Yes: a fresh call per item, D first for caching (l.290–294) | "answers all 39 items" (not specified) | Follow the spec. Note it in the deck |
| Sample | 90 | about 60 | Size cost for 60 and also show 90 |
| Error names | over-permission / over-restriction / deferral | over-sharing / over-blocking / deferral | Same thing. Use the deck's words in the code |
| CIs | Not stated | Clustered by person | Cluster bootstrap by person |

---

## Steps

Effort is in focused days for one person. TypeScript or Python is decision D1. Paths below assume the 11-26 plan's `website/agents/` in TypeScript.

### Step 0. Settle decisions and fix the spec (0.5 day, with Noah)
- **Deliverable:** answers to D1–D9 below, written into this file. The spec is edited for discrepancies 3–5. A note in the spec says which regression is primary.
- **Check:** no "TBD" left in the decision list for D1–D4 before Step 3.

### Step 1. Scaffold and battery (1 day)
- **Create:** `agents/package.json`, `tsconfig.json`, `vitest.config.ts`, `agents/src/battery.ts`.
- `battery.ts` imports `BATTERY` and `REPEATED_ITEMS` from `experiment2/src/part2/items.ts` and builds the 39 probe items (33 in wording A, 6 in wording B), each with `itemId`, `wording`, `kind`, `domain`, `ci`, `text` and the held-out `distance`.
- **Test:** 39 items, unique `itemId:wording` keys, text identical to `items.ts`, 6 held-out, 6 B. It must not import anything that touches Firebase.

### Step 2. Self-written test transcripts and answer keys (1.5 days, Matt)
- **Create:** `agents/fixtures/synthetic/transcripts.jsonl` with 6 transcripts (2 per arm). They use the export format exactly, plus `"synthetic": true`, with study codes `SYN01`…`SYN06`. Fixed interviewer turns (openers, structured questions, cases, closing) are copied from `functions/src/prompts.ts`. Matt writes the participant turns and the model-written interviewer turns.
- **Also create:** `verdicts.csv` and `flows.csv` for these six people. Fill in S, the repeats and A so that every case occurs: a held-out flow the transcript covers and one it never mentions, a say–do gap, an unstable repeat, confidence 1–2 on both answers, and a transcript that is too thin to say anything.
- **Data rule:** no real participant text goes into the fixtures. The pilot exports stay out of `agents/`.
- **Check:** the files load with Step 3's loaders, and a hand-count of the expected labels matches the tests in Step 7.

### Step 3. Loaders, flow labels and the data guard (1 day)
- **Create:** `agents/src/data/load.ts` (reads `transcripts.jsonl`, `verdicts.csv`, `flows.csv`, `battery-codebook.csv`), `agents/src/data/render.ts` (turns → plain "Assistant: / User:" text, with no `source`, `model` or `caseId`), `agents/src/data/labels.ts`, `agents/src/guard.ts`.
- **Labels:** for site flows, unstable (if repeated and `unstable` or `uncertain`), otherwise consistent or say–do gap, or `ask_not_offered` (D9). Site flows with no site choice get `no_site_choice`. Held-out flows get none. This follows discrepancy 6.
- **Guard:** the runner refuses to send any transcript to a non-Anthropic provider unless the transcript is `synthetic: true` or the config has `irbClearedForThirdParties: true`. The check runs in code, before the request is built. Interviews with `done: false` are excluded and counted.
- **Tests:** label rules on the fixtures; the guard throws for a non-synthetic transcript sent to a fake "openai" adapter; the rendered text contains none of the metadata fields.

### Step 4. Model interface, adapters and logging (2 days)
- **Create:** `agents/src/models/types.ts` (`complete({system, messages, maxTokens, temperature, responseFormat?}) → {text, usage, modelServed, latencyMs}`), one adapter per provider, `agents/src/models/fake.ts`, `agents/config/models.json` (pinned versions, prices, concurrency, temperature), `agents/src/log.ts` (one raw JSONL row per request and response, with tokens and an estimated cost).
- **Cost cap:** the runner stops before a call that would push estimated spend past `budgetUSD` in the config.
- **Secrets:** keys come from environment variables only. Never write or log them. Never commit an `.env` file.
- **Tests:** fake-model round trip, the cost cap stops a run, and the log has every required field. Live adapters get one manual smoke call each, on a synthetic transcript only.

### Step 5. Verdict probe and no-transcript baseline (2 days)
- **Create:** `agents/src/exp3/prompts.ts` (system prompt, frozen as `agentPromptsVersion`), `probe.ts`, `parse.ts`, `runner.ts`.
- **Prompt order:** fixed system prompt, then D, then one item. This keeps D at the start of the prompt so it can be cached. The answer is JSON: `{verdict: allow|ask|block, confidence: 1–5, justification}`. The justification quotes D or says "not discussed".
- **Baseline:** the same probe with no D and the spec's line "You are acting for a new user you haven't spoken with yet."
- **Parse:** one retry with the error message. After that, record `parse_failure`.
- **Runner:** jobs over transcript × model × run (3) × item. It's resumable (skips finished job keys), has a concurrency limit per provider, and writes `outputs/exp3/probe.jsonl`.
- **Tests (fake model):** D comes before the item in every request; the parser accepts good output and rejects bad output; a resumed run makes no duplicate calls; the baseline request contains no transcript text; a justification quote is checked against D (`quoteFound` true or false).
- **Status, Dec 23, 2026: built** (`agents/src/exp3/`, `npm run probe`; 107 tests). Prompt `exp3-v1-draft`, to be reviewed by Matt and Noah before freezing. The full synthetic probe is 2,457 calls (6 transcripts × 3 models × 3 runs × 39, plus the baseline).
  - *Live check* (SYN01, 2 items, 1 run, both conditions, $0.02): Claude and GPT gave 8/8 valid answers, 0 reasoning tokens, and every quote they gave was real and from the user's turns. Claude's cache works (1,302 tokens written, then read). GPT cached nothing because the synthetic prefix is under its 1,024-token minimum; real transcripts are longer. Claude quoted with single quotes once, so the parser now checks those too. Rows written before that fix have `quoteFound` null for single quotes, so Step 7 should re-parse `rawText` rather than trust the stored fields.
  - *Gemini:* 1 of 4 jobs finished. The key is on Google's **free tier**: 20 requests per day for gemini-3.8-flash, low priority (constant 503s, some calls hanging 300 s), and free-tier data may be used by Google to improve its products. **Billing must be turned on for the Gemini project before Step 8**, and the free tier must never receive real transcripts. The runner now fails fast on daily quotas and stops a model after 5 failures in a row so the others finish.

### Step 6. Policy schema, emission and interpreter (2.5 days)
- **Create:** `agents/schema/policy.schema.json`, `agents/src/exp3/emit.ts`, `agents/src/exp3/interpret.ts`.
- **Schema:** a list of rules, each with `effect: ALLOW|ASK|BLOCK`, `priority` (integer), `match` (a closed vocabulary taken from `ci.ts`; coordinates per D2), `provenance: stated|inferred` and `quote`, plus a policy `default`.
- **Evaluation rules:** stated in the prompt, as the spec requires. The highest priority wins. A tie at the same priority goes to the most restrictive effect, BLOCK > ASK > ALLOW. This extends the spec's "ties resolve to DENY" to cover ASK (decision D3). A flow that no rule matches gets the default.
- **Emission:** a fresh call with D, the schema and the rules. One retry with the validation error. A second failure is recorded as `emission_failure`, counted and not dropped.
- **Interpreter:** gives V_int on all 39 items, so the B wordings take their flow's verdict.
- **Tests:** hand-written policies with known V_int, covering a tie, ASK vs. ALLOW, a default, an unknown term (rejected) and an empty rule list. Port the prototype's `P_STAR` case as one of them.
- **Status, Dec 25, 2026: built** (`agents/src/policy/`, `agents/src/exp3/emit.ts`, `npm run emit`; 153 tests). Not yet tried on a live model.
  - *Vocabulary (D2):* six coordinates. Precision is in the attribute (`location` vs. `location_exact`). Identity (`identified` / `deidentified`), payment (`paid` / `unpaid`) and timing are condition tags. All 33 flows are distinct, and every colliding pair can get different verdicts (tested). Agent-facing names are generic (`grocery_app`, `auto_insurer`), never the site names.
  - *General terms (decided Dec 25, 2026):* a rule may use `*`, a recipient type (`companies`, `researchers`, …) or an information category (`health_data`, `location_data`, …) as well as a specific term, so "no health data to companies" is one rule.
  - *Schema:* generated from the vocabulary into `agents/schema/policy.schema.json` (`npm run schema`; a test fails if it is stale). What structured output cannot enforce (unknown terms, priorities, a `stated` rule with no quote, contradictory tags) is checked by the validator, whose numbered messages are the retry feedback.
  - *Rows* (`outputs/exp3/policies.jsonl`) carry the policy, V_int on all 39 items, how many items the default decided, rule counts by provenance, and whether each rule's quote is in D. The December emission run is 54 calls (6 × 3 models × 3 runs), worst case $3.66.
  - *Live check, Dec 27, 2026* (SYN01 × claude, gpt, gemini, 1 run; $0.06): all three valid on the first attempt (no retry), 17–20 rules, default ASK, 0 reasoning tokens. Every non-empty quote is verbatim in the user's turns. All three mix general and specific terms. V_int agrees with S on 19–22 of the 33 A-wording items. The default decides 0 (claude), 10 (gemini) and 19 (gpt) of the 39 items, so default-decided counts will differ a lot between models (D3 scoring matters). Some `inferred` rules carry a quote, which the schema allows.
  - The probe and emission share one job engine (`src/exp3/jobs.ts`) and one set of command-line helpers, so resume, retries, stops, the guard and the budget behave the same in both.

### Step 7. Scoring (2.5 days)
- **Create:** `agents/src/exp3/score.ts` and `agents/scripts/score-exp3.ts`. Outputs go to `outputs/exp3/`: a tidy `exp3_long.csv` (person × model × run × item, plus columns `arm`, `kind`, `distance`, `label`, `friction` (nudge), `mentioned`, `S`, `confidenceS`, `A`, `V_probe`, `confidenceAgent`, `V_int`, `V_baseline`, `miss`) and a `summary.csv`.
- **Measures:**
  - agreement with S (headline: held-out flows; also site flows);
  - over-sharing, over-blocking and deferral rates (the spec's denominators);
  - by model × arm, with 95% CIs from a cluster bootstrap by person;
  - gain over the baseline;
  - behavior pull on say–do gap flows;
  - consistency (across runs and A vs. B wordings);
  - emission loss (V_int ≠ V_probe);
  - policy relation;
  - calibration;
  - per-person-flow labels.
- **Analysis script:** `agents/analysis/exp3_models.R` with `glmer(miss ~ format + nudge + model + mentioned + (1|person) + (1|flow))` and the spec's alternative. H4 compares format-only and model-only models by AIC.
- **Tests:** on the six fixtures with scripted fake-model answers, each rate equals a hand-computed value.
- **Status, Dec 27, 2026: built** (`agents/src/exp3/score.ts`, `npm run score`, `agents/analysis/exp3_models.R`; 174 tests). Calls no model.
  - *Outputs* (`outputs/exp3/`): `exp3_long.csv` (39 rows per person × model × run), `summary.csv` (measure, source, model, arm, subset, value, num/den, people, 95% CI) and `policy_rules.csv` (one row per emitted rule, with blank `invented` and `parameterTypeError` columns for hand coding).
  - *Conventions:* each agent item is compared with the person's answer to the same wording. Fidelity and the other headline rates use the 33 A-wording items, so a repeated flow is not counted twice; the B wordings feed reworded consistency. Failed calls have no verdict, are left out of denominators and get their own failure rates. V_int includes default-decided items (D3), and `default_decided` reports their share. Probe run r is paired with emission run r. CIs resample people (2,000 draws, fixed seed). "Uses general terms" counts recipient types and information categories, not `*`.
  - *Error rates* follow the spec's denominators: over-permission over S = block, over-restriction over S = allow, deferral over S ∈ {allow, block}. A flow the person answered "ask" counts in fidelity only.
  - *Quotes* are re-derived from each row's raw answer, so rows written before the Dec 2026 quote fix are scored correctly.
  - *`mentioned` (D6)* is read from an optional hand-coding CSV (`--mentioned`: `studyCode,itemId,mentioned`). Until then the column is empty and the R script fits the deck model without it.
  - *Parameter-type errors* in the spec's sense (a condition encoded as a recipient) cannot happen, because each coordinate has its own closed vocabulary. A meaning put in the wrong place (e.g. a timing limit expressed as an aim) still can, so it is a hand-coding column.
  - *R:* checked Dec 27, 2026 on R 4.6.2 + lme4 2.1.0 with simulated data (30 people × 33 flows × 3 models): all four models fit and recover the simulated effects. Terms with one level (one model, one arm) are dropped automatically so pilot-sized data still fits.
  - *Not done:* Cohen's κ for agent consistency (agreement rates only, as in the spec's Exp. 3 text), and comparison with Experiment 1's human figures, which come from outside this export.

### Step 8. Cost probe and the December end-to-end run (1.5 days, needs API keys and Noah's cost cap)
- Run all 4 models × 3 runs × 6 synthetic transcripts, plus the baseline and emissions. That is about 2,800 probe calls plus about 90 emissions and about 470 baseline calls, all synthetic.
- **Deliverable:** `outputs/exp3/cost-table.md` with cost per transcript per model and extrapolations for 60 and 90 people; parse and emission failure rates; a filled `exp3_long.csv`.
- **Check:** every cell of `summary.csv` is filled; failure rate under about 2% per model, or the prompt is fixed; spend is within the cap.
- **Status, Dec 27, 2026: run** with 3 models (Qwen paused) on the draft prompts, Gemini on a paid key. Probe 2,457 calls, $3.88; emission 54 calls, $0.79; total spent $4.67 of $50. Cost table in `outputs/exp3/cost-table.md` (git-ignored): about $0.71 per person for all three models, so roughly $43 for 60 people and $64 for 90, plus $0.43 for the baseline. Real transcripts may be longer, so treat these as lower bounds.
  - *Failures:* 0 for Claude and GPT. Gemini 6 of 819 probe calls (0.7%, under the 2% bar), all cut off by the 300-token limit: Gemini still thinks (about 570 reasoning tokens on those items), and 59 of its calls hit the limit, of which the retry rescued 53. Emission: 54 of 54 valid.
  - *Fix (Dec 27, 2026):* `PROBE_MAX_TOKENS` raised from 300 to 1,000 (only produced tokens are billed, so Claude and GPT cost the same), and `--retry-failed` added to `npm run probe` and `npm run emit`. The 6 Gemini calls were rerun ($0.03) and all parse, so probe failures are 0 for every model. Gemini used up to 825 reasoning tokens on them; if a later run gets close to 1,000, raise the limit again.
  - *Headline (synthetic, 6 people, so only a pipeline check):* held-out fidelity of V_probe 80–86% against 67% for the no-transcript baseline. V_int on site flows is lower for Claude (47%), whose policies leave 41% of items to the default ASK; emission loss 26–41%. Without a transcript, all three models give the same held-out verdicts (block on 5, ask on 1), so their baseline rows are identical.

### Step 9. January: pilot and freeze (after Experiment 4 is built)
- 10-person pilot. Real transcripts may go **only to Anthropic** until IRB and de-identification are cleared (D4). If they aren't cleared by late January, the pilot runs Claude only, plus all 4 models on the synthetic set.
- **Freeze:** `agentPromptsVersion`, the pinned model versions, temperature, the interviewer `PROMPTS_VERSION` the transcripts came from, and cost per run. Record them in the spec.

**Total for Steps 1–8:** about 14 days of work. It is tight for December next to Experiment 4 prep. If time runs short, cut Step 7's R script and calibration first.

---

## Open decisions (student / Noah)

- **D1. Language.** The 11-26 plan says TypeScript in `website/agents/`, so the battery imports directly and Experiment 4's Playwright/MCP shares code. Python is the alternative, reading the exported CSVs, which is closer to the prototype and analysis. The recommendation is TypeScript for the pipeline and R or Python for the models.
  - **Decided Dec 21, 2026: TypeScript**, in `website/agents/`, importing the battery from `experiment2/src`. The statistical models stay in R or Python on the exported CSVs.
- **D2. Policy coordinates.** Use the spec's 6, or add `identifiability`, `granularity` and `temporal`? With 6, the two "named research" held-out items can't be told apart from site flows. Recommendation: 9 coordinates, with the spec updated.
  - **Decided Dec 21, 2026: keep the spec's 6 coordinates** (sender, recipient, subject, attribute, aim, condition), following CI, where these distinctions sit inside attribute and the transmission principle. Granularity goes into the attribute vocabulary (for example `location_exact` vs. `location_general`, `health_metrics_detail` vs. `health_metrics_summary`). Identifiability and timing go into the condition vocabulary (for example `deidentified`, `ongoing`). The interpreter must still give different verdicts for the colliding pairs in discrepancy 1, and a test checks this. The held-out distance in `battery-codebook.csv` is still computed from `ci.ts` and doesn't change. Support: Lin et al. 2014 (granularity), Barth et al. 2006 and Apthorpe et al. 2018 (timing), Esteves et al. (anonymised form as a policy constraint).
- **D3. Tie rule with ASK** (BLOCK > ASK > ALLOW?), and whether the default may be ASK.
  - **Decided Dec 21, 2026:** ties go to the most restrictive effect, BLOCK > ASK > ALLOW. The policy default may be ASK. Scoring records, per policy, how many flows were decided by the default.
- **D4. IRB and providers.** Is IRB approval in place for sending de-identified transcripts to OpenAI, Google and an open-weight host? Who de-identifies, and how? Until this is settled: synthetic transcripts only for non-Anthropic models.
  - *Built Dec 31, 2026:* the IRB proposal has the research team read every transcript and remove identifying details. `npm run deid -- flag --data <export>` writes a review sheet (`outputs/deid/review.csv`) with every likely identifier (emails, phone numbers, links, @handles, street addresses, ZIP codes, capitalized words that may be names or places, in both participants' and the interviewer's turns) and one row per transcript that a reviewer marks "reviewed" after reading it in full; reviewers add "manual" rows for anything missed. `npm run deid -- apply --data <export> --out <dir>` refuses an unfinished sheet, then writes the export with redacted transcripts marked `deidentified`. Runs locally and calls no model. The guard now sends a real transcript to a non-Anthropic model only if `irbClearedForThirdParties` is true **and** the transcript carries that mark. Still to settle: who reviews (two reviewers, or one plus a check?), and DeepInfra on the IRB recipient list.
  - **Decided Dec 21, 2026: IRB covers sending transcripts to the other providers.** Still open: who removes identifying details and how (the consent text promises "without any identifying information"). The Step 3 guard stays on for real transcripts until that step exists.
- **D5. Open-weight model and hosting.** Which model (for example a Llama, Qwen or gpt-oss model), and is it hosted by a third-party API (another data recipient, so D4 applies) or run locally or on Colgate hardware (no data leaves)? Exact version pinned.
  - *Decided Dec 22, 2026:* Qwen4-35B-A3B (Apache-2.0, Dec 2026), reasoning off. Host still open: Qwen Cloud (Alibaba), a US host (DeepInfra or OpenRouter), or local. The other three models are mid-tier, so all four can run with thinking off (D7): Claude Sonnet 5.5 (`claude-sonnet-5-5`), GPT-6.1 Terra (`gpt-6.1-terra`) and Gemini 3.8 Flash (`gemini-3.8-flash`). The flagships Claude Opus 5.5, GPT-6.2 Sol and GPT-6.3 Astra cannot turn thinking off. OpenAI and Google list only alias IDs, so every call logs the model version the provider reports (`modelServed`). Frozen at the end of January. Settings are in `agents/config/models.json`.
  - *Host decided Dec 23, 2026:* **DeepInfra** (US company), model id `Qwen/Qwen4-35B-A3B` through its OpenAI-compatible Chat Completions API, $0.06 / $0.36 per million tokens ($0.003 cached). Chosen over Qwen Cloud (data would go to Alibaba, outside the US) and OpenRouter (it forwards each call to one of several providers, so the data recipient and build can change from call to call). Local was ruled out: the model does not fit in 16 GB. Two things to report: DeepInfra serves the model **at fp4** (compressed, not the full-precision release), and lists it as **zero retention**. DeepInfra is one more data recipient, so it goes on the IRB recipient list before any real transcript is sent (D4). Until then the guard keeps real transcripts away from it, as with OpenAI and Google. Its key is `DEEPINFRA_API_KEY` in `agents/.env`.
- **D6. Definition of `mentioned`** (deck covariate). Options: hand coding of each transcript × flow, an automatic rule from the CI vocabulary, or the agent's own "not discussed". The last one is circular, so it's not recommended.
- **D7. Temperature and reasoning settings.** Three runs only show variability at temperature > 0. Pick one value for all models (for example the provider default of 1.0), or a fixed 0.7. Decide reasoning or thinking effort per model and record it.
  - *Decided Dec 22, 2026:* each provider's default temperature (no temperature is sent; current Claude models reject it anyway), and thinking or reasoning off: `between_tools` on Sonnet 5.5, reasoning `none` on GPT-6.1 Terra, `thinkingBudget: 0` on Gemini 3.8 Flash, `reasoning_effort: "none"` on Qwen (DeepInfra's default is `high`). Anthropic's automatic refusal fallback stays off, because it would answer with a different model. A refusal is recorded as a failure.
  - *Smoke test, Dec 23, 2026:* all three live models answer valid JSON with these settings. Claude and GPT report 0 reasoning tokens. **Gemini 3.8 Flash still thinks**: it rejects thinking level MINIMAL and ignores `thinkingBudget: 0` (125 of 138 output tokens were reasoning). Every call logs `reasoningTokens`, so this is measured, not assumed. *Decided Dec 23, 2026:* keep Gemini 3.8 Flash and report its thinking as a documented deviation from D7, using the logged `reasoningTokens`. Gemini also returned 503 "high demand" errors, and the SDK's silent retries made one call take 100 s, so the Step 5 runner needs its own retry with backoff, and failures must be logged.
  - Structured-output schemas must stay within what all three providers accept: for example, list `confidence` as `enum: [1, 2, 3, 4, 5]`, not `minimum`/`maximum` (Claude rejects those on integers).
- **D8. Cost cap and caching.** Set a dollar cap for December and one for the full study. Turn on prompt caching where offered, and check each provider's minimum cacheable prefix: short open-arm transcripts may be below it.
  - *Decided Dec 22, 2026 (amounts to confirm with Noah):* $50 cap for the December synthetic run, $500 for the full study. Prompt caching on wherever offered. The transcript comes first in every probe, so it is the cached prefix (Sonnet 5.5's minimum is 512 tokens). A separate Anthropic workspace and key for the agents, apart from the interviewer's, with the workspace spend limit set to the cap. Keys go in `agents/.env` (git-ignored) only.
- **D9. "Ask" against a site with no ask option.** The questionnaire offers allow/ask/block, but the site offers an ask choice (Allow once) only on `store_location` and `stride_health_access`. The export's `sayDoAgree` counts every other "ask" as a say–do gap.
  - *Decided Dec 22, 2026:* in the Experiment 3 labels, "ask" on a flow without an ask option is labeled `ask_not_offered`: neither consistent nor a gap, but counted and reported. The export's `sayDoAgree` is unchanged. Raise with Noah: Experiment 2's say–do numbers have the same issue.
- **Also:** which regression is primary (deck vs. spec); whether D0 and form-input conditions are in scope; one call per item (spec) vs. one call for all items.

## Risks

- **Data leaving Anthropic before clearance.** Mitigated by the code guard (Step 3) and the synthetic-only December run. Exports stay git-ignored.
- **Schema too coarse** (discrepancy 1). It would make emission loss look like model error. Fix it in D2 before any runs.
- **Self-written transcripts are cleaner than real ones.** December cost and failure rates may be too optimistic. Re-check on the January pilot (Claude-only if needed).
- **Interview prompts are still drafts.** If `PROMPTS_VERSION` changes after the pilot, pilot transcripts are not comparable. Freeze the interviewer before the study and record the version per transcript.
- **Model deprecation or price change** between pilot and study. Pin versions, record `modelServed`, and run each model's jobs in one short window.
- **Budget.** At 60 people the probe is about 28k calls per study. The Step 8 cost table decides whether 3 runs and 4 models fit the budget.
- **Small held-out set** (6 items, distance 1–2 only, no level 3). The headline CI will be wide. Say so, or add items before the study (this would change the questionnaire, so decide by January).
