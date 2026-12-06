// Runs every check and saves its full output to docs/evidence/, so a reader can
// see the results without running anything.   npm run evidence
// Each file starts with the date, the commit it ran against and the Node version.
// Output is scanned for anything that looks like a key or token and redacted
// before it is written (none is expected: the checks never print secrets).
import { spawnSync, execSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'

const RUNS = [
  ['tests', 'npm test', 'Acceptance scenarios S1–S8 and every supporting database test, offline (in-process Postgres, fixed clock, stub AI).'],
  ['security', 'npm run check:security', 'Transport, keys in the build and the repo, URLs, what the public key can do, sign-up off, idle timeout. Against the hosted project.'],
  ['access-smoke', 'npm run smoke:remote', 'Role-by-role access on the hosted project: URL, search and API refused alike; denied attempts logged.'],
  ['a11y-patient', 'npm run check:a11y', 'Patient portal at 360 px: axe WCAG 2.1 AA, 18 px text, 60 px targets, contrast, reading level, calm wording.'],
  ['a11y-staff', 'npm run check:a11y:staff', 'Staff, family and admin portals: axe WCAG 2.1 AA on all 28 screens, as each demo role.'],
]

const sh = c => execSync(c).toString().trim()
const commit = sh('git rev-parse --short HEAD')
const dirty = sh('git status --porcelain -- src supabase scripts tests package.json tailwind.config.js') !== ''
const stamp = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
const SECRET = /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|sb_(secret|publishable)_[A-Za-z0-9_-]{10,}|sk-ant-[A-Za-z0-9_-]{10,}|sbp_[A-Za-z0-9]{20,}/g
const ANSI = /\x1b\[[0-9;]*m/g

mkdirSync('docs/evidence', { recursive: true })
const summary = []
for (const [name, cmd, what] of RUNS) {
  process.stdout.write(`${cmd} ... `)
  const r = spawnSync(cmd, { shell: true, encoding: 'utf8', maxBuffer: 1 << 26 })
  const stdout = (r.stdout ?? '').replace(ANSI, ''), stderr = (r.stderr ?? '').replace(ANSI, '').trim()
  const out = stderr ? `${stdout.trimEnd()}\n\n--- warnings and errors (stderr) ---\n${stderr}\n` : stdout
  const redactions = (out.match(SECRET) ?? []).length
  const body = out.replace(SECRET, '[REDACTED]')
  const lines = stdout.replace(SECRET, '[REDACTED]').trim().split('\n').filter(l => l.trim())
  const last = [...lines].reverse().find(l => /pass|fail|checks/i.test(l)) ?? lines.at(-1) ?? ''
  const status = r.status === 0 ? 'PASS' : 'FAIL'
  writeFileSync(`docs/evidence/${name}.txt`, [
    `# ${cmd}`, `# ${what}`,
    `# Run ${stamp} against commit ${commit}${dirty ? ' (with uncommitted changes)' : ''}, Node ${process.version}. Exit code ${r.status}.`,
    redactions ? `# ${redactions} key-like string(s) redacted.` : '# No key-like strings in the output.',
    '', body.trimEnd(), '',
  ].join('\n'))
  summary.push(`| ${status} | \`${cmd}\` | ${last.replace(/\|/g, '\\|')} | [${name}.txt](${name}.txt) |`)
  console.log(status)
}

writeFileSync('docs/evidence/README.md', `# Saved test evidence

Full output of every check, so the results can be read without running anything.
Run ${stamp} against commit \`${commit}\`${dirty ? ' (with uncommitted changes)' : ''}, Node ${process.version}.
Regenerate with \`npm run evidence\`. The hosted checks need \`.env.local\` and the seeded demo data.

| Result | Command | Last line | Output |
|---|---|---|---|
${summary.join('\n')}

Live, scripted browser checks of individual fixes (role by role, against the hosted
project) are recorded with their results in [../BUILD-LOG.md](../BUILD-LOG.md).
`)
console.log('Saved to docs/evidence/.')
