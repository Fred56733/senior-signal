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
- **Passwords:** handled by Supabase Auth and stored only as bcrypt hashes. The app never sees or stores a password.
- **Not done:** there is no extra application-level encryption of individual fields (for example notes or care info). Anyone with database-owner access, such as the Supabase dashboard or the service-role key, can read everything. That is why that key never leaves the server (below).

## Keys and secrets

| Secret | Where it lives | Reaches the browser? |
|---|---|---|
| Anon (public) key | `.env.local`, then built into the app | Yes, by design; RLS decides what it can read |
| Service-role key | `.env.server.local` (git-ignored), used only by the seed script; Supabase injects it into the Edge Function | **No** |
| LLM API key (`ANTHROPIC_API_KEY`) | Supabase Edge Function secret only, when `LLM_PROVIDER=anthropic`. Used by `family-update` and `care-summary` | **No** |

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

## AI Care Insights (staff only, added 2026-12-05)

- Read only through logged functions (`get_care_insights`, `get_care_insights_overview`). Out-of-scope requests are refused and logged.
- Input to the model is limited to check-ins, the care log (fixed values) and help/medicine alerts. No notes, no free text, no medicine names, no staff names (`tests/db/care_insights.test.mjs`).
- Text that fails the source check or the content screen stays in the database for audit, but `get_care_insights` never returns it. **Limit:** like family drafts, the raw `ai_drafts` row is readable by care staff (admin and assigned caretaker) through the API.
- A care summary cannot be addressed to or published for anyone (table constraint).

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
- The minimum password length comes from the Supabase Auth settings. The local config says 6, and a production setting should be at least 12.
- Nothing outside the database watches the sweep. If the database itself stops, nothing raises the alarm (see the build log, item 5).
- An already-open family page keeps showing what it loaded until refreshed after a revoke. Every new request is refused.
