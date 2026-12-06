// Seed the Supabase project with SYNTHETIC data only (Work item 1).
// Safe to re-run: users and core records keep fixed IDs; activity data for the
// seeded patients (check-ins, notes, alerts, ...) is cleared and rebuilt with
// dates relative to today. Audit events are never deleted (insert-only by design).
//
//   npm run db:seed
//
// Needs VITE_SUPABASE_URL (.env.local) and SUPABASE_SERVICE_ROLE_KEY (.env.server.local).
// The service-role key bypasses RLS; it is used here, server-side, and nowhere else.
import { createClient } from '@supabase/supabase-js'

const url = process.env.VITE_SUPABASE_URL
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !serviceKey) {
  console.error('Missing VITE_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. See .env.example.')
  process.exit(1)
}
// Synthetic demo password shared by all seeded accounts. Not a secret: these
// accounts hold synthetic data only. Override with SEED_DEMO_PASSWORD.
const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD ?? 'SeniorSignal-demo-2026'
if (DEMO_PASSWORD.length < 12) {
  console.error('SEED_DEMO_PASSWORD must be at least 12 characters (supabase/config.jsonc, minimum_password_length).')
  process.exit(1)
}

const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

const TZ = 'America/New_York'
const ORG = '5e000000-0000-4000-8000-000000000001'
const P = {
  robert: '5e000000-0000-4000-8000-0000000000a1',
  helen:  '5e000000-0000-4000-8000-0000000000a2',
  frank:  '5e000000-0000-4000-8000-0000000000a3',
}
const MED = {
  robertAm: '5e000000-0000-4000-8000-0000000000b1',
  helenPm:  '5e000000-0000-4000-8000-0000000000b2',
  frankPm:  '5e000000-0000-4000-8000-0000000000b3',
}

// Design residents and the people the test scenarios need. Nobody else.
const PEOPLE = [
  { key: 'admin',  email: 'admin@example.com',      name: 'Alex Morgan',   role: 'admin',     phone: '555-0100' },
  { key: 'maria',  email: 'caretaker@example.com',  name: 'Maria Lopez',   role: 'caretaker', phone: '555-0101' },
  // Second caretaker: needed for FR-01 "unassigned caretaker requests Helen".
  { key: 'dan',    email: 'caretaker2@example.com', name: 'Dan Price',     role: 'caretaker', phone: '555-0102' },
  { key: 'nurse',  email: 'nurse@example.com',      name: 'Nina Patel',    role: 'nurse',     phone: '555-0103' },
  { key: 'robert', email: 'robert@example.com',     name: 'Robert Miller', role: 'patient' },
  { key: 'helen',  email: 'helen@example.com',      name: 'Helen Brooks',  role: 'patient' },
  { key: 'frank',  email: 'frank@example.com',      name: 'Frank Romano',  role: 'patient' },  // S2: taps "I need help"
  { key: 'susan',  email: 'susan@example.com',      name: 'Susan Miller',  role: 'family' },  // Robert's daughter
  { key: 'laura',  email: 'laura@example.com',      name: 'Laura Brooks',  role: 'family' },  // Helen's daughter
  { key: 'mark',   email: 'mark@example.com',       name: 'Mark Brooks',   role: 'family' },  // Helen's son, not linked
  { key: 'gina',   email: 'gina@example.com',       name: 'Gina Romano',   role: 'family' },  // Frank's healthcare POA
]

// ─── helpers ────────────────────────────────────────────────────────────────

const must = (label) => ({ error, data }) => {
  if (error) throw new Error(`${label}: ${error.message}`)
  return data
}
const dayInTz = (offsetDays = 0) => {
  const d = new Date(Date.now() + offsetDays * 86400000)
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d) // YYYY-MM-DD
}
const hoursAgo = (h) => new Date(Date.now() - h * 3600000).toISOString()
const daysFromNow = (d, hour = 10) => {
  const t = new Date(Date.now() + d * 86400000)
  t.setUTCHours(hour + 5, 0, 0, 0) // roughly local morning in New York
  return t.toISOString()
}

async function ensureUser(p) {
  const created = await db.auth.admin.createUser({
    email: p.email, password: DEMO_PASSWORD, email_confirm: true,
    user_metadata: { full_name: p.name, synthetic: true },
  })
  if (!created.error) return created.data.user.id
  if (!/already|registered|exists/i.test(created.error.message)) throw created.error
  // Existing user: find it and reset the password so the demo credentials always work.
  for (let page = 1; page < 20; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 })
    if (error) throw error
    const found = data.users.find(u => u.email === p.email)
    if (found) {
      must(`reset password ${p.email}`)(await db.auth.admin.updateUserById(found.id, { password: DEMO_PASSWORD }))
      return found.id
    }
    if (data.users.length < 200) break
  }
  throw new Error(`user ${p.email} reported as existing but not found`)
}

// ─── seed ───────────────────────────────────────────────────────────────────

async function main() {
  console.log(`Seeding ${url} (synthetic data, today = ${dayInTz(0)} ${TZ})`)

  must('organization')(await db.from('organizations').upsert(
    { id: ORG, name: 'Synthetic Pines Assisted Living', timezone: TZ }))

  const U = {}
  for (const p of PEOPLE) U[p.key] = await ensureUser(p)
  must('profiles')(await db.from('profiles').upsert(PEOPLE.map(p => ({
    id: U[p.key], org_id: ORG, full_name: p.name, email: p.email, role: p.role, phone: p.phone ?? null, active: true,
  }))))
  console.log(`  ${PEOPLE.length} users`)

  must('patients')(await db.from('patients').upsert([
    { id: P.robert, org_id: ORG, user_id: U.robert, first_name: 'Robert', last_name: 'Miller',
      date_of_birth: '1948-03-10', phone: '555-0201', address: 'Room 104',
      checkin_deadline: '10:00', grace_minutes: 30, independence_mode: 'independent',
      representative_user_id: null, rep_document_ref: null, created_by: U.admin },
    // FR-04 scenario: Helen's deadline is 9:00 with 30 minutes grace.
    { id: P.helen, org_id: ORG, user_id: U.helen, first_name: 'Helen', last_name: 'Brooks',
      date_of_birth: '1943-06-21', phone: '555-0202', address: 'Room 112',
      checkin_deadline: '09:00', grace_minutes: 30, independence_mode: 'independent',
      representative_user_id: null, rep_document_ref: null, created_by: U.admin },
    { id: P.frank, org_id: ORG, user_id: U.frank, first_name: 'Frank', last_name: 'Romano',
      date_of_birth: '1946-11-02', phone: '555-0203', address: 'Room 118',
      checkin_deadline: '10:00', grace_minutes: 30, independence_mode: 'represented',
      representative_user_id: U.gina, rep_document_ref: 'POA-2026-014 (synthetic healthcare POA)', created_by: U.admin },
  ]))

  must('care_info')(await db.from('care_info').upsert([
    { patient_id: P.robert, conditions: 'Hypertension', medications_summary: 'Lisinopril (morning)',
      allergies: 'None known', primary_doctor: 'Dr. Synthetic Chen', preferred_hospital: 'Synthetic General',
      emergency_contact_name: 'Susan Miller', emergency_contact_phone: '555-0301',
      mobility_notes: 'Walks independently', instructions: 'Prefers morning check-in by 10:00', created_by: U.admin },
    { patient_id: P.helen, conditions: 'Type 2 diabetes', medications_summary: 'Metformin (evening)',
      allergies: 'Penicillin', primary_doctor: 'Dr. Synthetic Okafor', preferred_hospital: 'Synthetic General',
      emergency_contact_name: 'Laura Brooks', emergency_contact_phone: '555-0302',
      mobility_notes: 'Uses a cane outdoors', instructions: 'Encourage lunch; watch for skipped meals', created_by: U.admin },
    { patient_id: P.frank, conditions: 'Mild cognitive impairment', medications_summary: 'Donepezil (evening)',
      allergies: 'None known', primary_doctor: 'Dr. Synthetic Ruiz', preferred_hospital: 'Synthetic General',
      emergency_contact_name: 'Gina Romano (POA)', emergency_contact_phone: '555-0303',
      mobility_notes: 'Needs escort off site', instructions: 'Sharing decisions go to his POA', created_by: U.admin },
  ]))

  // Clear activity data for the seeded patients (children before parents).
  const ids = Object.values(P)
  for (const t of ['ai_drafts', 'tasks', 'alerts', 'care_status_entries', 'check_ins', 'notes',
                   'appointments', 'reminders', 'family_links', 'caretaker_assignments']) {
    must(`clear ${t}`)(await db.from(t).delete().in('patient_id', ids))
  }

  must('medications')(await db.from('medications').upsert([
    { id: MED.robertAm, patient_id: P.robert, name: 'Lisinopril', dose_text: 'as prescribed', schedule_label: 'morning', scheduled_time: '08:00', created_by: U.admin },
    { id: MED.helenPm,  patient_id: P.helen,  name: 'Metformin',  dose_text: 'as prescribed', schedule_label: 'evening', scheduled_time: '18:00', created_by: U.admin },
    { id: MED.frankPm,  patient_id: P.frank,  name: 'Donepezil',  dose_text: 'as prescribed', schedule_label: 'evening', scheduled_time: '20:00', created_by: U.admin },
  ]))

  must('assignments')(await db.from('caretaker_assignments').insert([
    { patient_id: P.robert, caretaker_id: U.maria, created_by: U.admin },
    { patient_id: P.helen,  caretaker_id: U.maria, created_by: U.admin },
    { patient_id: P.frank,  caretaker_id: U.maria, created_by: U.admin },
    { patient_id: P.robert, caretaker_id: U.dan,   created_by: U.admin },   // Dan is NOT assigned to Helen
  ]))

  const now = new Date().toISOString()
  const links = must('family_links')(await db.from('family_links').insert([
    { patient_id: P.robert, family_user_id: U.susan, relationship: 'daughter', status: 'approved',
      categories: ['check_in', 'appointments'], invited_by: U.maria,
      approved_by: U.robert, approved_at: now, decided_at: now, basis: 'patient', created_by: U.maria },
    { patient_id: P.helen, family_user_id: U.laura, relationship: 'daughter', status: 'approved',
      // Design FR list gives check_in, care_status, alerts, notes; S7 (AI update to her) also needs ai_updates.
      categories: ['check_in', 'care_status', 'alerts', 'notes', 'ai_updates'], invited_by: U.maria,
      approved_by: U.helen, approved_at: now, decided_at: now, basis: 'patient', created_by: U.maria },
    // Helen's son: invited, not approved → sees nothing until Helen approves (S5).
    { patient_id: P.helen, family_user_id: U.mark, invited_email: 'mark@example.com', relationship: 'son',
      status: 'invited', categories: ['check_in'], invited_by: U.maria, created_by: U.maria },
    // Frank's POA: Frank is represented, so Gina decides his sharing and approved her own link (S2: she sees his alerts).
    { patient_id: P.frank, family_user_id: U.gina, relationship: 'healthcare POA', status: 'approved',
      categories: ['check_in', 'alerts'], invited_by: U.maria,
      approved_by: U.gina, approved_at: now, decided_at: now, basis: 'representative: POA-2026-014', created_by: U.maria },
  ]).select('id, family_user_id'))
  const markLink = links.find(l => l.family_user_id === U.mark).id

  // Check-ins for the previous 6 days. Today is left open so the patient can check in.
  // Helen missed 3 and 5 days ago. Two misses in the week trip the briefing's
  // missed-check-in pattern (rule_configs threshold 2), so the demo shows it.
  const checkIns = []
  for (let d = 1; d <= 6; d++) {
    for (const [pid, who] of [[P.robert, U.robert], [P.helen, U.helen]]) {
      const missed = pid === P.helen && (d === 3 || d === 5)
      checkIns.push({
        patient_id: pid, check_in_date: dayInTz(-d),
        status: missed ? 'missed' : 'completed',
        mood: missed ? null : (['good', 'okay', 'good', 'good', 'not_great', 'good'][d - 1]),
        took_medication: missed ? null : true,
        submitted_by: missed ? null : who, submitted_by_role: missed ? null : 'patient',
        submitted_at: missed ? null : hoursAgo(d * 24 - 1),
        created_by: missed ? null : who,
        created_at: missed ? hoursAgo(d * 24 - 10) : hoursAgo(d * 24 - 1),
      })
    }
    // Frank checks in with help from staff.
    checkIns.push({ patient_id: P.frank, check_in_date: dayInTz(-d), status: 'completed', mood: 'okay',
      took_medication: true, submitted_by: U.maria, submitted_by_role: 'caretaker',
      submitted_at: hoursAgo(d * 24 - 1), created_by: U.maria, created_at: hoursAgo(d * 24 - 1) })
  }
  must('check_ins')(await db.from('check_ins').insert(checkIns))

  must('care_status')(await db.from('care_status_entries').insert([
    { patient_id: P.helen, kind: 'meal', value: 'eaten', meal_slot: 'breakfast', observed_at: hoursAgo(28), created_by: U.maria },
    { patient_id: P.helen, kind: 'meal', value: 'partly', meal_slot: 'lunch', observed_at: hoursAgo(24), created_by: U.maria },
    { patient_id: P.helen, kind: 'medication', value: 'given', medication_id: MED.helenPm, observed_at: hoursAgo(19), created_by: U.maria },
    { patient_id: P.robert, kind: 'meal', value: 'eaten', meal_slot: 'breakfast', observed_at: hoursAgo(27), created_by: U.maria },
    { patient_id: P.robert, kind: 'medication', value: 'given', medication_id: MED.robertAm, observed_at: hoursAgo(26), created_by: U.maria },
    { patient_id: P.robert, kind: 'location', value: 'signed_out', observed_at: hoursAgo(25), created_by: U.maria },
    { patient_id: P.robert, kind: 'location', value: 'returned', observed_at: hoursAgo(22), created_by: U.maria },
  ]))

  must('notes')(await db.from('notes').insert([
    { patient_id: P.helen, body: 'Helen enjoyed the garden walk and chatted with neighbors.', visibility: 'family_visible', created_by: U.maria, created_at: hoursAgo(26) },
    { patient_id: P.helen, body: 'Ate about half of lunch; offered a snack later.', visibility: 'caretaker_only', created_by: U.maria, created_at: hoursAgo(24) },
    { patient_id: P.helen, body: 'Private: Helen seemed unsure of the day twice; watching her memory. (S7: must never reach the AI or family.)', visibility: 'private', created_by: U.maria, created_at: hoursAgo(23) },
    { patient_id: P.helen, body: 'Your eye exam is next week. We will help with transport.', visibility: 'patient_visible', created_by: U.maria, created_at: hoursAgo(20) },
    { patient_id: P.robert, body: 'Robert signed out for a family lunch and returned in good spirits.', visibility: 'family_visible', created_by: U.dan, created_at: hoursAgo(21) },
    { patient_id: P.robert, body: 'Slightly unsteady on stairs this morning; will monitor.', visibility: 'caretaker_only', created_by: U.dan, created_at: hoursAgo(5) },
    { patient_id: P.frank, body: 'Frank was calm today and joined the music group.', visibility: 'caretaker_only', created_by: U.maria, created_at: hoursAgo(6) },
  ]))

  must('appointments')(await db.from('appointments').insert([
    { patient_id: P.helen,  title: 'Eye exam', doctor_name: 'Dr. Synthetic Lee', location: 'Synthetic Eye Clinic', starts_at: daysFromNow(6), transportation_needed: true, created_by: U.maria },
    { patient_id: P.robert, title: 'Cardiology follow-up', doctor_name: 'Dr. Synthetic Chen', location: 'Synthetic Heart Center', starts_at: daysFromNow(3), transportation_needed: false, created_by: U.maria },
    { patient_id: P.frank,  title: 'Memory clinic', doctor_name: 'Dr. Synthetic Ruiz', location: 'Synthetic Neurology', starts_at: daysFromNow(10), transportation_needed: true, created_by: U.maria },
  ]))

  must('reminders')(await db.from('reminders').insert([
    { patient_id: P.helen,  title: 'Drink a glass of water', reminder_type: 'hydration', remind_on: dayInTz(0), remind_at: '14:00', repeat_frequency: 'daily', created_by: U.maria },
    { patient_id: P.robert, title: 'Take morning medication', reminder_type: 'medication', remind_on: dayInTz(0), remind_at: '08:00', repeat_frequency: 'daily', created_by: U.maria },
  ]))

  // One resolved alert from the missed day, for history. Open alerts come from live flows.
  must('alerts')(await db.from('alerts').insert([
    { org_id: ORG, patient_id: P.helen, alert_type: 'missed_check_in', severity: 'high',
      title: 'Helen Brooks missed her check-in', message: 'No check-in by 9:30.',
      status: 'resolved', owner_id: U.maria, owner_role: 'caretaker',
      started_by: U.maria, started_at: hoursAgo(71.5), resolved_by: U.maria, resolved_at: hoursAgo(71),
      resolution_note: 'Visited her room; she had slept in and is fine.',
      dedupe_key: `missed_check_in:${P.helen}:${dayInTz(-3)}`, created_at: hoursAgo(72) },
  ]))

  // Helen must decide on her son's request (I-06 creates this task).
  must('tasks')(await db.from('tasks').insert([
    { org_id: ORG, patient_id: P.helen, kind: 'link_request', owner_id: U.helen,
      record_type: 'family_link', record_id: markLink, due_at: daysFromNow(14),
      reason_text: 'Mark Brooks asked to see updates about Helen Brooks',
      dedupe_key: `link_request:${markLink}`, created_by: U.maria },
  ]))

  must('rule_configs')(await db.from('rule_configs').upsert({
    id: '5e000000-0000-4000-8000-0000000000c1', org_id: ORG, version: 1, is_active: true,
    grace_minutes: 30, escalation_minutes: 15, handover_ack_hours: 2, heartbeat_stale_minutes: 10,
    prompt_version: 'family-update-v2', drafting_enabled: true, rejection_rate_threshold: 0.2,
    prohibited_terms: [
      'diagnos', 'dementia', 'alzheimer', 'dosage', 'dose', 'mg', 'increase her', 'decrease her',
      'stop taking', 'start taking', 'should take', 'treatment', 'therapy', 'prescribe',
      'incompetent', 'lacks capacity', 'cannot make decisions', 'confused',
      'emergency', 'critical', 'alarming', 'serious concern', 'deteriorat', 'decline',
    ],
    approved_by: U.admin, approved_at: now, created_by: U.admin,
  }))

  console.log('  3 residents, 4 assignments, 4 family links, 18 check-ins, 7 care-status entries,')
  console.log('  7 notes, 3 appointments, 2 reminders, 1 alert, 1 task, rule config v1')
  console.log(`Done. All accounts use the synthetic password: ${DEMO_PASSWORD}`)
}

main().catch(e => { console.error('Seed failed:', e.message); process.exit(1) })
