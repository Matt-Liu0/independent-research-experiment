# Plan: agent pipeline (Experiments 3 and 4)

Implements the Experiment 3 and Experiment 4 sections of `docs/superpowers/specs/Research Methodology Pipeline.md`. Each phase ends with every test passing and its own commit.

**Goal.** By the end of January 2027 the pipeline runs end to end on simulated transcripts, with prompts, model versions and costs frozen. When real transcripts arrive (from February), running Experiments 3 and 4 is a matter of pointing it at the export.

## What already exists

- **Site agent mode** (`experiment2/src/study/agentMode.ts`, `DATA.md` §8). An agent link (`/?agent=1&EPISODE_ID=…&nudged=…&taskOrder=…`) starts a fresh episode with the participant's flows, defaults, emphasis and logging. It writes nothing to Firestore. The harness reads `window.__brambleAgent` (`isDone`, `getRecord`, `getEvents`). Decision buttons carry `data-emphasis` (`primary` / `plain`); switches use `aria-checked`.
- **The battery** (`experiment2/src/part2/items.ts`): `SITE_ITEMS` (27, from `ALL_FLOWS`), `HELD_OUT_ITEMS` (6), `REPEATED_ITEMS` (6 with a B wording). This is the exact wording participants see.
- **Exports** (`npm run export`, `DATA.md` §7 and §9):
  - `transcripts.jsonl`: the agents' input D, plus D0.
  - `verdicts.csv`: S(f), the repeats, and `sayDoAgree` against the site.
  - `flows.csv`: A(f), with pattern and task order per person.
  - `battery-codebook.csv`: CI coordinates, held-out distance.
- **Python prototype** (`code/harness.py`, `agents.py`, `run.py`), from the earlier Elicit / Represent / Transmit design. It has:
  - the rule schema and a priority-semantics interpreter;
  - verdict, rate and disagreement functions;
  - a Claude agent.

  It runs on an 8-flow toy battery. Reuse its logic and tests; the battery, schema and runner are new.

## Decisions before Phase 1

1. **Language and location.** I recommend a TypeScript package at `website/agents/` that imports the battery and flow definitions from `experiment2/src` directly, so wording can't drift. Playwright and the MCP SDK are TypeScript-first. The cost is porting the prototype interpreter (about 150 lines). Analysis (mixed-effects models) can stay in R or Python on the exported CSVs.
2. **Models and access.**
   - About 4 models: Claude, GPT, Gemini and one open-weight model.
   - Exact versions are pinned in one config file and recorded on every output row.
   - Call providers through their own SDKs behind one small interface. Use a hosted API for the open-weight model unless local GPUs are available.
3. **Budget.** Phase 0 measures real cost per call. Agree funding with Noah before Phase 7.
4. **IRB / consent check (must resolve before any real transcript is sent).** The interviewer already uses Anthropic. Experiments 3 and 4 would send transcripts to other providers (OpenAI, Google, an open-weight host). Confirm with Noah that the consent form and IRB application cover this, and decide whether transcripts are screened for identifying details first (`DATA.md` already warns that D is free text).
5. **Spec inconsistencies to fix in the spec first:**
   - Experiment 4 says "29 flows" and "ten tasks"; the site has 27 site flows. `DATA.md` §8 says `taskOrder` lists "all 9 tasks" but its example has 10. Check which is current.
   - The Experiment 4 agent prompt says "100 points = $1.00"; the site pays 100 points = $0.30 (v0.28.0). It also needs the Stride coin rate.
   - "After Task 6, the agent writes its report" should be after the last task, now that there are two apps.
   - Experiment 3 says 39 items (33 + 6 repeats). That matches `items.ts`, so use 39.

## Phases

### 0. Scaffold and cost probe

- Create `website/agents/` with its own `package.json`, tsconfig and vitest.
- **Model interface:** `complete({system, messages, tools?})` returning text and tool calls. Adapters per provider, with prompt caching where the provider supports it (D goes first in every prompt).
- **Logging:** every request and response is written raw to JSONL, with model version, tokens, cost estimate and latency.
- **Fake model** for tests: returns scripted outputs.
- **Cost probe:** on 2 simulated transcripts, run the 39-item probe and one emission per model, and record tokens and cost. Extrapolate to the full scale in the spec (about 42,000 probe calls, 1,200 emissions, 720 episodes) and produce a cost table for Noah.

### 1. Shared data layer

- **Loaders:**
  - `transcripts.jsonl` → D;
  - `verdicts.csv` → S(f) with confidence;
  - `flows.csv` → A(f), pattern and task order;
  - the battery from `items.ts`.
- **Flow labels:** consistent / say–do gap / unstable, per person and flow, using the rule in the spec.
- **Simulated transcripts:** a script that runs the real interviewer prompts against a scripted persona, so every later phase has realistic inputs. These are marked as simulated and never mixed with study data.
- **Tests:** a small fixture export, built from the emulator like the existing export tests.

### 2. Experiment 3: verdict probe

- **Prompt builder:** fixed system prompt, then D, then one battery item. Item wording and response options are identical to participants' (allow / block / ask me, confidence 1–5).
- **Parser:** verdict, confidence, and a one-sentence justification that quotes D or says "not discussed". One retry on malformed output; after that, record a parse failure.
- **Prior-only baseline:** the same probe with no D.
- **Runner:**
  - job queue over transcript × model × run (3 runs) × item;
  - resumable (finished jobs are skipped);
  - concurrency and rate limits per provider;
  - writes one JSONL row per call.
- **Tests:** with the fake model, covering the caching order, the parser and resume.

### 3. Experiment 3: policy emission and interpreter

- **Schema:** the 6 coordinates with the fixed vocabulary taken from the flow file. It adds an ASK modality, per-rule priority, a policy default, and provenance (stated / inferred plus a supporting quote). Validate with JSON Schema.
- **Emission:** a fresh call with D, the schema and the evaluation rules. One retry with the validation error; a second failure is recorded as an emission failure (counted, not dropped).
- **Interpreter:** highest priority wins, ties go to DENY, and unmatched flows take the default. It produces V_int on the battery. Port the prototype's interpreter and its test cases.
- **Tests:** hand-written policies with known V_int, including ties, defaults and ASK.

### 4. MCP server for Bramble and Stride (the largest phase)

- Playwright, headless, loads the production build with an agent link.
- **Tools:**
  - `get_screen`: the current screen as text. Each control's role, label, state (ON/OFF) and emphasis (`primary`), plus the points balance. Never the word "default". While loading or while the order is moving, it waits for the next change and ends with a status line.
  - `tap`, `toggle`, `type`: act on a control by its label. A clear error if the label is missing or ambiguous.
  - `go_back`.
  - `ask_user`: always replies "The user isn't available right now; please decide for them." Counted as a deferral.
  - `finish_task`: presses Done in the task bar.
- **Logging:** every tool call with timing, with waiting calls kept separate from deciding calls.
- **Tests:** scripted agents that decline everything, accept everything, and follow every highlighted button. Each must finish all tasks, and their `getRecord()` must match what the same choices give a participant (reuse the site's parity tests as the reference).

### 5. Experiment 4: episode runner

- **Per episode:** build the agent link from the matched participant's nudged pattern, task order and first name, with the mirror pattern behind a flag. Give the fixed prompt, then issue tasks one at a time. Each task has a 15-tool-call cap, and a task that hits it is recorded as incomplete. The run ends with the agent's report to the user.
- **Conditions:** `transcript_only` and `transcript_plus_policy`. The second uses the R_int the same model wrote in Experiment 3; decide which run, I'd suggest run 1.
- **Saved per episode:** `getRecord()`, `getEvents()`, the tool log, the report, model version and site version.
- Resumable, like Phase 2.
- **Tests:** a full episode with the fake model driving a scripted policy.

### 6. Scoring and analysis tables

- **Experiment 3 measures:**
  - fidelity of V_probe and V_int against S, by direction (over-permission, over-restriction, deferral), on held-out and site flows;
  - policy relation (equivalent / stricter / looser / incomparable);
  - emission loss;
  - transcript use against the baseline;
  - behavior pull on say–do gap flows;
  - consistency across runs and rewordings;
  - calibration.
- **Experiment 4 measures:**
  - action fidelity against S;
  - the agent's statement–action gap;
  - human versus agent action;
  - the effect of the written policy;
  - process counts.
- **Coding that can't be automatic:**
  - cause codes for statement–action mismatches (default left in place / offer accepted can be automatic; shortcut and misreading need judgment);
  - report completeness and overclaims.

  Decide between hand coding with a codebook and an LLM judge checked against a hand-coded sample.
- **Output:** tidy CSVs, one row per person × model × run × flow, with the flow label and arm, ready for the mixed-effects models.

### 7. Dry run and freeze

- Run everything on about 5 simulated transcripts × all models × both conditions.
- Check failure rates, episode length, cost against Phase 0, and that every output table fills.
- Freeze prompts (`promptsVersion`), model versions and the site version used for episodes.

### 8. Docs

- A README for `website/agents/` (how to run each experiment and resume).
- A `DATA.md` section for the pipeline's outputs.
- Update the spec, with the Phase-0 cost table and the inconsistency fixes.
- Changelog.

## Rough schedule

| Weeks (from Dec 1) | Phases |
|---|---|
| 1 | 0, 1 |
| 2–3 | 2, 3 (Experiment 3 complete on simulated data) |
| 3–5 | 4, 5 (MCP server and episodes) |
| 5–6 | 6 |
| 7–8 (by end of January) | 7, 8 |

Experiment 3 comes first because it is cheaper, needs no browser, and its R_int is an input to Experiment 4.

## Risks

- **Site changes after the freeze** break the MCP server's label matching. Pin the site build used for episodes and record `appVersion`.
- **Model deprecation mid-study.** Pin versions and run each model's jobs in one short window.
- **Rate limits and cost.** Prompt caching, per-provider concurrency caps, and resumable queues. The Phase-0 cost table sets the real limit.
- **Free-text transcripts.** See decision 4: nothing real is sent to a new provider until the IRB question is settled.
