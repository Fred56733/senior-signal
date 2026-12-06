# Senior Signal

Daily check-ins, care status, alerts and patient-controlled family sharing for an
assisted-living home, with an AI assist that drafts briefings and family updates
for staff to check and approve.

This is a **working prototype** for a software engineering course (CEN 4010). It
uses **synthetic data only**, makes **no HIPAA or other compliance claim**, and is
**not an emergency service**: 911 stays the emergency path, and the app says so
wherever someone asks for help.

**Live demo:** https://fred56733.github.io/senior-signal/ (sign in with the demo
accounts under [Sample data](#sample-data)). Anyone with the demo password can sign in
and change the fictional demo data; `npm run reset` restores it.

## What it does

| Portal | Who | Main tasks |
|---|---|---|
| Patient | Residents | One-tap daily check-in ("I'm okay" / "I need help", always available), reminders, appointments, Contact & Help with 911 guidance, decide who in the family sees what |
| Caretaker | Caretakers, nurse | Dashboard, residents, check-ins, care log (meals, medicine, on/off site), alerts, notes, appointments, schedule, AI Care Briefing, family updates to review |
| Family | Relatives, POA | Today's check-in and care status, 7-day strip, approved updates, alerts, appointments, all limited to what the resident shares |
| Admin | Administrator | Overview and residents needing attention, users and assignments, alerts and escalations, audit log, settings |

Missed check-ins are found by the server every 5 minutes, help requests raise urgent
alerts, unacknowledged alerts escalate to the admin after 15 minutes, and every
change and every refused access is written to an insert-only audit log.

## Architecture

```
Browser (React SPA)                     Supabase (hosted)
 4 role portals                          ┌───────────────────────────────────────┐
 src/pages/{patient,caretaker,           │ Auth: email + password, sign-up off   │
            family,admin}       ──HTTPS──▶ PostgREST API (anon key + user JWT)   │
 holds no business rules                 │ Postgres                              │
                                         │  • Row Level Security on every table  │
                                         │  • rules in SQL functions (RPC):      │
                                         │    check-in, help, alerts, sharing,   │
                                         │    AI input filter and output checks  │
                                         │  • pg_cron: missed-check-in sweep,    │
                                         │    escalation, watchdog               │
                                         │  • insert-only audit log (triggers)   │
                                         │ Edge Function `ai-draft` ─────────────┼──▶ LLM (stub by default,
                                         └───────────────────────────────────────┘     or Anthropic Claude)
```

- **The database is the security boundary.** The browser holds only the public anon
  key. Every read goes through Row Level Security; every write goes through a SQL
  function that checks role, assignment and the resident's sharing choices, and
  logs refusals. The app cannot do anything the API would refuse.
- **AI only writes words; people decide.** The `ai-draft` Edge Function reads the
  records as the person asking (their own RLS), the server checks every record id
  before anything is sent, and the output goes through a source check and a
  prohibited-content screen (no diagnoses, medicine advice or alarming words). A
  family update reaches nobody until a named caretaker approves it, and drafting
  pauses itself if too many drafts are rejected. With no LLM configured it uses a
  deterministic stub, and the app works fully without AI.
- **Layout:** `src/` (React, TypeScript, Tailwind), `supabase/migrations/` (the whole
  database, numbered and commented), `supabase/functions/` (the Edge Function and the
  pipeline it shares with the tests), `scripts/` (seed, reset and checks), `tests/`
  (scenario and database tests), `docs/` (below).

## Setup

You need Node.js 22.18 or later, a free [Supabase](https://supabase.com) project, and
the Supabase CLI (`npx supabase`, no install needed).

1. **Install:** `npm install`
2. **Configure:** copy `.env.example` to `.env.local` (browser values) and
   `.env.server.local` (seed values). Fill in your project's URL and **anon** key in
   `.env.local`, and the **service-role** key in `.env.server.local`. Both files are
   git-ignored. Never put the service-role key or an LLM key in a `VITE_` variable.
3. **Link the project:** `npx supabase login`, then
   `npx supabase link --project-ref <your-project-ref>`.
4. **Create the database:** `npx supabase db push`. This applies every migration in
   `supabase/migrations/`, including RLS, the functions, the audit triggers and the
   pg_cron schedules. Enable the `pg_cron` extension first (Dashboard → Database →
   Extensions) so the sweep is scheduled.
5. **Auth settings:** `npx supabase config push` applies `supabase/config.jsonc`, which
   turns public sign-up off (accounts are created by the admin or the seed) and sets
   a 12-character minimum password length.
6. **AI function:** `npx supabase functions deploy ai-draft`. It uses the stub until
   you set secrets (see Configuration).
7. **Sample data:** `npm run reset` (below).

## Configuration

Every variable is listed, with fake values, in [.env.example](.env.example).

| Variable | Where | Purpose |
|---|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | `.env.local` | The app's connection. The anon key is public by design; RLS decides what it can read. |
| `SUPABASE_SERVICE_ROLE_KEY` | `.env.server.local` | Only for `npm run reset`. Bypasses RLS; never shipped. |
| `SEED_DEMO_PASSWORD` | `.env.server.local` (optional) | Password for every demo account, at least 12 characters. Default `SeniorSignal-demo-2026`. |
| `A11Y_EMAIL` | optional | Demo account the patient accessibility check signs in as. Default Helen. |
| `LLM_PROVIDER`, `ANTHROPIC_API_KEY`, `LLM_MODEL` | Supabase secrets: `npx supabase secrets set …` | `LLM_PROVIDER=anthropic` plus a key switches the AI from the stub to Claude. |

## Run

```
npm start          # the app at http://localhost:5173
npm run build      # type-check and build static files into dist/ (serve over HTTPS)
```

**Deploy:** every push to `main` runs `.github/workflows/pages.yml`, which runs
`npm test`, builds with `PAGES_BASE=/<repo>/` and publishes `dist/` to GitHub Pages. It
needs the repository variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`
(Settings → Secrets and variables → Actions → Variables) and Pages set to "GitHub
Actions" (Settings → Pages). Only those two public values go into the build.

## Sample data

`npm run reset` deletes and recreates the demo data on your project: one facility,
four staff, three residents with the past six days of check-ins, care log and notes, and their families. All
accounts use the password `SeniorSignal-demo-2026` (or your `SEED_DEMO_PASSWORD`).
Every person, address and event is fictional.

| Who | Email | Role |
|---|---|---|
| Alex Morgan | `admin@example.com` | Admin |
| Maria Lopez | `caretaker@example.com` | Caretaker for all three residents |
| Dan Price | `caretaker2@example.com` | Caretaker not assigned to anyone (to show refusals) |
| Nina Patel | `nurse@example.com` | Nurse: medication and help alerts, no notes |
| Robert Miller | `robert@example.com` | Resident; daughter Susan |
| Helen Brooks | `helen@example.com` | Resident; daughter Laura, son Mark (invited, not approved) |
| Frank Romano | `frank@example.com` | Resident, represented by his POA Gina |
| Susan, Laura, Mark Brooks, Gina | `susan@` / `laura@` / `mark@` / `gina@example.com` | Family |

[docs/DEMO.md](docs/DEMO.md) walks through the eight acceptance scenarios (S1–S8) with
these accounts.

## Test

| Command | What it checks | Needs |
|---|---|---|
| `npm test` | Scenarios S1–S8 and every supporting test (226 checks): RLS for every role, state machines, sweep, sharing, AI input filter and output checks, audit log. Runs the real migrations in an in-process Postgres with a fixed clock and the stub AI. | Nothing (offline) |
| `npm run test:tz` | The same checks with the database clock at UTC+14 and at UTC−11; at any hour one of the two catches code or a test that uses the database's date instead of the facility's | Nothing (offline) |
| `npm run check:security` | Transport, keys in the build and the repo, URLs, what the public key can do, sign-up off, idle timeout | `.env.local` |
| `npm run smoke:remote` | Role-by-role access on your hosted project | seeded project |
| `npm run check:a11y` | Patient portal at 360 px: WCAG 2.1 AA (axe), 18 px text, 60 px targets, reading level | seeded project |
| `npm run check:a11y:staff` | All 28 staff, family and admin screens: WCAG 2.1 AA (axe) | seeded project |
| `npm run verify` | All of the above | seeded project |
| `npm run evidence` | Runs everything and saves the output to `docs/evidence/` | seeded project |

**Saved results** from the last run are in [docs/evidence/](docs/evidence/README.md),
so you can read them without running anything.

## Limitations

- **Admin multi-factor authentication (MFA) is not implemented.** Settings says so.
- The 30-minute staff idle timeout is enforced in the browser; the server-side
  inactivity timeout is a paid Supabase setting and is off.
- No field-level encryption beyond Supabase's own encryption at rest. Anyone with the
  service-role key or dashboard access can read everything.
- Nothing outside the database watches the sweep: if the database stops, nothing
  raises the alarm.
- An already-open family page keeps what it loaded until refreshed after access is
  revoked; every new request is refused.
- Notifications are in-app only (no push, SMS or email). Handover notes, the work
  queue, analytics and recurring schedules are deferred.
- The AI uses the deterministic stub unless you configure Claude. The Claude path is
  built and type-checked but has not been run against the live API in this project.

## Documents

- [docs/DEMO.md](docs/DEMO.md): demo walkthrough of scenarios S1–S8.
- [docs/SECURITY.md](docs/SECURITY.md): what is protected, how it was checked, and the known gaps.
- [docs/REVIEW.md](docs/REVIEW.md): the developer's line-by-line review of each migration.
- [docs/BUILD-LOG.md](docs/BUILD-LOG.md): what was built or changed, why, and how it was verified.
- [docs/INVENTORY.md](docs/INVENTORY.md): the starting inventory of the earlier prototype.
- [docs/evidence/](docs/evidence/README.md): saved test and check output.
- [CONTRIBUTING.md](CONTRIBUTING.md): how to work on the project.

## License

[MIT](LICENSE). The demo data is synthetic; the software comes with no warranty and is not a medical or emergency service.
