import React, { useState } from 'react'
import { useParams, useNavigate, Navigate } from 'react-router-dom'
import {
  ChevronLeft, Phone, Calendar, User, AlertTriangle, CheckCircle2,
  Clock, FileText, Heart, Users, Plus, Pencil, Trash2,
} from 'lucide-react'
import { useData } from '../../context/DataContext'
import { useAuth } from '../../context/AuthContext'
import { useError } from '../../context/ErrorContext'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { Input, Textarea } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { EmptyState } from '../../components/ui/EmptyState'
import { formatDate, timeAgo, capitalize } from '../../utils/helpers'
import type { Note, NoteType } from '../../types'

type Tab = 'overview' | 'checkins' | 'reminders' | 'appointments' | 'notes' | 'care' | 'family'

const TABS: { id: Tab; label: string; icon: React.ElementType }[] = [
  { id: 'overview',     label: 'Overview',     icon: User },
  { id: 'checkins',     label: 'Check-Ins',    icon: CheckCircle2 },
  { id: 'reminders',    label: 'Reminders',    icon: Clock },
  { id: 'appointments', label: 'Appointments', icon: Calendar },
  { id: 'notes',        label: 'Notes',        icon: FileText },
  { id: 'care',         label: 'Care Info',    icon: Heart },
  { id: 'family',       label: 'Family Access',icon: Users },
]

export default function PatientDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const {
    getPatient, getPatientsForUser, checkIns, getRemindersForPatient, getAppointmentsForPatient,
    getNotesForPatient, invites, addNote, deleteNote, addInvite,
  } = useData()

  const { toast } = useError()
  const [tab, setTab] = useState<Tab>('overview')
  const [noteModal, setNoteModal] = useState(false)
  const [inviteModal, setInviteModal] = useState(false)
  const [noteText, setNoteText] = useState('')
  const [noteVis, setNoteVis] = useState<Note['visibility']>('caretaker_only')
  const [noteType, setNoteType] = useState<NoteType>('general')
  const [inviteEmail, setInviteEmail] = useState('')
  const [createdInviteLink, setCreatedInviteLink] = useState<string | null>(null)
  const [linkCopied, setLinkCopied] = useState(false)

  const patient = getPatient(id ?? '')
  if (!patient) {
    return (
      <div className="px-5 py-10 text-center">
        <p className="text-slate-500">Patient not found.</p>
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
  const patientNotes = getNotesForPatient(patient.id, undefined, user?.id)
  const patientInvites = invites.filter(i => i.patient_id === patient.id)

  const handleAddNote = () => {
    if (!noteText.trim() || !user) return
    addNote({ patient_id: patient.id, created_by: user.id, note_text: noteText.trim(), visibility: noteVis, note_type: noteType })
    toast('Note saved.', 'success')
    setNoteText('')
    setNoteVis('caretaker_only')
    setNoteType('general')
    setNoteModal(false)
  }

  const handleInvite = () => {
    if (!inviteEmail.trim() || !user) return
    const token = btoa(JSON.stringify({ pid: patient.id, pname: patient.first_name, email: inviteEmail.trim() }))
    addInvite({
      patient_id: patient.id, invited_email: inviteEmail.trim(), invited_by: user.id,
      invite_status: 'pending', invite_token: token,
    })
    setCreatedInviteLink(`${window.location.origin}/invite/${token}`)
    setInviteEmail('')
  }

  const handleCopyLink = () => {
    if (!createdInviteLink) return
    navigator.clipboard.writeText(createdInviteLink).then(() => {
      setLinkCopied(true)
      setTimeout(() => setLinkCopied(false), 2000)
    })
  }

  return (
    <div className="px-5 py-6 max-w-5xl mx-auto space-y-5">
      {/* Back + header */}
      <div className="flex items-start gap-3">
        <button onClick={() => navigate('/caretaker/patients')} className="mt-0.5 p-1.5 rounded-btn text-slate-500 hover:bg-gray-100">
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
          const last14 = Array.from({ length: 14 }, (_, i) => {
            const d = new Date()
            d.setDate(d.getDate() - (13 - i))
            return d.toISOString().slice(0, 10)
          })
          const ciByDate: Record<string, typeof patientCheckIns[0]> = {}
          patientCheckIns.forEach(ci => { ciByDate[ci.check_in_date] = ci })

          const completedCount = patientCheckIns.filter(c => c.status === 'completed' || c.status === 'needs_help').length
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
                    const isToday = date === new Date().toISOString().slice(0, 10)
                    const isFuture = date > new Date().toISOString().slice(0, 10)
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
                  <p className="text-2xl font-bold text-navy">{completedCount}</p>
                  <p className="text-xs text-slate-500 mt-0.5">Total check-ins</p>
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
          const today2 = new Date().toISOString().slice(0, 10)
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
                <button onClick={() => { deleteNote(note.id); toast('Note deleted.', 'info') }} className="text-slate-300 hover:text-red-400 flex-shrink-0">
                  <Trash2 size={14} />
                </button>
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

        {/* Family Access */}
        {tab === 'family' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-navy">Family Access</h2>
              <Button size="sm" leftIcon={<Plus size={14} />} onClick={() => setInviteModal(true)}>
                Invite Family
              </Button>
            </div>
            {patientInvites.length === 0 ? (
              <EmptyState icon={<Users size={22} />} title="No family members connected." description="Invite a family member by email." />
            ) : (
              patientInvites.map(inv => (
                <div key={inv.id} className="card flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-navy">{inv.invited_email}</p>
                    <p className="text-xs text-slate-400 mt-0.5">Invited {timeAgo(inv.created_at)}</p>
                  </div>
                  <Badge
                    variant={inv.invite_status === 'accepted' ? 'checked_in' : inv.invite_status === 'expired' ? 'inactive' : 'pending'}
                    label={capitalize(inv.invite_status)}
                  />
                </div>
              ))
            )}
            <Modal
              open={inviteModal}
              onClose={() => { setInviteModal(false); setCreatedInviteLink(null) }}
              title="Invite Family Member"
              size="sm"
            >
              {createdInviteLink ? (
                <div className="space-y-4">
                  <p className="text-sm text-slate-600">
                    Invite created! Share this link with the family member:
                  </p>
                  <div className="bg-gray-50 border border-gray-200 rounded-btn px-3 py-2.5 text-xs text-slate-600 break-all font-mono">
                    {createdInviteLink}
                  </div>
                  <Button fullWidth onClick={handleCopyLink}>
                    {linkCopied ? 'Copied!' : 'Copy Link'}
                  </Button>
                  <Button fullWidth variant="secondary" onClick={() => { setInviteModal(false); setCreatedInviteLink(null) }}>
                    Done
                  </Button>
                </div>
              ) : (
                <div className="space-y-4">
                  <Input
                    label="Family member's email"
                    type="email"
                    value={inviteEmail}
                    onChange={e => setInviteEmail(e.target.value)}
                    placeholder="jane@example.com"
                  />
                  <p className="text-xs text-slate-400">They will be able to view {patient.first_name}'s status and updates.</p>
                  <div className="flex gap-2 justify-end">
                    <Button variant="secondary" onClick={() => setInviteModal(false)}>Cancel</Button>
                    <Button onClick={handleInvite} disabled={!inviteEmail.trim()}>Generate Link</Button>
                  </div>
                </div>
              )}
            </Modal>
          </div>
        )}
      </div>
    </div>
  )
}
