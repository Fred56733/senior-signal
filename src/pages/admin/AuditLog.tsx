import React, { useState } from 'react'
import {
  UserPlus, AlertTriangle, CheckCircle2, FileText, Star,
  CalendarDays, UserCheck, ClipboardList, Bell,
} from 'lucide-react'
import { useData } from '../../context/DataContext'
import { timeAgo } from '../../utils/helpers'

type EventKind = 'patient' | 'alert' | 'checkin' | 'note' | 'rating' | 'appointment' | 'access'

interface AuditEvent {
  id: string
  kind: EventKind
  iconEl: React.ReactNode
  title: string
  detail?: string
  timestamp: string
}

const KIND_FILTERS: { key: EventKind | 'all'; label: string }[] = [
  { key: 'all',         label: 'All' },
  { key: 'checkin',     label: 'Check-Ins' },
  { key: 'alert',       label: 'Alerts' },
  { key: 'patient',     label: 'Patients' },
  { key: 'note',        label: 'Notes' },
  { key: 'appointment', label: 'Appointments' },
  { key: 'rating',      label: 'Ratings' },
  { key: 'access',      label: 'Assignments' },
]

function Icon({ el, bg }: { el: React.ReactNode; bg: string }) {
  return (
    <div className={`flex h-8 w-8 items-center justify-center rounded-full flex-shrink-0 ${bg}`}>
      {el}
    </div>
  )
}

export default function AuditLog() {
  const {
    patients, checkIns, alerts, notes, ratings, appointments,
    patientAccess, getAllCaretakers,
  } = useData()
  const [filter, setFilter] = useState<EventKind | 'all'>('all')

  const caretakers = getAllCaretakers()

  const ctName  = (id?: string) => caretakers.find(c => c.id === id)?.full_name ?? 'Unknown'
  const ptName  = (id?: string) => patients.find(p => p.id === id)?.full_name ?? 'Unknown patient'

  const events: AuditEvent[] = [
    // ── patients added ───────────────────────────────────────────────────────
    ...patients.map<AuditEvent>(p => ({
      id: `pat_${p.id}`,
      kind: 'patient',
      iconEl: <Icon el={<UserPlus size={14} className="text-brand-600" />} bg="bg-brand-100" />,
      title: `${p.full_name} added as a patient`,
      detail: p.conditions ?? undefined,
      timestamp: p.created_at,
    })),

    // ── alerts created ────────────────────────────────────────────────────────
    ...alerts.map<AuditEvent>(a => ({
      id: `alc_${a.id}`,
      kind: 'alert',
      iconEl: <Icon
        el={<AlertTriangle size={14} className={a.severity === 'urgent' || a.severity === 'high' ? 'text-red-600' : 'text-amber-600'} />}
        bg={a.severity === 'urgent' || a.severity === 'high' ? 'bg-red-100' : 'bg-amber-100'}
      />,
      title: a.title,
      detail: ptName(a.patient_id),
      timestamp: a.created_at,
    })),

    // ── alerts resolved ───────────────────────────────────────────────────────
    ...alerts.filter(a => a.resolved_at).map<AuditEvent>(a => ({
      id: `alr_${a.id}`,
      kind: 'alert',
      iconEl: <Icon el={<CheckCircle2 size={14} className="text-green-600" />} bg="bg-green-100" />,
      title: `Alert resolved: ${a.title}`,
      detail: ptName(a.patient_id),
      timestamp: a.resolved_at!,
    })),

    // ── check-ins ─────────────────────────────────────────────────────────────
    ...checkIns.filter(c => c.status === 'completed' || c.status === 'needs_help').map<AuditEvent>(c => ({
      id: `ci_${c.id}`,
      kind: 'checkin',
      iconEl: c.status === 'needs_help'
        ? <Icon el={<AlertTriangle size={14} className="text-red-600" />} bg="bg-red-100" />
        : <Icon el={<CheckCircle2 size={14} className="text-green-600" />} bg="bg-green-100" />,
      title: c.status === 'needs_help'
        ? `${ptName(c.patient_id)} requested help`
        : `${ptName(c.patient_id)} checked in`,
      detail: c.mood ? `Mood: ${c.mood.replace('_', ' ')}${c.took_medication === true ? ' · Medication ✓' : c.took_medication === false ? ' · Medication ✗' : ''}` : undefined,
      timestamp: c.created_at,
    })),

    // ── notes added ───────────────────────────────────────────────────────────
    ...notes.map<AuditEvent>(n => ({
      id: `note_${n.id}`,
      kind: 'note',
      iconEl: <Icon el={<FileText size={14} className="text-purple-600" />} bg="bg-purple-100" />,
      title: `Note added for ${ptName(n.patient_id)}`,
      detail: n.note_text.length > 80 ? n.note_text.slice(0, 80) + '…' : n.note_text,
      timestamp: n.created_at,
    })),

    // ── ratings submitted ─────────────────────────────────────────────────────
    ...ratings.map<AuditEvent>(r => ({
      id: `rat_${r.id}`,
      kind: 'rating',
      iconEl: <Icon el={<Star size={14} className="text-amber-500" />} bg="bg-amber-100" />,
      title: `${ptName(r.patient_id)} rated ${ctName(r.caretaker_id)} — ${r.rating}★`,
      detail: r.comment ?? undefined,
      timestamp: r.created_at,
    })),

    // ── appointments created ──────────────────────────────────────────────────
    ...appointments.map<AuditEvent>(a => ({
      id: `appt_${a.id}`,
      kind: 'appointment',
      iconEl: <Icon el={<CalendarDays size={14} className="text-indigo-600" />} bg="bg-indigo-100" />,
      title: `Appointment scheduled: ${a.title}`,
      detail: `${ptName(a.patient_id)} · ${a.appointment_date} at ${a.appointment_time}`,
      timestamp: a.created_at,
    })),

    // ── caretaker assignments ─────────────────────────────────────────────────
    ...patientAccess.filter(a => a.access_role === 'caretaker').map<AuditEvent>(a => ({
      id: `acc_${a.id}`,
      kind: 'access',
      iconEl: <Icon el={<UserCheck size={14} className="text-teal-600" />} bg="bg-teal-100" />,
      title: `${ptName(a.patient_id)} assigned to ${ctName(a.user_id)}`,
      timestamp: a.created_at,
    })),
  ]
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))

  const filtered = filter === 'all' ? events : events.filter(e => e.kind === filter)
  const shown = filtered.slice(0, 150)

  return (
    <div className="px-5 py-6 max-w-4xl mx-auto space-y-5">
      {/* Header */}
      <div>
        <div className="flex items-center gap-2 mb-1">
          <ClipboardList size={16} className="text-slate-500" />
          <span className="text-xs font-bold text-slate-500 uppercase tracking-widest">Admin</span>
        </div>
        <h1 className="text-2xl font-bold text-navy">Audit Log</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          {events.length} recorded events across all patients and caretakers
        </p>
      </div>

      {/* Filters */}
      <div className="flex gap-2 flex-wrap">
        {KIND_FILTERS.map(f => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={`px-3 py-1.5 rounded-btn text-sm font-medium transition-colors ${
              filter === f.key
                ? 'bg-navy text-white'
                : 'bg-white border border-gray-200 text-slate-600 hover:bg-gray-50'
            }`}
          >
            {f.label}
            {f.key !== 'all' && (
              <span className={`ml-1.5 text-xs ${filter === f.key ? 'text-white/70' : 'text-slate-400'}`}>
                {events.filter(e => e.kind === f.key).length}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Timeline */}
      {shown.length === 0 ? (
        <div className="card py-12 text-center text-slate-400 text-sm">
          No events of this type yet.
        </div>
      ) : (
        <div className="card p-0 overflow-hidden">
          <div className="divide-y divide-gray-50">
            {shown.map((event, i) => (
              <div key={event.id} className="flex items-start gap-4 px-5 py-3.5 hover:bg-gray-50/50 transition-colors">
                {/* Icon with timeline line */}
                <div className="flex flex-col items-center gap-0 flex-shrink-0 pt-0.5">
                  {event.iconEl}
                  {i < shown.length - 1 && <div className="w-px flex-1 bg-gray-100 mt-1" style={{ minHeight: 8 }} />}
                </div>

                {/* Content */}
                <div className="flex-1 min-w-0 py-0.5">
                  <p className="text-sm font-medium text-navy leading-snug">{event.title}</p>
                  {event.detail && (
                    <p className="text-xs text-slate-400 mt-0.5 leading-relaxed line-clamp-2">{event.detail}</p>
                  )}
                </div>

                {/* Timestamp */}
                <span className="text-xs text-slate-400 flex-shrink-0 pt-0.5 whitespace-nowrap">
                  {timeAgo(event.timestamp)}
                </span>
              </div>
            ))}
          </div>
          {filtered.length > 150 && (
            <div className="px-5 py-3 text-center text-xs text-slate-400 border-t border-gray-100 bg-gray-50">
              Showing most recent 150 of {filtered.length} events
            </div>
          )}
        </div>
      )}
    </div>
  )
}
