// Admin-only change of who decides sharing for a resident (FR-07, item 6).
// The server function set_independence_mode enforces admin-only, requires a
// reason and a document reference, and audits prior and new values. Existing
// family approvals then need the new decision-maker's confirmation.
import React, { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useData } from '../context/DataContext'
import { useError } from '../context/ErrorContext'
import { Modal } from './ui/Modal'
import { Button } from './ui/Button'
import { Input, Textarea } from './ui/Input'

interface Current {
  user_id: string | null; independence_mode: 'independent' | 'represented'
  representative_user_id: string | null; rep_document_ref: string | null
}
const ERRORS: Record<string, string> = {
  REASON_REQUIRED: 'Give the reason for this change.',
  DOCUMENT_REQUIRED: 'Give the document reference (e.g. the POA or court order number).',
  INVALID_REPRESENTATIVE: 'Choose a valid representative (a family member in this organization).',
  PATIENT_HAS_NO_ACCOUNT: 'This resident has no account, so they cannot decide for themselves yet.',
  NO_CHANGE: 'Nothing changed.',
  NOT_ALLOWED: 'Only an admin can change this.',
}

export function DecisionMakerModal({ patientId, patientName, onClose }: {
  patientId: string | null; patientName: string; onClose: () => void
}) {
  const { profiles, getUser } = useData()
  const { toast } = useError()
  const [cur, setCur] = useState<Current | null>(null)
  const [mode, setMode] = useState<'independent' | 'represented'>('independent')
  const [rep, setRep] = useState('')
  const [doc, setDoc] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!patientId) return
    setCur(null); setReason('')
    supabase.from('patients').select('user_id, independence_mode, representative_user_id, rep_document_ref')
      .eq('id', patientId).single().then(({ data }) => {
        if (!data) return
        setCur(data as Current)
        setMode(data.independence_mode); setRep(data.representative_user_id ?? ''); setDoc(data.rep_document_ref ?? '')
      })
  }, [patientId])

  const candidates = profiles.filter(p => p.role === 'family' && p.active !== false)

  const save = async () => {
    if (!patientId) return
    setBusy(true)
    const { data, error } = await supabase.rpc('set_independence_mode', {
      p_patient_id: patientId, p_mode: mode, p_representative_id: mode === 'represented' ? rep || null : null,
      p_document_ref: doc, p_reason: reason })
    setBusy(false)
    if (error || data?.error) { toast(ERRORS[data?.error] ?? 'Could not save the change.', 'error'); return }
    toast(data.links_to_reconfirm > 0
      ? `Saved. ${data.links_to_reconfirm} family member(s) need the new decision-maker to confirm their access.`
      : 'Saved.', 'success')
    onClose()
  }

  return (
    <Modal open={!!patientId} onClose={onClose} title={`Who decides for ${patientName}?`} size="md">
      {!cur ? <p className="text-sm text-slate-400 py-6 text-center">Loading…</p> : (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Now: {cur.independence_mode === 'independent'
              ? `${patientName} decides for themselves.`
              : `${getUser(cur.representative_user_id ?? undefined)?.full_name ?? 'A representative'} decides (${cur.rep_document_ref}).`}
          </p>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-slate-700 mb-1">Change to</legend>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" checked={mode === 'independent'} onChange={() => setMode('independent')} disabled={!cur.user_id} />
              {patientName} decides (independent){!cur.user_id && <span className="text-xs text-slate-400"> · needs a resident account</span>}
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" checked={mode === 'represented'} onChange={() => setMode('represented')} />
              A documented representative decides
            </label>
          </fieldset>
          {mode === 'represented' && (
            <label className="block text-sm">
              <span className="font-medium text-slate-700">Representative</span>
              <select value={rep} onChange={e => setRep(e.target.value)}
                className="mt-1 w-full rounded-btn border border-gray-200 px-3 py-2 text-sm">
                <option value="">Choose a family member…</option>
                {candidates.map(p => <option key={p.id} value={p.id}>{p.full_name} ({p.email})</option>)}
              </select>
            </label>
          )}
          <Input label="Document reference" value={doc} onChange={e => setDoc(e.target.value)} placeholder="e.g. POA-2026-014" />
          <Textarea label="Reason for the change" value={reason} onChange={e => setReason(e.target.value)} rows={2} />
          <p className="text-xs text-slate-500">
            This is recorded in the audit log. Family access approved by the previous decision-maker is paused until the new one confirms it.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button onClick={save} disabled={busy || !reason.trim() || !doc.trim() || (mode === 'represented' && !rep)}>Save change</Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
