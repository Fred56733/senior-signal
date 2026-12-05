// Item 11 — accessibility and reading level of the patient portal, measured in a
// real browser at phone width (360 px) as the demo resident Helen.
//   npm run check:a11y            (starts its own dev server on port 5180)
// Checks per screen: axe (WCAG 2.1 A/AA, includes 4.5:1 contrast), body text at
// least 18 px, tap targets at least 60 px tall and wide, nothing wider than 360 px,
// and reading level (Flesch-Kincaid grade 8 or below, calm wording).
// Needs .env.local (public URL + anon key) and the seeded demo accounts.
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'
import { AxeBuilder } from '@axe-core/playwright'

const PORT = 5180
const BASE = `http://localhost:${PORT}`
const EMAIL = process.env.A11Y_EMAIL ?? 'helen@example.com'
const PASSWORD = process.env.SEED_DEMO_PASSWORD ?? 'SeniorSignal-demo-2026'
const SCREENS = ['/patient', '/patient/reminders', '/patient/appointments', '/patient/notes', '/patient/contact', '/patient/sharing']
const MIN_TEXT_PX = 18, MIN_TARGET_PX = 60, WIDTH = 360, MAX_GRADE = 8
const ALARMING = /\b(emergency|urgent|critical|danger\w*|alarming|worr(y|ying|ied)|serious(ly)?|crisis|terribl\w*|fatal|die|death)\b/i
const verbose = process.argv.includes('--verbose')

// Same estimate as the database's reading_grade() (migration 0900).
function grade(text) {
  const sentences = Math.max(1, (text.match(/[.!?]+(\s|$)/g) ?? []).length)
  const words = text.match(/[A-Za-z][A-Za-z'’-]*/g) ?? []
  if (words.length === 0) return 0
  const syl = words.reduce((n, w) => {
    const g = (w.toLowerCase().replace(/e$/, '').match(/[aeiouy]+/g) ?? []).length
    return n + Math.max(1, g)
  }, 0)
  return Math.round((0.39 * (words.length / sentences) + 11.8 * (syl / words.length) - 15.59) * 10) / 10
}

const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' })
const stop = () => { try { server.kill() } catch {} }
process.on('exit', stop)
for (let i = 0; i < 60; i++) {
  try { if ((await fetch(BASE)).ok) break } catch {}
  await new Promise(r => setTimeout(r, 500))
}

let failed = 0
const check = (name, ok, detail = '') => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const browser = await chromium.launch()
const page = await (await browser.newContext({ viewport: { width: WIDTH, height: 740 }, deviceScaleFactor: 2 })).newPage()
await page.goto(`${BASE}/login`)
await page.fill('input[type=email]', EMAIL)
await page.fill('input[type=password]', PASSWORD)
await page.click('button[type=submit]')
await page.waitForURL(u => u.pathname.startsWith('/patient'), { timeout: 20000 })

// Each screen as it loads, plus the two check-in steps on Home. To reach those
// without writing to the database, the browser is told there is no check-in yet
// today (the check_ins read is answered with []), and the script stops at the mood
// step without submitting.
const STATES = [
  ...SCREENS.map(path => ({ label: path, path })),
  { label: '/patient — check-in buttons', path: '/patient', noCheckIn: true },
  { label: '/patient — "How are you feeling?" step', path: '/patient', noCheckIn: true, tap: /I.m okay/i },
]

for (const st of STATES) {
  await page.unroute('**/rest/v1/check_ins*')
  if (st.noCheckIn) {
    await page.route('**/rest/v1/check_ins*', route => route.request().method() === 'GET'
      ? route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
      : route.abort())
  }
  await page.goto(BASE + st.path)
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(800)
  if (st.tap) { await page.getByRole('button', { name: st.tap }).first().click(); await page.waitForTimeout(500) }
  console.log(`\n── ${st.label} (360 px wide, signed in as ${EMAIL.split('@')[0]})`)

  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  const contrast = axe.violations.filter(v => v.id === 'color-contrast')
  const other = axe.violations.filter(v => v.id !== 'color-contrast')
  check('axe: no WCAG 2.1 A/AA violations (other than contrast)', other.length === 0,
    other.map(v => `${v.id} ×${v.nodes.length}`).join(', '))
  check('contrast at least 4.5:1 (axe color-contrast)', contrast.length === 0,
    contrast.flatMap(v => v.nodes.map(n => n.any[0]?.data?.contrastRatio + ':1 ' + n.target.join(' '))).slice(0, 4).join('; '))
  if (verbose) for (const v of axe.violations) for (const n of v.nodes.slice(0, 5)) console.log(`      ${v.id}: ${n.target.join(' ')} — ${n.failureSummary?.split('\n')[1]?.trim()}`)

  const m = await page.evaluate(({ MIN_TEXT_PX, MIN_TARGET_PX }) => {
    const visible = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el)
      // 1×1 px clipped elements are screen-reader-only text, not shown on screen.
      return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0' }
    const small = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = n.textContent.trim(); const el = n.parentElement
      if (!t || !el || !visible(el) || el.closest('[aria-hidden="true"],svg,script,style')) continue
      const px = parseFloat(getComputedStyle(el).fontSize)
      if (px < MIN_TEXT_PX) small.push(`${px}px "${t.slice(0, 30)}"`)
    }
    const targets = [...document.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,[role=button],summary')]
      .filter(visible)
      .filter(el => !(el.tagName === 'A' && el.closest('p') && getComputedStyle(el).display === 'inline'))  // links inside a sentence are exempt (WCAG 2.5.8)
      .map(el => { const r = el.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height),
        label: (el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || el.tagName).trim().slice(0, 30) } })
    const tooSmall = targets.filter(t => t.h < MIN_TARGET_PX || t.w < MIN_TARGET_PX).map(t => `${t.w}×${t.h} "${t.label}"`)
    // axe cannot judge text on a gradient (it reports "incomplete"), so check every
    // colour stop of a gradient background against the text colour ourselves.
    const rgb = c => (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)
    const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
    const gradientLow = []
    for (const el of document.querySelectorAll('*')) {
      const bg = getComputedStyle(el).backgroundImage
      if (!bg.includes('gradient') || !visible(el) || !el.innerText?.trim()) continue
      const fg = rgb(getComputedStyle(el).color)
      const worst = Math.min(...(bg.match(/rgba?\([^)]+\)/g) ?? []).map(c => ratio(fg, rgb(c))))
      if (worst < 4.5) gradientLow.push(`${worst.toFixed(2)}:1 "${el.innerText.trim().slice(0, 25)}"`)
    }
    const main = document.querySelector('main') ?? document.body
    // Reading level applies to sentences people read (instructions, messages, notes),
    // not to names, dates and button labels, which have no sentences to grade.
    const prose = [...main.querySelectorAll('p, li, h1, h2, h3, label, [role=status], [role=alert]')].filter(visible)
      .map(el => el.innerText.replace(/\s+/g, ' ').trim())
      .filter(t => t.split(' ').length >= 4)
      .map(t => /[.!?]$/.test(t) ? t : t + '.')
    return { small, tooSmall, gradientLow, targets: targets.length, scrollW: document.documentElement.scrollWidth,
             text: main.innerText.replace(/\s+/g, ' ').trim(), prose: prose.join(' ') }
  }, { MIN_TEXT_PX, MIN_TARGET_PX })

  check('contrast at least 4.5:1 on gradient backgrounds (every colour stop)', m.gradientLow.length === 0, m.gradientLow.join('; '))
  check(`all text at least ${MIN_TEXT_PX} px`, m.small.length === 0, `${m.small.length} too small${m.small.length ? ': ' + m.small.slice(0, 3).join('; ') : ''}`)
  check(`tap targets at least ${MIN_TARGET_PX}×${MIN_TARGET_PX} px`, m.tooSmall.length === 0, `${m.tooSmall.length} of ${m.targets} too small${m.tooSmall.length ? ': ' + m.tooSmall.slice(0, 3).join('; ') : ''}`)
  check(`fits ${WIDTH} px (no sideways scrolling)`, m.scrollW <= WIDTH, `${m.scrollW} px`)
  const g = grade(m.prose)
  check(`reading level grade ${MAX_GRADE} or below (sentences on the screen)`, g <= MAX_GRADE,
    `grade ${g}, ${m.prose ? m.prose.split(' ').length : 0} words of sentences`)
  if (verbose) console.log('      sentences:', m.prose.slice(0, 400))
  const alarm = m.text.match(ALARMING)
  check('calm wording (no alarming words)', !alarm, alarm ? `"${alarm[0]}"` : '')
  if (verbose) { console.log('      small text:', m.small.join(' | ')); console.log('      small targets:', m.tooSmall.join(' | ')) }
}

await browser.close()
stop()
console.log(`\n${failed === 0 ? 'All accessibility checks passed.' : `${failed} accessibility check(s) FAILED.`}`)
process.exit(failed === 0 ? 0 : 1)
