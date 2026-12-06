# Saved test evidence

Full output of every check, so the results can be read without running anything.
Run 2026-12-06T18:00:23Z against commit `9c33ef8`, Node v25.9.0.
Regenerate with `npm run evidence`. The hosted checks need `.env.local` and the seeded demo data.

| Result | Command | Last line | Output |
|---|---|---|---|
| PASS | `npm test` | All 226 checks passed. | [tests.txt](tests.txt) |
| PASS | `npm run check:security` | All security checks passed. | [security.txt](security.txt) |
| PASS | `npm run smoke:remote` | 26 passed, 0 failed | [access-smoke.txt](access-smoke.txt) |
| PASS | `npm run check:a11y` | All accessibility checks passed. | [a11y-patient.txt](a11y-patient.txt) |
| PASS | `npm run check:a11y:staff` | All 28 staff, family and admin screens pass WCAG 2.1 AA (axe). | [a11y-staff.txt](a11y-staff.txt) |

Live, scripted browser checks of individual fixes (role by role, against the hosted
project) are recorded with their results in [../BUILD-LOG.md](../BUILD-LOG.md).
