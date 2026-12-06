# Security properties (work item 12)

What this prototype protects, how, and how to check it. Claims are limited to what
was tested here or is stated by the hosting provider (and marked as such). This is a
prototype with synthetic data only. It makes **no HIPAA or other compliance claim**.

Run the checks:

| Command | What it checks |
|---|---|
| `npm run check:security` | Transport, keys in the build and the repo, URLs, what the public key can do, sign-up off, idle timeout |
| `npm run smoke:remote` | Role-scoped access on the hosted project (FR-01: URL, search and API refused alike; denied attempts logged) |
| `npm run test:db` | Every access rule, state machine and audit trigger, against the real migrations |

## In transit (NFR-02: TLS 1.2+)

- The browser talks to the API at an `https://` address. There is no other server.
- **Checked:** TLS 1.3 by default; TLS 1.2 accepted; **TLS 1.1 refused by the server** (protocol-version alert); plain `http://` answered with a 301 redirect to `https://`, never with data.
- The local dev server (`http://localhost:5173`) is plain HTTP on the developer's own machine only. A deployed build must be served over HTTPS (any static host does this by default).

## At rest

- **Database storage:** the database runs on hosted Supabase. Supabase states that customer data is encrypted at rest (AES-256). *Provider statement; this project did not and cannot verify it.*
- **Passwords:** handled by Supabase Auth and stored only as bcrypt hashes. The app never sees or stores a password. The minimum length is 12 characters, set in `supabase/config.jsonc` and applied to the hosted project with `supabase config push`; Supabase Auth refuses a shorter password, and the app's change-password form says so first.
- **Not done:** there is no extra application-level encryption of individual fields (for example notes or care info). Anyone with database-owner access, such as the Supabase dashboard or the service-role key, can read everything. That is why that key never leaves the server (below).

## Keys and secrets

| Secret | Where it lives | Reaches the browser? |
|---|---|---|
| Anon (public) key | `.env.local`, then built into the app | Yes, by design; RLS decides what it can read |
| Service-role key | `.env.server.local` (git-ignored), used only by the seed script; Supabase injects it into the Edge Function | **No** |
| LLM API key (`ANTHROPIC_API_KEY`) | Supabase Edge Function secret only, when `LLM_PROVIDER=anthropic`. Used only by the `ai-draft` Edge Function | **No** |

**Checked:**
- The only JWT in the built app has role `anon`.
- There is no `sk-ant-` key and no reference to the service-role variable in the bundle.
- No `.env` file with values is committed; only `.env.example` is.
- No service-role JWT or LLM key appears anywhere in the repository.

## Access control (NFR-02, FR-01)

- Every table has row-level security, deny by default. Rules run in the database, so a direct API call, a crafted URL and a search are refused the same way. Route guards in the app are a convenience, not the control.
- Not signed in, the public key reads 0 rows from patients, notes, care info, profiles, the audit log and AI drafts. Opening a patient record and deleting audit entries are refused (`42501`).
- **Public sign-up is off.** Accounts are created by admins. Checked: `signup_disabled`.
- The role-by-role results (unassigned caretaker, unapproved family member, nurse, patient, representative) are in `npm run smoke:remote` and `tests/db/rls.test.mjs`.

## AI Care Briefing (staff only; added 2026-12-05, reworked 2026-12-06)

- **One pipeline** (Edge Function `ai-draft`) serves both the staff briefing and the family update, with the same controls.
- **Input is read as the person asking.** `ai_draft_input` and `private.briefing_records` are SECURITY INVOKER, so the AI gets only records that person's RLS allows.
  - Private notes are never sent.
  - A nurse's briefing has no notes or appointments, and medicine and help alerts only.
- **The service role checks every record id before anything is stored or sent** (`set_ai_draft_input`): right resident, right type, inside the window, and an allowed note visibility or category. A failure is logged and becomes "write it by hand".
- **Held-back sentences.** A sentence with a diagnosis, medicine advice and so on is held back. Staff see only its label. Its text stays in the database for audit and is never returned: briefing rows have **no direct read policy**, and only `care_summary_view` reads them. Tested by a direct `select` as the author.
- **Who sees a briefing:** only the person who asked. It cannot be addressed to or published for anyone (table constraint), and it never counts towards the family-update stop rule.
- **Briefing to family update** starts a new family draft from that recipient's approved records. The briefing's text is never reused (`tests/db/care_insights.test.mjs`).
- **Limit (unchanged from 0900):** care staff can read raw family-update rows, including the AI's original text of a blocked draft. They are the reviewers who must rewrite it.

## URLs (NFR-02: no patient identifiers or health data in URLs)

- The only route parameters are opaque record ids (`/caretaker/patients/:id`) and an unused invite `:token`.
- No name, email, date of birth, phone, address or health information is put in a path or query string. Data queries filter by id only, and RPCs send their arguments in a POST body.
- **Checked** by scanning the router and every `navigate()`/`<Link>` target: all 7 dynamic links interpolate only `.id`.
- A record id in a URL reveals nothing by itself, and opening it without permission is refused and logged. The design's own FR-01 test does exactly that.

## Sessions and sign-in (NFR-02)

- Staff sessions (admin, caretaker, nurse) end after **30 minutes idle**, including across tabs and after the laptop sleeps.
  - **Limit:** the browser enforces this. Activity is shared across tabs and the clock is checked after sleep, so an unattended screen is signed out. But Supabase still holds the refresh token on the server until it expires. A server-side inactivity timeout is a paid Supabase setting and is not turned on.
- **Admin MFA is NOT implemented.** It is shown as "Not implemented in this prototype" in Settings. This is a known gap against NFR-02.
- The sign-in error is the same for an unknown email and a wrong password, so accounts can't be discovered.

## Logging (NFR-02: 100% of denied access logged; FR-16)

- The admin **Audit Log** page has filters for **Denied access**, **Failed logins**, **Edit/delete attempts**, **Logins** and **Changes**.
- Denied access is logged by every data function that can refuse: opening a record, the family view, check-ins, alerts, sharing and AI drafts.
  - **Limit:** a plain table read that RLS filters to zero rows is not logged, because PostgreSQL has no hook for "a row was hidden". The app never reads patient data that way for out-of-scope records; it uses the logged functions.
- Failed logins are reported by the login page.
  - **Limit:** anyone can report one, so an entry means "reported", not proven.
  - Reports are rate-limited and never reveal whether an account exists.
  - Successful logins are recorded by the database from Supabase Auth itself.
- The audit log is insert-only. Edits and deletes are refused, even for the database owner, and each attempt is itself logged.

## Known gaps (not fixed in this prototype)

- Admin MFA (above).
- No field-level encryption (above).
- The idle timeout is enforced in the browser, not on the server (above).
- Nothing outside the database watches the sweep. If the database itself stops, nothing raises the alarm (see the build log, item 5).
- An already-open family page keeps showing what it loaded until refreshed after a revoke. Every new request is refused.
