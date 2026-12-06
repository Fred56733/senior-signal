# Contributing

Thanks for helping. This is a course prototype, so changes should stay small,
tested and easy to review. Set up first with the steps in [README.md](README.md).

## Ground rules

- **Synthetic data only.** Never add real names, health details or contact details,
  in code, tests, seed data, screenshots or issues.
- **No secrets in git.** Only `.env.example` (fake values) is committed. The
  service-role key and any LLM key never go in a `VITE_` variable or in client code.
  `npm run check:security` checks the build and the repo for this.
- **The database enforces the rules.** Access, state changes and sharing are decided
  in SQL (RLS and functions in `supabase/migrations/`), never only in the UI. Hiding a
  button is not a control.
- **Do not weaken a control to make a test pass.** Fix the code or the test's
  expectation, and say which and why in the build log.
- **AI output is a candidate only.** It never contacts anyone, changes records or
  approves itself; a person reviews it. Keep the source check and content screen.
- **No compliance claims.** The product must not claim HIPAA or any other compliance.

## Making a change

1. Branch from `main`.
2. **Database changes go in a new migration.** Never edit a migration that has been
   applied: add `supabase/migrations/<yyyymmddhhmmss>_<name>.sql` with a header comment
   saying what changes and why, and add a row to `docs/REVIEW.md` (status PENDING) for
   the developer's line-by-line review.
3. **Add or update tests** in `tests/db/` (database rules, run offline against the real
   migrations) or `tests/scenarios/` (acceptance scenarios S1–S8).
4. **Run the checks:** `npm test` must pass. For UI changes also run
   `npm run check:a11y` (patient portal) and `npm run check:a11y:staff` (other
   portals); both must pass WCAG 2.1 AA. The patient portal also needs 18 px text and
   60 px tap targets.
5. **Log it** in `docs/BUILD-LOG.md` (newest first): what changed, why, and how it was
   verified.
6. Refresh the saved results with `npm run evidence` when the checks change.

## Commits

One logical change per commit, with a message that says what changed and why
(for example "Count check-ins out of 7 days everywhere"). Don't mix unrelated
changes, and don't commit generated output other than `docs/evidence/`.

## Style

- TypeScript and React function components; Tailwind for styling; shared page
  frame `.page` (and `.page-narrow` for forms).
- Plain, calm wording in the UI, short sentences, no alarming words. The patient
  portal reads at grade 8 or below.
- Dates are facility dates (the organization's time zone, America/New_York in the
  demo). Use `localDate()`, `lastDays()` and `addDays()` from `src/lib/mappers.ts`,
  never `toISOString().slice(0, 10)`.
