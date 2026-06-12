import React, { createContext, useContext, useState, useEffect } from 'react'
import type {
  Patient, CheckIn, Reminder, Appointment, Alert, Note,
  FamilyInvite, CareRating, PatientAccess,
} from '../types'
import {
  MOCK_PATIENTS,
  MOCK_CHECKINS,
  MOCK_REMINDERS,
  MOCK_APPOINTMENTS,
  MOCK_ALERTS,
  MOCK_NOTES,
  MOCK_INVITES,
  MOCK_PATIENT_ACCESS,
  MOCK_RATINGS,
  MOCK_USERS,
} from '../data/mockData'

interface DataContextValue {
  // Patients
  patients: Patient[]
  addPatient: (p: Omit<Patient, 'id' | 'created_at' | 'updated_at'>) => Patient
  updatePatient: (id: string, updates: Partial<Patient>) => void
  deletePatient: (id: string) => void
  getPatient: (id: string) => Patient | undefined
  getPatientsForUser: (userId: string, role: string) => Patient[]

  // Check-ins
  checkIns: CheckIn[]
  addCheckIn: (ci: Omit<CheckIn, 'id' | 'created_at'>) => CheckIn
  getTodayCheckIn: (patientId: string) => CheckIn | undefined

  // Reminders
  reminders: Reminder[]
  addReminder: (r: Omit<Reminder, 'id' | 'created_at' | 'updated_at'>) => Reminder
  updateReminder: (id: string, updates: Partial<Reminder>) => void
  deleteReminder: (id: string) => void
  getRemindersForPatient: (patientId: string) => Reminder[]

  // Appointments
  appointments: Appointment[]
  addAppointment: (a: Omit<Appointment, 'id' | 'created_at' | 'updated_at'>) => Appointment
  updateAppointment: (id: string, updates: Partial<Appointment>) => void
  deleteAppointment: (id: string) => void
  getAppointmentsForPatient: (patientId: string) => Appointment[]

  // Alerts
  alerts: Alert[]
  addAlert: (a: Omit<Alert, 'id' | 'created_at'>) => Alert
  updateAlertStatus: (id: string, status: Alert['status']) => void
  getActiveAlerts: () => Alert[]

  // Notes
  notes: Note[]
  addNote: (n: Omit<Note, 'id' | 'created_at' | 'updated_at'>) => Note
  updateNote: (id: string, updates: Partial<Note>) => void
  deleteNote: (id: string) => void
  getNotesForPatient: (patientId: string, visibility?: Note['visibility'][], forUserId?: string) => Note[]

  // Invites
  invites: FamilyInvite[]
  addInvite: (i: Omit<FamilyInvite, 'id' | 'created_at'>) => FamilyInvite
  getInviteByToken: (token: string) => FamilyInvite | undefined
  updateInviteStatus: (id: string, status: FamilyInvite['invite_status']) => void

  // Ratings
  ratings: CareRating[]
  addRating: (r: Omit<CareRating, 'id' | 'created_at'>) => CareRating
  getRatingsForCaretaker: (caretakerId: string) => CareRating[]
  getAvgRating: (caretakerId: string) => number

  // Patient access
  patientAccess: PatientAccess[]
  addPatientAccess: (pa: Omit<PatientAccess, 'id' | 'created_at'>) => PatientAccess
  removePatientAccess: (userId: string, patientId: string) => void

  // Admin helpers
  getAllCaretakers: () => typeof MOCK_USERS
  getCaretakerPatients: (caretakerId: string) => Patient[]
}

const DataContext = createContext<DataContextValue | null>(null)

function uid() {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

function now() {
  return new Date().toISOString()
}

function persist<T>(key: string, value: T): void {
  try {
    localStorage.setItem(`ss_${key}`, JSON.stringify(value))
  } catch (err) {
    // Emit to ErrorContext via custom event — avoids circular dependency
    window.dispatchEvent(new CustomEvent('ss:error', {
      detail: { message: `Failed to save data (key: ${key}). Storage may be full. ${err}`, context: 'DataContext.persist' },
    }))
  }
}

function rehydrate<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`ss_${key}`)
    if (raw) return JSON.parse(raw) as T
  } catch {}
  return fallback
}

function usePersisted<T>(key: string, fallback: T): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => rehydrate(key, fallback))
  const setPersisted: React.Dispatch<React.SetStateAction<T>> = (action) => {
    setValue(prev => {
      const next = typeof action === 'function' ? (action as (p: T) => T)(prev) : action
      persist(key, next)
      return next
    })
  }
  return [value, setPersisted]
}

export function DataProvider({ children }: { children: React.ReactNode }) {
  const [patients, setPatients] = usePersisted<Patient[]>('patients', MOCK_PATIENTS)
  const [checkIns, setCheckIns] = usePersisted<CheckIn[]>('checkins', MOCK_CHECKINS)
  const [reminders, setReminders] = usePersisted<Reminder[]>('reminders', MOCK_REMINDERS)
  const [appointments, setAppointments] = usePersisted<Appointment[]>('appointments', MOCK_APPOINTMENTS)
  const [alerts, setAlerts] = usePersisted<Alert[]>('alerts', MOCK_ALERTS)
  const [notes, setNotes] = usePersisted<Note[]>('notes', MOCK_NOTES)
  const [invites, setInvites] = usePersisted<FamilyInvite[]>('invites', MOCK_INVITES)
  const [ratings, setRatings] = usePersisted<CareRating[]>('ratings', MOCK_RATINGS)
  const [patientAccess, setPatientAccess] = usePersisted<PatientAccess[]>('patient_access', MOCK_PATIENT_ACCESS)

  // Merge any newly-added mock records that aren't in persisted state yet.
  // This is non-destructive — user-created data is never removed.
  useEffect(() => {
    setNotes(prev => {
      const ids = new Set(prev.map(n => n.id))
      const additions = MOCK_NOTES.filter(n => !ids.has(n.id))
      return additions.length ? [...prev, ...additions] : prev
    })
    setPatients(prev => {
      const ids = new Set(prev.map(p => p.id))
      const additions = MOCK_PATIENTS.filter(p => !ids.has(p.id))
      return additions.length ? [...prev, ...additions] : prev
    })
  }, [])

  // ── Patients ────────────────────────────────────────────────────────────────

  const addPatient = (p: Omit<Patient, 'id' | 'created_at' | 'updated_at'>) => {
    const created: Patient = { ...p, id: `p_${uid()}`, created_at: now(), updated_at: now() }
    setPatients(prev => [...prev, created])
    return created
  }

  const updatePatient = (id: string, updates: Partial<Patient>) => {
    setPatients(prev => prev.map(p => p.id === id ? { ...p, ...updates, updated_at: now() } : p))
  }

  const deletePatient = (id: string) => {
    setPatients(prev => prev.filter(p => p.id !== id))
  }

  const getPatient = (id: string) => patients.find(p => p.id === id)

  const getPatientsForUser = (userId: string, role: string): Patient[] => {
    if (role === 'admin') return patients
    if (role === 'caretaker') {
      const accessIds = patientAccess
        .filter(a => a.user_id === userId && a.access_role === 'caretaker')
        .map(a => a.patient_id)
      if (accessIds.length === 0) return []
      return patients.filter(p => accessIds.includes(p.id))
    }
    if (role === 'patient') {
      const accessIds = patientAccess
        .filter(a => a.user_id === userId && a.access_role === 'patient')
        .map(a => a.patient_id)
      return patients.filter(p => accessIds.includes(p.id))
    }
    if (role === 'family') {
      const accessIds = patientAccess
        .filter(a => a.user_id === userId && a.access_role === 'family')
        .map(a => a.patient_id)
      return patients.filter(p => accessIds.includes(p.id))
    }
    return []
  }

  // ── Check-Ins ───────────────────────────────────────────────────────────────

  const addCheckIn = (ci: Omit<CheckIn, 'id' | 'created_at'>) => {
    const created: CheckIn = { ...ci, id: `ci_${uid()}`, created_at: now() }
    setCheckIns(prev => {
      const filtered = prev.filter(c => !(c.patient_id === ci.patient_id && c.check_in_date === ci.check_in_date))
      return [...filtered, created]
    })
    if (ci.needs_help) {
      const patient = patients.find(p => p.id === ci.patient_id)
      const newAlert: Alert = {
        id: `al_${uid()}`,
        patient_id: ci.patient_id,
        alert_type: 'needs_help',
        severity: 'urgent',
        title: `${patient?.full_name ?? 'Patient'} requested help`,
        message: ci.notes
          ? `${patient?.full_name ?? 'Patient'} tapped "I need help". Notes: ${ci.notes}`
          : `${patient?.full_name ?? 'Patient'} tapped "I need help" during check-in.`,
        status: 'new',
        created_at: now(),
      }
      setAlerts(prev => [newAlert, ...prev])
    }
    updatePatient(ci.patient_id, {
      status: ci.needs_help ? 'needs_help' : ci.status === 'completed' ? 'checked_in' : ci.status as Patient['status'],
    })
    return created
  }

  const getTodayCheckIn = (patientId: string) => {
    const today = new Date().toISOString().slice(0, 10)
    return checkIns.find(c => c.patient_id === patientId && c.check_in_date === today)
  }

  // ── Reminders ───────────────────────────────────────────────────────────────

  const addReminder = (r: Omit<Reminder, 'id' | 'created_at' | 'updated_at'>) => {
    const created: Reminder = { ...r, id: `r_${uid()}`, created_at: now(), updated_at: now() }
    setReminders(prev => [...prev, created])
    return created
  }

  const updateReminder = (id: string, updates: Partial<Reminder>) => {
    setReminders(prev => prev.map(r => r.id === id ? { ...r, ...updates, updated_at: now() } : r))
  }

  const deleteReminder = (id: string) => setReminders(prev => prev.filter(r => r.id !== id))

  const getRemindersForPatient = (patientId: string) =>
    reminders.filter(r => r.patient_id === patientId)

  // ── Appointments ────────────────────────────────────────────────────────────

  const addAppointment = (a: Omit<Appointment, 'id' | 'created_at' | 'updated_at'>) => {
    const created: Appointment = { ...a, id: `ap_${uid()}`, created_at: now(), updated_at: now() }
    setAppointments(prev => [...prev, created])
    return created
  }

  const updateAppointment = (id: string, updates: Partial<Appointment>) => {
    setAppointments(prev => prev.map(a => a.id === id ? { ...a, ...updates, updated_at: now() } : a))
  }

  const deleteAppointment = (id: string) => setAppointments(prev => prev.filter(a => a.id !== id))

  const getAppointmentsForPatient = (patientId: string) =>
    appointments.filter(a => a.patient_id === patientId)

  // ── Alerts ──────────────────────────────────────────────────────────────────

  const addAlert = (a: Omit<Alert, 'id' | 'created_at'>) => {
    const created: Alert = { ...a, id: `al_${uid()}`, created_at: now() }
    setAlerts(prev => [created, ...prev])
    return created
  }

  const updateAlertStatus = (id: string, status: Alert['status']) => {
    setAlerts(prev => prev.map(a =>
      a.id === id ? { ...a, status, resolved_at: status === 'resolved' ? now() : a.resolved_at } : a,
    ))
  }

  const getActiveAlerts = () => alerts.filter(a => a.status !== 'resolved')

  // ── Notes ───────────────────────────────────────────────────────────────────

  const addNote = (n: Omit<Note, 'id' | 'created_at' | 'updated_at'>) => {
    const created: Note = { ...n, id: `n_${uid()}`, created_at: now(), updated_at: now() }
    setNotes(prev => [created, ...prev])
    return created
  }

  const updateNote = (id: string, updates: Partial<Note>) => {
    setNotes(prev => prev.map(n => n.id === id ? { ...n, ...updates, updated_at: now() } : n))
  }

  const deleteNote = (id: string) => setNotes(prev => prev.filter(n => n.id !== id))

  const getNotesForPatient = (patientId: string, visibility?: Note['visibility'][], forUserId?: string) =>
    notes.filter(n => {
      if (n.patient_id !== patientId) return false
      if (visibility && !visibility.includes(n.visibility)) return false
      // private notes are only visible to their author
      if (n.visibility === 'private' && forUserId && n.created_by !== forUserId) return false
      return true
    })

  // ── Invites ─────────────────────────────────────────────────────────────────

  const addInvite = (i: Omit<FamilyInvite, 'id' | 'created_at'>) => {
    const created: FamilyInvite = { ...i, id: `fi_${uid()}`, created_at: now() }
    setInvites(prev => [...prev, created])
    return created
  }

  const getInviteByToken = (token: string) => invites.find(i => i.invite_token === token)

  const updateInviteStatus = (id: string, status: FamilyInvite['invite_status']) => {
    setInvites(prev => prev.map(i =>
      i.id === id
        ? { ...i, invite_status: status, ...(status === 'accepted' ? { accepted_at: now() } : {}) }
        : i,
    ))
  }

  // ── Ratings ─────────────────────────────────────────────────────────────────

  const addRating = (r: Omit<CareRating, 'id' | 'created_at'>) => {
    const created: CareRating = { ...r, id: `cr_${uid()}`, created_at: now() }
    setRatings(prev => {
      const filtered = prev.filter(x => !(x.patient_id === r.patient_id && x.caretaker_id === r.caretaker_id))
      return [...filtered, created]
    })
    return created
  }

  const getRatingsForCaretaker = (caretakerId: string) =>
    ratings.filter(r => r.caretaker_id === caretakerId)

  const getAvgRating = (caretakerId: string) => {
    const rs = getRatingsForCaretaker(caretakerId)
    if (rs.length === 0) return 0
    return Math.round((rs.reduce((s, r) => s + r.rating, 0) / rs.length) * 10) / 10
  }

  // ── Patient Access ───────────────────────────────────────────────────────────

  const addPatientAccess = (pa: Omit<PatientAccess, 'id' | 'created_at'>) => {
    const created: PatientAccess = { ...pa, id: `pa_${uid()}`, created_at: now() }
    setPatientAccess(prev => {
      const exists = prev.some(a => a.user_id === pa.user_id && a.patient_id === pa.patient_id)
      if (exists) return prev
      return [...prev, created]
    })
    return created
  }

  const removePatientAccess = (userId: string, patientId: string) => {
    setPatientAccess(prev => prev.filter(a => !(a.user_id === userId && a.patient_id === patientId)))
  }

  // ── Admin helpers ────────────────────────────────────────────────────────────

  const getAllCaretakers = () =>
    MOCK_USERS.filter(u => u.role === 'caretaker')

  const getCaretakerPatients = (caretakerId: string) => {
    const patientIds = patientAccess
      .filter(a => a.user_id === caretakerId && a.access_role === 'caretaker')
      .map(a => a.patient_id)
    return patients.filter(p => patientIds.includes(p.id))
  }

  return (
    <DataContext.Provider value={{
      patients, addPatient, updatePatient, deletePatient, getPatient, getPatientsForUser,
      checkIns, addCheckIn, getTodayCheckIn,
      reminders, addReminder, updateReminder, deleteReminder, getRemindersForPatient,
      appointments, addAppointment, updateAppointment, deleteAppointment, getAppointmentsForPatient,
      alerts, addAlert, updateAlertStatus, getActiveAlerts,
      notes, addNote, updateNote, deleteNote, getNotesForPatient,
      invites, addInvite, getInviteByToken, updateInviteStatus,
      ratings, addRating, getRatingsForCaretaker, getAvgRating,
      patientAccess, addPatientAccess, removePatientAccess,
      getAllCaretakers, getCaretakerPatients,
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
