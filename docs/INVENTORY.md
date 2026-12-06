# Senior Signal — Inventory (Work item 0)

Date: 2026-12-05. Source: read of `src/` at commit 0c97a75 plus uncommitted working-tree changes.

## How data flows today

- **All data** lives in `src/context/DataContext.tsx`. It seeds from `src/data/mockData.ts` and persists every collection to localStorage (`ss_patients`, `ss_checkins`, `ss_reminders`, `ss_appointments`, `ss_alerts`, `ss_notes`, `ss_invites`, `ss_ratings`, `ss_patient_access`).
- Every role's browser loads **every** record. Role filtering is done in JS helpers (`getPatientsForUser`, `getNotesForPatient`). This is not access control.
- **Auth** (`src/context/AuthContext.tsx`) compares plaintext passwords against `DEMO_ACCOUNTS` in the bundle plus `ss_passwords` in localStorage. Signup creates users client-side. The session is a JSON user in `ss_auth_user` that anyone can edit to become admin.
- Other direct localStorage users: `ErrorContext`, `ErrorBoundary`, `useNotifPrefs`, `Login`, `admin/UserManagement` (deactivation list), `admin/Settings`.
- Direct imports of `MOCK_*`/`DEMO_ACCOUNTS` outside the data layer: `admin/UserManagement.tsx`, `patient/RateCaretaker.tsx`.
- No backend, no network calls, no AI code, no tests.

## Data model gaps vs design

| Design record | Today | Action |
|---|---|---|
| Patient (+ independence_mode, representative) | `Patient`, no independence or representative fields | Extend |
| CaretakerAssignment | `PatientAccess` with `access_role='caretaker'` | Replace with table |
| FamilyLink (status, categories[], approved_by) | `PatientAccess` family rows + `FamilyInvite` (no categories, no patient approval) | Replace |
| CheckIn (unique patient+date) | Exists; uniqueness enforced only in JS | Keep shape, enforce in DB |
| CareStatusEntry (meals, meds given/refused/missed, on/off-site) | **Missing** | New |
| Note (visibility) | Exists, 4 visibilities match | Keep shape, enforce in RLS |
| CareInfo + history | Free-text fields on Patient | New (history deferred per brief) |
| Alert | Exists; status set freely | Keep shape, add server state machine + resolution note |
| Task | **Missing** | New |
| AIDraft | **Missing** | New |
| AuditEvent | **Missing**; audit page is *derived* from other collections | New, insert-only |
| RuleConfig | **Missing** | New |
| Nurse/wellness role | **Missing** from `UserRole` | New role; define scope (item 2) |

## Per page: keep / replace / missing

**Public**
- `Landing` — keep.
- `Login` — replace auth with Supabase; demo buttons fill `demo1234` (password in bundle) → gate behind a dev-only flag or document as synthetic.
- `Signup` — open self-signup with role picker lets anyone become admin. Replace: remove or restrict to invite-only.
- `InviteAccept` — replace with FamilyLink pending flow (item 6).

**Patient**
- `Home` — keep layout. Check-in exists ("I'm okay"/"I need help", mood, medication) → rewire to DB. 911 text exists; **missing** call button (`tel:`) and offline cache. Text uses `text-sm`/`text-xs` in places → fails 18px rule (item 11).
- `Reminders`, `Appointments`, `Notes`, `Contact` — rewire to DB. Appointments/reminders recurrence is deferred.
- `RateCaretaker` — imports mock users directly; not in design. Remove or keep as an out-of-scope extra (decision).
- **Missing**: sharing page (approve/decline/revoke, categories, "who can see what").

**Caretaker**
- `Dashboard`, `Patients`, `PatientDetail`, `EditPatient`, `AddPatient`, `Alerts`, `Notes`, `Schedule`, `Appointments`, `Reminders`, `Settings` — keep UI, rewire to DB.
- `Alerts` — status changes freely; needs server-enforced transitions and a required resolution note.
- `Notes` — visibility picker exists; default must be `caretaker_only` (check).
- **Missing**: care-status entry (meals, meds given/refused/missed, on/off-site); family invite → pending link + patient task; AI draft review queue.
- Admins can open the caretaker portal (`RequireAuth role={['admin','caretaker']}`) — fine if RLS allows admin, note it.

**Family**
- `Dashboard`, `Updates`, `Alerts` — currently read all notes/alerts and filter to `family_visible` in JS; ignore categories. Replace with category-scoped queries; Updates becomes approved AI drafts.
- `Settings` — notification prefs in localStorage; keep as local UI prefs or move to DB.

**Admin**
- `Dashboard` — banner counts `new` + urgent/high; card counts all non-resolved → the 3-vs-5 mismatch. Fix labels/definitions (item 9).
- `AuditLog` — replace source with `audit_event` table; add failed-login / denied-access view (item 12).
- `UserManagement` — deactivation via localStorage; replace with Supabase Auth admin via Edge Function.
- `Patients`, `Caretakers`, `Alerts`, `Settings` — rewire.
- `Analytics`, `Leaderboard` — analytics deferred (FR-16). Leave as-is on mock or hide; must not be presented as built.
- **Missing**: independence-mode change (admin-only, reason + document ref), heartbeat/sweep status.

**Cross-cutting**
- `GlobalSearch` — searches the full client-side notes/alerts arrays; private filtered in JS only. Replace with server-side search under RLS.
- Seed: dates fixed in 2024; extra people (Eleanor Davis, Marcus Webb, Sarah Johnson, Demo *) not in design.

## Housekeeping before starting

- Uncommitted changes in 5 files + new `PageSkeletons.tsx` — commit or set aside first.
- Untracked Finder duplicates: `src/App 2.tsx`, `src/components/layout/AdminLayout 2.tsx`, `src/pages/caretaker/Appointments 2.tsx` — delete.
- Tooling not installed on this machine: Docker, Supabase CLI, Deno.
