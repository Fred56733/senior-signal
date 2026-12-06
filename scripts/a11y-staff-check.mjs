// Accessibility of the staff, family and admin portals: axe (WCAG 2.1 A and AA,
// including 4.5:1 contrast) on every screen, signed in as each demo role, at desktop
// width. The patient portal has its own, stricter check (scripts/a11y-check.mjs).
//   npm run check:a11y:staff      (starts its own dev server on port 5181)
// Read-only: it only opens pages. Needs .env.local and the seeded demo accounts.
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'
import { AxeBuilder } from '@axe-core/playwright'

const PORT = 5181
const BASE = `http://localhost:${PORT}`
const PASSWORD = process.env.SEED_DEMO_PASSWORD ?? 'SeniorSignal-demo-2026'
const HELEN = '5e000000-0000-4000-8000-0000000000a2' // fixed id from scripts/seed.mjs

const PLAN = {
  'laura@example.com': ['/family', '/family/updates', '/family/alerts', '/family/sharing', '/family/settings'],
  'caretaker@example.com': ['/caretaker', '/caretaker/schedule', '/caretaker/patients', `/caretaker/patients/${HELEN}`,
    `/caretaker/patients/${HELEN}?tab=checkins`, `/caretaker/patients/${HELEN}?tab=updates`, `/caretaker/patients/${HELEN}?tab=notes`,
    '/caretaker/alerts', '/caretaker/reminders', '/caretaker/appointments', '/caretaker/notes', '/caretaker/insights', '/caretaker/settings'],
  'nurse@example.com': ['/caretaker', '/caretaker/insights'],
  'admin@example.com': ['/admin', '/admin/caretakers', '/admin/patients', '/admin/audit', '/admin/users', '/admin/alerts',
    '/admin/settings', '/caretaker/patients/add'],
}

const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' })
const stop = () => { try { server.kill() } catch {} }
process.on('exit', stop)
for (let i = 0; i < 60; i++) {
  try { if ((await fetch(BASE)).ok) break } catch {}
  await new Promise(r => setTimeout(r, 500))
}

let failed = 0, total = 0
const browser = await chromium.launch()
for (const [email, paths] of Object.entries(PLAN)) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } })
  const page = await ctx.newPage()
  await page.goto(`${BASE}/login`)
  await page.fill('input[type=email]', email)
  await page.fill('input[type=password]', PASSWORD)
  await page.click('button[type=submit]')
  await page.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 20000 })
  for (const path of paths) {
    await page.goto(`${BASE}${path}`)
    await page.waitForLoadState('networkidle').catch(() => {})
    await page.waitForTimeout(1000)
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    total++
    if (r.violations.length) failed++
    const label = `${email.split('@')[0].padEnd(9)} ${path.replace(HELEN, ':helen')}`
    console.log(`${r.violations.length ? 'FAIL' : 'PASS'}  ${label}${r.violations.length
      ? '  (' + r.violations.map(v => `${v.id} x${v.nodes.length}: ${v.nodes[0].html.slice(0, 80)}`).join('; ') + ')' : ''}`)
  }
  await ctx.close()
}
await browser.close()
stop()
console.log(`\n${failed === 0 ? `All ${total} staff, family and admin screens pass WCAG 2.1 AA (axe).` : `${failed} of ${total} screens FAILED.`}`)
process.exit(failed === 0 ? 0 : 1)
