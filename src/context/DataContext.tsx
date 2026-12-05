// Data layer backed by Supabase. Every read is scoped by the database's RLS
// policies (supabase/migrations/*_access_control.sql): this context loads only
// what the signed-in user is allowed to see, so no role's browser holds other
// patients' data. State-changing actions that have rules (check-ins, alerts,
// sharing, RSVPs) go through server functions (RPCs), not direct table writes.
import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react'
import type { Patient, CheckIn, Reminder, Appointment, Alert, Note, User, CareRating } from '../types'
import { supabase } from '../lib/supabase'
import { useAuth } from './AuthContext'
import {
  toPatient, toFamilyPatient, toCheckIn, toAlert, toNote, toAppointment, toReminder, toUser,
  derivePatientStatus, fromPatientUpdates, localDate, localToIso,
  type PatientRow, type CareInfoRow, type CheckInRow, type AlertRow, type NoteRow,
  type AppointmentRow, type ReminderRow, type ProfileRow,
} from '../lib/mappers'

export interface CheckInResult {
  check_in_id: string
  alert_id?: string
  status: CheckIn['status']
  late?: boolean
  caretaker_phone?: string | null
}

interface Assignment { patient_id: string; caretaker_id: string }

interface DataContextValue {
  loading: boolean
  refresh: () => Promise<void>

  // Patients
  patients: Patient[]
  addPatient: (p: Omit<Patient, 'id' | 'created_at' | 'updated_at' | 'age' | 'full_name' | 'status' | 'created_by'>) => Promise<Patient | null>
  updatePatient: (id: string, updates: Partial<Patient>) => Promise<boolean>
  deletePatient: (id: string) => Promise<boolean>
  getPatient: (id: string) => Patient | undefined
  getPatientsForUser: (userId: string, role: string) => Patient[]

  // Check-ins
  checkIns: CheckIn[]
  submitCheckIn: (patientId: string, kind: 'ok' | 'help', extras?: { mood?: CheckIn['mood']; took_medication?: boolean; notes?: string }) => Promise<CheckInResult | null>
  getTodayCheckIn: (patientId: string) => CheckIn | undefined

  // Reminders
  reminders: Reminder[]
  addReminder: (r: Omit<Reminder, 'id' | 'created_at' | 'updated_at' | 'created_by'>) => Promise<boolean>
  updateReminder: (id: string, updates: Partial<Reminder>) => Promise<boolean>
  deleteReminder: (id: string) => Promise<boolean>
  getRemindersForPatient: (patientId: string) => Reminder[]

  // Appointments
  appointments: Appointment[]
  addAppointment: (a: Omit<Appointment, 'id' | 'created_at' | 'updated_at' | 'created_by'>) => Promise<boolean>
  updateAppointment: (id: string, updates: Partial<Appointment>) => Promise<boolean>
  rsvpAppointment: (id: string, status: 'confirmed' | 'declined') => Promise<boolean>
  deleteAppointment: (id: string) => Promise<boolean>
  getAppointmentsForPatient: (patientId: string) => Appointment[]

  // Alerts
  alerts: Alert[]
  transitionAlert: (id: string, action: 'start' | 'resolve', note?: string) => Promise<boolean>
  sendMessage: (patientId: string, text: string) => Promise<boolean>
  getActiveAlerts: () => Alert[]

  // Notes
  notes: Note[]
  addNote: (n: Pick<Note, 'patient_id' | 'note_text' | 'visibility' | 'note_type'>) => Promise<Note | null>
  updateNote: (id: string, updates: Partial<Pick<Note, 'note_text' | 'visibility' | 'note_type'>>) => Promise<boolean>
  getNotesForPatient: (patientId: string, visibility?: Note['visibility'][]) => Note[]

  // People
  profiles: User[]
  getUser: (id?: string) => User | undefined
  getAllCaretakers: () => User[]
  getCaretakerPatients: (caretakerId: string) => Patient[]
  getCaretakersForPatient: (patientId: string) => User[]
  assignCaretaker: (patientId: string, caretakerId: string) => Promise<boolean>
  endAssignment: (patientId: string, caretakerId: string) => Promise<boolean>
  setUserActive: (userId: string, active: boolean) => Promise<boolean>

  // Caretaker ratings are not part of the design; kept as empty stubs so the
  // out-of-scope pages that reference them still render.
  getRatingsForCaretaker: (caretakerId: string) => CareRating[]
  getAvgRating: (caretakerId: string) => number
}

const DataContext = createContext<DataContextValue | null>(null)

// Errors surface through ErrorContext's toast (it listens for this event).
function reportError(context: string, message: string) {
  window.dispatchEvent(new CustomEvent('ss:error', { detail: { message, context } }))
}

// Friendly text for the error codes the server functions return.
const RPC_MESSAGES: Record<string, string> = {
  NOT_OWN_PATIENT: 'You can only do this for your own record.',
  NOT_ASSIGNED: 'You are not assigned to this resident.',
  NOT_ALLOWED: 'You do not have permission to do that.',
  NOTE_REQUIRED: 'Please add a note explaining how this was resolved.',
  INVALID_TRANSITION: 'That alert has already moved on. Refresh to see its current state.',
  NOT_LINKED: 'You are not linked to this resident.',
  CATEGORY_NOT_SHARED: 'This resident has not shared that with you.',
  NOT_FOUND: 'That record no longer exists.',
  CANNOT_CHANGE_SELF: 'You cannot deactivate your own account.',
}

async function callRpc<T>(fn: string, args: Record<string, unknown>, context: string): Promise<T | null> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) { reportError(context, error.message); return null }
  if (data && typeof data === 'object' && 'error' in data) {
    const code = (data as { error: string }).error
    reportError(context, RPC_MESSAGES[code] ?? code)
    return null
  }
  return data as T
}

const HISTORY_DAYS = 30

export function DataProvider({ children }: { children: React.ReactNode }) {
  const { user, orgId } = useAuth()

  const [loading, setLoading] = useState(false)
  const [patientRows, setPatientRows] = useState<PatientRow[]>([])
  const [familyPatients, setFamilyPatients] = useState<Patient[]>([])
  const [careInfo, setCareInfo] = useState<CareInfoRow[]>([])
  const [checkIns, setCheckIns] = useState<CheckIn[]>([])
  const [alerts, setAlerts] = useState<Alert[]>([])
  const [notes, setNotes] = useState<Note[]>([])
  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [reminders, setReminders] = useState<Reminder[]>([])
  const [assignments, setAssignments] = useState<Assignment[]>([])
  const [profiles, setProfiles] = useState<User[]>([])

  const clear = () => {
    setPatientRows([]); setFamilyPatients([]); setCareInfo([]); setCheckIns([]); setAlerts([])
    setNotes([]); setAppointments([]); setReminders([]); setAssignments([]); setProfiles([])
  }

  const refresh = useCallback(async () => {
    if (!user) { clear(); return }
    setLoading(true)
    try {
      const since = localDate(new Date(Date.now() - HISTORY_DAYS * 86400000))
      const isFamily = user.role === 'family'

      const [pts, fam, ci, chk, al, nt, ap, rm, asg, pr] = await Promise.all([
        isFamily ? Promise.resolve({ data: [], error: null }) : supabase.from('patients').select('*').order('last_name'),
        isFamily ? supabase.rpc('my_family_patients') : Promise.resolve({ data: [], error: null }),
        isFamily ? Promise.resolve({ data: [], error: null }) : supabase.from('care_info').select('*'),
        supabase.from('check_ins').select('*').gte('check_in_date', since).order('check_in_date', { ascending: false }),
        supabase.from('alerts').select('*').order('created_at', { ascending: false }).limit(500),
        supabase.from('notes').select('*').order('created_at', { ascending: false }).limit(500),
        supabase.from('appointments').select('*').eq('status', 'scheduled').order('starts_at'),
        supabase.from('reminders').select('*').neq('status', 'inactive').order('remind_on'),
        supabase.from('caretaker_assignments').select('patient_id, caretaker_id').is('active_to', null),
        supabase.from('profiles').select('*'),
      ])
      const firstError = [pts, fam, ci, chk, al, nt, ap, rm, asg, pr].find(r => r.error)?.error
      if (firstError) throw firstError

      setPatientRows((pts.data ?? []) as PatientRow[])
      setFamilyPatients(((fam.data ?? []) as { patient_id: string; full_name: string }[])
        .map(f => toFamilyPatient(f.patient_id, f.full_name)))
      setCareInfo((ci.data ?? []) as CareInfoRow[])
      setCheckIns(((chk.data ?? []) as CheckInRow[]).map(toCheckIn))
      setAlerts(((al.data ?? []) as AlertRow[]).map(toAlert))
      setNotes(((nt.data ?? []) as NoteRow[]).map(toNote))
      setAppointments(((ap.data ?? []) as AppointmentRow[]).map(toAppointment))
      setReminders(((rm.data ?? []) as ReminderRow[]).map(toReminder))
      setAssignments((asg.data ?? []) as Assignment[])
      setProfiles(((pr.data ?? []) as ProfileRow[]).map(toUser))
    } catch (e) {
      reportError('DataContext.refresh', `Could not load data: ${(e as Error).message}`)
    } finally {
      setLoading(false)
    }
  }, [user?.id, user?.role])

  // Load on sign-in; clear on sign-out so nothing lingers in memory.
  useEffect(() => { refresh() }, [refresh])

  // Realtime: any change another device makes to a watched table triggers a
  // reload. Realtime applies the same RLS, so users only hear about rows they
  // may see. Debounced so a burst of changes causes one reload.
  const reloadTimer = useRef<number | null>(null)
  useEffect(() => {
    if (!user) return
    const schedule = () => {
      if (reloadTimer.current) window.clearTimeout(reloadTimer.current)
      reloadTimer.current = window.setTimeout(() => { refresh() }, 300)
    }
    const channel = supabase.channel(`ss-data-${user.id}`)
    for (const table of ['alerts', 'check_ins', 'care_status_entries', 'notes', 'tasks', 'family_links', 'appointments', 'ai_drafts']) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, schedule)
    }
    channel.subscribe()
    return () => {
      if (reloadTimer.current) window.clearTimeout(reloadTimer.current)
      supabase.removeChannel(channel)
    }
  }, [user?.id, refresh])

  // ── Derived patients ───────────────────────────────────────────────────────
  const patients = useMemo<Patient[]>(() => {
    // Family only get the name; status comes from the check-ins/alerts they may see.
    if (user?.role === 'family') return familyPatients.map(p => ({ ...p, status: derivePatientStatus({ id: p.id, active: true }, checkIns, alerts) }))
    const careBy = new Map(careInfo.map(c => [c.patient_id, c]))
    return patientRows
      .map(r => toPatient(r, careBy.get(r.id), derivePatientStatus(r, checkIns, alerts)))
  }, [user?.role, familyPatients, patientRows, careInfo, checkIns, alerts])

  const getPatient = (id: string) => patients.find(p => p.id === id)
  // The database already limited `patients` to this user's scope.
  const getPatientsForUser = (_userId: string, _role: string) => patients.filter(p => p.status !== 'inactive')

  // ── Patients (admin only, by RLS) ──────────────────────────────────────────
  const addPatient: DataContextValue['addPatient'] = async (p) => {
    if (!orgId) return null
    const { patient, care } = fromPatientUpdates(p as Partial<Patient>)
    const { data, error } = await supabase.from('patients').insert({ ...patient, org_id: orgId }).select('*').single()
    if (error) { reportError('addPatient', error.message); return null }
    const row = data as PatientRow
    const { error: careErr } = await supabase.from('care_info').insert({ patient_id: row.id, ...care })
    if (careErr) reportError('addPatient.care_info', careErr.message)
    await refresh()
    return toPatient(row, undefined, 'pending')
  }

  const updatePatient = async (id: string, updates: Partial<Patient>) => {
    const { patient, care } = fromPatientUpdates(updates)
    if (Object.keys(patient).length) {
      const { error } = await supabase.from('patients').update(patient).eq('id', id)
      if (error) { reportError('updatePatient', error.message); return false }
    }
    if (Object.keys(care).length) {
      const { error } = await supabase.from('care_info').upsert({ patient_id: id, ...care })
      if (error) { reportError('updatePatient.care_info', error.message); return false }
    }
    await refresh()
    return true
  }

  // Patients are deactivated, never deleted (their audit history must remain).
  const deletePatient = (id: string) => updatePatient(id, { status: 'inactive' })

  // ── Check-ins (I-01 / I-02 via server function) ────────────────────────────
  const submitCheckIn: DataContextValue['submitCheckIn'] = async (patientId, kind, extras = {}) => {
    const result = await callRpc<CheckInResult>('submit_check_in', {
      p_patient_id: patientId, p_kind: kind,
      p_mood: extras.mood ?? null, p_took_medication: extras.took_medication ?? null, p_notes: extras.notes ?? null,
    }, 'submitCheckIn')
    if (result) await refresh()
    return result
  }

  const getTodayCheckIn = (patientId: string) =>
    checkIns.find(c => c.patient_id === patientId && c.check_in_date === localDate())

  // ── Reminders ──────────────────────────────────────────────────────────────
  const reminderCols = (r: Partial<Reminder>) => {
    const o: Record<string, unknown> = {}
    if (r.patient_id !== undefined) o.patient_id = r.patient_id
    if (r.title !== undefined) o.title = r.title
    if (r.reminder_type !== undefined) o.reminder_type = r.reminder_type
    if (r.date !== undefined) o.remind_on = r.date
    if (r.time !== undefined) o.remind_at = r.time
    if (r.repeat_frequency !== undefined) o.repeat_frequency = r.repeat_frequency === 'custom' ? 'once' : r.repeat_frequency
    if (r.notes !== undefined) o.notes = r.notes
    if (r.notify_patient !== undefined) o.notify_patient = r.notify_patient
    if (r.notify_family !== undefined) o.notify_family = r.notify_family
    if (r.status !== undefined) o.status = r.status
    return o
  }
  const writeDone = async (context: string, p: PromiseLike<{ error: { message: string } | null }>) => {
    const { error } = await p
    if (error) { reportError(context, error.message); return false }
    await refresh()
    return true
  }
  const addReminder = (r: Omit<Reminder, 'id' | 'created_at' | 'updated_at' | 'created_by'>) =>
    writeDone('addReminder', supabase.from('reminders').insert(reminderCols(r)))
  const updateReminder = (id: string, u: Partial<Reminder>) =>
    writeDone('updateReminder', supabase.from('reminders').update(reminderCols(u)).eq('id', id))
  const deleteReminder = (id: string) => updateReminder(id, { status: 'inactive' })
  const getRemindersForPatient = (pid: string) => reminders.filter(r => r.patient_id === pid)

  // ── Appointments ───────────────────────────────────────────────────────────
  const apptCols = (a: Partial<Appointment>, existing?: Appointment) => {
    const o: Record<string, unknown> = {}
    if (a.patient_id !== undefined) o.patient_id = a.patient_id
    if (a.title !== undefined) o.title = a.title
    if (a.doctor_name !== undefined) o.doctor_name = a.doctor_name
    if (a.location !== undefined) o.location = a.location
    if (a.notes !== undefined) o.notes = a.notes
    if (a.transportation_needed !== undefined) o.transportation_needed = a.transportation_needed
    if (a.appointment_date !== undefined || a.appointment_time !== undefined) {
      const date = a.appointment_date ?? existing?.appointment_date
      const time = a.appointment_time ?? existing?.appointment_time ?? '09:00'
      if (date) o.starts_at = localToIso(date, time.slice(0, 5))
    }
    return o
  }
  const addAppointment = (a: Omit<Appointment, 'id' | 'created_at' | 'updated_at' | 'created_by'>) =>
    writeDone('addAppointment', supabase.from('appointments').insert(apptCols(a)))
  const updateAppointment = (id: string, u: Partial<Appointment>) =>
    writeDone('updateAppointment', supabase.from('appointments')
      .update(apptCols(u, appointments.find(a => a.id === id))).eq('id', id))
  const deleteAppointment = (id: string) =>
    writeDone('deleteAppointment', supabase.from('appointments').update({ status: 'cancelled' }).eq('id', id))
  const rsvpAppointment = async (id: string, status: 'confirmed' | 'declined') => {
    const ok = await callRpc('rsvp_appointment', { p_appointment_id: id, p_status: status }, 'rsvpAppointment')
    if (ok) await refresh()
    return !!ok
  }
  const getAppointmentsForPatient = (pid: string) => appointments.filter(a => a.patient_id === pid)

  // ── Alerts (state machine enforced by the server, I-08) ────────────────────
  const transitionAlert = async (id: string, action: 'start' | 'resolve', note?: string) => {
    const ok = await callRpc('transition_alert', { p_alert_id: id, p_action: action, p_note: note ?? null }, 'transitionAlert')
    if (ok) await refresh()
    return !!ok
  }
  const sendMessage = async (patientId: string, text: string) => {
    const ok = await callRpc('send_message', { p_patient_id: patientId, p_text: text }, 'sendMessage')
    if (ok) await refresh()
    return !!ok
  }
  const getActiveAlerts = () => alerts.filter(a => a.status !== 'resolved')

  // ── Notes ──────────────────────────────────────────────────────────────────
  const addNote: DataContextValue['addNote'] = async (n) => {
    const { data, error } = await supabase.from('notes').insert({
      patient_id: n.patient_id, body: n.note_text, visibility: n.visibility ?? 'caretaker_only',
      note_type: n.note_type ?? 'general', created_by: user?.id,
    }).select('*').single()
    if (error) { reportError('addNote', error.message); return null }
    await refresh()
    return toNote(data as NoteRow)
  }
  const updateNote = (id: string, u: Partial<Pick<Note, 'note_text' | 'visibility' | 'note_type'>>) => {
    const o: Record<string, unknown> = {}
    if (u.note_text !== undefined) o.body = u.note_text
    if (u.visibility !== undefined) o.visibility = u.visibility
    if (u.note_type !== undefined) o.note_type = u.note_type
    return writeDone('updateNote', supabase.from('notes').update(o).eq('id', id))
  }
  // RLS already removed notes this user may not see (incl. others' private notes).
  const getNotesForPatient = (pid: string, visibility?: Note['visibility'][]) =>
    notes.filter(n => n.patient_id === pid && (!visibility || visibility.includes(n.visibility)))

  // ── People ─────────────────────────────────────────────────────────────────
  const getUser = (id?: string) => profiles.find(p => p.id === id)
  const getAllCaretakers = () => profiles.filter(p => p.role === 'caretaker')
  const getCaretakerPatients = (cid: string) => {
    const ids = new Set(assignments.filter(a => a.caretaker_id === cid).map(a => a.patient_id))
    return patients.filter(p => ids.has(p.id))
  }
  const getCaretakersForPatient = (pid: string) => {
    const ids = new Set(assignments.filter(a => a.patient_id === pid).map(a => a.caretaker_id))
    return profiles.filter(p => ids.has(p.id))
  }

  // Admin only (RLS). Assignments are ended, not deleted, so history is kept.
  const assignCaretaker = (patientId: string, caretakerId: string) =>
    writeDone('assignCaretaker', supabase.from('caretaker_assignments')
      .insert({ patient_id: patientId, caretaker_id: caretakerId }))
  const endAssignment = (patientId: string, caretakerId: string) =>
    writeDone('endAssignment', supabase.from('caretaker_assignments')
      .update({ active_to: new Date().toISOString() })
      .eq('patient_id', patientId).eq('caretaker_id', caretakerId).is('active_to', null))

  const setUserActive = async (userId: string, active: boolean) => {
    const ok = await callRpc('set_user_active', { p_user_id: userId, p_active: active }, 'setUserActive')
    if (ok) await refresh()
    return !!ok
  }

  return (
    <DataContext.Provider value={{
      loading, refresh,
      patients, addPatient, updatePatient, deletePatient, getPatient, getPatientsForUser,
      checkIns, submitCheckIn, getTodayCheckIn,
      reminders, addReminder, updateReminder, deleteReminder, getRemindersForPatient,
      appointments, addAppointment, updateAppointment, rsvpAppointment, deleteAppointment, getAppointmentsForPatient,
      alerts, transitionAlert, sendMessage, getActiveAlerts,
      notes, addNote, updateNote, getNotesForPatient,
      profiles, getUser, getAllCaretakers, getCaretakerPatients, getCaretakersForPatient,
      assignCaretaker, endAssignment, setUserActive,
      getRatingsForCaretaker: () => [], getAvgRating: () => 0,
    }}>
      {children}
    </DataContext.Provider>
  )
}

export function useData() {
  const ctx = useContext(DataContext)
  if (!ctx) throw new Error('useData must be used within DataProvider')
  return ctx
}
