// End-to-end access check against the hosted project, signed in as real seeded
// users with ONLY the public anon key (exactly what the browser has).
//   npm run smoke:remote      (run npm run db:seed first)
import { createClient } from '@supabase/supabase-js'

const url = process.env.VITE_SUPABASE_URL
const anonKey = process.env.VITE_SUPABASE_ANON_KEY
const PASSWORD = process.env.SEED_DEMO_PASSWORD ?? 'SeniorSignal-demo-2026'
const P = {
  robert: '5e000000-0000-4000-8000-0000000000a1',
  helen:  '5e000000-0000-4000-8000-0000000000a2',
  frank:  '5e000000-0000-4000-8000-0000000000a3',
}

let pass = 0, fail = 0
const check = (name, cond, detail = '') => {
  cond ? pass++ : fail++
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && detail ? `  → ${detail}` : ''}`)
}

async function signIn(email) {
  const c = createClient(url, anonKey, { auth: { persistSession: false } })
  if (email) {
    const { error } = await c.auth.signInWithPassword({ email, password: PASSWORD })
    if (error) throw new Error(`sign-in ${email}: ${error.message}`)
  }
  return c
}
const rows = async (c, table, filter = q => q) => {
  const { data, error } = await filter(c.from(table).select('*'))
  if (error) throw new Error(`${table}: ${error.message}`)
  return data
}
const rpc = async (c, fn, args) => {
  const { data, error } = await c.rpc(fn, args)
  if (error) throw new Error(`${fn}: ${error.message}`)
  return data
}

const anon = await signIn(null)
check('anon: no patients', (await rows(anon, 'patients')).length === 0)

const dan = await signIn('caretaker2@example.com')
check('Dan (unassigned to Helen): sees Robert only', JSON.stringify((await rows(dan, 'patients')).map(p => p.first_name)) === '["Robert"]')
check('Dan: no Helen notes by query', (await rows(dan, 'notes', q => q.eq('patient_id', P.helen))).length === 0)
check('Dan: search finds no Helen notes', (await rows(dan, 'notes', q => q.ilike('body', '%Helen%'))).length === 0)
check('Dan: Helen by URL refused', (await rpc(dan, 'get_patient_record', { p_patient_id: P.helen }))?.error === 'NOT_IN_SCOPE')

const mark = await signIn('mark@example.com')
for (const t of ['patients', 'family_links', 'check_ins', 'notes', 'alerts', 'care_status_entries']) {
  check(`Mark (son, not approved): 0 rows in ${t}`, (await rows(mark, t)).length === 0)
}
check('Mark: family view refused', (await rpc(mark, 'get_family_view', { p_patient_id: P.helen }))?.error === 'NOT_LINKED')

const laura = await signIn('laura@example.com')
const lv = await rpc(laura, 'get_family_view', { p_patient_id: P.helen })
check('Laura: family view has only approved categories',
  JSON.stringify(Object.keys(lv).sort()) === JSON.stringify(['ai_updates', 'alerts', 'care_status', 'categories', 'check_ins', 'notes', 'patient']),
  JSON.stringify(Object.keys(lv)))
check('Laura: only the family_visible note', lv.notes?.length === 1 && /garden walk/.test(lv.notes[0].body))
check('Laura: private memory note never returned', !JSON.stringify(lv).includes('memory') &&
  (await rows(laura, 'notes', q => q.ilike('body', '%memory%'))).length === 0)
check('Laura: cannot read patients table directly', (await rows(laura, 'patients')).length === 0)

const susan = await signIn('susan@example.com')
const sv = await rpc(susan, 'get_family_view', { p_patient_id: P.robert })
check('Susan: only check_ins + appointments', 'check_ins' in sv && 'appointments' in sv &&
  !['notes', 'alerts', 'care_status', 'ai_updates'].some(k => k in sv), JSON.stringify(Object.keys(sv)))
check('Susan: notes request refused', JSON.stringify((await rpc(susan, 'get_family_view', { p_patient_id: P.robert, p_categories: ['notes'] })).refused) === '["notes"]')

const maria = await signIn('caretaker@example.com')
check('Maria: 3 assigned residents', (await rows(maria, 'patients')).length === 3)
check('Maria: 4 Helen notes incl. her own private one', (await rows(maria, 'notes', q => q.eq('patient_id', P.helen))).length === 4)

const nurse = await signIn('nurse@example.com')
check('Nurse: 3 residents, 0 notes', (await rows(nurse, 'patients')).length === 3 && (await rows(nurse, 'notes')).length === 0)

const helen = await signIn('helen@example.com')
check('Helen: own record only', JSON.stringify((await rows(helen, 'patients')).map(p => p.first_name)) === '["Helen"]')
check('Helen: 2 notes (patient_visible + family_visible)', (await rows(helen, 'notes')).length === 2)

const gina = await signIn('gina@example.com')
check("Gina (POA): Frank's row only, no care info", JSON.stringify((await rows(gina, 'patients')).map(p => p.first_name)) === '["Frank"]' &&
  (await rows(gina, 'care_info')).length === 0)

const admin = await signIn('admin@example.com')
check('Admin: 3 residents', (await rows(admin, 'patients')).length === 3)
const denied = await rows(admin, 'audit_events', q => q.eq('outcome', 'denied').gte('at', new Date(Date.now() - 5 * 60000).toISOString()))
// This run makes three logged denials: Dan (URL), Mark (no link), Susan (notes category).
const codes = new Set(denied.map(e => e.detail?.code))
check('Admin: all three denied attempts from this run are in the audit log',
  ['NOT_IN_SCOPE', 'NOT_LINKED', 'CATEGORY_NOT_SHARED'].every(c => codes.has(c)), JSON.stringify([...codes]))

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
