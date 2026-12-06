// Converts database rows (design vocabulary, see supabase/migrations) into the
// shapes the existing pages use (src/types). Keeping this in one place means the
// pages did not need rewriting when storage moved from localStorage to Supabase.
import type {
  Patient, CheckIn, Reminder, Appointment, Alert, Note, User, PatientStatus,
} from '../types'

export const ORG_TIMEZONE = 'America/New_York'

/** YYYY-MM-DD in the facility's time zone (check-in dates are local, not UTC). */
export function localDate(d: Date | string = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ORG_TIMEZONE }).format(new Date(d))
}
/** A YYYY-MM-DD date moved by n days. Calendar arithmetic only, so no time zone can shift it. */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}
/** The last n facility days ending today, oldest first (the same window the database uses). */
export function lastDays(n: number): string[] {
  const today = localDate()
  return Array.from({ length: n }, (_, i) => addDays(today, i - (n - 1)))
}
/** HH:MM in the facility's time zone. */
export function localTime(d: Date | string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: ORG_TIMEZONE, hour: '2-digit', minute: '2-digit', hour12: false })
    .format(new Date(d))
}
/** Local date + HH:MM in the facility's time zone → ISO timestamp. */
export function localToIso(date: string, time: string): string {
  // Find the zone's UTC offset at that moment, then apply it.
  const guess = new Date(`${date}T${time}:00Z`)
  const asLocal = new Date(guess.toLocaleString('en-US', { timeZone: ORG_TIMEZONE }))
  const asUtc = new Date(guess.toLocaleString('en-US', { timeZone: 'UTC' }))
  return new Date(guess.getTime() + (asUtc.getTime() - asLocal.getTime())).toISOString()
}

function ageFrom(dob: string): number {
  const b = new Date(dob), n = new Date()
  let a = n.getFullYear() - b.getFullYear()
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--
  return a
}

// ─── Row types (subset of columns the app reads) ────────────────────────────

export interface ProfileRow {
  id: string; org_id: string; full_name: string; email: string; role: User['role']
  phone: string | null; active: boolean; created_at: string; updated_at: string
}
export interface PatientRow {
  id: string; org_id: string; user_id: string | null; first_name: string; last_name: string
  full_name: string; date_of_birth: string; phone: string | null; address: string | null
  checkin_deadline: string; grace_minutes: number
  independence_mode: 'independent' | 'represented'; representative_user_id: string | null
  rep_document_ref: string | null; active: boolean
  created_by: string | null; created_at: string; updated_at: string
}
export interface CareInfoRow {
  patient_id: string; conditions: string | null; medications_summary: string | null
  allergies: string | null; primary_doctor: string | null; preferred_hospital: string | null
  emergency_contact_name: string | null; emergency_contact_phone: string | null
  mobility_notes: string | null; instructions: string | null
}
export interface CheckInRow {
  id: string; patient_id: string; check_in_date: string; status: CheckIn['status']
  mood: CheckIn['mood'] | null; took_medication: boolean | null; notes: string | null
  submitted_by: string | null; submitted_at: string | null; late: boolean; created_at: string
}
export interface AlertRow {
  id: string; org_id: string; patient_id: string | null
  alert_type: 'help' | 'missed_check_in' | 'medication' | 'custom'
  severity: 'urgent' | 'high' | 'normal'; title: string; message: string | null
  status: Alert['status']; owner_id: string | null; owner_role: string | null
  resolution_note: string | null; resolved_at: string | null; escalated_at: string | null
  created_by: string | null; created_at: string
}
export interface NoteRow {
  id: string; patient_id: string; body: string; note_type: Note['note_type']
  visibility: Note['visibility']; created_by: string; created_at: string; updated_at: string
}
export interface AppointmentRow {
  id: string; patient_id: string; title: string; doctor_name: string | null; location: string | null
  starts_at: string; notes: string | null; transportation_needed: boolean
  rsvp_status: 'pending' | 'confirmed' | 'declined'; rsvp_by: string | null; rsvp_at: string | null
  status: 'scheduled' | 'cancelled'; created_by: string; created_at: string; updated_at: string
}
export interface ReminderRow {
  id: string; patient_id: string; title: string; reminder_type: Reminder['reminder_type']
  remind_on: string; remind_at: string; repeat_frequency: Reminder['repeat_frequency']
  notes: string | null; notify_patient: boolean; notify_family: boolean
  status: Reminder['status']; created_by: string; created_at: string; updated_at: string
}

// ─── Mappers ────────────────────────────────────────────────────────────────

export const toUser = (r: ProfileRow): User => ({
  id: r.id, full_name: r.full_name, email: r.email, role: r.role,
  phone: r.phone ?? undefined, active: r.active, created_at: r.created_at, updated_at: r.updated_at,
})

/** Status shown on cards: derived from today's check-in and open help alerts, never stored. */
export function derivePatientStatus(p: { id: string; active: boolean }, checkIns: CheckIn[], alerts: Alert[]): PatientStatus {
  if (!p.active) return 'inactive'
  const openHelp = alerts.some(a => a.patient_id === p.id && a.alert_type === 'needs_help' && a.status !== 'resolved')
  if (openHelp) return 'needs_help'
  const today = checkIns.find(c => c.patient_id === p.id && c.check_in_date === localDate())
  if (!today) return 'pending'
  if (today.status === 'completed') return 'checked_in'
  // The day's record stays needs_help for the history; once the help alert is resolved the card says so.
  if (today.status === 'needs_help') return 'helped'
  if (today.status === 'missed') return 'missed'
  return 'pending'
}

export const toPatient = (r: PatientRow, ci: CareInfoRow | undefined, status: PatientStatus): Patient => ({
  id: r.id, first_name: r.first_name, last_name: r.last_name, full_name: r.full_name,
  date_of_birth: r.date_of_birth, age: ageFrom(r.date_of_birth),
  phone: r.phone ?? undefined, address: r.address ?? undefined,
  emergency_contact_name: ci?.emergency_contact_name ?? '',
  emergency_contact_phone: ci?.emergency_contact_phone ?? '',
  primary_doctor: ci?.primary_doctor ?? undefined, preferred_hospital: ci?.preferred_hospital ?? undefined,
  conditions: ci?.conditions ?? undefined, medications: ci?.medications_summary ?? undefined,
  allergies: ci?.allergies ?? undefined, mobility_notes: ci?.mobility_notes ?? undefined,
  care_instructions: ci?.instructions ?? undefined,
  status, created_by: r.created_by ?? '', created_at: r.created_at, updated_at: r.updated_at,
})

/** Minimal patient for family users, who may not read the patients table. */
export const toFamilyPatient = (id: string, fullName: string, categories: string[] = []): Patient => {
  const [first, ...rest] = fullName.split(' ')
  return {
    id, first_name: first, last_name: rest.join(' '), full_name: fullName, date_of_birth: '', age: 0,
    emergency_contact_name: '', emergency_contact_phone: '', status: 'pending',
    created_by: '', created_at: '', updated_at: '', shared_categories: categories,
  }
}

export const toCheckIn = (r: CheckInRow): CheckIn => ({
  id: r.id, patient_id: r.patient_id, submitted_by: r.submitted_by ?? undefined,
  check_in_date: r.check_in_date,
  check_in_time: r.submitted_at ? localTime(r.submitted_at) : undefined,
  status: r.status, mood: r.mood ?? undefined, took_medication: r.took_medication ?? undefined,
  needs_help: r.status === 'needs_help', notes: r.notes ?? undefined,
  submitted_at: r.submitted_at ?? undefined, created_at: r.created_at,
})

/** When someone actually checked in. Rows the seed or the sweep created have no such time. */
export const checkedInAt = (c: CheckIn): string => c.submitted_at ?? c.created_at
const bySubmitted = (a: CheckIn, b: CheckIn) => checkedInAt(b).localeCompare(checkedInAt(a))
export { bySubmitted as newestCheckInFirst }

const ALERT_TYPE: Record<AlertRow['alert_type'], Alert['alert_type']> = {
  help: 'needs_help', missed_check_in: 'missed_checkin', medication: 'medication_missed', custom: 'custom',
}
const SEVERITY: Record<AlertRow['severity'], Alert['severity']> = { urgent: 'urgent', high: 'high', normal: 'medium' }

export const toAlert = (r: AlertRow): Alert => ({
  id: r.id, patient_id: r.patient_id ?? '', alert_type: ALERT_TYPE[r.alert_type], severity: SEVERITY[r.severity],
  title: r.title, message: r.message ?? '', status: r.status, created_by: r.created_by ?? undefined,
  assigned_to: r.owner_id ?? undefined, created_at: r.created_at, resolved_at: r.resolved_at ?? undefined,
  escalated_at: r.escalated_at ?? undefined,
})

export const toNote = (r: NoteRow): Note => ({
  id: r.id, patient_id: r.patient_id, created_by: r.created_by, note_text: r.body,
  visibility: r.visibility, note_type: r.note_type, created_at: r.created_at, updated_at: r.updated_at,
})

export const toAppointment = (r: AppointmentRow): Appointment => ({
  id: r.id, patient_id: r.patient_id, title: r.title, doctor_name: r.doctor_name ?? undefined,
  location: r.location ?? undefined, appointment_date: localDate(r.starts_at),
  appointment_time: localTime(r.starts_at), notes: r.notes ?? undefined,
  transportation_needed: r.transportation_needed, created_by: r.created_by,
  rsvp_status: r.rsvp_status, rsvp_by: r.rsvp_by ?? undefined, rsvp_at: r.rsvp_at ?? undefined,
  created_at: r.created_at, updated_at: r.updated_at,
})

export const toReminder = (r: ReminderRow): Reminder => ({
  id: r.id, patient_id: r.patient_id, created_by: r.created_by, title: r.title,
  reminder_type: r.reminder_type, date: r.remind_on, time: r.remind_at.slice(0, 5),
  repeat_frequency: r.repeat_frequency, notes: r.notes ?? undefined,
  notify_patient: r.notify_patient, notify_family: r.notify_family, status: r.status,
  created_at: r.created_at, updated_at: r.updated_at,
})

// ─── Reverse mappers for writes ─────────────────────────────────────────────

/** Splits a Patient edit into patients columns and care_info columns. */
export function fromPatientUpdates(u: Partial<Patient>) {
  const patient: Record<string, unknown> = {}
  const care: Record<string, unknown> = {}
  const p = (k: keyof Patient, col: string) => { if (k in u) patient[col] = u[k] ?? null }
  const c = (k: keyof Patient, col: string) => { if (k in u) care[col] = u[k] ?? null }
  p('first_name', 'first_name'); p('last_name', 'last_name'); p('date_of_birth', 'date_of_birth')
  p('phone', 'phone'); p('address', 'address')
  c('conditions', 'conditions'); c('medications', 'medications_summary'); c('allergies', 'allergies')
  c('primary_doctor', 'primary_doctor'); c('preferred_hospital', 'preferred_hospital')
  c('emergency_contact_name', 'emergency_contact_name'); c('emergency_contact_phone', 'emergency_contact_phone')
  c('mobility_notes', 'mobility_notes'); c('care_instructions', 'instructions')
  if (u.status === 'inactive') patient.active = false
  return { patient, care }
}
