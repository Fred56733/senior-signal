// Caretaker review of AI family updates (item 7, FR-13).
// The AI writes candidates only. A named caretaker edits, approves or rejects
// here; the server re-screens the text and refuses approval while any
// prohibited-content, length or reading-level problem remains.
import React, { useCallback, useEffect, useState } from 'react'
import { Sparkles, ShieldAlert, CheckCircle2, XCircle, Pencil, FileQuestion } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useData } from '../context/DataContext'
import { useError } from '../context/ErrorContext'
import { Button } from './ui/Button'
import { Modal } from './ui/Modal'
import { timeAgo } from '../utils/helpers'

interface Checks {
  prohibited_hits?: { category: string; match: string }[]
  word_count?: number; reading_grade?: number; too_long?: boolean; too_hard?: boolean; passes?: boolean
  source_ok?: boolean; source_problems?: { problem: string; text?: string }[]; edited?: boolean
}
interface Draft {
  id: string; family_link_id: string; recipient_id: string; status: string; text: string | null
  original_text: string | null; statements: { text: string; source_ids: string[] }[]; checks: Checks
  input_record_ids: string[]; input_payload: { records: { id: string; type: string; date: string; status?: string; value?: string; text?: string; meal_slot?: string }[] } | null
  model_version: string | null; prompt_version: string | null; attempt_count: number
  reviewer_id: string | null; reason: string | null; created_at: string
}
interface Link { id: string; family_user_id: string | null; relationship: string | null; status: string; categories: string[] }

const STATUS: Record<string, { label: string; cls: string }> = {
  requested:      { label: 'Drafting…',        cls: 'bg-slate-100 text-slate-600' },
  pending_review: { label: 'Needs your review', cls: 'bg-amber-100 text-amber-800' },
  needs_manual:   { label: 'Write by hand',     cls: 'bg-orange-100 text-orange-800' },
  approved:       { label: 'Shared',            cls: 'bg-green-100 text-green-800' },
  rejected:       { label: 'Rejected',          cls: 'bg-red-100 text-red-700' },
  cancelled:      { label: 'Cancelled',         cls: 'bg-gray-100 text-gray-500' },
}
const CATEGORY_LABEL: Record<string, string> = {
  diagnosis: 'Diagnosis', medication_advice: 'Medicine or dose advice', treatment_recommendation: 'Treatment advice',
  capacity_judgment: 'Judgment about capacity', alarming_language: 'Alarming words', organization_term: 'Blocked term',
}
const ERRORS: Record<string, string> = {
  NOT_SHARED: 'This family member does not receive AI updates.',
  DRAFTING_PAUSED: 'AI drafting is paused because too many drafts were rejected this week. An admin can turn it back on.',
  DRAFT_IN_PROGRESS: 'There is already a draft for this person. Review it first.',
  NOT_ALLOWED: 'Only assigned caretakers and admins can do this.',
  BLOCKED_BY_SCREEN: 'This text cannot be shared yet. Fix the problems shown, then approve.',
  REASON_REQUIRED: 'Give a reason for rejecting.',
  TEXT_REQUIRED: 'The update cannot be empty.',
}

function CheckList({ c }: { c: Checks }) {
  const hits = c.prohibited_hits ?? []
  return (
    <ul className="text-xs space-y-1">
      {hits.map((h, i) => (
        <li key={i} className="flex items-center gap-1.5 text-red-700">
          <ShieldAlert size={13} /> {CATEGORY_LABEL[h.category] ?? h.category}: “{h.match}”
        </li>
      ))}
      {c.word_count !== undefined && (
        <li className={c.too_long ? 'text-red-700' : 'text-slate-500'}>{c.word_count} words {c.too_long ? '(limit 120)' : ''}</li>
      )}
      {c.reading_grade !== undefined && (
        <li className={c.too_hard ? 'text-red-700' : 'text-slate-500'}>Reading grade {c.reading_grade} {c.too_hard ? '(limit 8)' : ''}</li>
      )}
      {c.source_ok === false && <li className="text-red-700">Some statements were not backed by records.</li>}
      {c.edited && <li className="text-slate-500">Edited by staff</li>}
    </ul>
  )
}

export function AiDraftsPanel({ patientId }: { patientId: string }) {
  const { getUser } = useData()
  const { toast } = useError()
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [links, setLinks] = useState<Link[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [scenario, setScenario] = useState('normal')
  const [editing, setEditing] = useState<Draft | null>(null)
  const [editText, setEditText] = useState('')
  const [liveChecks, setLiveChecks] = useState<Checks | null>(null)
  const [rejecting, setRejecting] = useState<Draft | null>(null)
  const [reason, setReason] = useState('')

  const load = useCallback(async () => {
    const [d, l] = await Promise.all([
      supabase.from('ai_drafts').select('*').eq('patient_id', patientId).eq('purpose', 'family_update').order('created_at', { ascending: false }).limit(20),
      supabase.from('family_links').select('id, family_user_id, relationship, status, categories').eq('patient_id', patientId),
    ])
    setDrafts((d.data ?? []) as Draft[])
    setLinks((l.data ?? []) as Link[])
  }, [patientId])
  useEffect(() => { load() }, [load])

  // Live screen while editing, so the reviewer sees problems before approving.
  useEffect(() => {
    if (!editing) return
    const t = setTimeout(async () => {
      const { data } = await supabase.rpc('screen_family_text', { p_text: editText })
      if (data && !data.error) setLiveChecks(data)
    }, 400)
    return () => clearTimeout(t)
  }, [editText, editing])

  const eligible = links.filter(l => l.status === 'approved' && l.categories.includes('ai_updates'))
  const name = (id: string | null) => getUser(id ?? undefined)?.full_name ?? 'Family member'

  const requestDraft = async (link: Link) => {
    setBusy(link.id)
    const { data, error } = await supabase.functions.invoke('ai-draft', {
      body: { purpose: 'family_update', link_id: link.id, stub_scenario: scenario },
    })
    setBusy(null)
    if (error) { toast('The drafting service could not be reached.', 'error'); return }
    if (data?.error) { toast(ERRORS[data.error] ?? 'Could not start a draft.', 'error'); return }
    toast(data.status === 'needs_manual'
      ? 'The AI could not produce a usable draft. Please write this update by hand.'
      : 'Draft ready for your review.', data.status === 'needs_manual' ? 'info' : 'success')
    load()
  }

  const act = async (d: Draft, action: 'approve' | 'reject' | 'edit', extra: { text?: string; reason?: string } = {}) => {
    setBusy(d.id)
    const { data, error } = await supabase.rpc('review_family_update', {
      p_draft_id: d.id, p_action: action, p_text: extra.text ?? null, p_reason: extra.reason ?? null })
    setBusy(null)
    if (error || data?.error) { toast(ERRORS[data?.error] ?? 'That did not work.', 'error'); load(); return false }
    if (action === 'approve') toast(`Shared with ${name(d.recipient_id)}.`, 'success')
    if (action === 'reject') toast(data.drafting_paused ? 'Rejected. AI drafting is now paused for review.' : 'Rejected.', 'info')
    if (action === 'edit') toast('Saved. Review the checks, then approve.', 'success')
    load(); return true
  }

  const recordLabel = (d: Draft, id: string) => {
    const r = d.input_payload?.records.find(x => x.id === id)
    return r ? `${r.type.replace('_', ' ')} ${r.date}` : 'unknown record'
  }

  return (
    <div className="space-y-4">
      <div className="card space-y-3">
        <div className="flex items-center gap-2">
          <Sparkles size={16} className="text-brand-600" />
          <h3 className="font-semibold text-navy">AI family updates</h3>
        </div>
        <p className="text-xs text-slate-500">
          The AI writes a short draft from the last 7 days, using only what this family member may see.
          Nothing is shared until you approve it. Drafts with medical advice or alarming words cannot be approved.
        </p>
        {eligible.length === 0 ? (
          <p className="text-sm text-slate-400">No family member receives AI updates for this resident.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {eligible.map(l => (
              <Button key={l.id} size="sm" disabled={busy === l.id} onClick={() => requestDraft(l)}>
                {busy === l.id ? 'Drafting…' : `Draft update for ${name(l.family_user_id)}`}
              </Button>
            ))}
          </div>
        )}
        <details className="text-xs text-slate-500">
          <summary className="cursor-pointer">Demo options</summary>
          <label className="flex items-center gap-2 mt-2">
            Simulate (stub model only):
            <select value={scenario} onChange={e => setScenario(e.target.value)} className="border border-gray-200 rounded px-2 py-1">
              <option value="normal">Normal draft</option>
              <option value="bad_advice">Draft with medicine advice (S8)</option>
              <option value="unsourced">Unsupported statements</option>
              <option value="down">AI service down</option>
              <option value="slow">AI too slow (30 s)</option>
            </select>
          </label>
        </details>
      </div>

      {drafts.length === 0 ? (
        <p className="text-sm text-slate-400 text-center py-6">No drafts yet.</p>
      ) : drafts.map(d => {
        const st = STATUS[d.status] ?? STATUS.requested
        const open = d.status === 'pending_review' || d.status === 'needs_manual'
        return (
          <div key={d.id} className={`card space-y-3 ${open ? 'border-amber-200' : ''}`}>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-medium text-navy">For {name(d.recipient_id)}</span>
              <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${st.cls}`}>{st.label}</span>
              <span className="text-xs text-slate-400 ml-auto">{timeAgo(d.created_at)} · {d.model_version ?? 'no model output'}</span>
            </div>

            {d.text ? (
              <p className="text-sm text-slate-800 bg-gray-50 rounded-btn p-3 whitespace-pre-wrap">{d.text}</p>
            ) : (
              <p className="text-sm text-slate-500 flex items-center gap-2"><FileQuestion size={15} /> {d.reason ?? 'No text yet.'}</p>
            )}

            {d.statements?.length > 0 && !d.checks?.edited && (
              <details className="text-xs text-slate-500">
                <summary className="cursor-pointer">Where each sentence comes from</summary>
                <ul className="mt-2 space-y-1">
                  {d.statements.map((s, i) => (
                    <li key={i}>“{s.text}” — {s.source_ids.length ? s.source_ids.map(id => recordLabel(d, id)).join(', ') : <span className="text-red-600">no source</span>}</li>
                  ))}
                </ul>
              </details>
            )}

            {d.input_payload && (
              <details className="text-xs text-slate-500">
                <summary className="cursor-pointer">What the AI was given ({d.input_payload.records.length} records)</summary>
                <p className="mt-2">
                  Only what {name(d.recipient_id)} is allowed to see from the last 7 days. Private, staff-only and
                  resident-only notes, medicine names and alert messages are never sent.
                </p>
                <ul className="mt-1 space-y-0.5">
                  {d.input_payload.records.map(r => (
                    <li key={r.id}>
                      <span className="font-medium">{r.type.replace('_', ' ')}</span> · {r.date}
                      {(r.status ?? r.value) && ` · ${r.status ?? r.value}${r.meal_slot ? ` (${r.meal_slot})` : ''}`}
                      {r.text && ` · “${r.text}”`}
                    </li>
                  ))}
                </ul>
              </details>
            )}

            {d.checks && Object.keys(d.checks).length > 0 && <CheckList c={d.checks} />}
            {d.status === 'rejected' && d.reason && <p className="text-xs text-red-700">Reason: {d.reason}</p>}
            {d.status === 'approved' && <p className="text-xs text-green-700">Approved by {name(d.reviewer_id)}</p>}

            {open && (
              <div className="flex gap-2 flex-wrap pt-1">
                {d.status === 'pending_review' && (
                  <Button size="sm" leftIcon={<CheckCircle2 size={14} />} disabled={busy === d.id || d.checks?.passes === false}
                    onClick={() => act(d, 'approve')}>Approve and share</Button>
                )}
                <Button size="sm" variant="secondary" leftIcon={<Pencil size={14} />}
                  onClick={() => { setEditing(d); setEditText(d.text ?? ''); setLiveChecks(null) }}>
                  {d.text ? 'Edit' : 'Write update'}
                </Button>
                <Button size="sm" variant="secondary" leftIcon={<XCircle size={14} />}
                  onClick={() => { setRejecting(d); setReason('') }}>Reject</Button>
              </div>
            )}
          </div>
        )
      })}

      <Modal open={!!editing} onClose={() => setEditing(null)} title="Edit the update" size="md">
        {editing && (
          <div className="space-y-3">
            {editing.original_text && editing.original_text !== editText && (
              <p className="text-xs text-slate-500">The AI's original text is kept in the record.</p>
            )}
            <textarea value={editText} onChange={e => setEditText(e.target.value)} rows={6}
              className="w-full rounded-btn border border-gray-200 px-3 py-2 text-sm" aria-label="Update text" />
            {liveChecks && <CheckList c={liveChecks} />}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
              <Button disabled={!editText.trim() || busy === editing.id}
                onClick={async () => { if (await act(editing, 'edit', { text: editText })) setEditing(null) }}>Save</Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!rejecting} onClose={() => setRejecting(null)} title="Reject this draft?" size="sm">
        {rejecting && (
          <div className="space-y-3">
            <label className="block text-sm">
              <span className="text-slate-600">Reason (required)</span>
              <textarea value={reason} onChange={e => setReason(e.target.value)} rows={2}
                className="mt-1 w-full rounded-btn border border-gray-200 px-3 py-2 text-sm" />
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setRejecting(null)}>Cancel</Button>
              <Button variant="danger" disabled={!reason.trim()}
                onClick={async () => { if (await act(rejecting, 'reject', { reason })) setRejecting(null) }}>Reject</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
