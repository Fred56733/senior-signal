// AI Care Briefing for staff (owner's spec "7. AI Care Briefing", 2026-12-06).
// Three things, kept visibly apart:
//   • Patterns — found by fixed rules in the database. Not AI.
//   • Briefing — an AI draft of the last 7 days, built only from what YOU may see.
//                Every sentence cites its records. A sentence with prohibited
//                content (diagnosis, medicine advice…) is held back: you see its
//                label, never its text. Only you see your briefing.
//   • Records  — the plain records of the last 7 days, always shown, so the page
//                works fully without the AI.
// "Turn into a family update" starts a NEW family draft from the records the
// resident approved for that person; it goes to the Family Updates review.
import React, { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Sparkles, ListChecks, ChevronDown, ChevronUp, CheckCircle2, Flag, RefreshCw, FileQuestion, Info, ShieldAlert, Send, ClipboardList } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useData } from '../../context/DataContext'
import { useError } from '../../context/ErrorContext'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { EmptyState } from '../../components/ui/EmptyState'
import { timeAgo } from '../../utils/helpers'

interface CareFlag { code: string; label: string; count: number; source_ids: string[] }
interface InputRecord {
  id: string; type: string; date: string; status?: string; value?: string; mood?: string; time?: string
  kind?: string; meal?: string; severity?: string; escalated?: boolean; title?: string; text?: string; visibility?: string; late?: boolean
}
interface Statement { text: string | null; held_back: boolean; categories?: string[]; source_ids: string[] }
interface Summary {
  id: string; status: string; created_at: string; model_version: string | null
  reviewer_id: string | null; reviewed_at: string | null; reason: string | null
  held_back: number; statements: Statement[]; records: InputRecord[]
}
interface FamilyLink { link_id: string; name: string; relationship: string | null }
interface ResidentInsights {
  patient_id: string; first_name: string; last_name: string; flags: CareFlag[]; summary: Summary | null
  records?: InputRecord[]; family?: FamilyLink[]
}

const ERRORS: Record<string, string> = {
  NOT_ALLOWED: 'You can only see briefings for residents you care for.',
  NOT_IN_SCOPE: 'You can only see briefings for residents you care for.',
  DRAFT_IN_PROGRESS: 'A draft is already being written or waiting for review.',
  REASON_REQUIRED: 'Say what is wrong with the briefing.',
  INVALID_TRANSITION: 'This briefing was already reviewed.',
  NOT_SHARED: 'This person is not approved for written updates.',
  DRAFTING_PAUSED: 'AI family updates are paused by the weekly stop rule. An admin can turn them back on.',
  INVALID_BRIEFING: 'Write a new briefing first.',
}
const CATEGORY_LABEL: Record<string, string> = {
  diagnosis: 'a diagnosis', medication_advice: 'medicine or dose advice', treatment_recommendation: 'treatment advice',
  capacity_judgment: 'a judgment about capacity', alarming_language: 'alarming words', organization_term: 'a blocked term',
}
const heldLabel = (cats?: string[]) => {
  const parts = (cats ?? []).map(c => CATEGORY_LABEL[c] ?? c)
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0]
  return `Held back: ${list ?? 'failed the content check'}`
}

const words = (s?: string) => (s ?? '').replace(/_/g, ' ')
function recordLabel(r: InputRecord | undefined) {
  if (!r) return 'record'
  switch (r.type) {
    case 'check_in': return `Check-in · ${r.date} · ${words(r.status)}${r.mood ? `, mood ${words(r.mood)}` : ''}${r.time ? ` at ${r.time}` : ''}${r.late ? ' (late)' : ''}`
    case 'alert': return `${words(r.kind)} alert · ${r.date} · ${words(r.status)}${r.escalated ? ', escalated' : ''}`
    case 'appointment': return `Appointment · ${r.date} · ${r.title}`
    case 'note': return `Note · ${r.date} · ${(r.text ?? '').slice(0, 80)}${(r.text ?? '').length > 80 ? '…' : ''}`
    default: return `${words(r.type)} · ${r.date} · ${words(r.value)}${r.meal ? ` (${r.meal})` : ''}`
  }
}

export default function Insights() {
  const navigate = useNavigate()
  const { getUser } = useData()
  const { toast } = useError()
  const [rows, setRows] = useState<ResidentInsights[] | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [scenario, setScenario] = useState('normal')
  const [flagging, setFlagging] = useState<Summary | null>(null)
  const [reason, setReason] = useState('')

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_care_insights_overview')
    if (error || data?.error) { toast('Could not load briefings.', 'error'); setRows([]); return }
    setRows(data as ResidentInsights[])
  }, [toast])
  useEffect(() => { load() }, [load])

  // The overview has no records or family list; the full read happens when a resident is opened.
  const refreshOne = useCallback(async (patientId: string) => {
    const { data } = await supabase.rpc('get_care_insights', { p_patient_id: patientId })
    if (data && !data.error) setRows(rs => rs?.map(r => r.patient_id === patientId ? data as ResidentInsights : r) ?? rs)
  }, [])
  useEffect(() => { if (open) refreshOne(open) }, [open, refreshOne])

  const writeBriefing = async (r: ResidentInsights) => {
    setBusy(r.patient_id)
    const { data, error } = await supabase.functions.invoke('ai-draft', {
      body: { purpose: 'care_summary', patient_id: r.patient_id, stub_scenario: scenario },
    })
    setBusy(null)
    if (error) { toast('The AI service could not be reached. The records below are still up to date.', 'error'); return }
    if (data?.status === 'refused') { toast(ERRORS[data.error] ?? 'Could not write a briefing.', 'error'); return }
    toast(data.status === 'pending_review'
      ? `Briefing ready for ${r.first_name}. Check it against the records.`
      : `The AI could not write a usable briefing for ${r.first_name}. The patterns and records are still shown.`,
      data.status === 'pending_review' ? 'success' : 'info')
    refreshOne(r.patient_id)
  }

  const toFamily = async (r: ResidentInsights, s: Summary, f: FamilyLink) => {
    setBusy(f.link_id)
    const { data, error } = await supabase.functions.invoke('ai-draft', {
      body: { purpose: 'family_update', link_id: f.link_id, based_on: s.id, stub_scenario: 'normal' },
    })
    setBusy(null)
    if (error) { toast('The AI service could not be reached.', 'error'); return }
    if (data?.status === 'refused') { toast(ERRORS[data.error] ?? 'Could not start a family update.', 'error'); return }
    toast(data.status === 'pending_review'
      ? `Family update for ${f.name} is ready for your review.`
      : `The AI could not write it. Please write ${f.name}'s update by hand.`,
      data.status === 'pending_review' ? 'success' : 'info')
    openRecord(r.patient_id, 'updates')
  }

  const review = async (s: Summary, patientId: string, action: 'confirm' | 'flag', why?: string) => {
    setBusy(s.id)
    const { data, error } = await supabase.rpc('review_care_summary', { p_draft_id: s.id, p_action: action, p_reason: why ?? null })
    setBusy(null)
    if (error || data?.error) { toast(ERRORS[data?.error] ?? 'That did not work.', 'error'); return false }
    toast(action === 'confirm' ? 'Marked as checked.' : 'Thanks. The briefing is marked as wrong.', 'success')
    refreshOne(patientId)
    return true
  }

  const name = (id: string | null) => getUser(id ?? undefined)?.full_name ?? 'you'
  // Only the record id goes in the URL (NFR-02).
  const openRecord = (patientId: string, tab?: string) =>
    navigate(`/caretaker/patients/${patientId}${tab ? `?tab=${tab}` : ''}`)

  return (
    <div className="page space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-navy flex items-center gap-2"><Sparkles size={22} className="text-brand-600" /> AI Care Briefing</h1>
        <p className="text-sm text-slate-500">The last 7 days for the residents you care for: patterns, a short AI briefing, and the records behind them.</p>
      </div>

      <div className="card flex gap-3 text-xs text-slate-600">
        <Info size={16} className="text-brand-600 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p><strong>Patterns</strong> are found by fixed rules (for example, two or more missed check-ins in a week). They are not AI.</p>
          <p><strong>Briefings</strong> are written by AI only from records you are allowed to see, never from private notes. Every sentence shows its records. A sentence with a diagnosis, medicine advice or similar is held back and shown only as a label. Only you see your briefing. Check the records before you act.</p>
        </div>
      </div>

      {rows === null ? (
        <p className="text-sm text-slate-400 text-center py-10">Loading…</p>
      ) : rows.length === 0 ? (
        <EmptyState icon={<Sparkles size={24} />} title="No residents to show" description="Briefings appear for the residents you care for." />
      ) : (
        <div className="space-y-3">
          {rows.map(r => {
            const isOpen = open === r.patient_id
            const s = r.summary
            const recById = new Map([...(s?.records ?? []), ...(r.records ?? [])].map(x => [x.id, x]))
            const usable = s && ['pending_review', 'approved'].includes(s.status)
            return (
              <div key={r.patient_id} className={`card ${r.flags.length ? 'border-amber-200' : ''}`}>
                <button className="w-full flex items-center gap-3 text-left" onClick={() => setOpen(isOpen ? null : r.patient_id)}
                  aria-expanded={isOpen}>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-navy">{r.first_name} {r.last_name}</p>
                    <p className="text-xs text-slate-500">
                      {r.flags.length ? `${r.flags.length} pattern${r.flags.length > 1 ? 's' : ''} to look at` : 'No patterns found'}
                      {s?.status === 'pending_review' && ' · briefing not yet checked'}
                      {s?.status === 'approved' && ` · briefing checked ${timeAgo(s.reviewed_at ?? s.created_at)}`}
                    </p>
                  </div>
                  {r.flags.length > 0 && (
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">{r.flags.length}</span>
                  )}
                  {isOpen ? <ChevronUp size={18} className="text-slate-400" /> : <ChevronDown size={18} className="text-slate-400" />}
                </button>

                {isOpen && (
                  <div className="mt-4 space-y-4">
                    <section>
                      <h3 className="text-sm font-semibold text-navy flex items-center gap-1.5 mb-2"><ListChecks size={15} /> Patterns (fixed rules)</h3>
                      {r.flags.length === 0 ? (
                        <p className="text-sm text-slate-500">Nothing stands out in the last 7 days.</p>
                      ) : (
                        <ul className="space-y-1.5">
                          {r.flags.map(f => (
                            <li key={f.code} className="text-sm text-slate-800 bg-amber-50 rounded-btn px-3 py-2">
                              {f.label} <span className="text-xs text-slate-500">· based on {f.source_ids.length} record{f.source_ids.length !== 1 ? 's' : ''}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>

                    <section className="space-y-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-semibold text-navy flex items-center gap-1.5"><Sparkles size={15} /> AI briefing</h3>
                        {s && <span className="text-xs text-slate-400">{timeAgo(s.created_at)} · {s.model_version ?? 'no model output'}</span>}
                        <Button size="sm" variant="secondary" className="ml-auto" leftIcon={<RefreshCw size={14} />}
                          disabled={busy === r.patient_id} onClick={() => writeBriefing(r)}>
                          {busy === r.patient_id ? 'Writing…' : s ? 'Write a new briefing' : 'Write a briefing'}
                        </Button>
                      </div>

                      {!s ? (
                        <p className="text-sm text-slate-500">No briefing yet.</p>
                      ) : s.status === 'requested' ? (
                        <p className="text-sm text-slate-500">Writing…</p>
                      ) : s.status === 'needs_manual' ? (
                        <p className="text-sm text-slate-600 flex items-start gap-2">
                          <FileQuestion size={15} className="mt-0.5 shrink-0" />
                          <span>No briefing this time: {s.reason ?? 'the AI could not write one'}. The records below are complete.</span>
                        </p>
                      ) : (
                        <>
                          <ul className="space-y-2">
                            {s.statements.map((st, i) => st.held_back ? (
                              <li key={i} className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-btn px-3 py-2 flex items-start gap-2">
                                <ShieldAlert size={15} className="mt-0.5 shrink-0" />
                                <span>{heldLabel(st.categories)}. <span className="text-xs text-amber-800">The AI wrote something it must not say, so it is not shown. Check the records yourself.</span></span>
                              </li>
                            ) : (
                              <li key={i} className="text-sm text-slate-800 bg-gray-50 rounded-btn px-3 py-2">
                                {st.text}
                                <details className="text-xs text-slate-500 mt-1">
                                  <summary className="cursor-pointer">Sources ({st.source_ids.length})</summary>
                                  <ul className="mt-1 space-y-0.5">
                                    {st.source_ids.map(id => <li key={id}>{recordLabel(recById.get(id))}</li>)}
                                  </ul>
                                </details>
                              </li>
                            ))}
                          </ul>
                          {s.status === 'approved' && <p className="text-xs text-green-700">Checked by {name(s.reviewer_id)}.</p>}
                          {s.status === 'rejected' && <p className="text-xs text-red-700">Marked as wrong by {name(s.reviewer_id)}: {s.reason}</p>}
                          {s.status === 'pending_review' && (
                            <div className="flex gap-2 flex-wrap">
                              <Button size="sm" leftIcon={<CheckCircle2 size={14} />} disabled={busy === s.id}
                                onClick={() => review(s, r.patient_id, 'confirm')}>Looks right</Button>
                              <Button size="sm" variant="secondary" leftIcon={<Flag size={14} />}
                                onClick={() => { setFlagging(s); setReason('') }}>Something is wrong</Button>
                            </div>
                          )}
                        </>
                      )}

                      {usable && (r.family?.length ?? 0) > 0 && (
                        <div className="border-t border-gray-100 pt-3 space-y-1.5">
                          <p className="text-xs text-slate-500">
                            Turn this into a family update. The AI writes a new draft from only what {r.first_name} shares with that person, never from this briefing. You review it before anything is sent.
                          </p>
                          <div className="flex gap-2 flex-wrap">
                            {r.family!.map(f => (
                              <Button key={f.link_id} size="sm" variant="secondary" leftIcon={<Send size={14} />}
                                disabled={busy === f.link_id} onClick={() => toFamily(r, s!, f)}>
                                {busy === f.link_id ? 'Drafting…' : `Family update for ${f.name}${f.relationship ? ` (${f.relationship})` : ''}`}
                              </Button>
                            ))}
                          </div>
                        </div>
                      )}
                    </section>

                    <section>
                      <details>
                        <summary className="text-sm font-semibold text-navy cursor-pointer flex items-center gap-1.5">
                          <ClipboardList size={15} /> Records from the last 7 days ({r.records?.length ?? '…'})
                        </summary>
                        {r.records === undefined ? (
                          <p className="text-xs text-slate-400 mt-2">Loading…</p>
                        ) : r.records.length === 0 ? (
                          <p className="text-xs text-slate-500 mt-2">No records in the last 7 days.</p>
                        ) : (
                          <ul className="mt-2 space-y-0.5 text-xs text-slate-600">
                            {r.records.map(x => <li key={x.id}>{recordLabel(x)}</li>)}
                          </ul>
                        )}
                      </details>
                    </section>

                    <div className="flex gap-2 text-xs">
                      <button className="text-brand-600 hover:underline" onClick={() => openRecord(r.patient_id)}>
                        Open {r.first_name}'s record
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      <details className="text-xs text-slate-500">
        <summary className="cursor-pointer">Demo options</summary>
        <label className="flex items-center gap-2 mt-2">
          Simulate (stub model only):
          <select value={scenario} onChange={e => setScenario(e.target.value)} className="border border-gray-200 rounded px-2 py-1">
            <option value="normal">Normal briefing</option>
            <option value="bad_advice">Briefing with medicine advice (line held back)</option>
            <option value="unsourced">Unsupported statements</option>
            <option value="down">AI service down</option>
            <option value="slow">AI too slow (30 s)</option>
          </select>
        </label>
        <p className="mt-1">These options do nothing when the server uses Claude.</p>
      </details>

      <Modal open={!!flagging} onClose={() => setFlagging(null)} title="What is wrong with this briefing?" size="sm">
        {flagging && (
          <div className="space-y-3">
            <label className="block text-sm">
              <span className="text-slate-600">Reason (required)</span>
              <textarea value={reason} onChange={e => setReason(e.target.value)} rows={2}
                className="mt-1 w-full rounded-btn border border-gray-200 px-3 py-2 text-sm" />
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setFlagging(null)}>Cancel</Button>
              <Button disabled={!reason.trim() || busy === flagging.id}
                onClick={async () => {
                  const pid = rows?.find(x => x.summary?.id === flagging.id)?.patient_id
                  if (pid && await review(flagging, pid, 'flag', reason)) setFlagging(null)
                }}>Mark as wrong</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
