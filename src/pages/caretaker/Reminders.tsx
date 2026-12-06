import React, { useState } from 'react'
import { Plus, Clock, Trash2 } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { localDate } from '../../lib/mappers'
import { useError } from '../../context/ErrorContext'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { Input, Textarea } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { EmptyState } from '../../components/ui/EmptyState'
import { capitalize } from '../../utils/helpers'
import type { Reminder, ReminderType, RepeatFrequency } from '../../types'

const REMINDER_TYPES: { value: ReminderType; label: string }[] = [
  { value: 'medication',   label: 'Medication' },
  { value: 'appointment',  label: 'Appointment' },
  { value: 'daily_task',   label: 'Daily Task' },
  { value: 'hydration',    label: 'Hydration' },
  { value: 'meal',         label: 'Meal' },
  { value: 'exercise',     label: 'Exercise' },
  { value: 'custom',       label: 'Custom' },
]

const REPEAT_OPTIONS: { value: RepeatFrequency; label: string }[] = [
  { value: 'once',    label: 'Once' },
  { value: 'daily',   label: 'Daily' },
  { value: 'weekly',  label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
]

const TYPE_COLORS: Record<ReminderType, string> = {
  medication: 'bg-red-100 text-red-700',
  appointment:'bg-brand-100 text-brand-700',
  daily_task: 'bg-green-100 text-green-700',
  hydration:  'bg-cyan-100 text-cyan-700',
  meal:       'bg-orange-100 text-orange-700',
  exercise:   'bg-purple-100 text-purple-700',
  custom:     'bg-gray-100 text-gray-600',
}

export default function Reminders() {
  const { user } = useAuth()
  const { reminders, getPatientsForUser, addReminder, deleteReminder } = useData()
  const { toast } = useError()
  const [modal, setModal] = useState(false)
  const [form, setForm] = useState({
    title: '', reminder_type: 'medication' as ReminderType, patient_id: '',
    date: '', time: '', repeat_frequency: 'daily' as RepeatFrequency,
    notes: '', notify_patient: true, notify_family: false,
  })

  const myPatients = user ? getPatientsForUser(user.id, user.role) : []
  const myReminders = reminders
    .filter(r => myPatients.some(p => p.id === r.patient_id) && r.status === 'active')
    .sort((a, b) => a.time.localeCompare(b.time))

  const set = (key: string, val: string | boolean) => setForm(prev => ({ ...prev, [key]: val }))

  const handleAdd = async () => {
    if (!form.title.trim() || !form.patient_id || !form.time || !user) return
    const ok = await addReminder({
      ...form,
      status: 'active',
      date: form.date || localDate(),
    })
    if (!ok) return
    toast('Reminder added.', 'success')
    setModal(false)
    setForm({ title: '', reminder_type: 'medication', patient_id: '', date: '', time: '', repeat_frequency: 'daily', notes: '', notify_patient: true, notify_family: false })
  }

  return (
    <div className="px-5 py-6 max-w-4xl mx-auto space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-navy">Reminders</h1>
          <p className="text-sm text-slate-500">{myReminders.length} active reminder(s)</p>
        </div>
        <Button leftIcon={<Plus size={16} />} onClick={() => setModal(true)}>Add Reminder</Button>
      </div>

      {myReminders.length === 0 ? (
        <EmptyState
          icon={<Clock size={22} />}
          title="No reminders scheduled."
          description="Create reminders for medications, appointments, and daily tasks."
          action={{ label: 'Add Reminder', onClick: () => setModal(true) }}
        />
      ) : (
        <div className="space-y-3">
          {myReminders.map(r => {
            const patient = myPatients.find(p => p.id === r.patient_id)
            return (
              <div key={r.id} className="card flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  <Clock size={16} className="text-amber-500 flex-shrink-0" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-medium text-navy text-sm">{r.title}</p>
                      <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${TYPE_COLORS[r.reminder_type]}`}>
                        {capitalize(r.reminder_type)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {patient?.full_name} · {r.time} · {capitalize(r.repeat_frequency)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <Badge variant="success" label="Active" />
                  <button onClick={() => { deleteReminder(r.id); toast('Reminder deleted.', 'info') }} aria-label={`Delete reminder ${r.title}`} className="text-slate-400 hover:text-red-500">
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <Modal open={modal} onClose={() => setModal(false)} title="Add Reminder" size="md">
        <div className="space-y-4">
          <Input label="Reminder title *" value={form.title} onChange={e => set('title', e.target.value)} placeholder="Take Lisinopril" />
          <div className="grid grid-cols-2 gap-4">
            <Select label="Type *" value={form.reminder_type} onChange={e => set('reminder_type', e.target.value)} options={REMINDER_TYPES} />
            <Select label="Patient *" value={form.patient_id} onChange={e => set('patient_id', e.target.value)} options={myPatients.map(p => ({ value: p.id, label: p.full_name }))} placeholder="Select patient" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Input label="Time *" type="time" value={form.time} onChange={e => set('time', e.target.value)} />
            <Select label="Repeat" value={form.repeat_frequency} onChange={e => set('repeat_frequency', e.target.value)} options={REPEAT_OPTIONS} />
          </div>
          <Textarea label="Notes (optional)" value={form.notes} onChange={e => set('notes', e.target.value)} placeholder="Additional instructions…" />
          <div className="flex gap-4">
            <label className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer">
              <input type="checkbox" checked={form.notify_patient} onChange={e => set('notify_patient', e.target.checked)} className="rounded" />
              Notify patient
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer">
              <input type="checkbox" checked={form.notify_family} onChange={e => set('notify_family', e.target.checked)} className="rounded" />
              Notify family
            </label>
          </div>
          <div className="flex gap-2 justify-end">
            <Button variant="secondary" onClick={() => setModal(false)}>Cancel</Button>
            <Button onClick={handleAdd} disabled={!form.title.trim() || !form.patient_id || !form.time}>Save Reminder</Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
