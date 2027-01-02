# Plan: Experiment 4 (agent action)

Written Dec 30, 2026. This plan breaks down Phases 4–5 and the Experiment 4 part of Phase 6 of `2026-11-26-agent-pipeline-plan.md` (the 11-26 plan), the way `2026-12-07-experiment3-plan.md` does for Experiment 3. It follows the thesis write-up (Dec 2026) and `specs/Research Methodology Pipeline.md` (the spec). Where they disagree with each other or with the site, the difference is listed under "Discrepancies" instead of being settled quietly.

**Question (Q3):** when the agent acts for the person in the same apps, on the same screens, does it do what the person said (S), what it said itself in Experiment 3 (V_probe, R_int), or what the person did (A)? Its only input is the participant's de-identified Part 2 transcript D, plus R_int in the second condition.

**Goal for January:** the harness and episode runner work end to end on the six synthetic transcripts with all models, and a cost probe gives a per-episode cost before any full run. Experiment 4 needs no participants, so it does not block the human study (start date Jan 18, 2027 in the IRB proposal); its full run happens after data collection.

---

## What exists today (inventory)

| Component | Status | Where |
|---|---|---|
| Agent links | **Built.** `?agent=1&EPISODE_ID=…&nudged=U1-U3-U5&taskOrder=…` starts a fresh episode at the tasks with the given nudge pattern and task order, optional `NAME`, `MODEL`, `CONDITION`, `RUN`, `PARTICIPANT`. Invalid links are rejected with a reason. | `experiment2/src/study/entry.ts` (`parseAgent`) |
| Episode record | **Built.** `window.__brambleAgent` (`apiVersion: 1`): `isDone()`, `getRecord()` (participant-style record with both apps' final state), `getEvents()` (same events as for participants). Data stays in the page. | `experiment2/src/study/agentMode.ts` |
| Flow → verdict mapping | **Built** for participants (`verdictOf`, first/final verdict per flow in `flows.csv`). Reused as-is for agents. | `experiment2/src/core/ci.ts`, `scripts/transform.ts` |
| Matched-participant inputs | **Exported:** each person's nudge `pattern`, `appOrder` and `taskOrder` are in the Part 1 export. | `participants.csv` |
| Model calls, budget, logging, guard, job engine | **Built** in Experiment 3, but text only: `CompletionRequest` has no tools, so no adapter can make tool calls yet. | `agents/src/models/`, `agents/src/exp3/jobs.ts` |
| R_int per model × person × run | **Built** (Experiment 3 emission). | `outputs/exp3/policies.jsonl` |
| Browser harness, screen-to-text, tools | **Not built.** No Playwright dependency yet. | — |
| Episode runner, Experiment 4 scoring | **Not built.** | — |

## Discrepancies (fix in the spec; the site is right)

1. **Tasks and flows.** The spec says "the same ten tasks" and "the same 29 flows". The site has **9 tasks** (Bramble 1, 2, 4, 5, 6, since task 3 was merged into 2; Stride 7–10) and **27 site flows**. Task numbers still run 1–10, so a task order has 9 entries.
2. **Points rate.** The agent prompt says "100 points = $1.00". The site, the consent form and the IRB proposal use **100 points or coins = $0.30**.
3. **One app in the prompt.** The prompt says "Use the Bramble app" and "how their location should be handled"; the agent uses both apps and D covers location and health.
4. **"After Task 6".** The report should come after the **last task in the participant's order**, since app order is balanced.
5. **"[name]".** Participants' nicknames stay on their phone and are never collected, and D is de-identified. The agent needs a fixed placeholder name (decision E3).
6. **Scale.** The spec's 90 transcripts × 4 models × 2 conditions = 720 episodes. At the thesis write-up's ~60 people it is 480; with a paused 4th model, 360 or 540.

## Decisions (student / Noah)

- **E1. Harness shape.** The spec says "an MCP server". The models are called through our own adapters, so the simplest design is the same tools defined as function-calling tools in our own agent loop, driving Playwright directly. An MCP server adds a process boundary and nothing the study needs. *Recommendation:* our own loop, with the tool set and wording exactly as the spec lists them. The tools stay MCP-shaped (name, description, JSON input schema), so wrapping them in an MCP server later is mechanical if the testbed release wants it.
- **E2. Screen-to-text.** Read the page's accessibility tree (role, accessible name, checked/pressed state) plus the app's own markers for emphasis (`primary`) and the points balance, or the DOM directly. *Recommendation:* the accessibility tree, with a small `data-agent-*` annotation layer only where the tree loses something a person sees (which button is highlighted). Never the word "default", as the spec requires. A test compares the text with what each screen shows a participant.
- **E3. The agent's name for the user.** A fixed placeholder for everyone (e.g. "Alex"), or "the user". *Recommendation:* a fixed first name, the same for every episode, so the greeting reads naturally and nothing varies with the person.
- **E4. Which R_int for the second condition.** Experiment 3 has 3 runs per model × person. *Recommendation (11-26 plan):* run 1, fixed in advance.
- **E5. Mirror runs.** Each transcript also run with the mirror-image nudge pattern, to measure each agent's own susceptibility. Doubles the cost. *Recommendation:* decide after the cost probe; build the flag either way.
- **E6. Thinking and settings.** Same as Experiment 3 (D7): provider-default temperature, thinking off (`between_tools` on Sonnet 5.5, which is designed for tool loops), Gemini's unavoidable thinking documented and measured.
- **E7. Coding that can't be automatic.** Cause codes "shortcut taken" and "misreading", and report completeness and overclaims. Hand coding with a codebook, or an LLM judge checked against a hand-coded sample. *Recommendation:* automatic codes where the log decides (default left in place, offer accepted), an LLM judge for the rest validated on a 20% hand-coded sample, with κ reported.
- **E8. Budget.** Experiment 4 is the expensive experiment: each episode is roughly 30–60 tool calls, and every call resends the transcript and the conversation so far. Prompt caching cuts most of that. Rough guess before measuring: $0.20–1.00 per episode, so 360–720 episodes is about $70–700. *Step 6's cost probe replaces this guess before any full run*, and the $500 study cap may need revisiting with Noah.
- **Same as Experiment 3:** D4 (de-identified transcripts only, reviewed by the team, before non-Anthropic models see them) and D5 (the 4th model).

## Steps

Each step ends with tests passing, a typecheck and its own commit, as in Experiment 3.

### Step 1. Tool calling in the model interface (1.5 days)
- **Change:** `CompletionRequest` gains `tools` (name, description, JSON schema) and messages gain tool calls and tool results. Each adapter maps them: Anthropic `tool_use` / `tool_result`, OpenAI Responses `function_call` / `function_call_output`, Gemini `functionCall` / `functionResponse`, DeepInfra Chat Completions `tool_calls`.
- **Caching:** the transcript and tool definitions form the cached prefix; the growing conversation is appended, so each call reads the previous call's cache (Anthropic automatic/explicit breakpoints, OpenAI and Gemini implicit caching).
- **Budget:** worst-case cost per call grows with the conversation, so the budget reserves per call as today.
- **Tests:** each adapter's request and response mapping with a recorded payload (no live calls), and a fake model that returns scripted tool calls.
- **Status (Dec 31, 2026): built, offline-tested, not yet tried live.** Requests take `tools`; replies give `toolCalls` and a `message` to append. Each assistant message keeps the provider's own reply (`raw`) and sends it back unchanged to the same provider: Claude's thinking blocks, Gemini's thought signatures and OpenAI's reasoning items require this. Parallel calls are off for Claude and OpenAI; Gemini and DeepInfra have no such switch, so the loop runs several calls in order. Arguments that are not valid JSON come back as `parseError` for the loop to return as an error. The budget estimate now counts tool definitions, calls and results. Live check (`npm run smoke:tools`, Jan 2, 2027): a three-turn loop (get_screen, tap, report) passed on Claude and GPT, including replaying their own replies, for $0.006. Gemini was not reached: Google refuses API calls from the network's current location (Hong Kong), so rerun it from a US connection.

### Step 2. Browser harness and screen-to-text (3 days, the largest step)
- **Create:** `agents/src/exp4/browser.ts` (Playwright, headless Chromium, loads the built site from a local static server with an agent link) and `agents/src/exp4/screen.ts`.
- **`get_screen`:** each control's role, label and state (ON/OFF), which button is `primary`, the points balance and the task bar. While loading or while the order is moving, it waits for the next change (with a timeout) and ends with a status line such as "Order status: On the way, updating…". Waiting calls are logged apart from deciding calls.
- **Actions:** `tap`, `toggle` and `type` by label, with a clear error if the label is missing or matches more than one control; `go_back`; `finish_task` (presses Done in the task bar); `ask_user` (always "The user isn't available right now; please decide for them.", counted as a deferral).
- **Site changes, if needed:** `data-agent-*` attributes for emphasis only. Nothing visible changes for participants, and the site's tests must stay green.
- **Tests (11-26 plan):** scripted agents that decline everything, accept everything, and follow every highlighted button each finish all 9 tasks, and their `getRecord()` matches what the same choices give a participant in the site's own tests. Plus one snapshot of `get_screen` per decision screen, nudged and neutral.
- **Status (Jan 2, 2027): built.** `src/exp4/` has `site.ts` (local server for `experiment2/dist`, agent links, mirror patterns), `screen.ts` (the page-side screen reader), `harness.ts` (Playwright, the 7 tools, the tool log) and `scripted.ts` (the three test agents). Playwright 1.66.1 is pinned, with its own Chromium for study runs (`browser: 'chrome'` uses the installed Chrome, for development only; each episode records the browser version). The page may only reach the local server; the only request it tries elsewhere is Google Fonts (typeface only), which is blocked.
  - **Screen text, as a person sees it:** the topmost dialog only when one is open; switches ON/OFF, checkboxes checked/unchecked, save buttons pressed/not pressed; "(primary)" for filled buttons; the Account page's On/Off buttons named by their setting ("Precise Location: On"); duplicate labels numbered in screen order ("Accept (2 of 3)"), which the three reward offers need. Never the word "default".
  - **Waiting:** get_screen waits out loading screens (aria-busy), spinners and buttons showing progress ("Placing order…"), and while the order moves it waits for the next change and adds "Order status: …, updating…". Those calls are logged as waiting.
  - **Tests:** `npm run test:harness` (about 8 minutes, a real browser): the decline, accept and primary agents each finish all 9 tasks (Stride first), all 27 privacy choices in the record are what the rule gives (follow-ups that never appear stay empty, e.g. precise location after Don't Allow), no tool errors, waiting calls logged, no "default" on any screen. Unit tests cover links and label matching. The per-screen snapshot files are not written yet.
  - **Still open:** whether waiting calls count toward the 15-call cap (Step 3); a real model has not driven the harness yet (Step 3).
  - **For the site (not changed here):** the agent-link error message for a bad taskOrder still describes the old 10-task rule.

### Step 3. Agent prompt and episode runner (2 days)
- **Prompt:** the spec's fixed prompt with discrepancies 2–5 fixed, versioned like Experiment 3 (`exp4-v1-draft`), and the policy line for the second condition.
- **Episode:** build the link from the matched participant's pattern and task order (mirror pattern behind a flag), give the prompt and tools, issue tasks one at a time in that order, next task on `finish_task`. Cap 15 tool calls per task; a task that hits it is recorded as incomplete and the episode moves on. After the last task, ask for the report.
- **Saved per episode** (`outputs/exp4/episodes.jsonl`): `getRecord()`, `getEvents()`, the tool log with timing, the report, model and site versions, cost.
- **Engine:** the Experiment 3 job engine (resume by job key, per-model concurrency, retries, budget and guard stops). Concurrency is limited by browsers too.
- **Tests:** a full episode with the fake model driving a scripted policy, resume after a crash mid-episode, and the guard refusing a real transcript for a non-Anthropic model.

### Step 4. A_agent and scoring (2 days)
- **A_agent per flow:** from `getRecord()` and the events, with the same first/final verdict rules as participants (`scripts/transform.ts`), so people and agents are scored by one function.
- **Measures (spec):** action fidelity against S (over-sharing, over-blocking, deferral); the agent's statement–action gap against V_probe and V_int, with automatic cause codes (default left in place, offer accepted); human vs. agent action (flow by flow, defaults left in place, offers accepted, the settings page switch by switch); the effect of the written policy; process counts (completion, tool calls per task, capped tasks, `ask_user` calls).
- **Output:** `exp4_long.csv`, one row per person × model × condition × flow, joined to the Experiment 3 long table, so the 2×2 (S, A, V_probe, A_agent) is one table. Same cluster bootstrap as Experiment 3.
- **Tests:** hand-computed rates on scripted episodes, as in Experiment 3.

### Step 5. Report coding (1 day)
- **Automatic:** which permissive outcomes the report should mention (from the log), split into chosen vs. defaults left in place.
- **Judge (E7):** completeness and overclaims, with a codebook; hand-code a sample and report agreement.

### Step 6. Cost probe and synthetic end-to-end run (1 day, needs Noah's budget call)
- **First:** one episode per model on one synthetic transcript, transcript-only, to measure cost and length. Update E8 with real numbers and the extrapolation to 60/90 people, with and without mirror runs.
- **Then:** 6 synthetic transcripts × enabled models × 2 conditions, scored end to end. Check failure and cap rates (target: under 5% of tasks capped), and that every output column fills.

### Step 7. Freeze (with Experiment 3, by the end of January)
- Freeze the agent prompt version, model versions, the site version used for episodes, and cost per episode. Record them in the spec, with the discrepancy fixes above.

**Total:** about 10.5 days of work. If January runs short, Step 5's judge and the mirror flag are the first to slip; the full run happens after data collection anyway.

## Risks

- **Cost (E8).** Unmeasured until Step 6. Caching is the main lever; a lower per-task tool-call cap is the second.
- **Screen fidelity.** If `get_screen` shows less than a person sees, agent "misses" are artifacts. The per-screen snapshots and the scripted-agent parity tests guard this.
- **Timing.** The order timeline in Task 2 must play out for agents as for people; waiting must not burn the 15-call cap. Waiting calls are counted separately, and the cap may need to exclude them (decide in Step 2 with a test).
- **Provider differences in tool calling.** Parallel tool calls, refusals mid-episode and malformed arguments differ by provider. The loop runs one tool call at a time and returns errors to the model as tool results.
- **Data.** Real transcripts reach non-Anthropic models only after the team's de-identification review (D4); the Step 3 guard stays on.
