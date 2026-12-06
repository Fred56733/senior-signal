# Senior Signal (working prototype)

Daily check-ins, alerts and family sharing for an assisted-living home, with
AI-drafted family updates that a caretaker must approve. This is a prototype with
**synthetic data only**. It makes no HIPAA or other compliance claim.

## Commands

| Command | What it does |
|---|---|
| `npm start` | Runs the app at http://localhost:5173 against the hosted Supabase project |
| `npm test` | Runs every acceptance scenario (S1–S8) and supporting test offline (in-process Postgres, fixed clock, stub AI), printing PASS/FAIL per scenario |
| `npm run reset` | Clears and reseeds the demo data on the hosted project (needs `.env.server.local`) |
| `npm run verify` | `npm test`, then the hosted checks: `check:security`, `smoke:remote` and `check:a11y` |
| `npm run check:security` | Transport, keys, URLs and what the public key can do ([docs/SECURITY.md](docs/SECURITY.md)) |
| `npm run smoke:remote` | Role-by-role access on the hosted project |
| `npm run check:a11y` | Patient portal at 360 px: axe, 18 px text, 60 px targets, contrast, reading level |

## Setup

1. `npm install`
2. Copy `.env.example` to `.env.local` and fill in the project URL and the **anon** key.
3. For `npm run reset` only, put `SUPABASE_SERVICE_ROLE_KEY` in `.env.server.local`. That file is git-ignored and is never used by the app.
4. The database is defined by `supabase/migrations/`. Apply them with `npx supabase db push --remote`.
5. The AI Edge Functions are deployed with `npx supabase functions deploy family-update` and `npx supabase functions deploy care-summary`. Both use the deterministic stub unless the Supabase secrets `LLM_PROVIDER=anthropic` and `ANTHROPIC_API_KEY` are set.

## Documents

- [docs/DEMO.md](docs/DEMO.md): demo accounts and the walkthrough of S1–S8, including the AI service being down, a blocked draft, a stopped sweep and a revoke cancelling a draft.
- [docs/SECURITY.md](docs/SECURITY.md): what is protected, how, and the known gaps.
- [docs/BUILD-LOG.md](docs/BUILD-LOG.md): what was generated, what changed and why, and what still needs the developer's line-by-line review.
- [docs/INVENTORY.md](docs/INVENTORY.md): the starting inventory (item 0).
