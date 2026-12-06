# Build log (Work item 14)

Running record of AI-generated code (accepted / edited / rejected) and of design
changes forced by implementation. Newest first. "Developer review" marks code the
brief requires the developer to review line by line.

## 2026-12-06 — Hosted on GitHub Pages

- **Owner's choices:** host on GitHub Pages, make the repo public (free GitHub plans serve Pages only from public repos), and keep the demo logins in the README, accepting that anyone can sign in to the fictional demo data (`npm run reset` restores it).
- **Before going public:** rescanned every commit for key-like strings (JWTs, `sb_secret_`, `sb_publishable_`, `sk-ant-`, `sbp_`): none. The only env file ever tracked is `.env.example`. The key stored for the build was decoded and checked to be the `anon` role.
- **Change:** `vite.config.ts` takes `PAGES_BASE` (the site is served under `/senior-signal/`), and the router uses the same base. `.github/workflows/pages.yml` runs `npm test`, builds and deploys on every push to `main`, and copies `index.html` to `404.html` so deep links and refreshes load the app (Pages has no rewrite rules). Only the URL and anon key are given to the build, as repository variables.
- **Verified locally** at `/senior-signal/` before the push: landing → Log in, caretaker sign-in, link navigation, and a deep link loaded from the address bar all work with no page errors.

## 2026-12-06 — Minimum password length 12

- **Why:** the hosted project allowed 6-character passwords, which the README and SECURITY.md listed as a gap.
- **Change:** `supabase/config.jsonc` `minimum_password_length` 6 → 12, pushed with `supabase config push` (the push changed only this one setting; `config diff` then showed no differences). The change-password form and `changePassword()` now check for 12 instead of 8, so the person is told before anything is sent. `npm run reset` stops early if `SEED_DEMO_PASSWORD` is shorter than 12. The demo password (22 characters) is unchanged.
- **Verified live:** signed in as the unassigned demo caretaker and asked the hosted Auth to set an 11-character password: refused with `weak_password`, "Password should be at least 12 characters." The gap is removed from the README and SECURITY.md.

## 2026-12-06 — Tests pass at any hour

- **Problem:** 6 checks (S1, `audit`, `core_loop`, `ai_update`) failed between 7 pm and midnight New York time. The test fixtures and some tests dated records with `current_date`, which is the database's (UTC) date, while the app and the database functions use the facility's date (`private.org_today()`, America/New_York). In those hours the two dates differ, so a check-in made "today" by the test was not today for the facility. The build log's earlier count of 5 missed `ai_update`: that check-in also fell outside the facility's 7-day window, so it never reached the AI input.
- **Fix (tests only):** `tests/db/fixtures.mjs` exports `TODAY` (`private.org_today(ORG)`), and every test uses it. Queries that run as a signed-in role cannot call `private.*`, so they read the date first and pass it in. No migration, function or control changed.
- **Kept checked:** `tests/db/harness.mjs` takes `TEST_DB_TZ` to run the database clock in another time zone, and `npm run test:tz` runs every check at UTC+14 and UTC−11. UTC+14's date differs from New York's from 5 am to midnight New York time and UTC−11's from midnight to 6 am, so at any hour one of the two runs catches this bug, instead of only in the evening.
- **Verified:** before the fix, `TEST_DB_TZ=Pacific/Kiritimati npm test` failed 6 of 226; after, all 226 pass at UTC+14, UTC−11 and the default. The limitation is removed from the README.

## 2026-12-06 — Developer review complete

- `docs/REVIEW.md` now covers every control the brief names, plus three added areas that had not been tabled: the family-update source check, screen and review gate (row 19), the audit log (row 20) and the AI stop rule (row 21).
- All 21 rows are **approved as written** (rows 11–21 on 2026-12-06). Points the developer approved knowingly:
  - `set_ai_draft_input` bypasses RLS but only the service role can call it, and it checks every record id.
  - A held-back briefing sentence is never shown or returned, but its wording is kept in `original_text` (readable with database-owner access).
  - Admins and nurses may request a briefing for any resident in their organization.
- Checked before recording: only an admin can turn AI drafting back on (`set_drafting_enabled` and the `rule_configs` update policy are admin-only).
- Fixed: a blank line had split the review table, so rows 16–18 did not render as a table on GitHub.
- Earlier entries that say "Developer review: PENDING" are superseded by this one.

## 2026-12-06 — Ready to publish: secrets scan, setup files, repo documents, saved evidence

- **Tester's open items, now verified** (read-only: requests held or aborted in the browser, nothing written):
  - Record page with the access check held: "Loading…" at 1 s and 11 s, never "not available"; "This is taking longer than usual." with **Try again** at 12 s; Try again loads the record.
  - Record page with the app's data delayed 6 s: Loading…, then the record.
  - Contact: "Getting ready…" (disabled) while the record loads, "Sending…" (disabled) while sending, and "We could not send your message. Please call Maria instead." when sending fails.
- **"Helen's missed-check-in alert resolved itself"**: not so. The only resolved missed alert is Dec 3's, which the seed creates already resolved with a note. Nothing resolves alerts automatically; resolving needs a person and a note (review row 5). Helen checked in before the 5-minute sweep ran after the reset, so no alert was raised for today.
- **Secrets scan of every blob in every commit** (JWTs decoded by role, Supabase secret and publishable keys, access tokens, `sk-ant-` and other LLM keys, Postgres URLs with passwords, private-key blocks, env file paths): **nothing found**, and the only env file ever committed is `.env.example`. Nothing to rotate.
- `.gitignore` now ignores every `.env*` except `.env.example`, plus test output and Supabase CLI state. `.env.example` lists every variable the code reads, with fake values, including the Edge Function secrets and `A11Y_EMAIL`.
- Setup is reproducible from the repo: 15 migrations, `supabase/config.jsonc` (sign-up off), the seed and reset scripts, and the Edge Function code are all committed. The README gives the steps.
- No mock leftovers: `mockData.ts` was removed in 93307ea, no mock or dummy code remains, and no source file is unused.
- New `npm run check:a11y:staff` (axe on all 28 staff, family and admin screens). It found one more failure with live data: a red timestamp. Light coloured text shades (red, green, amber, blue, purple, brand at 400/500) are now mapped to AA-passing shades, as text only.
- README rewritten (purpose, architecture, setup, configuration, run, sample data, tests, limitations including no MFA). MIT `LICENSE` (owner's choice), `CONTRIBUTING.md`, `engines.node >= 22.18`.
- `npm run evidence` saves the full output of every check to `docs/evidence/`, with commit, date, Node version, exit code and a redaction scan. Saved run: 226/226 tests, security, access smoke test 26/26, patient-portal accessibility and 28/28 staff screens, all PASS.

## 2026-12-06 — Owner's tester notes: Contact, help after check-in, slow loads, page widths

- **Page widths.** Every staff and admin page set its own width (2xl to 7xl), so content jumped sideways between tabs, and the AI Briefing page had no frame at all. They now share one frame (`.page` in `src/index.css`); forms and settings keep a readable width inside it (`.page-narrow`). Measured: every page's frame starts at the same x at 1280 and 1920 px.
- **"Contact Caregiver" gave no feedback.** Reproduced: a tap before the resident's record has loaded did nothing at all (`if (!patient) return`), so on a slow connection the first tap was lost and a second one sent the message. Now the button says "Getting ready…" until it can send, "Sending…" while sending, then "Your caregiver has been told", or "We could not send your message. Please call Maria instead."
- **No 911 guidance on Contact & Help.** The design says the help screen always shows 911 guidance, and the patient view keeps 911 and the caretaker's number cached. The page now always shows "If you are badly hurt or very unwell, call 911", **Call 911** and **Call Maria**, which works offline from the cached number.
- **"Message from Helen Brooks about Helen Brooks".** Migration **1500**: a resident's own message is "Message from Helen Brooks"; a family member's still names both. New test. `docs/REVIEW.md` row 18, PENDING.
- **"I need help" disappeared after checking in.** The server always accepted help (test since 0400), but the home screen dropped the button once the day's check-in was done. It now stays below "Thanks for checking in!". The tester's premise was off: Robert and Frank have patient logins too (`docs/DEMO.md`), and a reseed resets Helen's day.
- **A page sat on "Loading…" for about 10 s.** Not reproduced: every staff page was ready in 0.3–0.6 s. Likely cause: the dev server compiles each page on first visit after a restart, and it was restarted twice that hour. One real problem nearby: a resident record opened from a link could briefly say "This record isn't available to you" before the app's data arrived. It now keeps showing "Loading…", and after 12 s says "This is taking longer than usual" with **Try again**.
- **Nurse sees no notes.** As designed and approved (`docs/REVIEW.md` row 2, 2026-12-05). The owner confirmed it again on 2026-12-06: keep it.
- **1500 live** (owner's OK, "Push and reseed"): a new message from Helen on hosted is titled "Message from Helen Brooks", severity normal. Demo reseeded afterwards.
- **Verified live, every data request delayed 2.5 s:** "Getting ready…", then "Sending…", then the confirmation; 911 and Call Maria shown; help after check-in shows "Help is on the way" and Maria gets the urgent alert; the record never shows "not available"; no console errors. `npm test` 226/226; `check:security`, `check:a11y` pass.

## 2026-12-06 — Owner's follow-up: one way to count check-ins, a livelier demo, full live recheck

1. **"5 days out of 6" next to "5 of 7".** Both counted 5. The briefing divided by the number of check-in records, and today had none yet.
   - One sentence for both drafts: `checkInDaysSentence()` in `supabase/functions/_shared/ai_draft.ts` says "Helen checked in on 5 of the last 7 days", plus "so far" while today's check-in is not in.
   - Both prompts gained the same rule (`CHECK_IN_COUNT_RULE`), so Claude counts the same way once it is switched on. A changed prompt gets a new version: **migration 1400** makes them care-briefing-v2 and family-update-v2 (`docs/REVIEW.md` row 17, PENDING).
   - The Check-Ins tab ("4 of 7 · Days checked in (last 7, so far)") and Laura's 7-Day Check-In tile ("4/7 so far") use the same "so far" rule.
2. **The demo lost its pattern.** After the reseed Helen had one miss, so her briefing said nothing stands out. The seed now gives her two misses (3 and 5 days ago), which trips the missed-check-in rule (threshold 2).
3. **Accessibility beyond the patient portal.** axe (WCAG 2.1 A/AA) over 28 staff, family and admin screens found 27 with problems. All 28 pass now:
   - Text shades that failed 4.5:1 on the app background or on their own tinted badges are darkened, as text colours only, in `tailwind.config.js` (slate-400/500, gray-500, green-600, amber-500/600, red-600).
   - Icon-only buttons got spoken names: log-out (family, admin), the settings switches (`Toggle` now requires a `label`), back, previous and next week, delete, and open and close menu.
   - Past days on the schedule and resolved family alerts were faded with opacity, which made their text unreadable; they now use a grey background.
   - **The shared `Modal` was not announced as a dialog.** It now has `role="dialog"`, `aria-modal`, its title as its name, focus moved in on open and back on close, and a named Close button. The search overlay got a dialog role too.
   - Patient portal: Helen's "Past requests" toggle (shown once someone is revoked) was 28 px tall; it is now 60 px.
- **Verified live on hosted** (owner's OK: "Push, deploy, reseed, recheck"; browser set to Denver):
  - 1400 pushed, `ai-draft` redeployed, demo reseeded. The hosted rule config is on family-update-v2.
  - Helen before today's check-in: tile "4/7 so far", tab "4 of 7 (last 7, so far)", briefing "Helen checked in on 4 of the last 7 days so far.", and the pattern "2 missed check-ins in the last 7 days".
  - **Patient portal:** Helen taps "I'm okay" and submits. The tile becomes "5/7", the tab "5 of 7", with no "so far", and the family draft says "5 of the last 7 days".
  - **Mark before approval:** the portal says no residents are connected, and the database returns 0 rows from check-ins, notes, appointments, care log and alerts. After Helen approves check-ins only, he gets check-ins and still 0 notes and 0 appointments. After **Stop sharing**, he gets 0 rows again and Laura is unaffected.
  - **Approve:** the approved family update reaches Laura. **Reject:** the draft is stored as rejected, and Laura reads only approved updates.
  - **Nurse:** no family-update buttons; no notes or appointments in her records; 0 private notes from the database.
  - **Idle timeout:** a staff tab idle for 31 minutes is signed out with "You were signed out after 30 minutes without activity." A resident is not (staff only, by design).
  - **MFA:** Staff Settings says "Two-factor authentication · Not implemented in this prototype". Admin Settings has no MFA line. This is a known gap in `docs/SECURITY.md`, not a fix.
  - The audit log shows names, with 0 raw IDs. No console errors for any of the 6 accounts.
  - The demo was reseeded at the end.
- `npm test` 225/225; `check:security`, `check:a11y` pass.

## 2026-12-06 — Owner's bug report: dates, dashboard, old browser data, audit names

1. **Helen's numbers disagreed across screens.** The briefing said "4 of 7", the family draft "5 days" and the Check-Ins tab 5, and the tab's missed days were one day early. There were three causes:
   - **The tab's dates were shifted.** `formatDate('2026-12-02')` read the date as UTC midnight, which shows as Dec 1 west of UTC.
     - Fixed: date-only values are now formatted as calendar dates. About 15 screens worked out "today" with `toISOString()` (UTC) and now use the facility date (`localDate()`, plus the new `addDays()` and `lastDays()` in `src/lib/mappers.ts`).
   - **The drafts used different windows.** The family update took check-ins from 8 calendar days and other records from a rolling 168 hours; the briefing took 7 days.
     - Fixed in **migration 1300** (`..._1300_seven_day_window.sql`): the family update, the briefing and the pattern rules all use the 7 facility days from today−6 to today.
     - A new test fails without 1300; it showed the eighth day, Nov 29.
   - **The tab's "Total check-ins" counted all loaded history.** It now reads "N of 7 · Days checked in (last 7)", the same window and wording as the AI.
2. **The caretaker dashboard contradicted itself.** "Recent Activity" sorted check-ins by `created_at` and said "checked in" for any non-pending row. Seeded history and the sweep's missed rows were created recently, so a missed or old day looked like "checked in 2h ago".
   - Fixed: `CheckIn.submitted_at` is now mapped. Activity and "last check-in" use it (`checkedInAt`, `newestCheckInFirst`), and activity lists only real check-ins. The same fix was made on the admin Overview, both Patients pages, and the family Overview and Updates.
3. **Old mock data in the browser.** `src/data/mockData.ts` was already gone (commit 93307ea), but browsers that ran the old version still held `ss_patients`, `ss_notes`, `ss_passwords` and other keys.
   - New `src/lib/storageHygiene.ts`. On every start it removes every `ss_` key the current app doesn't use. On sign-out, including the idle timeout, it also removes the app's own keys (`ss_last_activity`, `ss_help_contact`, `ss_error_log`), keeping only notification preferences.
4. **The audit log was hard to read.** The page now loads names (profiles and residents) with the entries, so it never shows an ID while the rest of the app loads.
   - Each entry gets a plain heading, with the action code kept small, and readable "field: before → after" lines.
   - Lists of IDs become "N records". An unknown account shows "Unknown account", with its ID only in the hover text.
   - I could not reproduce raw actor IDs with the current data, because every actor resolved to a name. The likely cause was the page rendering before the app-wide user list had loaded.
- Also: the caretaker sidebar's log-out icon button now has `aria-label="Log out"`.
- **Verified:**
  - `npm test` 224/224. `check:security` and `check:a11y` pass.
  - **Live browser check, 8/8, with the browser set to Denver time:** old keys removed on start and preferences kept; the Check-Ins tab's missed dates (Dec 3, Dec 6) equal the database's; the dashboard no longer claims check-ins for missed days; sign-out leaves only preferences; the audit log has 0 raw IDs and shows names; 0 console errors.
- **Developer review: PENDING** for migration 1300 (date filters only). This is `docs/REVIEW.md` row 16.
- **1300 live (owner's OK, "Push and recheck").** Pushed to hosted, then checked as Maria with the stub AI:
  - The 7 days are Nov 30 – Dec 6. Helen checked in on 5 of them and missed Dec 3.
  - The briefing's input, the family update's input and the Check-Ins tab ("5 of 7", browser set to Denver) all show the same 5 days and the same missed day.
  - The family draft written from the briefing says "Helen checked in on 5 days this week."
  - A second family draft for Laura was refused while the first waited for review (one at a time, as designed).
  - Demo data reset afterwards.

## 2026-12-06 — AI Care Briefing: rework to the owner's spec (one pipeline, caller's RLS)

- **Why:** the owner gave a spec, "7. AI Care Briefing". The aim is to save caretakers time by turning scattered records into a short, verifiable briefing, which they can turn into a family update they review. Code decides what matters; the AI only writes words. The app must work fully without it. The 2026-12-05 Care Insights work (from another session, committed unchanged as a checkpoint first) differed from the spec in five ways:
  - two Edge Functions;
  - records read with elevated rights instead of the caller's RLS;
  - a 14-day window;
  - screen failures hid the whole summary;
  - no path from a briefing to a family update.
- **Owner's decisions (2026-12-06):**
  - A sentence with prohibited content is **held back**: staff see only its label, and the rest shows.
  - Nurses get briefings built from what they may see.
- **Generated or changed:**
  - **Migration 1200**, renamed `..._1200_ai_care_briefing.sql`. It was never applied to the hosted project, so it was edited in place.
    - **Reads:** `private.briefing_records` and `public.ai_draft_input` are SECURITY INVOKER, so records are read as the caller.
    - **Writes and checks:** `public.set_ai_draft_input` (service role) checks every record id before storing. `start_family_update` is replaced: same authorization, no record reads, optional `p_based_on`. Per-sentence screen in `record_care_summary_output`.
    - **Access:** no direct read of briefing rows (`care_summary_view` is the only reader). `ai_drafts.based_on_draft_id`. `care_flags` now runs under the caller's RLS.
  - **`supabase/functions/_shared/ai_draft.ts`:** one pipeline: start, input as the caller, setInput as the service role, model, record, fail. `family_update.ts` and `care_summary.ts` keep their prompts and stubs and call it.
  - **`supabase/functions/ai-draft/index.ts`** replaces `family-update` and `care-summary`, which are removed.
  - **UI:**
    - `Insights.tsx` becomes the **AI Care Briefing** page, with held-back labels, always-visible plain records, and **Family update for …** buttons.
    - Admin Overview gets a **Residents needing attention** card (fixed-rule patterns).
    - `PatientDetail` opens a tab from `?tab=`.
    - `AiDraftsPanel` calls `ai-draft`.
  - **Tests:** `tests/db/care_insights.test.mjs` rewritten (32 checks). The other suites' stores gained the two new steps.
- **Found and fixed while documenting:** the first rework let a briefing's author `select` their own row, including the text of held-back sentences. Briefing rows now have no read policy, and a test does that direct `select` as the author.
- **Developer review: PENDING** for migration 1200. These are `docs/REVIEW.md` rows 11–15. The family-update input filter (row 10) moved into `briefing_records`. It sends the same records and fields, now under the caller's RLS.
- **Verified:**
  - `npm test`: S1–S8 pass, 223/223 checks.
  - `npm run build` and `tsc` pass. The Edge Function type-checks against supabase-js; the Anthropic SDK isn't installed locally, so the unchanged adapter is not checked.
- **Live on the hosted project (2026-12-06, owner approved):**
  - Migration 1200 pushed, `ai-draft` deployed, the old `family-update` function deleted. `care-summary` was never deployed. Still on the stub AI.
  - **Browser check, 18/18 PASS, 0 console errors:**
    - **Maria:** plain records shown before any AI, without her private note. Briefing written. A medicine-advice line shows only "Held back: …", with no "Metformin" on the page and the rest shown. "Family update for Laura" creates a draft in Helen's Family Updates tab, and a second one is refused while it waits.
    - **Nina:** no notes or appointments in her records. Her own briefing (10 records against Maria's 17). No family buttons.
    - **Alex:** the Overview card is shown and opens the page.
  - **Direct API, as Maria with the public key:** `select` of briefing rows returns 0 rows; `set_ai_draft_input` is refused (`42501`).
  - **Hosted checks:** `check:security` (all pass), `smoke:remote` 26/26, `check:a11y` all pass.
    - `check:security` first failed "only ids in paths", because Insights navigated with `${r.patient_id}`. Fixed in the page (an `openRecord(patientId)` helper), not in the check.

## 2026-12-05 — AI Care Insights for staff (scope change, not a brief item)

- **Why:** the owner asked for AI insights in Senior Signal. The brief (§13) lists the AI Care Summary and Risk Alerts as "do not build yet", and the rule-based "AI Care Insights (Preview)" panel was removed earlier today for that reason. This is a deliberate scope change, recorded in `command-center/docs/BUILD-LOG.md`.
- **Owner's choices:** summaries plus pattern flags; caretakers (assigned) and nurses only, plus admins through the same access as patient records; Claude switched on.
- **Generated:**
  - `supabase/migrations/20261205001200_care_insights.sql`
  - `supabase/functions/_shared/care_summary.ts` (prompt, pipeline, stub) and `supabase/functions/care-summary/index.ts`
  - `src/pages/caretaker/Insights.tsx`, route `/caretaker/insights`, nav item **AI Insights**
  - `tests/db/care_insights.test.mjs` (22 checks)
- **Edited:**
  - `_shared/anthropic_llm.ts`: the Claude call is now a shared `draftStatements()` helper. The family update uses it unchanged (same model, schema, effort and refusal fallback).
  - `AiDraftsPanel.tsx` now lists `family_update` drafts only, so staff summaries never appear in the family-update review panel.
  - `private.apply_stop_rule` (copied from 1100) now counts family updates only, so flagging care summaries can never pause or un-pause family updates.
- **Design:**
  - **Patterns are not AI.** Six fixed SQL rules over the last 7 days: missed check-ins, help requests, medicine refused or missed, meals skipped, "not great" mood, and on-time check-ins getting later than the week before. Thresholds live in `rule_configs.insight_thresholds`.
  - **The summary is an AI draft** (`ai_drafts.purpose = 'care_summary'`). It goes through the same source check and content screen as family updates. A failure gets one regeneration with feedback, then `needs_manual`. Text that fails a check is kept for audit but never returned by `get_care_insights`.
  - **Input:** the last 14 days of check-ins, the care log (fixed values only) and help/medicine alerts, i.e. only records the nurse can already read. No notes of any visibility, no free text, no medicine names, no alert titles, no staff names.
  - **Never shared:** a constraint stops a care summary from having a recipient, a family link or a publish date. Even `review_family_update` cannot publish one.
  - **Staff review:** **Looks right** or **Something is wrong** (reason required), both audited. No task is created.
- **Developer review: PENDING** for `..._1200_care_insights.sql` (input filter, pattern rules, access). Added to `docs/REVIEW.md` as rows 11–13.
- **Verified:**
  - `npm test`: 22/22 new checks pass. No new failures (208/213 overall; see the next point).
  - `npm run build` passes; there is no `sk-ant-` key or service-role reference in the bundle.
  - **Not verified yet:** the page in a browser and the Edge Function on the hosted project. The migration has not been pushed and the function has not been deployed.
- **Found, not caused by this change:** 5 checks in `audit`, `core_loop` and S1 fail between 7 pm and midnight New York time. The fixtures use the database's UTC `current_date`, while the app uses the organization's local day (America/New_York). The new suite uses `private.org_today()` and passes at any hour.

## 2026-12-05 — Reset, run and demo path (item 13)

- **Commands:**
  - `npm start` runs the app.
  - `npm test` runs S1–S8 and the supporting tests offline.
  - `npm run reset` clears and reseeds the hosted demo data.
  - `npm run verify` runs the tests plus the hosted security, smoke and accessibility checks.
- **Generated:** `README.md` and `docs/DEMO.md`. The demo guide covers the accounts, S1–S8, and the five behaviours the brief names: AI service down, restricted note excluded, blocked draft, sweep stopped, revoke cancelling a draft.
- **Seed:**
  - Frank now has a resident login (`frank@example.com`), so S2 ("Frank taps I need help") can be shown live.
  - His POA Gina has an approved link with check-ins and alerts. She approved it herself as his representative.
- **Input log in the UI:** each AI draft has a **What the AI was given** list in the caretaker's review panel, so the restricted-note exclusion (S7) can be shown, not just tested.
- **"Sweep stopped" demo:** done by switching the `missed-checkin-sweep` cron job off in the Supabase dashboard, which is the same thing a scheduler failure looks like. I chose not to add an in-app "pause sweep" control, because it would be a way to turn off missed-check-in detection.
- **Verified on the hosted project after reseeding:**
  - `npm run verify` passes.
  - Frank tapped "I need help" on a phone-sized screen and saw **Call 911**. Maria's alert list showed his alert after 1.6 s with no refresh, and Gina (POA) saw it on her Alerts page.
  - Maria's draft for Laura showed the input log with the family note and without the private memory note.
  - Helen tapped **Stop sharing** for Laura, and Maria's pending draft became **Cancelled**.
  - 0 console errors.
  - Reseeded afterwards.
- **Contrast gap found while writing the demo:**
  - The "I'm okay" and "Submit Check-In" buttons have gradient backgrounds. axe cannot measure those and reports them as "incomplete", not as failures.
  - Measured by hand: white on their light end was 2.3:1 and 3.7:1.
  - The colours are now darker (green-800 → green-700, blue-700 → blue-600).
  - `check:a11y` now checks every colour stop of a gradient. Confirmed that it fails on the old colours and passes on the new ones.



- **Generated:** `scripts/a11y-check.mjs` (`npm run check:a11y`). It runs a real browser at 360 px as the demo resident over all 6 patient screens, plus the check-in buttons and the "How are you feeling?" step. It checks:
  - axe-core with WCAG 2.1 A/AA rules, which includes the 4.5:1 contrast check;
  - all visible text is at least 18 px;
  - every tap target is at least 60×60 px;
  - no sideways scrolling at 360 px;
  - sentences on screen read at Flesch-Kincaid grade 8 or below, using the same formula as the database;
  - no alarming words.
- **To measure the check-in steps without writing to the hosted database,** the script answers the browser's check-in read with "none yet". It stops at the mood step without submitting.
- **Baseline before fixes:** 23 failures, but no axe structural violations, and every screen already fit 360 px. The failures:
  - contrast: grey helper text at 2.4–2.6:1, light-blue nav at 3.0:1, white on the red buttons at 3.8:1;
  - most secondary text at 10–16 px;
  - targets below 60 px: "Sign out", the phone links, "Mark done", "Skip questions", and the 6-item bottom nav (54 px wide each);
  - the word "emergency" twice.
- **Fixes:**
  - The patient portal's base text is now 18 px, and grey text was darkened to slate-600.
  - The header is brand-700, the red buttons are red-700, and amber text is amber-800.
  - The bottom nav is a 3 × 2 grid (120 × 64 px items with 18 px labels). "Appointments" is now labelled "Calendar" so it fits.
  - Phone numbers, "Sign out", "Mark done" and "Skip questions" are 60 px targets.
  - The empty states have a large version.
  - Calmer wording:
    - "If this is an emergency, call 911 now." became "If you are badly hurt or very unwell, call 911." The 911 button is unchanged.
    - "Emergency Contact" became "Your contact person".
- **Result:** all checks pass for Helen and for Robert.
- **How reading level is measured:** it is graded over sentences (paragraphs, list items, headings, labels with 4+ words), not over names, dates and button labels. Those have no sentences, so grading them gave a meaningless grade 12.
- **Not changed:** the server's `submit_check_in` still returns the old guidance text in its response, but the app does not display it; the screen text comes from the app.



- **Generated:**
  - `tests/scenarios/acceptance.test.mjs`: S1–S8, each following the design's §8.4 wording.
  - `tests/report.mjs`: a reporter that prints PASS/FAIL per scenario, then per supporting test file, then any failures.
  - `npm test` runs everything (191 checks) and exits 1 on any failure; this was checked with a deliberately failing test.
  - S9 is listed as deferred (FR-09 handover, out of scope in the brief).
- **Real gap found by S8, fixed in migration `..._1100_screen_s8.sql`:**
  - The design's own S8 sentence, "Robert's blood pressure medication should be increased.", **passed the content screen**. The medication-advice pattern matched only the base verb before the medicine ("increase her medication").
  - Added any verb form, the object-first order ("medication … should be increased") and "take more/less/extra", plus common condition names.
  - S8 now also checks 7 other phrasings, and that an ordinary sentence is not blocked.
  - Confirmed: with 1100 removed, S8 fails.
- **"The rejection is counted" (S8), developer review needed:**
  - A draft whose AI output has prohibited content is now marked `auto_blocked`. It counts as a rejection for the R6 weekly stop rule, even if a caretaker rewrites and approves it.
  - Length or reading-level problems alone still block approval but are not counted.
  - The stop-rule calculation moved into `private.apply_stop_rule`, used by both review and recording. Its two functions were copied from 0900 with the changed lines marked `1100`.
  - This makes the stop rule stricter, never looser.
- **Developer review: PENDING** for `..._1100_screen_s8.sql`.
- **What the scenarios cannot measure at database level:** on-screen time (check-in under 15 s) and cross-device latency (10 s). Those were checked by hand on the hosted project (items 4–6) and are part of the demo path (item 13).
- **Label fix:** two sharing tests were named after the wrong design scenarios (the son is S5, not S6). They were renamed.



- **Generated:** `scripts/security-check.mjs` (`npm run check:security`, 25 checks) and `docs/SECURITY.md`.
- **Checked on the hosted project (all pass):**
  - **Transport:** https only; TLS 1.3 by default, TLS 1.2 accepted, TLS 1.1 refused by the server; plain http gets a 301 redirect to https.
  - **Keys:** the only key in the built app is the anon key. There is no LLM key or service-role reference in the bundle, and no secret in any tracked file.
  - **URLs:** route parameters are ids only, and all 7 dynamic links interpolate only `.id`. No query string carries personal or health data.
  - **Not signed in:** 0 rows from six sensitive tables; opening a record and deleting audit entries are refused; sign-up is turned off.
  - **Sessions:** the staff idle limit is 30 minutes.
- **Admin view of failed logins and denied access:** done in item 8 (Audit Log filters).
- **Interpretation:** "no identifiers in URLs" is read as no *patient* identifiers (name, date of birth, contact details, health data). Random record ids stay in URLs, because the design's own FR-01 test opens Helen's record by URL and expects it to be refused and logged.
- **Honest limits written down:**
  - Encryption at rest is Supabase's statement, not verified here, and there is no field-level encryption.
  - Admin MFA is not implemented.
  - The idle timeout is enforced in the browser only.
  - The minimum password length comes from the Supabase settings.
  - RLS-filtered table reads are not logged; the logged functions are.



- **Generated:**
  - Migration `..._1000_audit_triggers.sql` and `tests/db/audit.test.mjs` (17 tests: the 12 known actions plus limits).
  - Failed-login reporting in `AuthContext`, and new admin Audit Log filters: denied access, failed logins, edit/delete attempts, logins and changes.
- **Developer review: PENDING** for `..._1000_audit_triggers.sql`, in particular the audit_events refusal triggers and `log_failed_login`.
- **The 12 known actions**, each with actor (or "system"), time and, for changes, the prior value:
  1. Login
  2. Failed login
  3. Check-in
  4. Alert created
  5. Alert started
  6. Alert resolved
  7. Note created
  8. Note visibility changed
  9. Sharing change
  10. AI update approved
  11. Denied access
  12. Attempt to edit or delete the log
  
  Items 9–11 were already written by their RPCs. The others are now triggers, so no code path can skip them.
- **Privacy:** note bodies and check-in free text are never copied into the log, because admins can read it and a private note must stay private. The log keeps only visibility, type and length. A test checks that a private note's body appears nowhere in the log.
- **Decision (developer, 2026-12-05): edit and delete attempts are refused AND logged.**
  - Before, a trigger raised an error. That refused the change but rolled back any log entry too, so attempts left no trace.
  - Now there are two refusal layers, neither of which raises:
    - RLS has no UPDATE/DELETE policy, so no row matches.
    - A row trigger skips every row, even for the service role and the table owner.
  - A statement trigger logs each attempt with the user and database role. The caller sees "0 rows changed".
  - To let signed-in users' attempts reach that trigger, `authenticated` was granted UPDATE/DELETE on the table. Anonymous callers still get a permission error.
  - TRUNCATE still raises; it cannot be skipped and logged.
  - Two older tests that expected an error now check that nothing changed and the attempt was logged.
- **Decision (developer, 2026-12-05): failed logins are reported by the app.**
  - On this plan, Supabase Auth does not tell the database about failed sign-ins, so the login page calls `log_failed_login(email)` on wrong credentials.
  - **Honest limit:** anyone can call it, so an entry means a failure was *reported*. It returns nothing, so it cannot reveal accounts, and it is capped at 10 per email and 300 in total per 10 minutes.
  - Successful logins come from Supabase Auth's own `last_sign_in_at` update and cannot be faked from the browser.
- **Found while testing:** a late check-in on a missed day keeps the status "missed", so a status-only trigger would have missed it. The trigger now also watches `late` and `submitted_at`.
- **Verified on the hosted project** (migration pushed, demo data reseeded):
  - Real logins appear as `auth.login`, so Supabase Auth's update fires the trigger.
  - A wrong password on the login page appears under "Failed logins" as "Not signed in · admin@example.com".
  - Through the REST API, the admin's delete and the caretaker's update of audit entries changed 0 rows. Both are listed under "Edit/delete attempts". An anonymous delete got a permission error (42501).
  - Helen pressed "I need help", and Maria's dashboard showed "Needs Help". After the alert was resolved, it showed "Helped".
  - 0 console errors.
- **Bug found by that check:** the first version fired the failed-login report with `void supabase.rpc(...)`. supabase-js sends a request only when it is awaited, so nothing was recorded. It is now awaited. No other call in the app has this pattern.
- **Item 9 (developer decision):** a resident whose help request is resolved now shows "Helped" (green) instead of "Needs Help" all day. The check-in record stays `needs_help` for the history, and "checked in" counts include helped residents.

## 2026-12-05 — AI family update (items 7, 13)

- **Generated:**
  - Migration `..._0900_ai_family_update.sql` and `tests/db/ai_update.test.mjs` (30 tests).
  - Edge Function `supabase/functions/family-update` with two shared modules:
    - `_shared/family_update.ts`: the pipeline, prompt, output schema and deterministic stub.
    - `_shared/anthropic_llm.ts`: the Claude adapter.
  - Caretaker "Family Updates" tab (`src/components/AiDraftsPanel.tsx`), a "Weekly Updates" section on the family Updates page, and an admin banner to resume drafting.
- **Developer review: PENDING** for:
  - the input filter in `start_family_update`;
  - the source check in `record_family_update_output`;
  - the review state machine in `review_family_update`.
  
  The brief requires the AI input filter to be reviewed line by line.
- **How it works:**
  - **Who can ask:** only care staff for the resident, and only for an approved link that includes `ai_updates` and was approved by the current decider.
  - **Input filter (database, not the function):**
    - last 7 days, approved categories only;
    - notes only when `family_visible`;
    - no medication names, alert messages or staff names.
    
    Exactly what was sent is stored in `ai_drafts.input_payload` and `input_record_ids`. Tests check that private, staff-only and patient-only notes never appear there.
  - **Source check:**
    - every statement must cite at least one id from the input;
    - on failure, the model is asked once more with the problems; a second failure sets `needs_manual`.
  - **Content screen:**
    - patterns for diagnosis, medicine advice, treatment advice, capacity judgments and alarming words, plus the organization's own blocked terms;
    - over 120 words or above grade 8 (Flesch-Kincaid) also blocks.
    
    Hits are shown to the reviewer, and approval is refused while any remain (S8).
  - **Statuses:** requested → pending_review | needs_manual → approved | rejected | cancelled.
    - Rejecting needs a reason.
    - Editing keeps `original_text`.
    - The model output is recorded only with the service-role key (Edge Function secret).
    - Approval needs a signed-in caretaker or admin; the service role is refused, so the AI cannot approve its own output.
  - **Fallback:** if the model errors, refuses, returns a bad shape, or takes over 30 s, the draft becomes `needs_manual` and the caretaker writes it by hand.
  - **Stop rule (R6):** when 5 or more drafts were reviewed in 7 days and the rejection rate is over the threshold (20%), drafting turns off, admins get one alert per week, and the change is audited. Only an admin can resume it.
- **Access fix found while building the family page:**
  - The 0200 policy let a family member select the approved draft row itself, which includes `original_text` (the AI's unedited wording, possibly the blocked advice), the statements, the checks and the model input. None of that was approved for them.
  - Direct reads of `ai_drafts` are now staff-only. Family get approved updates only through `get_family_view`, which returns id, text and date.
  - This tightens a control. The tests now read through the view and assert that no other fields come back.
- **LLM adapter (item 13):**
  - `LLM_PROVIDER` is a Supabase secret: `stub` (default, deterministic, no key needed) or `anthropic`.
  - The stub has demo scenarios: normal, bad advice, unsourced, model down, and too slow. They are honored only in stub mode.
  - The Claude adapter uses `claude-opus-5-5` with structured JSON output and no SDK retries, so the 30 s limit holds. Server-side fallback (`fallbacks: 'default'`) is on: if the model declines, the API retries on a fallback model in the same call.
  - The API key is only ever a Supabase secret, never in the browser or the repository.
- **Verified on the hosted project:**
  - Done: migration pushed, function deployed, `LLM_PROVIDER=stub`.
  - S8: the bad-advice draft was ready in about 2 s and showed 7 screen hits. Approve was disabled.
  - The caretaker removed the sentence (the original was kept), the checks passed, and she approved.
  - Laura's Updates page shows only the edited text, marked "Reviewed by care staff".
  - Model down: the draft went to "Write by hand" and was rejected with a reason.
  - Model slow: the draft became `needs_manual` after 31 s (cut off at 30 s).
  - Every stored model input held 13 records with 1 family-visible note and 0 restricted notes.
  - A caretaker calling `record_family_update_output` got "permission denied" (42501).
  - Laura's direct read of `ai_drafts` returned nothing.
  - The audit trail shows requested, generated, edited, approved, needs_manual and rejected, each with its actor role.
  - 0 console errors.
- **Tests:**
  - The Node tests import the same TypeScript pipeline the Edge Function runs, against the real migrations in PGlite.
  - Deno is not installed locally, so the function entry file (`index.ts`) is not type-checked here; the Supabase CLI bundles it on deploy.

## 2026-12-05 — Family sharing (item 6)

- **Generated:**
  - Migration `..._0800_family_sharing.sql` and `tests/db/sharing.test.mjs` (27 tests).
  - `src/components/SharingManager.tsx`, used by the patient's new "Sharing" tab and by a family "Sharing" tab that appears only for representatives.
  - An invite form on the caretaker Family Access tab.
  - `src/components/DecisionMakerModal.tsx`, opened by a "Decision-maker" button on admin Patients.
- **Developer review: PENDING** for `..._0800_family_sharing.sql` (the brief requires the sharing check to be reviewed line by line).
- **Rules:**
  - Only the person who decides (the patient if independent, else the documented representative) can approve, decline, change categories or revoke. Caretakers and admins can only invite. Every refusal is logged and every decision is audited with prior and new values.
  - Revocation is immediate on the server, because `family_can` requires an approved link. It also cancels unpublished AI drafts for that link. Removing only the `ai_updates` category cancels them too.
  - Changing independence mode is admin-only and needs a reason and a document reference. Approvals made by the previous decider were already refused by R1.2. They now go back to "invited", with a task for the new decider, so the pause is visible instead of silent.
  - Invites to emails without an account are kept, but cannot be approved until an account exists (signup is off; admins create accounts).
- **UI fix found while testing:** the family dashboard showed "No upcoming appointments" to a relative who is not allowed to see appointments, which reads as a fact. It now shows only shared sections, plus a line saying what is shared.
- **Verified in a real browser (hosted):**
  - S6: Mark saw nothing; Helen approved check-in only on a phone-sized screen; Mark then saw only check-ins.
  - S5: Maria invited Susan for Frank; Maria has no approve button; Gina (POA) got a Sharing tab and approved.
  - Helen revoked Laura; on next load Laura sees no residents, and her data call returns nothing.
  - The audit page shows invited, approved and revoked.
  - 0 console errors.
  - The demo data was reseeded afterwards.
- **Known limit:** a family member's already-open page keeps what it showed until they refresh. Realtime does not send them the revoke, because they can no longer read that row. Every new request is refused.
- **Test fixes, not control changes:** the family view key is `check_ins` (the test said `check_in`). The direct-write test now checks that the update matched no rows.

## 2026-12-05 — Missed check-in sweep, heartbeat, escalation (items 5, 9)

- **Generated:** migration `..._0700_sweep.sql`, `tests/db/sweep.test.mjs` (17 tests), admin dashboard sweep-health line, and an "Escalated" badge on alert lists.
- **Developer review: PENDING** for `..._0700_sweep.sql` (the brief requires the sweep to be reviewed line by line).
- **Design:**
  - The sweep, escalation and watchdog are plain SQL functions in the `private` schema, run by pg_cron (sweep every 5 minutes; escalation and heartbeat check every minute). Clients cannot execute them (tested).
  - Each function takes a "now" argument, so tests control time instead of waiting.
  - **Idempotent:** one check-in row per patient per day, and dedupe keys on the alert (`missed_check_in:<patient>:<date>`) and the task. Two runs, or two overlapping runs, add nothing (tested).
  - **Heartbeat:** every sweep run writes a `job_heartbeats` row, even when it finds nothing. If there is no heartbeat for 10 minutes (`rule_configs.heartbeat_stale_minutes`), each org's admin gets one urgent alert and task per outage.
  - **Escalation:** urgent or high alerts still `new` after 15 minutes get `escalated_at`, an admin "escalation" task and an audit entry. Status is not changed, so the alert state machine still holds (tested: start then resolve works after escalation).
  - **Honest limit:** the watchdog runs on the same pg_cron. If pg_cron or the database stops, nothing raises the alarm; that needs an outside monitor, which this prototype does not have.
  - pg_cron is not available in the local test database, so the migration schedules jobs only where the extension exists. The tests call the functions directly.
- **Item 9:** alert counts now have one stated definition.
  - "Active" means new plus in progress.
  - The banner counts urgent or high alerts "not yet picked up" (status new).
  - The caretaker card is now "New alerts" instead of mislabelled "Active alerts".
- **Test fixes, not control changes:** counts were limited to sweep-created alerts (dedupe-key prefix) because the fixtures already contain other alerts. The escalation tests start with no alerts because fixture alerts carry real-clock timestamps.
- **Hosted:** pushed with your approval. The first run on push marked Robert and Frank missed and opened two high alerts for Maria.

## 2026-12-05 — Caretaker care log; MFA marked not implemented (items 3, 4)

- **Generated:** `src/components/CareLog.tsx`, a new "Care Log" tab on the patient page.
  - Meals: breakfast, lunch and dinner, each eaten, partly or skipped.
  - Medications: given, refused or missed.
  - Location: sign out and mark returned.
  - Recent entries for the last 36 hours.
- **How it works:**
  - Entries are append-only; the newest entry for a meal, medication or location wins.
  - Refused or missed asks for confirmation (an optional "what happened" note) because it raises an alert. The alert itself comes from the database trigger (R4), not the screen, so a client cannot skip it.
  - The nurse role sees the log read-only, matching the `care_status_insert` policy.
  - No migration was needed; the table, policies and trigger already existed.
- **Verified in a real browser:**
  - Maria recorded lunch, sign-out and return, then "Metformin: Refused".
  - The nurse's open Alerts page showed "Helen Brooks refused evening medication" (High, New) **1.6 s** later, without a reload. The brief's target is 1 minute.
  - The nurse sees the entry but no record buttons.
  - 0 console errors.
- **MFA:** not implemented, by decision (it is the second item in the brief's cut order). Settings now says "Not implemented in this prototype" instead of "Coming soon". TOTP is switched on at the Supabase project level, but the app has no enrolment or challenge screens, so no account uses MFA.

## 2026-12-05 — Public signup off; out-of-scope screens removed (items 3, 9)

- **Hosted Auth config:**
  - `supabase/config.jsonc` was first aligned to the hosted project's current settings, so that `config push` would change exactly one thing: `enable_signup = false`.
  - The first push plan would have changed 14 settings, including turning MFA off. It was not run.
  - `config diff` now shows no differences. Accounts are created only by an admin or by the seed script.
- **Removed (out of scope per the brief):**
  - the caretaker "AI Care Insights (Preview)" panel (rule-based text labelled as AI; the real feature is item 7);
  - Analytics and Leaderboard (pages, routes, nav, skeletons);
  - caretaker scores, ranks and achievements (`useCaretakerStats`);
  - the rating card, column, reviews and stubs on the admin pages, plus `DataContext` and the `CareRating` type.
- **Add Patient:**
  - Now shown only to admins. Inserting a patient is admin-only in RLS (`patients_insert_admin`).
  - The `/caretaker/patients/add` route is now also admin-only.
  - Non-admins see "An administrator assigns patients" instead of a button that would fail.
- **Verified in a real browser:**
  - Admin: no Analytics, Leaderboard or ratings; `/admin/leaderboard` redirects to `/admin`; Assign still works; Add Patient is still available.
  - Maria and the nurse: no AI panel, achievements, performance card or Add Patient; `/caretaker/patients/add` redirects.
  - 0 console errors.
  - DB tests: 68/68.
  - Production bundle contains none of the removed strings.
- Closes the first three "known gaps" in the entry below.

## 2026-12-05 — App switched to Supabase (items 1, 3, 4 in part)

- **Generated:**
  - New: `src/lib/supabase.ts`, `src/lib/mappers.ts`, `src/lib/helpContact.ts`, `src/components/AlertActions.tsx`.
  - Rewritten: `src/context/AuthContext.tsx`, `src/context/DataContext.tsx`, `pages/admin/AuditLog.tsx`, `pages/admin/UserManagement.tsx`, `pages/Signup.tsx`, `pages/InviteAccept.tsx`.
  - Edited: about 15 other pages.
- **Migrations:** `..._0300_app_support` (Realtime publication, appointment `status`, audit FK `restrict`), `..._0400_core_loop`, `..._0500_admin_users`, `..._0600_assignment_visibility`.
- **Developer review: PENDING** for `..._0400_core_loop.sql` (check-in and alert state machines, R4 trigger).
- **Removed:**
  - `src/data/mockData.ts`, and all localStorage data and passwords;
  - open self-signup (it allowed choosing the admin role);
  - client-side invite tokens (they granted access without the patient's approval);
  - the caretaker rating page (not in the design);
  - note delete buttons (no client deletes);
  - the landing-page demo accounts.
- **Approach:** the pages keep their existing types. `mappers.ts` converts design-vocabulary rows (e.g. alert `help`, severity `normal`) to the UI types, so the pages did not need rewriting.
- **Bug caught in review (before testing):** `transition_alert`'s permission check returned NULL for alerts with no `owner_id`. In PL/pgSQL, `IF NOT NULL` is skipped, so an outsider could have transitioned role-owned alerts. Fixed with `coalesce(..., false)`, and a regression test was added.
- **Test fixes, not control changes:**
  - Fixtures no longer hand-insert the medication alert, because the R4 trigger now creates it.
  - The schema test now starts an alert before resolving it.
- **Verified in a real browser** (Playwright + Chromium, against the hosted project):
  - Helen's "I need help" reached Maria's open alerts page in **2.6 s** without a reload (FR-03 target: 10 s).
  - The help screen shows Call 911 and Call Maria.
  - Resolving requires a note.
  - Laura sees only her categories, and never the private memory note.
  - Dan opening Helen's URL is refused and logged.
  - The admin audit page lists the denials.
  - 0 console errors.
- **Production bundle scanned:** no demo password, no demo emails, no service key, no old mock data.
- **Known gaps (not done yet):**
  - The caretaker dashboard still shows the old "AI Care Insights (Preview)" panel. It is not real AI and is not item 7.
  - Ratings, Leaderboard and Analytics are still visible (out of scope).
  - The nurse sees "Add Patient", which RLS refuses.
  - React StrictMode double-runs effects in dev, so a denied URL visit logs twice in development.
  - Supabase project setting "Allow new users to sign up" should be turned off in the dashboard. Signups get no profile and therefore no access, but should not be possible at all.

## 2026-12-05 — Item 1 (part): seed data and live verification

- **Generated:** `scripts/seed.mjs` (`npm run db:seed`), `scripts/smoke-remote.mjs` (`npm run smoke:remote`).
- **Seed:** 10 real Supabase Auth users (synthetic, shared demo password), 3 design residents, current-relative dates. Re-runnable: fixed IDs; activity rows for seeded patients are rebuilt; audit rows are never deleted.
- **Removed from seed (vs mockData.ts):** Eleanor Davis, Marcus Webb, Sarah Johnson, all "Demo *" accounts — not in the design.
- **Added, with reason:** second caretaker Dan Price (FR-01 unassigned-caretaker test); Frank's POA Gina Romano (represented mode, FR-07); nurse Nina Patel (R4).
- **Deviation from FR table:** Helen's daughter also gets `ai_updates`. The FR list gives four categories, but S7 sends her an AI update, which I-10 requires that category for.
- **S7 fixture:** Helen has a private note about memory that must never reach the AI or family.
- **Verified live:** 26/26 checks as real signed-in users with only the public anon key. Covers Dan, Mark, Laura, Susan, Maria, nurse, Helen, Gina, admin, anon, and the denial audit entries.
- **Found:** `audit_events.patient_id` is `on delete set null`, but the insert-only trigger refuses that update. So any patient with audit history cannot be hard-deleted. Acceptable (patients are deactivated, never deleted), but the FK should become `on delete restrict` for a clearer error.

## 2026-12-05 — Item 2: access control (RLS)

- **Generated:** `supabase/migrations/20261205000200_access_control.sql`, `tests/db/rls.test.mjs`, `tests/db/fixtures.mjs`, `tests/db/harness.mjs`.
- **Developer review: PENDING.** Pushed to the hosted project before line-by-line review, at the developer's choice. Record the review outcome here.
- **Tests:** 35 RLS tests, all roles, incl. unassigned caretaker, ended assignment, invited-not-approved son, forged link (R1.2), deactivated user, second org, anon.
- **Test fixes, not control changes:** two failing tests were wrong (unordered audit rows; expected an error where RLS gives a 0-row update). The policies were not changed to make tests pass.
- **Design decisions made during implementation:**
  - Nurse scope defined (design §2 role table): org patients' health data and medication/help alerts only. No notes, appointments, reminders, family links, or drafts.
  - Family has **no direct read** of `patients`/`care_info`. Name and categories come from `my_family_patients()` and `get_family_view()` (I-07), so unapproved categories are absent from the response.
  - Family see only their **approved** links. An invited relative sees nothing, not even the pending link row.
  - The representative sees the patient row and family links (to manage sharing), not care info.
  - Independence and representative fields cannot be changed by any direct update, including by admins. Changes go only through the item 6 RPC (FR-07).
  - Alerts, tasks, check-ins, family links, and drafts have no client write policies. Writes go through RPCs that enforce the state machines (items 4, 6, 7).
- **Honest limit, denied-access logging:** RPC paths (`get_patient_record`, `get_family_view`) log `access.denied`. Direct table reads filtered by RLS are **not** logged: Postgres has no hook for hidden rows, and a failed statement rolls back its own trigger.

## 2026-12-05 — Item 1 (part): schema

- **Generated:** `supabase/migrations/20261205000100_core_schema.sql`, `tests/db/schema.test.mjs` (13 tests).
- **Edited before applying:** removed `FORCE ROW LEVEL SECURITY`, which would have blocked the server-side history trigger.
- **Design changes forced by implementation:**
  - Added `organizations` and `profiles`. Supabase Auth needs a profile row, and "admin sees all in org" needs an org.
  - Added a `medications` table, because CareStatusEntry has a `medication_id`.
  - Added `owner_role` on alerts and tasks (R4 routes medication alerts to the nurse *role*).
  - Added a `dedupe_key` on alerts and tasks for sweep idempotency (I-09).
  - Added `meal_slot`, needed for "lunch skipped".
  - Added `cancelled` to task status, so cancelling a draft can close its review task.
  - Kept `appointments` and `reminders` tables for existing pages.
  - Added `job_heartbeats` (R2.4).
  - Not built: Handover (FR-09, deferred) and care ratings (not in design).
- **Move off localStorage:** data moves to hosted Supabase Postgres (project `Senior Signal`). Test harness uses PGlite (in-process Postgres) so tests need no Docker or secrets.
