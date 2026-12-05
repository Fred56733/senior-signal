// node:test reporter for `npm test` (work item 10): one PASS/FAIL line per
// acceptance scenario (S1–S8, design §8.4), then one line per supporting suite,
// then any failures with their message. The exit code comes from node:test.
import { basename } from 'node:path'

const SCENARIOS = [
  ['S1', 'Robert checks in (mood, medication); caretaker and daughter see it'],
  ['S2', 'Frank asks for help: urgent alert, 911 guidance, note to resolve, POA, 15-min escalation'],
  ['S3', 'Helen misses 9:00: marked missed by 9:35, caretaker alert, daughter sees it'],
  ['S4', 'Skipped lunch, outing, refused medication: recorded once, nurse alert, daughter sees all'],
  ['S5', "Helen's son invited: nothing before approval, then check-ins only"],
  ['S6', "Robert removes Susan's appointments: gone at once, logged with Robert as actor"],
  ['S7', 'AI update: private memory note never sent; nothing visible before approval'],
  ['S8', 'AI medication advice blocked every time; rewrite required; counted as a rejection'],
]
const DEFERRED = [['S9', 'Weekend handover (FR-09) — deferred by the changes brief']]

export default async function* report(source) {
  const pending = new Map()   // file -> finished tests not yet attributed to a top-level suite
  const groups = []           // { file, name, isSuite, tests: [{ name, ok, error }] }
  const failures = []

  for await (const ev of source) {
    if (ev.type !== 'test:pass' && ev.type !== 'test:fail') continue
    const d = ev.data
    const file = d.file ? basename(d.file) : '(unknown)'
    const ok = ev.type === 'test:pass'
    const isSuite = d.details?.type === 'suite'
    if (!ok && !isSuite) {
      const err = d.details?.error
      const msg = (err?.cause?.message ?? err?.message ?? String(err ?? '')).split('\n')[0]
      failures.push({ file, name: d.name, msg })
    }
    if (d.nesting > 0) {
      if (!isSuite) (pending.get(file) ?? pending.set(file, []).get(file)).push({ name: d.name, ok })
      continue
    }
    if (isSuite) {
      groups.push({ file, name: d.name, isSuite: true, tests: pending.get(file) ?? [], ok })
      pending.set(file, [])
    } else {
      groups.push({ file, name: d.name, isSuite: false, tests: [{ name: d.name, ok }], ok })
    }
  }

  const line = s => s + '\n'
  let out = line('') + line('Senior Signal — acceptance scenarios (design §8.4)')
  for (const [id, label] of SCENARIOS) {
    const g = groups.find(g => g.isSuite && g.file === 'acceptance.test.mjs' && g.name.startsWith(`${id} `))
    if (!g) { out += line(`  MISSING  ${id}  ${label}`); continue }
    const passed = g.tests.filter(t => t.ok).length
    out += line(`  ${g.ok ? 'PASS' : 'FAIL'}     ${id}  ${label}  (${passed}/${g.tests.length} checks)`)
  }
  for (const [id, label] of DEFERRED) out += line(`  —        ${id}  ${label}`)

  out += line('') + line('Supporting tests (per file)')
  const byFile = new Map()
  for (const g of groups.filter(g => g.file !== 'acceptance.test.mjs')) {
    const f = byFile.get(g.file) ?? { pass: 0, fail: 0 }
    for (const t of g.tests) t.ok ? f.pass++ : f.fail++
    byFile.set(g.file, f)
  }
  for (const [file, f] of [...byFile].sort()) {
    out += line(`  ${f.fail ? 'FAIL' : 'PASS'}     ${file.padEnd(24)} ${f.pass}/${f.pass + f.fail}`)
  }

  const all = groups.flatMap(g => g.tests)
  const failed = all.filter(t => !t.ok).length
  if (failures.length) {
    out += line('') + line('Failures')
    for (const f of failures) out += line(`  ✖ ${f.file} › ${f.name}\n      ${f.msg}`)
  }
  out += line('') + line(failed === 0
    ? `All ${all.length} checks passed.`
    : `${failed} of ${all.length} checks FAILED.`)
  yield out
}
