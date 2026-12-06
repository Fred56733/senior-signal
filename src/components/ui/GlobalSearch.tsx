import React, { useState, useEffect, useRef, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, Users, Bell, CalendarDays, FileText, X, ArrowRight } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'

interface Result {
  id: string
  type: 'patient' | 'alert' | 'appointment' | 'note'
  title: string
  sub?: string
  url: string
}

const TYPE_META = {
  patient:     { label: 'Patients',     icon: Users,       color: 'text-brand-600',  bg: 'bg-brand-100' },
  alert:       { label: 'Alerts',       icon: Bell,        color: 'text-red-600',    bg: 'bg-red-100' },
  appointment: { label: 'Appointments', icon: CalendarDays, color: 'text-purple-600', bg: 'bg-purple-100' },
  note:        { label: 'Notes',        icon: FileText,    color: 'text-slate-600',  bg: 'bg-slate-100' },
} as const

interface Props {
  open: boolean
  onClose: () => void
}

export function GlobalSearch({ open, onClose }: Props) {
  const { user } = useAuth()
  const { patients, alerts, appointments, notes, getPatientsForUser } = useData()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  const alertBase = user?.role === 'admin' ? '/admin/alerts' : '/caretaker/alerts'
  const apptBase  = '/caretaker/appointments'
  const noteBase  = '/caretaker/notes'

  const visiblePatients = user ? getPatientsForUser(user.id, user.role) : []

  const results: Result[] = query.trim().length < 2 ? [] : (() => {
    const q = query.toLowerCase()
    const out: Result[] = []

    visiblePatients.forEach(p => {
      if (p.full_name.toLowerCase().includes(q) || p.conditions?.toLowerCase().includes(q)) {
        out.push({
          id: `p_${p.id}`,
          type: 'patient',
          title: p.full_name,
          sub: p.conditions ?? `Age ${p.age}`,
          url: `/caretaker/patients/${p.id}`,
        })
      }
    })

    alerts
      .filter(a => visiblePatients.some(p => p.id === a.patient_id))
      .forEach(a => {
        if (a.title.toLowerCase().includes(q) || a.message.toLowerCase().includes(q)) {
          const patient = visiblePatients.find(p => p.id === a.patient_id)
          out.push({
            id: `al_${a.id}`,
            type: 'alert',
            title: a.title,
            sub: patient?.full_name,
            url: alertBase,
          })
        }
      })

    appointments
      .filter(a => visiblePatients.some(p => p.id === a.patient_id))
      .forEach(a => {
        if (a.title.toLowerCase().includes(q) || a.doctor_name?.toLowerCase().includes(q)) {
          const patient = visiblePatients.find(p => p.id === a.patient_id)
          out.push({
            id: `ap_${a.id}`,
            type: 'appointment',
            title: a.title,
            sub: patient?.full_name ?? a.doctor_name,
            url: apptBase,
          })
        }
      })

    notes
      .filter(n => visiblePatients.some(p => p.id === n.patient_id))
      .filter(n => !(n.visibility === 'private' && n.created_by !== user?.id))
      .forEach(n => {
        if (n.note_text.toLowerCase().includes(q)) {
          const patient = visiblePatients.find(p => p.id === n.patient_id)
          out.push({
            id: `n_${n.id}`,
            type: 'note',
            title: n.note_text.length > 60 ? n.note_text.slice(0, 60) + '…' : n.note_text,
            sub: patient?.full_name,
            url: noteBase,
          })
        }
      })

    return out.slice(0, 12)
  })()

  const grouped = (['patient', 'alert', 'appointment', 'note'] as const)
    .map(type => ({ type, items: results.filter(r => r.type === type) }))
    .filter(g => g.items.length > 0)

  const flatResults = grouped.flatMap(g => g.items)

  useEffect(() => { setCursor(0) }, [query])
  useEffect(() => { if (open) { setQuery(''); setTimeout(() => inputRef.current?.focus(), 50) } }, [open])

  const go = useCallback((url: string) => {
    navigate(url)
    onClose()
    setQuery('')
  }, [navigate, onClose])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!open) return
      if (e.key === 'Escape') { onClose(); return }
      if (e.key === 'ArrowDown') { e.preventDefault(); setCursor(c => Math.min(c + 1, flatResults.length - 1)) }
      if (e.key === 'ArrowUp')   { e.preventDefault(); setCursor(c => Math.max(c - 1, 0)) }
      if (e.key === 'Enter' && flatResults[cursor]) go(flatResults[cursor].url)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [open, flatResults, cursor, go, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4">
      <div className="fixed inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label="Search" className="relative w-full max-w-xl bg-white rounded-card shadow-2xl overflow-hidden">
        {/* Input */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-gray-100">
          <Search size={18} className="text-slate-400 flex-shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search patients, alerts, notes, appointments…"
            className="flex-1 text-sm text-navy placeholder-slate-400 outline-none bg-transparent"
          />
          {query && (
            <button onClick={() => setQuery('')} className="text-slate-400 hover:text-slate-600">
              <X size={15} />
            </button>
          )}
          <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded border border-gray-200 text-[10px] text-slate-400 font-mono">ESC</kbd>
        </div>

        {/* Results */}
        {query.length >= 2 && (
          <div className="max-h-[420px] overflow-y-auto">
            {grouped.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-400">
                No results for "{query}"
              </div>
            ) : (
              grouped.map(group => {
                const meta = TYPE_META[group.type]
                const Icon = meta.icon
                return (
                  <div key={group.type}>
                    <div className="px-4 py-2 flex items-center gap-2">
                      <Icon size={11} className={meta.color} />
                      <span className={`text-[10px] font-bold uppercase tracking-widest ${meta.color}`}>
                        {meta.label}
                      </span>
                    </div>
                    {group.items.map(result => {
                      const globalIdx = flatResults.indexOf(result)
                      const isActive = cursor === globalIdx
                      const RIcon = meta.icon
                      return (
                        <button
                          key={result.id}
                          onClick={() => go(result.url)}
                          onMouseEnter={() => setCursor(globalIdx)}
                          className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors ${
                            isActive ? 'bg-brand-50' : 'hover:bg-gray-50'
                          }`}
                        >
                          <div className={`flex h-7 w-7 items-center justify-center rounded-lg ${meta.bg} flex-shrink-0`}>
                            <RIcon size={13} className={meta.color} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-navy truncate">{result.title}</p>
                            {result.sub && <p className="text-xs text-slate-400 truncate">{result.sub}</p>}
                          </div>
                          {isActive && <ArrowRight size={14} className="text-brand-400 flex-shrink-0" />}
                        </button>
                      )
                    })}
                  </div>
                )
              })
            )}
          </div>
        )}

        {/* Empty / hint state */}
        {query.length < 2 && (
          <div className="px-4 py-6 flex flex-wrap gap-x-6 gap-y-1">
            {Object.entries(TYPE_META).map(([type, meta]) => {
              const Icon = meta.icon
              return (
                <span key={type} className="flex items-center gap-1.5 text-xs text-slate-400">
                  <Icon size={11} className={meta.color} />
                  {meta.label}
                </span>
              )
            })}
          </div>
        )}

        {/* Footer hint */}
        <div className="flex items-center gap-4 px-4 py-2.5 border-t border-gray-100 bg-gray-50/60">
          <span className="text-[10px] text-slate-400 flex items-center gap-1">
            <kbd className="px-1 py-0.5 rounded border border-gray-200 font-mono">↑↓</kbd> navigate
          </span>
          <span className="text-[10px] text-slate-400 flex items-center gap-1">
            <kbd className="px-1 py-0.5 rounded border border-gray-200 font-mono">↵</kbd> open
          </span>
          <span className="text-[10px] text-slate-400 flex items-center gap-1">
            <kbd className="px-1 py-0.5 rounded border border-gray-200 font-mono">ESC</kbd> close
          </span>
        </div>
      </div>
    </div>
  )
}
