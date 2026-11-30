# Running the study with Colgate students

How the site, the participant codes and the payments fit together, and the steps to set up, pilot, launch and pay. All participants are Colgate students: each gets a participant code in a personal link and is paid on their Colgate Gate card. There is no recruitment platform and no platform fee. Pay follows the Nov 13, 2026 plan: $5 per part plus the Part 1 points bonus.

## How it fits together

```
you ──(invitation email with a personal link)──▶ our site
   https://<site>/?code=S0123          (Part 1, on a phone)
                                                     │
                     our site: phone check → consent → both apps → surveys → "You're all done"
                                                     │
you ──(seven days later: second email)──▶ https://<site>/part2?code=S0123   (Part 2, on a computer)
                                                     │
npm run export ──▶ who finished, and each person's bonus ──▶ you send the Gate card payments
```

- **The code is the only thing we receive.** It is the key of the participant's record. One record per code is enforced: a second browser with the same code is refused, and the same browser resumes where it left off. Part 2 uses the same code, which is how the two parts are joined.
- **We never contact participants automatically.** Invitations, reminders and payments are done by hand, from the roster and from the files `npm run export` writes.

## 1. Before inviting anyone

1. **Firebase:**
   - Switch the project to the **Blaze (pay-as-you-go) plan** and set a budget alert (for example $5).
   - On the free plan, Firestore allows 20,000 writes a day. One participant makes roughly 250–400, so a busy day could hit the limit, and writes after it would be lost.
   - At this size Blaze costs a few cents. Cloud Functions (the Part 2 interviewer) also need Blaze; their own cost is cents.
   - **Anthropic API:** the interviewer calls Claude Sonnet 5.5, billed to your Anthropic account (an estimated $0.20–$0.50 per Part 2 participant: about 20 short replies; set a spending limit in the Anthropic console). Store the key with `npx firebase functions:secrets:set ANTHROPIC_API_KEY`.
2. **Deploy:** `npm test && npm run test:rules && npm run test:functions && npm run build`, then deploy hosting, rules and functions (see `README.md`, "Before launch").
3. **Consent:** the IRB consent text is in `src/study/consentText.ts`, with `isDraft: false`. The consent and invitation must describe the Gate card payment the IRB approved.
4. **Participant codes:** make a roster (a private spreadsheet) with one row per invited student: code, name, email, and columns for Part 1 done, Part 2 done and amount paid. Codes can be any letters, digits, `-` or `_` (up to 64), for example `S0001`, `S0002`, …; don't build them from names or student IDs. Keep the roster in the restricted `Roster` folder on Colgate Google Drive (section 7), shared with the research team only: it is the only link between codes and people.

## 2. Sample and pay (from the budget)

| | People | Length | Pay |
|---|---|---|---|
| Part 1 (Experiment 2, phone) | about **143** invited and started | about 30 min | **$5** plus the points bonus (100 points or coins = $0.30, so about $0 to $3) |
| Part 2 (Experiment 1 chat, computer) | about **109** return | about 15 to 20 min | **$5** |
| Part 3 (questionnaire and debrief, any device, 2–3 days after Part 2) | about **98** return | about 15 to 20 min | **$5** |
| Pilot (all three parts) | **10** | as above | as above |

The target is **90 analyzable** participants (30 per interview arm). The number to invite comes from the drop-off rates in the budget (93% valid Part 1, 82% return, 92% analyzable); recheck it after the pilot.

## 3. Pilot

1. Use links with `&pilot=1`, e.g. `https://<site>/?code=S9001&pilot=1`. Their data goes to `pilot_participants` and `pilot_part2`, separate from the study's.
2. Invite the 10 pilot students, each with their own code. For colleagues and the research team trying Part 1, send `https://<site>/?test=1` instead: everyone can use the same link, as often as they like, and each visit gets its own new code. A code can only be used from one browser, so a shared `?code=…` link shows "You've already started" to the second person.
3. Export with `npm run export -- --pilot`, then check:
   - **Completion:** `completed`.
   - **Time:** `minutesToComplete` (set the pay for the real sessions from the median).
   - **Tasks:** `tN_done`, plus `unfinished_check` events: are people getting stuck?
   - **The nudge:** sharing rates on nudged vs. neutral screens in `flows.csv`.
   - **Suspicion:** the `suspicion` answers. Do people guess the purpose?
   - **Bonus:** the average `bonusUSD`, to update the budget's points-bonus estimate.
4. Fix what's needed, bump the version, redeploy.

## 4. Invitations (Part 1)

- **Link:** `https://<site>/?code=<their code>`. The page only works on a phone; on a computer it shows a QR code to open the same link on the phone.
- **Wording:** use the cover story, "try two new apps". Don't mention privacy or nudging (the debrief comes at the end of Part 2). Say Part 1 takes about 30 minutes, that there are three parts over about ten days, and how and when they will be paid (on their Gate card).
- **Send in batches,** for example 25 at a time. The site handles 100 people arriving at once (`npm run test:load`), but batches let you catch problems early.
- **Watch progress:** the Firebase console's Firestore page (`participants`, `stage = done`), or a quick `npm run export`.

## 5. Part 2 (seven days later)

1. From the export, find who completed Part 1 (`participants.csv`, `completed = true`; look the study code up in `id-map.csv` to get the participant code, then the roster for the email).
2. Email each of them `https://<site>/part2?code=<their code>`. It needs a computer (the page turns phones and tablets away). Part 1's closing page already tells them Part 2 opens in 7 days.
3. **Linking:** the export joins Part 2 to Part 1 by participant code and reuses the Part 1 study code (`part2-participants.csv` → `matchedToPart1`).

## 6. Paying

1. Run `npm run export`. This writes `exports/<date>/` with, among others:
   - `participants.csv` and `part2-participants.csv`: who finished each part
   - `bonus-payments.csv`: one row per participant who finished Part 1 with a points bonus, `participantCode,bonusUSD` (both apps' balances added up)
2. **Part 1:** $5 plus the amount in `bonus-payments.csv`. **Parts 2 and 3:** $5 each. Load each part's pay onto the participant's Gate card, as the invitation promised. (`completion-bonus.csv` is from the old plan with a $3 bonus for finishing all three parts; it is not paid under the $5-per-part plan.)
3. Record what you paid in the roster.
4. **Who still gets paid:** people who stop because of a problem on our side (the site's error page tells them they'll be paid for their time). People who decline consent leave before doing anything.
5. **Privacy:** `id-map.csv`, `part2-id-map.csv`, `bonus-payments.csv` and the roster contain participant codes. Keep them in the restricted `Roster` folder, apart from the study data (section 7), and don't commit them (`exports/` is git-ignored).

## 7. Storing the data (Colgate Google Drive)

Firebase only collects the data while the study runs. The copy we keep is on Colgate Google Drive, as the IRB proposal says, and Firebase is emptied when collection ends.

**Once, before the pilot:**

1. In your Colgate Google Drive (zliu1@colgate.edu), make two folders, `Study data` and `Roster`, and share both with the faculty advisor only. Don't use "anyone with the link".
2. Install Google Drive for desktop and sign in with the Colgate account. Drive then appears on the Mac under `~/Library/CloudStorage/GoogleDrive-zliu1@colgate.edu/My Drive/`.
3. Keep the service-account key outside this repo and outside Drive (`~/keys/bramble-service-account.json`).

**After each batch** (and before each round of payments), export straight into Drive so no copy stays on the laptop:

```sh
export GOOGLE_APPLICATION_CREDENTIALS=~/keys/bramble-service-account.json
GCLOUD_PROJECT=<project-id> npm run export -- --out "$HOME/Library/CloudStorage/GoogleDrive-zliu1@colgate.edu/My Drive/Study data/$(date +%F)"
```

Then move `id-map.csv`, `part2-id-map.csv`, `bonus-payments.csv` and `completion-bonus.csv` from that folder into `Roster`: they link codes to people. Each export is a full snapshot, so the newest dated folder is the complete copy; older ones can be deleted.

**When collection ends:**

1. Make a final export as above and check the counts it prints against the Firebase console.
2. Dry run, then delete everything in Firebase (all collections and the anonymous sign-ins):
   ```sh
   GCLOUD_PROJECT=<project-id> npm run purge                          # lists what would be deleted
   GCLOUD_PROJECT=<project-id> npm run purge -- --confirm <project-id> # deletes it
   ```
   The pilot data can be cleared the same way before the main study: `npm run purge -- --pilot` (export it first with `--pilot`).
3. Delete the `Roster` folder once the last Gate card payment is made. Keep the signed consent records (separate from both folders, with no codes) for three years.
