// Audit log (FR-16, item 8). Reads the insert-only audit_events table directly;
// RLS limits it to admins of the same organization. Nothing here is derived
// from other records, so it shows exactly what the server recorded.
import React, { useEffect, useMemo, useState } from 'react'
import { ClipboardList, ShieldAlert, CheckCircle2, XCircle, RefreshCw } from 'lucide-react'
import { supabase } from '../../lib/supabase'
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

type Filter = 'all' | 'denied' | 'failed_login' | 'tamper' | 'login' | 'success'
const FILTERS: { key: Filter; label: string; match: (r: AuditRow) => boolean }[] = [
  { key: 'all',          label: 'All',                  match: () => true },
  { key: 'denied',       label: 'Denied access',        match: r => r.action === 'access.denied' },
  { key: 'failed_login', label: 'Failed logins',        match: r => r.action === 'auth.login_failed' },
  { key: 'tamper',       label: 'Edit/delete attempts', match: r => r.action === 'audit.tamper_refused' },
  { key: 'login',        label: 'Logins',               match: r => r.action === 'auth.login' },
  { key: 'success',      label: 'Changes',              match: r => r.outcome === 'success' && r.action !== 'auth.login' },
]

// ─── Readable entries (owner's request 2026-12-06: names, not ids) ───────────

const ACTION_LABEL: Record<string, string> = {
  'auth.login': 'Signed in', 'auth.login_failed': 'Failed sign-in', 'access.denied': 'Access denied',
  'audit.tamper_refused': 'Attempt to edit or delete the audit log (refused)',
  'check_in.recorded': 'Check-in recorded', 'alert.created': 'Alert raised', 'alert.started': 'Alert picked up',
  'alert.resolved': 'Alert resolved', 'alert.reopened': 'Alert reopened',
  'note.created': 'Note written', 'note.edited': 'Note edited', 'note.visibility_changed': 'Note visibility changed',
  'ai_draft.requested': 'AI draft requested', 'ai_draft.input_recorded': 'Records given to the AI',
  'ai_draft.input_rejected': 'AI input refused by the server check', 'ai_draft.generated': 'AI draft ready for review',
  'ai_draft.needs_manual': 'AI draft failed: write by hand', 'ai_draft.blocked': 'AI draft blocked by the content screen',
  'ai_draft.approved': 'Family update approved and shared', 'ai_draft.rejected': 'AI draft rejected',
  'ai_draft.edited': 'AI draft edited', 'ai_draft.cancelled': 'AI draft cancelled',
  'ai_draft.confirmed': 'Briefing marked as checked', 'ai_draft.flagged': 'Briefing marked as wrong',
  'ai.drafting_paused': 'AI family updates paused (stop rule)', 'ai.drafting_resumed': 'AI family updates resumed',
  'family_link.invited': 'Family member invited', 'family_link.approved': 'Family sharing approved',
  'family_link.declined': 'Family sharing declined', 'family_link.revoked': 'Family sharing stopped',
  'family_link.categories_changed': 'Family sharing changed',
  'patient.independence_mode_changed': 'Who decides sharing changed',
  'user.deactivated': 'Account deactivated', 'user.reactivated': 'Account reactivated',
}
const label = (action: string) => ACTION_LABEL[action]
  ?? action.replace(/[._]/g, ' ').replace(/^\w/, c => c.toUpperCase())

type Names = Map<string, string>
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** One value in words: ids become names (or "a record"), lists of ids a count. */
function word(v: unknown, names: Names): string {
  if (v === null || v === undefined || v === '') return '—'
  if (typeof v === 'string') return UUID.test(v) ? (names.get(v) ?? 'a record') : v.replace(/_/g, ' ')
  if (Array.isArray(v)) {
    if (v.length > 0 && v.every(x => typeof x === 'string' && UUID.test(x))) {
      const named = v.map(x => names.get(x as string)).filter(Boolean)
      return named.length === v.length ? named.join(', ') : `${v.length} record${v.length === 1 ? '' : 's'}`
    }
    return v.length ? v.map(x => word(x, names)).join(', ') : 'none'
  }
  if (typeof v === 'boolean') return v ? 'yes' : 'no'
  if (typeof v === 'object') return Object.entries(v as object).map(([k, x]) => `${k.replace(/_/g, ' ')} ${word(x, names)}`).join(', ')
  return String(v)
}

/** "status: new → in progress · late: no" — what changed, in words. */
function changes(prior: unknown, next: unknown, names: Names): string | null {
  const obj = (x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : null)
  const a = obj(prior), b = obj(next)
  if (!a && !b) return prior == null && next == null ? null : `${word(prior, names)} → ${word(next, names)}`
  const keys = [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])]
  const parts = keys.map(k => {
    const k2 = k.replace(/_/g, ' ')
    if (!a) return `${k2}: ${word(b![k], names)}`
    if (!b) return `${k2}: ${word(a[k], names)} → —`
    return JSON.stringify(a[k]) === JSON.stringify(b[k]) ? `${k2}: ${word(b[k], names)}` : `${k2}: ${word(a[k], names)} → ${word(b[k], names)}`
  })
  return parts.join(' · ')
}

// Plain-language summary of the extra facts some entries carry.
function describe(r: AuditRow, names: Names): string | null {
  const d = r.detail ?? {}
  if (r.action === 'auth.login_failed') {
    return `${String(d.email ?? '')}${d.known_account ? '' : ' (no such account)'} · reported by the login page`
  }
  if (r.action === 'audit.tamper_refused') {
    return `Tried to ${String(d.operation ?? 'change')} audit entries as ${String(d.db_role ?? 'unknown')}. Nothing was changed.`
  }
  if (typeof d.via === 'string') return `via ${d.via.replace(/_/g, ' ')}`
  const facts: string[] = []
  if (d.purpose === 'care_summary') facts.push('staff briefing')
  if (d.purpose === 'family_update') facts.push('family update')
  if (Array.isArray(d.input_record_ids)) facts.push(`${d.input_record_ids.length} records given to the AI`)
  if (typeof d.based_on === 'string') facts.push('started from a staff briefing')
  if (typeof d.held_back === 'number' && d.held_back > 0) facts.push(`${d.held_back} line${d.held_back === 1 ? '' : 's'} held back`)
  if (typeof d.reason === 'string') facts.push(`reason: ${d.reason.replace(/_/g, ' ')}`)
  if (Array.isArray(d.problems)) facts.push(`${d.problems.length} problem${d.problems.length === 1 ? '' : 's'}`)
  return facts.length ? facts.join(' · ') : (Object.keys(d).length ? word(d, names) : null)
}

export default function AuditLog() {
  const [rows, setRows] = useState<AuditRow[]>([])
  const [people, setPeople] = useState<Map<string, { name: string; role: string }>>(new Map())
  const [names, setNames] = useState<Names>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>('all')

  const load = async () => {
    setLoading(true)
    // Names are loaded here, with the entries, so an entry never shows a raw id
    // while the rest of the app is still loading. Admins may read every profile
    // and resident in their organization (RLS).
    const [ev, pr, pt] = await Promise.all([
      supabase.from('audit_events').select('*').order('at', { ascending: false }).limit(500),
      supabase.from('profiles').select('id, full_name, role'),
      supabase.from('patients').select('id, first_name, last_name'),
    ])
    const error = ev.error ?? pr.error ?? pt.error
    if (error) setError(error.message)
    else {
      const ppl = new Map((pr.data ?? []).map(p => [p.id as string, { name: p.full_name as string, role: p.role as string }]))
      const all: Names = new Map([...ppl].map(([id, p]) => [id, p.name]))
      for (const p of pt.data ?? []) all.set(p.id as string, `${p.first_name} ${p.last_name}`)
      setPeople(ppl); setNames(all); setRows(ev.data as AuditRow[]); setError(null)
    }
    setLoading(false)
  }
  useEffect(() => { load() }, [])

  const shown = useMemo(
    () => rows.filter(FILTERS.find(f => f.key === filter)!.match),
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
            Insert-only record of sign-ins, changes and denied access in your organization. Entries cannot be edited or deleted; attempts to do so are refused and listed here.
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
              {rows.filter(f.match).length}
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
              const actor = r.actor_id ? people.get(r.actor_id) : undefined
              const patientName = r.patient_id ? names.get(r.patient_id) : undefined
              const denied = r.outcome === 'denied'
              const changed = changes(r.prior_value, r.new_value, names)
              const extra = describe(r, names)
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
                      {label(r.action)}
                      <span className="ml-2 font-mono text-[11px] font-normal text-slate-400">{r.action}</span>
                      {denied && typeof r.detail?.code === 'string' && (
                        <span className="ml-2 text-xs font-semibold text-red-600">{r.detail.code}</span>
                      )}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      <span title={r.actor_id ?? undefined}>
                        {actor ? `${actor.name} (${(r.actor_role ?? actor.role).replace(/_/g, ' ')})`
                          : r.actor_id ? 'Unknown account'
                          : r.action === 'auth.login_failed' ? 'Not signed in' : 'System'}
                      </span>
                      {r.record_type && ` · ${r.record_type.replace(/_/g, ' ')}`}
                      {r.patient_id && <span title={r.patient_id}>{` · ${patientName ?? 'a resident no longer listed'}`}</span>}
                    </p>
                    {changed && <p className="text-xs text-slate-500 mt-0.5">{changed}</p>}
                    {extra && <p className="text-xs text-slate-400 mt-0.5">{extra}</p>}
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
