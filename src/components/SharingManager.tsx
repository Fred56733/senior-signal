// "Who can see what" (item 6, FR-06). Used by the patient portal, and by the
// family portal for a representative (e.g. Gina deciding for Frank).
// Every action goes through a server function that checks the caller is the
// person who decides for this patient (R1.2); this screen only asks.
import React, { useCallback, useEffect, useState } from 'react'
import { Check, X, ShieldCheck, UserPlus, Clock } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useError } from '../context/ErrorContext'
import { Modal } from './ui/Modal'
import { Button } from './ui/Button'

export type Category = 'check_in' | 'care_status' | 'alerts' | 'appointments' | 'notes' | 'ai_updates'

export const CATEGORIES: { key: Category; label: string; help: string }[] = [
  { key: 'check_in',     label: 'Daily check-in',      help: 'Whether the daily check-in was done' },
  { key: 'care_status',  label: 'Meals and medicine',  help: 'Meals, medicine, and being in or out' },
  { key: 'alerts',       label: 'Alerts',              help: 'When help was asked for, and what staff did' },
  { key: 'appointments', label: 'Appointments',        help: 'Upcoming doctor visits' },
  { key: 'notes',        label: 'Shared notes',        help: 'Notes that staff mark as OK for family' },
  { key: 'ai_updates',   label: 'Written updates',     help: 'Short updates that a staff member checks first' },
]
const LABEL = Object.fromEntries(CATEGORIES.map(c => [c.key, c.label])) as Record<Category, string>

interface Link {
  id: string; name: string; email: string; has_account: boolean; relationship: string | null
  status: 'invited' | 'approved' | 'declined' | 'revoked' | 'expired'
  categories: Category[]; invited_by: string | null; created_at: string
}
interface PatientSharing { patient_id: string; patient_name: string; acting_as: 'self' | 'representative'; links: Link[] }

const ERRORS: Record<string, string> = {
  NOT_ALLOWED: 'Only the person who decides for this resident can do that.',
  NO_ACCOUNT: 'This person does not have an account yet. Staff will set one up first.',
  NO_CATEGORIES: 'Choose at least one thing to share, or stop sharing instead.',
  EXPIRED: 'This request has expired. Staff can send a new one.',
  INVALID_TRANSITION: 'This request was already answered.',
}

export function useSharingOverview() {
  const [data, setData] = useState<PatientSharing[] | null>(null)
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_sharing_overview')
    setData(error ? [] : (data as PatientSharing[]))
  }, [])
  useEffect(() => { load() }, [load])
  return { data, reload: load }
}

export function SharingManager({ large = false }: { large?: boolean }) {
  const { data, reload } = useSharingOverview()
  const { toast } = useError()
  const [editing, setEditing] = useState<{ link: Link; mode: 'approve' | 'edit' } | null>(null)
  const [picked, setPicked] = useState<Category[]>([])
  const [confirmRevoke, setConfirmRevoke] = useState<Link | null>(null)
  const [busy, setBusy] = useState(false)

  const t = large
    ? { h2: 'text-xl', body: 'text-lg', small: 'text-lg', muted: 'text-slate-600', btn: 'min-h-[60px] min-w-[60px] px-5 text-lg' }
    : { h2: 'text-lg', body: 'text-base', small: 'text-sm', muted: 'text-slate-400', btn: 'min-h-[44px] px-4 text-sm' }

  const call = async (fn: string, args: Record<string, unknown>, ok: string) => {
    setBusy(true)
    const { data: r, error } = await supabase.rpc(fn, args)
    setBusy(false)
    if (error || r?.error) { toast(ERRORS[r?.error] ?? 'That did not work. Please try again.', 'error'); return false }
    toast(ok, 'success'); reload(); return true
  }

  if (data === null) return <p className={`${t.body} text-slate-500 py-8 text-center`}>Loading…</p>
  if (data.length === 0) return <p className={`${t.body} text-slate-500 py-8 text-center`}>You do not make sharing decisions for anyone.</p>

  const btn = (kind: 'primary' | 'ghost' | 'danger') =>
    `inline-flex items-center justify-center gap-2 rounded-btn font-semibold transition-colors disabled:opacity-50 ${t.btn} ${
      kind === 'primary' ? 'bg-brand-600 text-white hover:bg-brand-700'
      : kind === 'danger' ? 'bg-white border-2 border-red-300 text-red-700 hover:bg-red-50'
      : 'bg-white border-2 border-gray-300 text-slate-800 hover:bg-gray-50'}`

  return (
    <div className="space-y-6">
      {data.map(p => {
        const pending = p.links.filter(l => l.status === 'invited')
        const active = p.links.filter(l => l.status === 'approved')
        const past = p.links.filter(l => !['invited', 'approved'].includes(l.status))
        const whose = p.acting_as === 'self' ? 'your' : `${p.patient_name.split(' ')[0]}'s`
        return (
          <section key={p.patient_id} className="space-y-4">
            {p.acting_as === 'representative' && (
              <p className={`${t.small} text-slate-600 bg-white rounded-card px-4 py-3 border border-gray-200`}>
                You decide who sees <strong>{p.patient_name}</strong>'s information, as their documented representative.
              </p>
            )}

            {pending.length > 0 && (
              <div className="card border-2 border-amber-300 bg-amber-50 space-y-4">
                <h2 className={`${t.h2} font-bold text-navy flex items-center gap-2`}><UserPlus size={22} /> Waiting for your answer</h2>
                {pending.map(l => (
                  <div key={l.id} className="bg-white rounded-card p-4 space-y-3">
                    <p className={`${t.body} text-navy`}>
                      <strong>{l.name}</strong>{l.relationship ? ` (${l.relationship})` : ''} asked to see {whose} updates.
                    </p>
                    <p className={`${t.small} text-slate-600`}>
                      Suggested: {l.categories.length ? l.categories.map(c => LABEL[c]).join(', ') : 'nothing chosen yet'}
                      {l.invited_by ? ` · asked through ${l.invited_by}` : ''}
                    </p>
                    {!l.has_account && (
                      <p className={`${t.small} text-amber-800`}>This person has no account yet. You can answer once staff set it up.</p>
                    )}
                    <div className="flex gap-3 flex-wrap">
                      <button className={btn('primary')} disabled={busy || !l.has_account}
                        onClick={() => { setPicked(l.categories.length ? l.categories : ['check_in']); setEditing({ link: l, mode: 'approve' }) }}>
                        <Check size={20} /> Yes, choose what to share
                      </button>
                      <button className={btn('ghost')} disabled={busy}
                        onClick={() => call('decide_family_link', { p_link_id: l.id, p_decision: 'decline' }, `You said no to ${l.name}.`)}>
                        <X size={20} /> No
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="card space-y-4">
              <h2 className={`${t.h2} font-bold text-navy flex items-center gap-2`}><ShieldCheck size={22} /> Who can see {whose} information</h2>
              {active.length === 0 ? (
                <p className={`${t.body} text-slate-600`}>No family members can see anything right now.</p>
              ) : active.map(l => (
                <div key={l.id} className="border-t border-gray-100 pt-4 first:border-0 first:pt-0 space-y-2">
                  <p className={`${t.body} font-semibold text-navy`}>{l.name}{l.relationship ? ` (${l.relationship})` : ''}</p>
                  <ul className={`${t.small} text-slate-700 space-y-1`}>
                    {CATEGORIES.map(c => {
                      const yes = l.categories.includes(c.key)
                      return (
                        <li key={c.key} className="flex items-center gap-2">
                          {yes ? <Check size={18} className="text-green-600" aria-hidden /> : <X size={18} className="text-slate-300" aria-hidden />}
                          <span className={yes ? '' : t.muted}>{c.label}</span>
                          <span className="sr-only">{yes ? ': can see' : ': cannot see'}</span>
                        </li>
                      )
                    })}
                  </ul>
                  <div className="flex gap-3 flex-wrap pt-1">
                    <button className={btn('ghost')} disabled={busy}
                      onClick={() => { setPicked(l.categories); setEditing({ link: l, mode: 'edit' }) }}>Change</button>
                    <button className={btn('danger')} disabled={busy} onClick={() => setConfirmRevoke(l)}>Stop sharing</button>
                  </div>
                </div>
              ))}
            </div>

            {past.length > 0 && (
              <details className="card">
                <summary className={`${t.small} text-slate-600 cursor-pointer ${large ? "py-4" : ""}`}>Past requests ({past.length})</summary>
                <ul className={`${t.small} text-slate-600 mt-3 space-y-1`}>
                  {past.map(l => (
                    <li key={l.id} className="flex items-center gap-2">
                      <Clock size={14} aria-hidden /> {l.name}: {l.status === 'revoked' ? 'sharing stopped' : l.status}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        )
      })}

      <Modal open={!!editing} onClose={() => setEditing(null)} size="md"
        title={editing ? `What can ${editing.link.name} see?` : ''}>
        {editing && (
          <div className="space-y-4">
            <fieldset className="space-y-2">
              <legend className="sr-only">Choose what to share</legend>
              {CATEGORIES.map(c => (
                <label key={c.key} className={`flex items-start gap-3 p-3 rounded-btn border-2 cursor-pointer ${
                  picked.includes(c.key) ? 'border-brand-500 bg-brand-50' : 'border-gray-200'}`}>
                  <input type="checkbox" className="mt-1 h-6 w-6" checked={picked.includes(c.key)}
                    onChange={() => setPicked(v => v.includes(c.key) ? v.filter(x => x !== c.key) : [...v, c.key])} />
                  <span>
                    <span className={`${t.body} font-semibold text-navy block`}>{c.label}</span>
                    <span className={`${t.small} text-slate-600`}>{c.help}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
              <Button disabled={busy || picked.length === 0} onClick={async () => {
                const e = editing
                const ok = e.mode === 'approve'
                  ? await call('decide_family_link', { p_link_id: e.link.id, p_decision: 'approve', p_categories: picked }, `${e.link.name} can now see what you chose.`)
                  : await call('set_link_categories', { p_link_id: e.link.id, p_categories: picked }, 'Sharing updated.')
                if (ok) setEditing(null)
              }}>
                Save
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!confirmRevoke} onClose={() => setConfirmRevoke(null)} size="sm" title="Stop sharing?">
        {confirmRevoke && (
          <div className="space-y-4">
            <p className={`${t.body} text-slate-700`}>
              {confirmRevoke.name} will not see anything from now on. Updates being written for them are cancelled.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setConfirmRevoke(null)}>Keep sharing</Button>
              <Button variant="danger" disabled={busy} onClick={async () => {
                const l = confirmRevoke
                if (await call('revoke_family_link', { p_link_id: l.id }, `${l.name} can no longer see anything.`)) setConfirmRevoke(null)
              }}>Stop sharing</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
