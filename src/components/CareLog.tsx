// Caretaker care log (FR-11, item 4): meals, medications and on/off-site.
// Entries are append-only; a later entry supersedes an earlier one for the
// same meal, medication or location. A refused or missed medication is turned
// into a nurse alert by the database trigger private.on_care_status_entry
// (rule R4), not by this screen, so the alert cannot be skipped by the client.
import React, { useCallback, useEffect, useState } from 'react'
import { Utensils, Pill, MapPin, AlertTriangle } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { localDate, localTime, ORG_TIMEZONE } from '../lib/mappers'
import { useAuth } from '../context/AuthContext'
import { useData } from '../context/DataContext'
import { useError } from '../context/ErrorContext'
import { Button } from './ui/Button'
import { Modal } from './ui/Modal'

interface Medication {
  id: string; name: string; dose_text: string | null
  schedule_label: string | null; scheduled_time: string | null
}
interface Entry {
  id: string; kind: 'meal' | 'medication' | 'location'; value: string
  meal_slot: string | null; medication_id: string | null
  observed_at: string; notes: string | null; created_by: string | null
}

const MEAL_SLOTS = ['breakfast', 'lunch', 'dinner'] as const
const MEAL_VALUES = [
  { value: 'eaten', label: 'Eaten' }, { value: 'partly', label: 'Partly' }, { value: 'skipped', label: 'Skipped' },
]
const MED_VALUES = [
  { value: 'given', label: 'Given' }, { value: 'refused', label: 'Refused' }, { value: 'missed', label: 'Missed' },
]
const LOCATION_LABEL: Record<string, string> = { on_site: 'On site', signed_out: 'Signed out', returned: 'Returned' }
const VALUE_LABEL: Record<string, string> = {
  eaten: 'Eaten', partly: 'Partly eaten', skipped: 'Skipped',
  given: 'Given', refused: 'Refused', missed: 'Missed', ...LOCATION_LABEL,
}

type Pending = { kind: Entry['kind']; value: string; meal_slot?: string; medication_id?: string; label: string }

export function CareLog({ patientId }: { patientId: string }) {
  const { user } = useAuth()
  const { getUser } = useData()
  const { toast } = useError()
  const [meds, setMeds] = useState<Medication[]>([])
  const [entries, setEntries] = useState<Entry[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [confirm, setConfirm] = useState<Pending | null>(null)
  const [confirmNote, setConfirmNote] = useState('')

  // Admins and assigned caretakers record; the nurse role reads only (care_status_insert policy).
  const canRecord = user?.role === 'admin' || user?.role === 'caretaker'

  const load = useCallback(async () => {
    const since = new Date(Date.now() - 36 * 3600_000).toISOString()
    const [m, e] = await Promise.all([
      supabase.from('medications').select('id, name, dose_text, schedule_label, scheduled_time')
        .eq('patient_id', patientId).eq('active', true).order('scheduled_time'),
      supabase.from('care_status_entries')
        .select('id, kind, value, meal_slot, medication_id, observed_at, notes, created_by')
        .eq('patient_id', patientId).gte('observed_at', since).order('observed_at', { ascending: false }),
    ])
    if (m.error || e.error) toast('Could not load the care log.', 'error')
    setMeds((m.data ?? []) as Medication[])
    setEntries((e.data ?? []) as Entry[])
    setLoading(false)
  }, [patientId, toast])

  useEffect(() => {
    load()
    const channel = supabase
      .channel(`care-log-${patientId}`)
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'care_status_entries', filter: `patient_id=eq.${patientId}` },
        () => load())
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [patientId, load])

  const today = localDate()
  const todays = entries.filter(e => localDate(e.observed_at) === today)
  const latestMeal = (slot: string) => todays.find(e => e.kind === 'meal' && e.meal_slot === slot)
  const latestMed = (id: string) => todays.find(e => e.kind === 'medication' && e.medication_id === id)
  const latestLocation = entries.find(e => e.kind === 'location')
  const offSite = latestLocation?.value === 'signed_out'

  const record = async (p: Pending, notes?: string) => {
    if (!user) return
    setSaving(true)
    const { error } = await supabase.from('care_status_entries').insert({
      patient_id: patientId, kind: p.kind, value: p.value,
      meal_slot: p.meal_slot ?? null, medication_id: p.medication_id ?? null,
      notes: notes?.trim() || null, created_by: user.id,
    })
    setSaving(false)
    if (error) { toast('Could not save. You may not be assigned to this patient.', 'error'); return }
    toast(
      p.value === 'refused' || p.value === 'missed'
        ? `${p.label} recorded. The nurse has been alerted.`
        : `${p.label} recorded.`,
      p.value === 'refused' || p.value === 'missed' ? 'info' : 'success',
    )
    load()
  }

  // Refused or missed raises a nurse alert, so ask before saving (prevents a mis-tap alert).
  const onMed = (m: Medication, value: string) => {
    const p: Pending = { kind: 'medication', value, medication_id: m.id, label: `${m.name}: ${VALUE_LABEL[value]}` }
    if (value === 'given') record(p)
    else { setConfirmNote(''); setConfirm(p) }
  }

  const who = (id: string | null) => getUser(id ?? undefined)?.full_name.split(' ')[0] ?? 'Staff'
  const stamp = (e?: Entry) => (e ? `${localTime(e.observed_at)} · ${who(e.created_by)}` : 'Not recorded')

  const choice = (selected: boolean, warn = false) =>
    `px-3 py-2 min-h-[44px] rounded-btn text-sm font-medium border transition-colors disabled:opacity-50 ${
      selected
        ? warn ? 'bg-red-600 border-red-600 text-white' : 'bg-brand-600 border-brand-600 text-white'
        : 'bg-white border-gray-200 text-slate-700 hover:bg-gray-50'
    }`

  if (loading) return <div className="card py-10 text-center text-sm text-slate-400">Loading care log…</div>

  return (
    <div className="space-y-5">
      {!canRecord && (
        <p className="text-sm text-slate-500">You can view this log. Assigned caretakers record entries.</p>
      )}

      {/* Location */}
      <div className="card">
        <div className="flex items-center gap-2 mb-3">
          <MapPin size={16} className="text-brand-600" />
          <h3 className="font-semibold text-navy">Location</h3>
          <span className={`ml-auto text-xs font-semibold px-2 py-0.5 rounded-full ${
            offSite ? 'bg-amber-100 text-amber-700' : 'bg-green-100 text-green-700'}`}>
            {offSite ? 'Off site' : 'On site'}
          </span>
        </div>
        <p className="text-xs text-slate-500 mb-3">
          Last change: {latestLocation ? `${LOCATION_LABEL[latestLocation.value]} · ${formatWhen(latestLocation.observed_at)} · ${who(latestLocation.created_by)}` : 'none recorded'}
        </p>
        {canRecord && (
          <div className="flex gap-2 flex-wrap">
            <button className={choice(false)} disabled={saving || offSite}
              onClick={() => record({ kind: 'location', value: 'signed_out', label: 'Signed out' })}>Sign out</button>
            <button className={choice(false)} disabled={saving || !offSite}
              onClick={() => record({ kind: 'location', value: 'returned', label: 'Returned' })}>Mark returned</button>
          </div>
        )}
      </div>

      {/* Meals */}
      <div className="card">
        <div className="flex items-center gap-2 mb-3">
          <Utensils size={16} className="text-brand-600" />
          <h3 className="font-semibold text-navy">Meals today</h3>
        </div>
        <div className="divide-y divide-gray-50">
          {MEAL_SLOTS.map(slot => {
            const cur = latestMeal(slot)
            return (
              <div key={slot} className="flex items-center gap-3 py-2.5 flex-wrap">
                <div className="w-28">
                  <p className="text-sm font-medium text-navy capitalize">{slot}</p>
                  <p className="text-xs text-slate-400">{stamp(cur)}</p>
                </div>
                {canRecord ? (
                  <div className="flex gap-2 flex-wrap" role="group" aria-label={`${slot} intake`}>
                    {MEAL_VALUES.map(v => (
                      <button key={v.value} className={choice(cur?.value === v.value)} disabled={saving}
                        aria-pressed={cur?.value === v.value}
                        onClick={() => record({ kind: 'meal', value: v.value, meal_slot: slot, label: `${cap(slot)}: ${v.label}` })}>
                        {v.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="text-sm text-slate-600">{cur ? VALUE_LABEL[cur.value] : '—'}</span>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Medications */}
      <div className="card">
        <div className="flex items-center gap-2 mb-1">
          <Pill size={16} className="text-brand-600" />
          <h3 className="font-semibold text-navy">Medications today</h3>
        </div>
        <p className="text-xs text-slate-500 mb-3">Refused or missed alerts the nurse right away.</p>
        {meds.length === 0 ? (
          <p className="text-sm text-slate-400 py-2">No scheduled medications.</p>
        ) : (
          <div className="divide-y divide-gray-50">
            {meds.map(m => {
              const cur = latestMed(m.id)
              return (
                <div key={m.id} className="flex items-center gap-3 py-2.5 flex-wrap">
                  <div className="min-w-[10rem] flex-1">
                    <p className="text-sm font-medium text-navy">
                      {m.name}
                      {m.scheduled_time && <span className="text-slate-400 font-normal"> · {m.scheduled_time.slice(0, 5)}</span>}
                    </p>
                    <p className="text-xs text-slate-400">{stamp(cur)}</p>
                  </div>
                  {canRecord ? (
                    <div className="flex gap-2 flex-wrap" role="group" aria-label={`${m.name} status`}>
                      {MED_VALUES.map(v => (
                        <button key={v.value} className={choice(cur?.value === v.value, v.value !== 'given')} disabled={saving}
                          aria-pressed={cur?.value === v.value} onClick={() => onMed(m, v.value)}>
                          {v.label}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span className={`text-sm ${cur && cur.value !== 'given' ? 'text-red-600 font-medium' : 'text-slate-600'}`}>
                      {cur ? VALUE_LABEL[cur.value] : '—'}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Recent entries */}
      <div className="card">
        <h3 className="font-semibold text-navy mb-3">Recent entries</h3>
        {entries.length === 0 ? (
          <p className="text-sm text-slate-400">Nothing recorded in the last 36 hours.</p>
        ) : (
          <ul className="space-y-2">
            {entries.slice(0, 12).map(e => {
              const med = meds.find(m => m.id === e.medication_id)
              const what = e.kind === 'meal' ? cap(e.meal_slot ?? 'meal')
                : e.kind === 'medication' ? med?.name ?? 'Medication' : 'Location'
              const warn = e.kind === 'medication' && e.value !== 'given'
              return (
                <li key={e.id} className="flex items-start gap-2 text-sm">
                  <span className="text-xs text-slate-400 w-28 flex-shrink-0 pt-0.5">{formatWhen(e.observed_at)}</span>
                  <span className={warn ? 'text-red-600 font-medium' : 'text-navy'}>
                    {what}: {VALUE_LABEL[e.value] ?? e.value}
                  </span>
                  <span className="text-xs text-slate-400 ml-auto">{who(e.created_by)}</span>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <Modal open={!!confirm} onClose={() => setConfirm(null)} title="Record and alert the nurse?" size="sm">
        {confirm && (
          <div className="space-y-4">
            <div className="flex items-start gap-2 p-3 rounded-btn bg-red-50 text-sm text-red-800">
              <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
              <p><strong>{confirm.label}</strong>. This creates a high-priority alert for the nurse.</p>
            </div>
            <label className="block text-sm">
              <span className="text-slate-600">What happened? (optional)</span>
              <textarea value={confirmNote} onChange={e => setConfirmNote(e.target.value)} rows={2}
                className="mt-1 w-full rounded-btn border border-gray-200 px-3 py-2 text-sm" />
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setConfirm(null)}>Cancel</Button>
              <Button variant="danger" disabled={saving}
                onClick={async () => { const p = confirm; setConfirm(null); await record(p, confirmNote) }}>
                Record {VALUE_LABEL[confirm.value].toLowerCase()}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
function formatWhen(iso: string) {
  if (localDate(iso) === localDate()) return `Today ${localTime(iso)}`
  const day = new Intl.DateTimeFormat('en-US', { timeZone: ORG_TIMEZONE, weekday: 'short' }).format(new Date(iso))
  return `${day} ${localTime(iso)}`
}
