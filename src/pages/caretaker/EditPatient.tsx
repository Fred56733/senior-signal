import React, { useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'
import { useData } from '../../context/DataContext'
import { useError } from '../../context/ErrorContext'
import { Button } from '../../components/ui/Button'
import { Input, Textarea } from '../../components/ui/Input'

export default function EditPatient() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { getPatient, updatePatient } = useData()
  const { toast } = useError()

  const patient = getPatient(id ?? '')
  const [form, setForm] = useState(patient ? {
    first_name: patient.first_name, last_name: patient.last_name,
    date_of_birth: patient.date_of_birth, phone: patient.phone ?? '',
    email: patient.email ?? '', address: patient.address ?? '',
    emergency_contact_name: patient.emergency_contact_name,
    emergency_contact_phone: patient.emergency_contact_phone,
    primary_doctor: patient.primary_doctor ?? '', preferred_hospital: patient.preferred_hospital ?? '',
    conditions: patient.conditions ?? '', medications: patient.medications ?? '',
    allergies: patient.allergies ?? '', mobility_notes: patient.mobility_notes ?? '',
    care_instructions: patient.care_instructions ?? '',
  } : null)
  const [loading, setLoading] = useState(false)

  if (!patient || !form) {
    return (
      <div className="px-5 py-10 text-center">
        <p className="text-slate-500">Patient not found.</p>
        <Button className="mt-4" onClick={() => navigate('/caretaker/patients')}>Back</Button>
      </div>
    )
  }

  const set = (key: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm(prev => prev ? { ...prev, [key]: e.target.value } : prev)

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form) return
    setLoading(true)
    await new Promise(r => setTimeout(r, 400))
    updatePatient(patient.id, {
      ...form,
      full_name: `${form.first_name.trim()} ${form.last_name.trim()}`,
    })
    setLoading(false)
    toast('Patient record updated.', 'success')
    navigate(`/caretaker/patients/${patient.id}`)
  }

  return (
    <div className="px-5 py-6 max-w-3xl mx-auto space-y-5">
      <div className="flex items-center gap-3">
        <button onClick={() => navigate(`/caretaker/patients/${patient.id}`)} aria-label="Back to the resident's record" className="p-1.5 rounded-btn text-slate-500 hover:bg-gray-100">
          <ChevronLeft size={20} />
        </button>
        <h1 className="text-2xl font-bold text-navy">Edit Patient — {patient.full_name}</h1>
      </div>

      <form onSubmit={handleSave} className="space-y-5">
        <div className="card space-y-4">
          <h2 className="font-semibold text-navy border-b border-gray-100 pb-3">Basic Information</h2>
          <div className="grid sm:grid-cols-2 gap-4">
            <Input label="First name" value={form.first_name} onChange={set('first_name')} />
            <Input label="Last name" value={form.last_name} onChange={set('last_name')} />
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <Input label="Date of birth" type="date" value={form.date_of_birth} onChange={set('date_of_birth')} />
            <Input label="Phone" type="tel" value={form.phone} onChange={set('phone')} />
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <Input label="Email" type="email" value={form.email} onChange={set('email')} />
            <Input label="Address" value={form.address} onChange={set('address')} />
          </div>
        </div>

        <div className="card space-y-4">
          <h2 className="font-semibold text-navy border-b border-gray-100 pb-3">Emergency Contact</h2>
          <div className="grid sm:grid-cols-2 gap-4">
            <Input label="Contact name" value={form.emergency_contact_name} onChange={set('emergency_contact_name')} />
            <Input label="Contact phone" value={form.emergency_contact_phone} onChange={set('emergency_contact_phone')} />
          </div>
        </div>

        <div className="card space-y-4">
          <h2 className="font-semibold text-navy border-b border-gray-100 pb-3">Care Information</h2>
          <div className="grid sm:grid-cols-2 gap-4">
            <Input label="Primary doctor" value={form.primary_doctor} onChange={set('primary_doctor')} />
            <Input label="Preferred hospital" value={form.preferred_hospital} onChange={set('preferred_hospital')} />
          </div>
          <Textarea label="Conditions" value={form.conditions} onChange={set('conditions')} />
          <Textarea label="Medications" value={form.medications} onChange={set('medications')} />
          <Textarea label="Allergies" value={form.allergies} onChange={set('allergies')} />
          <Textarea label="Mobility notes" value={form.mobility_notes} onChange={set('mobility_notes')} />
          <Textarea label="Care instructions" value={form.care_instructions} onChange={set('care_instructions')} rows={4} />
        </div>

        <div className="flex gap-3 justify-end">
          <Button type="button" variant="secondary" onClick={() => navigate(`/caretaker/patients/${patient.id}`)}>
            Cancel
          </Button>
          <Button type="submit" loading={loading}>Save Changes</Button>
        </div>
      </form>
    </div>
  )
}
