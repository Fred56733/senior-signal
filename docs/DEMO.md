# Demo path (work item 13)

A walkthrough of the design's acceptance scenarios (S1–S8) and the five behaviours
the brief asks to see:

- the AI service being down;
- a restricted note being left out;
- a blocked draft;
- the sweep stopping;
- a revoke cancelling a draft.

All data is synthetic. Every account uses the password `SeniorSignal-demo-2026`.

## Before you start

```bash
npm run reset     # clear and reseed the demo data on the hosted project
npm start         # the app at http://localhost:5173
```

Use two browser windows so you can watch one screen change while you act in the other. Make the resident's window phone-sized (about 360 px wide). Use a private window for each extra account.

| Who | Email | Role in the story |
|---|---|---|
| Alex Morgan | `admin@example.com` | Admin: escalations, sweep health, audit log |
| Maria Lopez | `caretaker@example.com` | Caretaker for all three residents |
| Nina Patel | `nurse@example.com` | Nurse: gets medication alerts |
| Robert Miller | `robert@example.com` | Resident, independent; daughter Susan |
| Helen Brooks | `helen@example.com` | Resident, independent; daughter Laura, son Mark (invited) |
| Frank Romano | `frank@example.com` | Resident, represented by his POA Gina |
| Susan Miller | `susan@example.com` | Robert's daughter: check-ins and appointments |
| Laura Brooks | `laura@example.com` | Helen's daughter: check-ins, meals and medicine, alerts, notes, written updates |
| Mark Brooks | `mark@example.com` | Helen's son: invited, not approved |
| Gina Romano | `gina@example.com` | Frank's healthcare POA: decides his sharing; sees check-ins and alerts |

## The scenarios

**S1 · Robert checks in.**
1. Robert taps **I'm okay**, picks **Good**, answers **Yes** to medication, and submits. The quickest check-in is two taps: **I'm okay**, then **Skip questions and submit** (the design allows 3 or fewer).
2. Maria's dashboard shows him checked in within seconds, with no refresh.
3. Susan's Overview shows today's check-in and the time.

**S2 · Frank asks for help.**
1. Frank taps **I need help**. *Expect:* "Help is on the way" and a **Call 911** button.
2. Maria gets an urgent alert in seconds. Gina's Alerts page shows it too, because Frank's sharing includes alerts.
3. Maria opens the alert and taps **Start**. **Resolve** needs a note; without one it is refused.
4. *Escalation:* leave a help alert untouched. After 15 minutes the admin gets an escalation task, and the alert shows **Escalated**. The cron job checks every minute.

**S3 · Helen misses her 9:00 check-in.**
- If you demo after 9:35 AM (New York time) and Helen has not checked in, the sweep has already marked her missed. It runs every 5 minutes.
- Maria has a "missed check-in" alert, and Laura sees it.
- Before 9:30 nothing happens. There is no manual step. `npm test` replays this with a fixed clock (9:29 → nothing, 9:35 → missed).

**S4 · Helen's day.**
1. Maria opens Helen → **Care Log** and records: lunch **Skipped**, **Sign out**, **Mark returned**, and the evening medicine **Refused** (it asks to confirm).
2. Nina, the nurse, gets the medication alert within a minute.
3. Laura's Overview shows all of it, without the medicine's name.

**S5 · Helen's son.**
1. Mark signs in and sees no residents at all.
2. Helen opens **Sharing**: "Mark Brooks (son) asked to see your updates." She approves with **Daily check-in** only.
3. Mark refreshes and sees Helen's check-ins only: no notes, alerts or written updates.

**S6 · Robert takes back appointments.**
1. Robert → **Sharing** → Susan → **Change** → untick **Appointments** → save.
2. Susan's appointments disappear on her next load. Every request for them is refused from that moment.
3. Alex → **Audit Log** shows `family_link.categories_changed` by Robert, with the before and after values.

**S7 · AI update with a private note.** Helen's record has a private note: "Helen seemed unsure of the day twice; watching her memory."
1. Maria → Helen → **Family Updates** → **Draft update for Laura Brooks**.
2. Open **What the AI was given**: check-ins, meals and the family-visible note only. The private note is not there. **This is the restricted-note exclusion.**
3. Laura's Updates page shows nothing new yet.
4. Maria taps **Approve and share**. Laura now sees it under **Weekly Updates**.

**S8 · Medicine advice is blocked.**
1. Maria → **Demo options** → **Draft with medicine advice (S8)** → **Draft update for …**.
2. The draft lists the problems ("Medicine or dose advice", "Alarming words"), and **Approve and share** is disabled. **This is the blocked draft.**
3. **Edit**: remove the last sentences. The checks update as you type. **Save**, then **Approve and share**.
4. The AI's original wording is kept in the record, and the block counts as a rejection for the weekly stop rule.

## The five behaviours the brief asks to see

| Behaviour | How to show it |
|---|---|
| **AI service down** | Maria → **Demo options** → **AI service down** → **Draft update**. *Expect:* "Write by hand"; nothing reaches the family. **AI too slow (30 s)** gives the same result after 30 seconds. |
| **Restricted note excluded** | S7, step 2: the input log under **What the AI was given**. |
| **Blocked prohibited draft** | S8. |
| **Sweep stopped** | Supabase dashboard → *Integrations* → *Cron* → switch off `missed-checkin-sweep`, as if the scheduler had failed. Within about 11 minutes, Alex's dashboard line turns red ("not running") and an urgent alert, **Missed check-in sweep has stopped**, appears with a task. Switch the job back on afterwards. |
| **Revoked sharing cancels a draft** | Maria drafts an update for Laura and leaves it unapproved. Helen → **Sharing** → Laura → **Stop sharing** (or untick **Written updates**). Maria's draft now shows **Cancelled**; Laura never sees it. |

## Also worth showing

- **Audit Log** (Alex): filters for denied access, failed logins, edit/delete attempts, logins and changes.
  - Sign in with a wrong password, and it appears under **Failed logins**.
- **Out-of-scope access:** Dan (`caretaker2@example.com`) is not assigned to Helen. Opening Helen's record by URL is refused and logged.
- **Idle timeout:** staff are signed out after 30 minutes without activity.

## AI Care Briefing (staff)

**Alex's Overview** has a **Residents needing attention** card: residents whose last 7 days match a pattern rule. **AI Care Briefing** opens the page.

Maria (or Nina, the nurse) → **AI Briefing**. Residents with patterns are listed first. Open one:

- **Patterns** come from fixed rules, not AI. Each shows how many records it is based on. In the demo data Helen missed 2 check-ins this week, so she shows "2 missed check-ins in the last 7 days".
- Check-ins are always counted out of 7 days, the same on every screen: the briefing ("Helen checked in on 4 of the last 7 days so far"), the family update, the Check-Ins tab ("4 of 7") and Laura's 7-Day Check-In tile ("4/7 so far"). "So far" disappears once today's check-in is in.
- **Write a briefing**: the AI summarizes the last 7 days from what *you* may see. Each sentence has **Sources**. Then choose **Looks right** or **Something is wrong**.
- **Records from the last 7 days** are always there, so the page works when the AI is down.
- **Nina's briefing for Helen** has no notes or appointments, because a nurse can't see those. Only you see your own briefing.
- **Family update for Laura (daughter)**: a new family draft built only from what Helen shares with Laura. It opens Helen's **Family Updates** tab for review.
- **Demo options** (stub only):
  - **Briefing with medicine advice**: that one line shows as "Held back: medicine or dose advice", and the rest shows.
  - **AI service down**: the patterns and records stay, with a short reason.
- Dan opening an unassigned resident's briefing is refused and logged, like the record itself.

## Afterwards

Run `npm run reset` to put the demo data back. The audit log keeps everything, because it is insert-only.

## What runs without the browser

- `npm test`: S1–S8 and 193 supporting checks, in an in-process database with a fixed clock and the stub AI. No network or keys are needed.
- `npm run verify`: everything, including the hosted checks (`smoke:remote`, `check:security`, `check:a11y`).
