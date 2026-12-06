import React, { useEffect, useState } from 'react'
import { useParams, useNavigate, Navigate, useSearchParams } from 'react-router-dom'
import {
  ChevronLeft, Phone, Calendar, User, AlertTriangle, CheckCircle2,
  Clock, FileText, Heart, Users, Plus, Pencil, Trash2, ClipboardCheck, Sparkles,
} from 'lucide-react'
import { useData } from '../../context/DataContext'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { useError } from '../../context/ErrorContext'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { Input, Textarea } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { EmptyState } from '../../components/ui/EmptyState'
import { CareLog } from '../../components/CareLog'
import { AiDraftsPanel } from '../../components/AiDraftsPanel'
import { CATEGORIES, type Category } from '../../components/SharingManager'
import { formatDate, timeAgo, capitalize } from '../../utils/helpers'
import type { Note, NoteType } from '../../types'
import { localDate, lastDays } from '../../lib/mappers'

type Tab = 'overview' | 'checkins' | 'carelog' | 'updates' | 'reminders' | 'appointments' | 'notes' | 'care' | 'family'

const TABS: { id: Tab; label: string; icon: React.ElementType }[] = [
  { id: 'overview',     label: 'Overview',     icon: User },
  { id: 'checkins',     label: 'Check-Ins',    icon: CheckCircle2 },
  { id: 'carelog',      label: 'Care Log',     icon: ClipboardCheck },
  { id: 'reminders',    label: 'Reminders',    icon: Clock },
  { id: 'appointments', label: 'Appointments', icon: Calendar },
  { id: 'notes',        label: 'Notes',        icon: FileText },
  { id: 'care',         label: 'Care Info',    icon: Heart },
  { id: 'family',       label: 'Family Access',icon: Users },
  { id: 'updates',      label: 'Family Updates', icon: Sparkles },
]

interface FamilyLinkRow {
  id: string
  family_user_id: string | null
  invited_email: string | null
  relationship: string | null
  status: 'invited' | 'approved' | 'declined' | 'revoked' | 'expired'
  categories: string[]
  created_at: string
}

export default function PatientDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const {
    getPatient, getPatientsForUser, checkIns, getRemindersForPatient, getAppointmentsForPatient,
    getNotesForPatient, addNote, getUser, refresh,
  } = useData()

  const { toast } = useError()
  const [params] = useSearchParams()
  const [tab, setTab] = useState<Tab>(() => TABS.find(t => t.id === params.get('tab'))?.id ?? 'overview')
  const [noteModal, setNoteModal] = useState(false)
  const [noteText, setNoteText] = useState('')
  const [noteVis, setNoteVis] = useState<Note['visibility']>('caretaker_only')
  const [noteType, setNoteType] = useState<NoteType>('general')
  const [familyLinks, setFamilyLinks] = useState<FamilyLinkRow[]>([])

  // Opening a record by URL goes through the logged server function, so an
  // out-of-scope attempt is refused AND recorded in the audit log (FR-01).
  const [access, setAccess] = useState<'checking' | 'ok' | 'denied'>('checking')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!id) return
    let cancelled = false
    setAccess('checking')
    supabase.rpc('get_patient_record', { p_patient_id: id }).then(({ data, error }) => {
      if (cancelled) return
      setAccess(error || (data && 'error' in data) ? 'denied' : 'ok')
    })
    loadLinks(id, () => cancelled)
    return () => { cancelled = true }
  }, [id, attempt])

  const loadLinks = (pid: string, isCancelled: () => boolean = () => false) =>
    supabase.from('family_links').select('id, family_user_id, invited_email, relationship, status, categories, created_at')
      .eq('patient_id', pid).order('created_at')
      .then(({ data }) => { if (!isCancelled()) setFamilyLinks((data ?? []) as FamilyLinkRow[]) })

  // Invite (item 6): creates a pending request; only the resident or their
  // representative can approve it, in their own portal.
  const [inviteOpen, setInviteOpen] = useState(false)
  const [invEmail, setInvEmail] = useState('')
  const [invRel, setInvRel] = useState('')
  const [invCats, setInvCats] = useState<Category[]>(['check_in'])
  const [inviting, setInviting] = useState(false)
  const INVITE_ERRORS: Record<string, string> = {
    ALREADY_LINKED: 'This person already has a request or access for this resident.',
    INVALID_EMAIL: 'Enter a valid email address.',
    INVALID_RECIPIENT: 'That email belongs to a staff or patient account, not a family account.',
    NO_DECIDER: 'Nobody can approve sharing for this resident yet. An admin must set the decision-maker.',
    NOT_ALLOWED: 'Only assigned caretakers and admins can invite.',
  }
  const sendInvite = async () => {
    if (!id) return
    setInviting(true)
    const { data, error } = await supabase.rpc('invite_family', {
      p_patient_id: id, p_email: invEmail, p_relationship: invRel || null, p_categories: invCats })
    setInviting(false)
    if (error || data?.error) { toast(INVITE_ERRORS[data?.error] ?? 'Could not send the request.', 'error'); return }
    toast(data.has_account
      ? 'Request sent. The resident (or their representative) will be asked to approve it.'
      : 'Request saved. This person needs an account before it can be approved.', 'success')
    setInviteOpen(false); setInvEmail(''); setInvRel(''); setInvCats(['check_in'])
    loadLinks(id)
  }

  const patient = getPatient(id ?? '')
  // Opened from a link, the record can be allowed before the app's data has
  // arrived: keep showing "Loading…" then, never "not available" (owner report
  // 2026-12-06). After 12 s, say so and offer to try again.
  const waiting = access === 'checking' || (access === 'ok' && !patient)
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!waiting) { setSlow(false); return }
    const t = window.setTimeout(() => setSlow(true), 12_000)
    return () => window.clearTimeout(t)
  }, [waiting, attempt])
  if (waiting && !slow) {
    return <div className="page text-center text-slate-500 text-sm py-10">Loading…</div>
  }
  if (waiting) {
    return (
      <div className="page text-center py-10 space-y-3">
        <p className="text-slate-600">This is taking longer than usual.</p>
        <Button onClick={() => { setSlow(false); setAttempt(a => a + 1); refresh() }}>Try again</Button>
      </div>
    )
  }
  if (access === 'denied' || !patient) {
    return (
      <div className="px-5 py-10 text-center">
        <p className="text-slate-500">This record isn't available to you.</p>
        <Button className="mt-4" onClick={() => navigate('/caretaker/patients')}>Back to Patients</Button>
      </div>
    )
  }

  // Caretakers must be assigned to this patient; admins bypass the check
  if (user && user.role !== 'admin') {
    const assignedPatients = getPatientsForUser(user.id, user.role)
    if (!assignedPatients.some(p => p.id === patient.id)) {
      return <Navigate to="/caretaker/patients" replace />
    }
  }

  const patientCheckIns = checkIns.filter(c => c.patient_id === patient.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
  const patientReminders = getRemindersForPatient(patient.id).filter(r => r.status === 'active')
  const patientAppointments = getAppointmentsForPatient(patient.id)
    .sort((a, b) => a.appointment_date.localeCompare(b.appointment_date))
  const patientNotes = getNotesForPatient(patient.id)

  const handleAddNote = async () => {
    if (!noteText.trim() || !user) return
    const saved = await addNote({ patient_id: patient.id, note_text: noteText.trim(), visibility: noteVis, note_type: noteType })
    if (!saved) return
    toast('Note saved.', 'success')
    setNoteText('')
    setNoteVis('caretaker_only')
    setNoteType('general')
    setNoteModal(false)
  }

  return (
    <div className="page space-y-5">
      {/* Back + header */}
      <div className="flex items-start gap-3">
        <button onClick={() => navigate('/caretaker/patients')} aria-label="Back to residents" className="mt-0.5 p-1.5 rounded-btn text-slate-500 hover:bg-gray-100">
          <ChevronLeft size={20} />
        </button>
        <div className="flex-1">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-brand-700 font-bold text-lg">
                {patient.full_name.charAt(0)}
              </div>
              <div>
                <h1 className="text-2xl font-bold text-navy">{patient.full_name}</h1>
                <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                  <span className="text-sm text-slate-500">Age {patient.age}</span>
                  <Badge variant={patient.status} dot />
                  {patient.primary_doctor && (
                    <span className="text-xs text-slate-400">{patient.primary_doctor}</span>
                  )}
                </div>
              </div>
            </div>
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<Pencil size={14} />}
              onClick={() => navigate(`/caretaker/patients/${patient.id}/edit`)}
            >
              Edit
            </Button>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-gray-200 overflow-x-auto">
        <nav className="flex gap-0 min-w-max">
          {TABS.map(({ id: tabId, label, icon: Icon }) => (
            <button
              key={tabId}
              onClick={() => setTab(tabId)}
              className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                tab === tabId
                  ? 'border-brand-600 text-brand-600'
                  : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}
            >
              <Icon size={15} />
              {label}
            </button>
          ))}
        </nav>
      </div>

      {/* Tab content */}
      <div>
        {/* Overview */}
        {tab === 'overview' && (
          <div className="grid md:grid-cols-2 gap-5">
            <div className="card space-y-3">
              <h3 className="font-semibold text-navy">Patient Information</h3>
              {[
                { label: 'Date of birth', value: formatDate(patient.date_of_birth) },
                { label: 'Phone', value: patient.phone ?? '—' },
                { label: 'Email', value: patient.email ?? '—' },
                { label: 'Address', value: patient.address ?? '—' },
              ].map(row => (
                <div key={row.label} className="flex justify-between text-sm">
                  <span className="text-slate-500">{row.label}</span>
                  <span className="text-navy font-medium text-right max-w-[60%]">{row.value}</span>
                </div>
              ))}
            </div>
            <div className="card space-y-3">
              <h3 className="font-semibold text-navy">Emergency Contact</h3>
              <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-100 rounded-btn">
                <Phone size={16} className="text-red-500 flex-shrink-0" />
                <div>
                  <p className="font-medium text-navy text-sm">{patient.emergency_contact_name}</p>
                  <p className="text-xs text-slate-500">{patient.emergency_contact_phone}</p>
                </div>
              </div>
              <h3 className="font-semibold text-navy pt-2">Medical</h3>
              {[
                { label: 'Primary doctor', value: patient.primary_doctor ?? '—' },
                { label: 'Preferred hospital', value: patient.preferred_hospital ?? '—' },
              ].map(row => (
                <div key={row.label} className="flex justify-between text-sm">
                  <span className="text-slate-500">{row.label}</span>
                  <span className="text-navy font-medium text-right max-w-[60%]">{row.value}</span>
                </div>
              ))}
            </div>
            <div className="card md:col-span-2">
              <h3 className="font-semibold text-navy mb-3">Recent Check-In</h3>
              {patientCheckIns[0] ? (
                <div className="flex items-start justify-between">
                  <div>
                    <Badge variant={patientCheckIns[0].status} />
                    <p className="text-sm text-slate-500 mt-1">
                      {formatDate(patientCheckIns[0].check_in_date)}
                      {patientCheckIns[0].check_in_time && ` at ${patientCheckIns[0].check_in_time}`}
                    </p>
                    {patientCheckIns[0].mood && (
                      <p className="text-xs text-slate-400 mt-0.5">Mood: {capitalize(patientCheckIns[0].mood)}</p>
                    )}
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => setTab('checkins')}>
                    View all
                  </Button>
                </div>
              ) : (
                <p className="text-sm text-slate-400">No check-ins recorded yet.</p>
              )}
            </div>
          </div>
        )}

        {/* Check-Ins */}
        {tab === 'checkins' && (() => {
          const last14 = lastDays(14)
          const ciByDate: Record<string, typeof patientCheckIns[0]> = {}
          patientCheckIns.forEach(ci => { ciByDate[ci.check_in_date] = ci })

          // Same window and wording as the AI briefing and family update: the last 7 facility days.
          const last7 = new Set(lastDays(7))
          const completedCount = patientCheckIns.filter(c => last7.has(c.check_in_date)
            && (c.status === 'completed' || c.status === 'needs_help')).length
          const todayCheckedIn = patientCheckIns.some(c => c.check_in_date === localDate()
            && (c.status === 'completed' || c.status === 'needs_help'))
          const moodCounts = { good: 0, okay: 0, not_great: 0 }
          patientCheckIns.forEach(c => { if (c.mood && c.mood in moodCounts) moodCounts[c.mood as keyof typeof moodCounts]++ })
          const medTaken = patientCheckIns.filter(c => c.took_medication === true).length
          const medTotal = patientCheckIns.filter(c => c.took_medication !== undefined).length

          return (
            <div className="space-y-4">
              {/* 14-day heatmap */}
              <div className="card">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-semibold text-navy">14-Day Check-In Calendar</h3>
                  <div className="flex items-center gap-3 text-xs text-slate-400">
                    <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded bg-green-500 inline-block" /> Checked in</span>
                    <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded bg-red-400 inline-block" /> Missed</span>
                    <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded bg-gray-200 inline-block" /> No data</span>
                  </div>
                </div>
                <div className="grid grid-cols-7 gap-2">
                  {last14.map(date => {
                    const ci = ciByDate[date]
                    const isToday = date === localDate()
                    const isFuture = date > localDate()
                    const bg = isFuture ? 'bg-gray-100' :
                      !ci ? 'bg-red-100' :
                      ci.status === 'completed' ? 'bg-green-400' :
                      ci.status === 'needs_help' ? 'bg-red-500' :
                      ci.status === 'missed' ? 'bg-red-300' : 'bg-amber-300'
                    const d = new Date(date + 'T00:00:00')
                    return (
                      <div key={date} className="flex flex-col items-center gap-1">
                        <div className={`h-9 w-full rounded-btn ${bg} ${isToday ? 'ring-2 ring-brand-500 ring-offset-1' : ''} transition-all`}
                          title={`${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}: ${ci ? ci.status : 'no check-in'}`}
                        />
                        <span className="text-[10px] text-slate-400">
                          {d.toLocaleDateString('en-US', { weekday: 'short' })}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Summary stats */}
              <div className="grid grid-cols-3 gap-3">
                <div className="card text-center py-3">
                  <p className="text-2xl font-bold text-navy">{completedCount} of 7</p>
                  <p className="text-xs text-slate-500 mt-0.5">Days checked in (last 7{todayCheckedIn ? '' : ', so far'})</p>
                </div>
                <div className="card text-center py-3">
                  <p className="text-2xl font-bold text-green-600">
                    {moodCounts.good > 0 || moodCounts.okay > 0 || moodCounts.not_great > 0
                      ? `${moodCounts.good}/${moodCounts.okay}/${moodCounts.not_great}`
                      : '—'}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">Good/Okay/Low mood</p>
                </div>
                <div className="card text-center py-3">
                  <p className="text-2xl font-bold text-brand-600">
                    {medTotal > 0 ? `${Math.round(medTaken/medTotal*100)}%` : '—'}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">Medication compliance</p>
                </div>
              </div>

              {/* Detail list */}
              <h3 className="font-semibold text-navy">All Check-Ins</h3>
              {patientCheckIns.length === 0 ? (
                <EmptyState icon={<CheckCircle2 size={22} />} title="No check-ins yet." />
              ) : (
                patientCheckIns.map(ci => (
                  <div key={ci.id} className="card flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <Badge variant={ci.status} dot />
                      <div>
                        <p className="text-sm font-medium text-navy">
                          {formatDate(ci.check_in_date)}
                          {ci.check_in_time && ` · ${ci.check_in_time}`}
                        </p>
                        <div className="flex gap-3 text-xs text-slate-500 mt-0.5 flex-wrap">
                          {ci.mood && <span>Mood: {capitalize(ci.mood)}</span>}
                          {ci.took_medication !== undefined && (
                            <span>Medication: {ci.took_medication ? 'Taken ✓' : 'Not taken'}</span>
                          )}
                          {ci.needs_help && <span className="text-red-600 font-medium">Requested help</span>}
                        </div>
                        {ci.notes && <p className="text-xs text-slate-500 mt-1 italic">"{ci.notes}"</p>}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )
        })()}

        {/* Reminders */}
        {tab === 'carelog' && patient && <CareLog patientId={patient.id} />}
        {tab === 'updates' && patient && <AiDraftsPanel patientId={patient.id} />}

        {tab === 'reminders' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-navy">Reminders</h2>
              <Button size="sm" leftIcon={<Plus size={14} />} onClick={() => navigate('/caretaker/reminders')}>
                Add Reminder
              </Button>
            </div>
            {patientReminders.length === 0 ? (
              <EmptyState icon={<Clock size={22} />} title="No reminders scheduled." />
            ) : (
              patientReminders.map(r => (
                <div key={r.id} className="card flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium text-navy">{r.title}</p>
                      <span className="text-xs text-slate-400 capitalize bg-gray-100 px-2 py-0.5 rounded-full">
                        {r.reminder_type.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">{r.time} · {capitalize(r.repeat_frequency)}</p>
                  </div>
                  <Badge variant="success" label="Active" />
                </div>
              ))
            )}
          </div>
        )}

        {/* Appointments */}
        {tab === 'appointments' && (() => {
          const today2 = localDate()
          const upcomingAppts = patientAppointments.filter(a => a.appointment_date >= today2)
          const pastAppts = [...patientAppointments].filter(a => a.appointment_date < today2).reverse()

          const ApptCard = ({ a, dim }: { a: typeof patientAppointments[0]; dim?: boolean }) => (
            <div key={a.id} className={`card transition-opacity ${dim ? 'opacity-60' : ''}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-medium text-navy">{a.title}</p>
                    {a.rsvp_status && (
                      <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full uppercase tracking-wide ${
                        a.rsvp_status === 'confirmed' ? 'bg-green-100 text-green-700' :
                        a.rsvp_status === 'declined'  ? 'bg-red-100 text-red-700' :
                        'bg-amber-100 text-amber-700'
                      }`}>
                        Family {a.rsvp_status}
                      </span>
                    )}
                  </div>
                  {a.doctor_name && <p className="text-sm text-slate-500 mt-0.5">{a.doctor_name}</p>}
                  {a.location && <p className="text-xs text-slate-400">{a.location}</p>}
                  <p className="text-sm text-slate-600 mt-1">{formatDate(a.appointment_date)} at {a.appointment_time}</p>
                </div>
                {a.transportation_needed && (
                  <span className="text-xs bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full flex-shrink-0">Transport</span>
                )}
              </div>
              {a.notes && <p className="text-xs text-slate-500 mt-2 italic">"{a.notes}"</p>}
            </div>
          )

          return (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-navy">Appointments</h2>
                <Button size="sm" leftIcon={<Plus size={14} />} onClick={() => navigate('/caretaker/appointments')}>
                  Add Appointment
                </Button>
              </div>

              {patientAppointments.length === 0 ? (
                <EmptyState icon={<Calendar size={22} />} title="No appointments scheduled." />
              ) : (
                <>
                  {upcomingAppts.length > 0 && (
                    <div className="space-y-3">
                      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Upcoming</p>
                      {upcomingAppts.map(a => <ApptCard key={a.id} a={a} />)}
                    </div>
                  )}
                  {pastAppts.length > 0 && (
                    <div className="space-y-3">
                      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Past</p>
                      {pastAppts.slice(0, 8).map(a => <ApptCard key={a.id} a={a} dim />)}
                    </div>
                  )}
                </>
              )}
            </div>
          )
        })()}

        {/* Notes */}
        {tab === 'notes' && (() => {
          const handoverNotes = patientNotes.filter(n => n.note_type === 'handover')
          const incidentNotes = patientNotes.filter(n => n.note_type === 'incident')
          const generalNotes  = patientNotes.filter(n => !n.note_type || n.note_type === 'general')

          const NoteCard = ({ note }: { note: typeof patientNotes[0] }) => (
            <div className={`card ${note.note_type === 'handover' ? 'border-amber-200 bg-amber-50/40' : note.note_type === 'incident' ? 'border-red-200 bg-red-50/30' : ''}`}>
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm text-slate-700 flex-1">{note.note_text}</p>
              </div>
              <div className="flex items-center gap-2 mt-2 text-xs flex-wrap">
                <span className="text-slate-400">{timeAgo(note.created_at)}</span>
                <span className={`px-2 py-0.5 rounded-full ${
                  note.visibility === 'private' ? 'bg-gray-100 text-gray-500' :
                  note.visibility === 'family_visible' ? 'bg-green-50 text-green-600' :
                  note.visibility === 'patient_visible' ? 'bg-purple-50 text-purple-600' :
                  'bg-blue-50 text-blue-600'
                }`}>
                  {note.visibility === 'caretaker_only' ? 'Caretaker only' :
                   note.visibility === 'family_visible' ? 'Family visible' :
                   note.visibility === 'patient_visible' ? 'Patient visible' : 'Private'}
                </span>
              </div>
            </div>
          )

          return (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-navy">Notes</h2>
                <Button size="sm" leftIcon={<Plus size={14} />} onClick={() => { setNoteType('general'); setNoteModal(true) }}>
                  Add Note
                </Button>
              </div>

              {/* Handover notes section */}
              {handoverNotes.length > 0 && (
                <div>
                  <div className="flex items-center gap-2 mb-2">
                    <span className="h-2 w-2 rounded-full bg-amber-400" />
                    <p className="text-xs font-semibold text-amber-700 uppercase tracking-wide">Shift Handover</p>
                    <button
                      onClick={() => { setNoteType('handover'); setNoteVis('caretaker_only'); setNoteModal(true) }}
                      className="ml-auto text-xs text-amber-600 hover:text-amber-800 flex items-center gap-1"
                    >
                      <Plus size={12} /> Add handover
                    </button>
                  </div>
                  <div className="space-y-2">
                    {handoverNotes.map(n => <NoteCard key={n.id} note={n} />)}
                  </div>
                </div>
              )}

              {/* Incident notes */}
              {incidentNotes.length > 0 && (
                <div>
                  <div className="flex items-center gap-2 mb-2">
                    <span className="h-2 w-2 rounded-full bg-red-400" />
                    <p className="text-xs font-semibold text-red-700 uppercase tracking-wide">Incidents</p>
                  </div>
                  <div className="space-y-2">
                    {incidentNotes.map(n => <NoteCard key={n.id} note={n} />)}
                  </div>
                </div>
              )}

              {/* Quick handover prompt if none exist */}
              {handoverNotes.length === 0 && (
                <button
                  onClick={() => { setNoteType('handover'); setNoteVis('caretaker_only'); setNoteModal(true) }}
                  className="w-full flex items-center gap-2 px-4 py-3 border border-dashed border-amber-300 rounded-btn text-sm text-amber-600 hover:bg-amber-50 transition-colors"
                >
                  <Plus size={14} /> Add shift handover note
                </button>
              )}

              {/* General notes */}
              {generalNotes.length === 0 && handoverNotes.length === 0 && incidentNotes.length === 0 ? (
                <EmptyState icon={<FileText size={22} />} title="No notes yet." />
              ) : generalNotes.length > 0 && (
                <div>
                  {(handoverNotes.length > 0 || incidentNotes.length > 0) && (
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">General Notes</p>
                  )}
                  <div className="space-y-2">
                    {generalNotes.map(n => <NoteCard key={n.id} note={n} />)}
                  </div>
                </div>
              )}

              <Modal open={noteModal} onClose={() => setNoteModal(false)} title="Add Note" size="sm">
                <div className="space-y-4">
                  <Select
                    label="Note type"
                    value={noteType}
                    onChange={e => setNoteType(e.target.value as NoteType)}
                    options={[
                      { value: 'general',  label: 'General note' },
                      { value: 'handover', label: 'Shift handover' },
                      { value: 'incident', label: 'Incident report' },
                    ]}
                  />
                  <Textarea
                    label="Note"
                    value={noteText}
                    onChange={e => setNoteText(e.target.value)}
                    placeholder={
                      noteType === 'handover' ? 'Summarise patient status for the incoming shift…' :
                      noteType === 'incident' ? 'Describe what happened and actions taken…' :
                      'Write your observation or update…'
                    }
                    rows={4}
                  />
                  <Select
                    label="Visibility"
                    value={noteVis}
                    onChange={e => setNoteVis(e.target.value as Note['visibility'])}
                    options={[
                      { value: 'caretaker_only', label: 'Caretaker only' },
                      { value: 'family_visible',  label: 'Visible to family' },
                      { value: 'patient_visible', label: 'Visible to patient' },
                      { value: 'private',         label: 'Private' },
                    ]}
                  />
                  <div className="flex gap-2 justify-end">
                    <Button variant="secondary" onClick={() => setNoteModal(false)}>Cancel</Button>
                    <Button onClick={handleAddNote} disabled={!noteText.trim()}>Save Note</Button>
                  </div>
                </div>
              </Modal>
            </div>
          )
        })()}

        {/* Care Info */}
        {tab === 'care' && (
          <div className="space-y-5">
            {[
              { label: 'Conditions', value: patient.conditions },
              { label: 'Medications', value: patient.medications },
              { label: 'Allergies', value: patient.allergies },
              { label: 'Mobility notes', value: patient.mobility_notes },
              { label: 'Care instructions', value: patient.care_instructions },
            ].map(item => (
              <div key={item.label} className="card">
                <h3 className="font-semibold text-navy mb-2">{item.label}</h3>
                <p className="text-sm text-slate-600 whitespace-pre-line">{item.value || 'Nothing recorded.'}</p>
              </div>
            ))}
          </div>
        )}

        {/* Family Access (read-only here; the resident approves sharing, FR-06) */}
        {tab === 'family' && (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
             <div>
              <h2 className="font-semibold text-navy">Family Access</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Family see only what {patient.first_name}{patient.first_name.endsWith('s') ? "'" : "'s"} sharing allows. Only {patient.first_name} (or a documented representative) can approve or change it.
              </p>
             </div>
              {(user?.role === 'admin' || user?.role === 'caretaker') && (
                <Button size="sm" leftIcon={<Plus size={14} />} onClick={() => setInviteOpen(true)}>Invite family member</Button>
              )}
            </div>
            <Modal open={inviteOpen} onClose={() => setInviteOpen(false)} title="Invite a family member" size="md">
              <div className="space-y-4">
                <Input label="Email" type="email" value={invEmail} onChange={e => setInvEmail(e.target.value)} placeholder="name@example.com" />
                <Input label="Relationship (optional)" value={invRel} onChange={e => setInvRel(e.target.value)} placeholder="e.g. daughter" />
                <fieldset>
                  <legend className="text-sm font-medium text-slate-700 mb-1">Suggest what to share</legend>
                  <p className="text-xs text-slate-500 mb-2">{patient.first_name} (or their representative) makes the final choice.</p>
                  <div className="grid grid-cols-2 gap-2">
                    {CATEGORIES.map(c => (
                      <label key={c.key} className="flex items-center gap-2 text-sm text-slate-700">
                        <input type="checkbox" checked={invCats.includes(c.key)}
                          onChange={() => setInvCats(v => v.includes(c.key) ? v.filter(x => x !== c.key) : [...v, c.key])} />
                        {c.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div className="flex justify-end gap-2">
                  <Button variant="secondary" onClick={() => setInviteOpen(false)}>Cancel</Button>
                  <Button onClick={sendInvite} disabled={inviting || !invEmail.trim()}>Send request</Button>
                </div>
              </div>
            </Modal>
            {familyLinks.length === 0 ? (
              <EmptyState icon={<Users size={22} />} title="No family members linked." description="Family invitations require the resident's approval." />
            ) : (
              familyLinks.map(link => {
                const person = getUser(link.family_user_id ?? undefined)
                return (
                  <div key={link.id} className="card flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-navy">
                        {person?.full_name ?? link.invited_email ?? 'Family member'}
                        {link.relationship && <span className="text-slate-400 font-normal"> · {link.relationship}</span>}
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {link.status === 'invited' ? 'Suggested: ' : 'Shares: '}{link.categories.length ? link.categories.map(c => CATEGORIES.find(x => x.key === c)?.label ?? c).join(', ') : 'nothing yet'}
                      </p>
                    </div>
                    <Badge
                      variant={link.status === 'approved' ? 'checked_in' : link.status === 'invited' ? 'pending' : 'inactive'}
                      label={link.status === 'invited' ? 'Awaiting approval' : capitalize(link.status)}
                    />
                  </div>
                )
              })
            )}
          </div>
        )}
      </div>
    </div>
  )
}
