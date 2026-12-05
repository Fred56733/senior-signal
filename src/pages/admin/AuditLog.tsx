// Audit log (FR-16, item 8). Reads the insert-only audit_events table directly;
// RLS limits it to admins of the same organization. Nothing here is derived
// from other records, so it shows exactly what the server recorded.
import React, { useEffect, useMemo, useState } from 'react'
import { ClipboardList, ShieldAlert, CheckCircle2, XCircle, RefreshCw } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useData } from '../../context/DataContext'
import { timeAgo } from '../../utils/helpers'

interface AuditRow {
  id: number
  at: string
  actor_id: string | null
  actor_role: string | null
  action: string
  record_type: string | null
  record_id: string | null
  patient_id: string | null
  prior_value: unknown
  new_value: unknown
  outcome: 'success' | 'denied' | 'failed'
  detail: Record<string, unknown> | null
}

type Filter = 'all' | 'denied' | 'success'
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'denied', label: 'Denied access' },
  { key: 'success', label: 'Changes' },
]

export default function AuditLog() {
  const { getUser, getPatient } = useData()
  const [rows, setRows] = useState<AuditRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>('all')

  const load = async () => {
    setLoading(true)
    const { data, error } = await supabase
      .from('audit_events').select('*').order('at', { ascending: false }).limit(500)
    if (error) setError(error.message)
    else { setRows(data as AuditRow[]); setError(null) }
    setLoading(false)
  }
  useEffect(() => { load() }, [])

  const shown = useMemo(
    () => (filter === 'all' ? rows : rows.filter(r => r.outcome === filter)),
    [rows, filter],
  )

  return (
    <div className="px-5 py-6 max-w-4xl mx-auto space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <ClipboardList size={16} className="text-slate-500" />
            <span className="text-xs font-bold text-slate-500 uppercase tracking-widest">Admin</span>
          </div>
          <h1 className="text-2xl font-bold text-navy">Audit Log</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Insert-only record of actions and denied access in your organization. Entries cannot be edited or deleted.
          </p>
        </div>
        <button onClick={load} className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-navy">
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      <div className="flex gap-2 flex-wrap">
        {FILTERS.map(f => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={`px-3 py-1.5 rounded-btn text-sm font-medium transition-colors ${
              filter === f.key ? 'bg-navy text-white' : 'bg-white border border-gray-200 text-slate-600 hover:bg-gray-50'
            }`}
          >
            {f.label}
            <span className={`ml-1.5 text-xs ${filter === f.key ? 'text-white/70' : 'text-slate-400'}`}>
              {f.key === 'all' ? rows.length : rows.filter(r => r.outcome === f.key).length}
            </span>
          </button>
        ))}
      </div>

      {error && <div className="card text-sm text-red-600">Could not load the audit log: {error}</div>}

      {loading ? (
        <div className="card py-12 text-center text-slate-400 text-sm">Loading…</div>
      ) : shown.length === 0 ? (
        <div className="card py-12 text-center text-slate-400 text-sm">No events of this type yet.</div>
      ) : (
        <div className="card p-0 overflow-hidden">
          <div className="divide-y divide-gray-50">
            {shown.map(r => {
              const actor = getUser(r.actor_id ?? undefined)
              const patient = r.patient_id ? getPatient(r.patient_id) : undefined
              const denied = r.outcome === 'denied'
              return (
                <div key={r.id} className="flex items-start gap-4 px-5 py-3.5">
                  <div className={`flex h-8 w-8 items-center justify-center rounded-full flex-shrink-0 ${
                    denied ? 'bg-red-100' : r.outcome === 'failed' ? 'bg-amber-100' : 'bg-green-100'}`}>
                    {denied ? <ShieldAlert size={14} className="text-red-600" />
                      : r.outcome === 'failed' ? <XCircle size={14} className="text-amber-600" />
                      : <CheckCircle2 size={14} className="text-green-600" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-navy">
                      <span className="font-mono">{r.action}</span>
                      {denied && typeof r.detail?.code === 'string' && (
                        <span className="ml-2 text-xs font-semibold text-red-600">{r.detail.code}</span>
                      )}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {actor ? `${actor.full_name} (${r.actor_role ?? actor.role})` : r.actor_id ? `User ${r.actor_id.slice(0, 8)}` : 'System'}
                      {r.record_type && ` · ${r.record_type}`}
                      {patient && ` · ${patient.full_name}`}
                      {!patient && r.patient_id && ` · patient ${r.patient_id.slice(0, 8)}`}
                    </p>
                    {(r.prior_value != null || r.new_value != null) && (
                      <p className="text-xs text-slate-400 mt-0.5 font-mono truncate">
                        {JSON.stringify(r.prior_value)} → {JSON.stringify(r.new_value)}
                      </p>
                    )}
                    {r.detail && typeof r.detail.via === 'string' && (
                      <p className="text-xs text-slate-400 mt-0.5">via {r.detail.via}</p>
                    )}
                  </div>
                  <span className="text-xs text-slate-400 flex-shrink-0 whitespace-nowrap" title={new Date(r.at).toLocaleString()}>
                    {timeAgo(r.at)}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
