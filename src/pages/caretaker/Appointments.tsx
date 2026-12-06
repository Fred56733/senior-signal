import React, { useState } from 'react'
import { Plus, CalendarDays, MapPin, Trash2 } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { useError } from '../../context/ErrorContext'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { Input, Textarea } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { EmptyState } from '../../components/ui/EmptyState'
import { formatDate } from '../../utils/helpers'
import { localDate } from '../../lib/mappers'

export default function Appointments() {
  const { user } = useAuth()
  const { appointments, addAppointment, deleteAppointment, getPatientsForUser } = useData()
  const { toast } = useError()
  const [modal, setModal] = useState(false)
  const [form, setForm] = useState({
    patient_id: '', title: '', doctor_name: '', location: '',
    appointment_date: '', appointment_time: '', notes: '', transportation_needed: false,
  })

  const myPatients = user ? getPatientsForUser(user.id, user.role) : []
  const today = localDate()

  const myAppointments = appointments
    .filter(a => myPatients.some(p => p.id === a.patient_id))
    .sort((a, b) => a.appointment_date.localeCompare(b.appointment_date))

  const upcoming = myAppointments.filter(a => a.appointment_date >= today)
  const past = myAppointments.filter(a => a.appointment_date < today)

  const set = (key: string, val: string | boolean) => setForm(prev => ({ ...prev, [key]: val }))

  const handleAdd = async () => {
    if (!form.patient_id || !form.title.trim() || !form.appointment_date || !form.appointment_time || !user) return
    if (!(await addAppointment(form))) return
    toast('Appointment saved.', 'success')
    setModal(false)
    setForm({ patient_id: '', title: '', doctor_name: '', location: '', appointment_date: '', appointment_time: '', notes: '', transportation_needed: false })
  }

  const AppointmentCard = ({ a }: { a: typeof myAppointments[0] }) => {
    const patient = myPatients.find(p => p.id === a.patient_id)
    return (
      <div className="card flex items-start justify-between gap-4">
        <div className="flex items-start gap-3 flex-1 min-w-0">
          <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-600">
            <CalendarDays size={18} />
          </div>
          <div className="min-w-0">
            <p className="font-medium text-navy">{a.title}</p>
            {a.doctor_name && <p className="text-sm text-slate-600">{a.doctor_name}</p>}
            {a.location && (
              <p className="text-xs text-slate-400 flex items-center gap-1 mt-0.5">
                <MapPin size={11} /> {a.location}
              </p>
            )}
            <p className="text-sm text-slate-700 mt-1 font-medium">{formatDate(a.appointment_date)} · {a.appointment_time}</p>
            {patient && <p className="text-xs text-slate-400 mt-0.5">{patient.full_name}</p>}
            {a.notes && <p className="text-xs text-slate-500 italic mt-1">"{a.notes}"</p>}
          </div>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {a.transportation_needed && (
            <span className="text-xs bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full">Transport</span>
          )}
          <button onClick={() => { deleteAppointment(a.id); toast('Appointment deleted.', 'info') }} aria-label={`Delete appointment ${a.title}`} className="text-slate-400 hover:text-red-500">
            <Trash2 size={15} />
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="px-5 py-6 max-w-4xl mx-auto space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-navy">Appointments</h1>
          <p className="text-sm text-slate-500">{upcoming.length} upcoming</p>
        </div>
        <Button leftIcon={<Plus size={16} />} onClick={() => setModal(true)}>Add Appointment</Button>
      </div>

      {upcoming.length === 0 && past.length === 0 ? (
        <EmptyState
          icon={<CalendarDays size={22} />}
          title="No appointments scheduled."
          action={{ label: 'Add Appointment', onClick: () => setModal(true) }}
        />
      ) : (
        <>
          {upcoming.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wide">Upcoming</h2>
              {upcoming.map(a => <AppointmentCard key={a.id} a={a} />)}
            </div>
          )}
          {past.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wide">Past</h2>
              {past.slice(0, 5).map(a => (
                <div key={a.id} className="opacity-60">
                  <AppointmentCard a={a} />
                </div>
              ))}
            </div>
          )}
        </>
      )}

      <Modal open={modal} onClose={() => setModal(false)} title="Add Appointment" size="md">
        <div className="space-y-4">
          <Select label="Patient *" value={form.patient_id} onChange={e => set('patient_id', e.target.value)} options={myPatients.map(p => ({ value: p.id, label: p.full_name }))} placeholder="Select patient" />
          <Input label="Title *" value={form.title} onChange={e => set('title', e.target.value)} placeholder="Monthly Check-Up" />
          <div className="grid grid-cols-2 gap-4">
            <Input label="Doctor / Provider" value={form.doctor_name} onChange={e => set('doctor_name', e.target.value)} placeholder="Dr. James Carter" />
            <Input label="Location" value={form.location} onChange={e => set('location', e.target.value)} placeholder="Springfield Medical Center" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Input label="Date *" type="date" value={form.appointment_date} onChange={e => set('appointment_date', e.target.value)} />
            <Input label="Time *" type="time" value={form.appointment_time} onChange={e => set('appointment_time', e.target.value)} />
          </div>
          <Textarea label="Notes" value={form.notes} onChange={e => set('notes', e.target.value)} placeholder="Bring blood pressure log…" />
          <label className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer">
            <input type="checkbox" checked={form.transportation_needed} onChange={e => set('transportation_needed', e.target.checked)} className="rounded" />
            Transportation needed
          </label>
          <div className="flex gap-2 justify-end">
            <Button variant="secondary" onClick={() => setModal(false)}>Cancel</Button>
            <Button onClick={handleAdd} disabled={!form.patient_id || !form.title.trim() || !form.appointment_date || !form.appointment_time}>
              Save Appointment
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
