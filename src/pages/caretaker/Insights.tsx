// AI Care Insights for staff (scope change 2026-12-05, see docs/BUILD-LOG.md).
// Two different things, kept visibly apart:
//   • Patterns — found by fixed rules in the database. Not AI.
//   • Summary  — an AI draft of the last two weeks. Every sentence cites the
//                records it comes from; text that fails the source check or the
//                content screen is never shown. Staff mark it "looks right" or
//                flag it as wrong.
// Everything is read through logged database functions; who sees what is
// decided by the database (assigned caretaker, admin, nurse), not by this page.
import React, { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Sparkles, ListChecks, ChevronDown, ChevronUp, CheckCircle2, Flag, RefreshCw, FileQuestion, Info } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useData } from '../../context/DataContext'
import { useError } from '../../context/ErrorContext'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { EmptyState } from '../../components/ui/EmptyState'
import { timeAgo } from '../../utils/helpers'

interface CareFlag { code: string; label: string; count: number; source_ids: string[] }
interface InputRecord { id: string; type: string; date: string; status?: string; value?: string; mood?: string; time?: string; kind?: string; meal?: string }
interface Summary {
  id: string; status: string; created_at: string; model_version: string | null
  reviewer_id: string | null; reviewed_at: string | null; reason: string | null
  statements: { text: string; source_ids: string[] }[]; problem_categories: string[] | null; records: InputRecord[]
}
interface ResidentInsights { patient_id: string; first_name: string; last_name: string; flags: CareFlag[]; summary: Summary | null }

const ERRORS: Record<string, string> = {
  NOT_ALLOWED: 'You can only see insights for residents you care for.',
  NOT_IN_SCOPE: 'You can only see insights for residents you care for.',
  DRAFT_IN_PROGRESS: 'A summary is already being written. Try again in a moment.',
  REASON_REQUIRED: 'Say what is wrong with the summary.',
  INVALID_TRANSITION: 'This summary was already reviewed.',
}
const CATEGORY_LABEL: Record<string, string> = {
  diagnosis: 'a diagnosis', medication_advice: 'medicine advice', treatment_recommendation: 'treatment advice',
  capacity_judgment: 'a judgment about capacity', alarming_language: 'alarming words', organization_term: 'a blocked term',
}

function recordLabel(r: InputRecord | undefined) {
  if (!r) return 'record'
  const what = r.type === 'alert' ? `${r.kind} alert` : r.type.replace('_', ' ')
  const detail = r.status ?? r.value
  return `${what} · ${r.date}${detail ? ` · ${detail.replace('_', ' ')}` : ''}${r.meal ? ` (${r.meal})` : ''}${r.time ? ` at ${r.time}` : ''}`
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
    if (error || data?.error) { toast('Could not load insights.', 'error'); setRows([]); return }
    setRows(data as ResidentInsights[])
  }, [toast])
  useEffect(() => { load() }, [load])

  const refreshOne = async (patientId: string) => {
    const { data } = await supabase.rpc('get_care_insights', { p_patient_id: patientId })
    if (data && !data.error) setRows(rs => rs?.map(r => r.patient_id === patientId ? data as ResidentInsights : r) ?? rs)
  }

  const writeSummary = async (r: ResidentInsights) => {
    setBusy(r.patient_id)
    const { data, error } = await supabase.functions.invoke('care-summary', {
      body: { patient_id: r.patient_id, stub_scenario: scenario },
    })
    setBusy(null)
    if (error) { toast('The summary service could not be reached.', 'error'); return }
    if (data?.error) { toast(ERRORS[data.error] ?? 'Could not write a summary.', 'error'); return }
    toast(data.status === 'pending_review'
      ? `Summary ready for ${r.first_name}. Check it against the records.`
      : `The AI could not write a usable summary for ${r.first_name}. The patterns are still shown.`,
      data.status === 'pending_review' ? 'success' : 'info')
    refreshOne(r.patient_id)
  }

  const review = async (s: Summary, patientId: string, action: 'confirm' | 'flag', why?: string) => {
    setBusy(s.id)
    const { data, error } = await supabase.rpc('review_care_summary', { p_draft_id: s.id, p_action: action, p_reason: why ?? null })
    setBusy(null)
    if (error || data?.error) { toast(ERRORS[data?.error] ?? 'That did not work.', 'error'); return false }
    toast(action === 'confirm' ? 'Marked as checked.' : 'Thanks. The summary is marked as wrong.', 'success')
    refreshOne(patientId)
    return true
  }

  const name = (id: string | null) => getUser(id ?? undefined)?.full_name ?? 'a staff member'

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-navy flex items-center gap-2"><Sparkles size={22} className="text-brand-600" /> AI Care Insights</h1>
        <p className="text-sm text-slate-500">Patterns from the last 7 days, and short AI summaries of the last two weeks, for the residents you care for.</p>
      </div>

      <div className="card flex gap-3 text-xs text-slate-600">
        <Info size={16} className="text-brand-600 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p><strong>Patterns</strong> are found by fixed rules (for example, two or more missed check-ins in a week). They are not AI.</p>
          <p><strong>Summaries</strong> are written by AI from check-ins, meals, medicine records and help requests only. Every sentence shows the records it comes from. The AI never sees notes, and it never gives medical advice. Check the records before you act.</p>
        </div>
      </div>

      {rows === null ? (
        <p className="text-sm text-slate-400 text-center py-10">Loading…</p>
      ) : rows.length === 0 ? (
        <EmptyState icon={<Sparkles size={24} />} title="No residents to show" description="Insights appear for the residents assigned to you." />
      ) : (
        <div className="space-y-3">
          {rows.map(r => {
            const isOpen = open === r.patient_id
            const s = r.summary
            const recById = new Map((s?.records ?? []).map(x => [x.id, x]))
            return (
              <div key={r.patient_id} className={`card ${r.flags.length ? 'border-amber-200' : ''}`}>
                <button className="w-full flex items-center gap-3 text-left" onClick={() => setOpen(isOpen ? null : r.patient_id)}
                  aria-expanded={isOpen}>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-navy">{r.first_name} {r.last_name}</p>
                    <p className="text-xs text-slate-500">
                      {r.flags.length ? `${r.flags.length} pattern${r.flags.length > 1 ? 's' : ''} to look at` : 'No patterns found'}
                      {s?.status === 'pending_review' && ' · summary not yet checked'}
                      {s?.status === 'approved' && ` · summary checked ${timeAgo(s.reviewed_at ?? s.created_at)}`}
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
                        <h3 className="text-sm font-semibold text-navy flex items-center gap-1.5"><Sparkles size={15} /> AI summary</h3>
                        {s && <span className="text-xs text-slate-400">{timeAgo(s.created_at)} · {s.model_version ?? 'no model output'}</span>}
                        <Button size="sm" variant="secondary" className="ml-auto" leftIcon={<RefreshCw size={14} />}
                          disabled={busy === r.patient_id} onClick={() => writeSummary(r)}>
                          {busy === r.patient_id ? 'Writing…' : s ? 'Write a new summary' : 'Write a summary'}
                        </Button>
                      </div>

                      {!s ? (
                        <p className="text-sm text-slate-500">No summary yet.</p>
                      ) : s.status === 'requested' ? (
                        <p className="text-sm text-slate-500">Writing…</p>
                      ) : s.status === 'needs_manual' ? (
                        <p className="text-sm text-slate-600 flex items-start gap-2">
                          <FileQuestion size={15} className="mt-0.5 shrink-0" />
                          <span>
                            No summary this time: {s.reason ?? 'the AI could not write one'}.
                            {s.problem_categories && s.problem_categories.length > 0 &&
                              ` The AI's text included ${s.problem_categories.map(c => CATEGORY_LABEL[c] ?? c).join(' and ')}, so it is not shown.`}
                          </span>
                        </p>
                      ) : (
                        <>
                          <ul className="space-y-2">
                            {s.statements.map((st, i) => (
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
                          {s.status === 'rejected' && <p className="text-xs text-red-700">Flagged as wrong by {name(s.reviewer_id)}: {s.reason}</p>}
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
                    </section>

                    <div className="flex gap-2 text-xs">
                      <button className="text-brand-600 hover:underline" onClick={() => navigate(`/caretaker/patients/${r.patient_id}`)}>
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
            <option value="normal">Normal summary</option>
            <option value="bad_advice">Summary with medicine advice (blocked)</option>
            <option value="bad_advice_once">Medicine advice, fixed on retry</option>
            <option value="unsourced">Unsupported statements</option>
            <option value="down">AI service down</option>
            <option value="slow">AI too slow (30 s)</option>
          </select>
        </label>
        <p className="mt-1">These options do nothing when the server uses Claude.</p>
      </details>

      <Modal open={!!flagging} onClose={() => setFlagging(null)} title="What is wrong with this summary?" size="sm">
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
