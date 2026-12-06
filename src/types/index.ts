export type UserRole = 'admin' | 'caretaker' | 'nurse' | 'patient' | 'family'

export type PatientStatus = 'checked_in' | 'pending' | 'missed' | 'needs_help' | 'helped' | 'inactive'

export type AlertSeverity = 'low' | 'medium' | 'high' | 'urgent'
export type AlertStatus = 'new' | 'in_progress' | 'resolved'
export type AlertType =
  | 'missed_checkin'
  | 'needs_help'
  | 'medication_missed'
  | 'appointment_soon'
  | 'family_message'
  | 'custom'

export type ReminderType = 'medication' | 'appointment' | 'daily_task' | 'hydration' | 'meal' | 'exercise' | 'custom'
export type ReminderStatus = 'active' | 'completed' | 'skipped' | 'inactive'
export type RepeatFrequency = 'once' | 'daily' | 'weekly' | 'monthly' | 'custom'

export type NoteVisibility = 'private' | 'caretaker_only' | 'family_visible' | 'patient_visible'
export type NoteType = 'general' | 'handover' | 'incident'

export type CheckInStatus = 'completed' | 'pending' | 'missed' | 'needs_help'

export type InviteStatus = 'pending' | 'accepted' | 'expired'

export type AccessRole = 'caretaker' | 'family' | 'patient'

// ─── User ────────────────────────────────────────────────────────────────────

export interface User {
  id: string
  full_name: string
  email: string
  role: UserRole
  phone?: string
  profile_photo?: string
  active?: boolean
  created_at: string
  updated_at: string
}

// ─── Patient ─────────────────────────────────────────────────────────────────

export interface Patient {
  id: string
  first_name: string
  last_name: string
  full_name: string
  date_of_birth: string
  age: number
  phone?: string
  email?: string
  address?: string
  profile_photo?: string
  emergency_contact_name: string
  emergency_contact_phone: string
  primary_doctor?: string
  preferred_hospital?: string
  conditions?: string
  medications?: string
  allergies?: string
  mobility_notes?: string
  care_instructions?: string
  status: PatientStatus
  created_by: string
  created_at: string
  updated_at: string
  /** Family view only: the categories this family member may see (R1.3). */
  shared_categories?: string[]
}

// ─── PatientAccess ────────────────────────────────────────────────────────────

export interface PatientAccess {
  id: string
  patient_id: string
  user_id: string
  access_role: AccessRole
  permissions: string[]
  created_at: string
}

// ─── CheckIn ─────────────────────────────────────────────────────────────────

export interface CheckIn {
  id: string
  patient_id: string
  submitted_by?: string
  check_in_date: string
  check_in_time?: string
  status: CheckInStatus
  mood?: 'good' | 'okay' | 'not_great'
  took_medication?: boolean
  needs_help: boolean
  notes?: string
  /** When the check-in was actually made (null for pending and missed days). */
  submitted_at?: string
  /** When the row was created, e.g. by the seed or the missed-check-in sweep. Not a check-in time. */
  created_at: string
}

// ─── Reminder ────────────────────────────────────────────────────────────────

export interface Reminder {
  id: string
  patient_id: string
  created_by: string
  title: string
  reminder_type: ReminderType
  date: string
  time: string
  repeat_frequency: RepeatFrequency
  notes?: string
  notify_patient: boolean
  notify_family: boolean
  status: ReminderStatus
  created_at: string
  updated_at: string
}

// ─── Appointment ─────────────────────────────────────────────────────────────

export interface Appointment {
  id: string
  patient_id: string
  title: string
  doctor_name?: string
  location?: string
  appointment_date: string
  appointment_time: string
  notes?: string
  transportation_needed: boolean
  created_by: string
  rsvp_status?: 'pending' | 'confirmed' | 'declined'
  rsvp_by?: string
  rsvp_at?: string
  created_at: string
  updated_at: string
}

// ─── Alert ───────────────────────────────────────────────────────────────────

export interface Alert {
  id: string
  patient_id: string
  alert_type: AlertType
  severity: AlertSeverity
  title: string
  message: string
  status: AlertStatus
  created_by?: string
  assigned_to?: string
  created_at: string
  resolved_at?: string
  escalated_at?: string
}

// ─── Note ────────────────────────────────────────────────────────────────────

export interface Note {
  id: string
  patient_id: string
  created_by: string
  note_text: string
  visibility: NoteVisibility
  note_type?: NoteType
  created_at: string
  updated_at: string
}

// ─── FamilyInvite ─────────────────────────────────────────────────────────────

export interface FamilyInvite {
  id: string
  patient_id: string
  invited_email: string
  invited_by: string
  invite_status: InviteStatus
  invite_token: string
  created_at: string
  accepted_at?: string
}
