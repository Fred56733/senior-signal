import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { useError } from '../../context/ErrorContext'
import { Button } from '../../components/ui/Button'
import { Input, Textarea } from '../../components/ui/Input'
import type { Patient } from '../../types'

interface FormState {
  first_name: string; last_name: string; date_of_birth: string; phone: string
  email: string; address: string
  emergency_contact_name: string; emergency_contact_phone: string
  primary_doctor: string; preferred_hospital: string
  conditions: string; medications: string; allergies: string
  mobility_notes: string; care_instructions: string
}

const EMPTY: FormState = {
  first_name: '', last_name: '', date_of_birth: '', phone: '', email: '', address: '',
  emergency_contact_name: '', emergency_contact_phone: '',
  primary_doctor: '', preferred_hospital: '',
  conditions: '', medications: '', allergies: '', mobility_notes: '', care_instructions: '',
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="card space-y-4">
      <h2 className="font-semibold text-navy border-b border-gray-100 pb-3">{title}</h2>
      {children}
    </div>
  )
}

export default function AddPatient() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const { addPatient } = useData()
  const { toast } = useError()
  const [form, setForm] = useState<FormState>(EMPTY)
  const [errors, setErrors] = useState<Partial<FormState>>({})
  const [loading, setLoading] = useState(false)

  const set = (key: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm(prev => ({ ...prev, [key]: e.target.value }))

  const validate = () => {
    const errs: Partial<FormState> = {}
    if (!form.first_name.trim()) errs.first_name = 'Required'
    if (!form.last_name.trim()) errs.last_name = 'Required'
    if (!form.date_of_birth) errs.date_of_birth = 'Required'
    if (!form.emergency_contact_name.trim()) errs.emergency_contact_name = 'Required'
    if (!form.emergency_contact_phone.trim()) errs.emergency_contact_phone = 'Required'
    return errs
  }

  const calcAge = (dob: string) => {
    const birth = new Date(dob)
    const today = new Date()
    let age = today.getFullYear() - birth.getFullYear()
    if (today.getMonth() - birth.getMonth() < 0) age--
    return age
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const errs = validate()
    if (Object.keys(errs).length > 0) { setErrors(errs); return }
    setLoading(true)
    await new Promise(r => setTimeout(r, 400))
    const newPatient: Omit<Patient, 'id' | 'created_at' | 'updated_at'> = {
      ...form,
      full_name: `${form.first_name.trim()} ${form.last_name.trim()}`,
      age: form.date_of_birth ? calcAge(form.date_of_birth) : 0,
      status: 'pending',
      created_by: user?.id ?? '',
    }
    const created = addPatient(newPatient)
    setLoading(false)
    toast('Patient added successfully!', 'success')
    navigate(`/caretaker/patients/${created.id}`)
  }

  return (
    <div className="px-5 py-6 max-w-3xl mx-auto space-y-5">
      <div className="flex items-center gap-3">
        <button onClick={() => navigate('/caretaker/patients')} className="p-1.5 rounded-btn text-slate-500 hover:bg-gray-100">
          <ChevronLeft size={20} />
        </button>
        <div>
          <h1 className="text-2xl font-bold text-navy">Add Patient</h1>
          <p className="text-sm text-slate-500">Fill in the patient's basic and care information.</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        <Section title="Basic Information">
          <div className="grid sm:grid-cols-2 gap-4">
            <Input label="First name *" value={form.first_name} onChange={set('first_name')} error={errors.first_name} placeholder="Robert" />
            <Input label="Last name *" value={form.last_name} onChange={set('last_name')} error={errors.last_name} placeholder="Miller" />
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <Input label="Date of birth *" type="date" value={form.date_of_birth} onChange={set('date_of_birth')} error={errors.date_of_birth} />
            <Input label="Phone number" type="tel" value={form.phone} onChange={set('phone')} placeholder="(555) 000-0000" />
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <Input label="Email (optional)" type="email" value={form.email} onChange={set('email')} placeholder="patient@example.com" />
            <Input label="Address (optional)" value={form.address} onChange={set('address')} placeholder="123 Main St, City, State" />
          </div>
        </Section>

        <Section title="Emergency Contact">
          <div className="grid sm:grid-cols-2 gap-4">
            <Input label="Contact name *" value={form.emergency_contact_name} onChange={set('emergency_contact_name')} error={errors.emergency_contact_name} placeholder="Jane Miller" />
            <Input label="Contact phone *" type="tel" value={form.emergency_contact_phone} onChange={set('emergency_contact_phone')} error={errors.emergency_contact_phone} placeholder="(555) 000-0000" />
          </div>
        </Section>

        <Section title="Care Information">
          <div className="grid sm:grid-cols-2 gap-4">
            <Input label="Primary doctor" value={form.primary_doctor} onChange={set('primary_doctor')} placeholder="Dr. James Carter" />
            <Input label="Preferred hospital" value={form.preferred_hospital} onChange={set('preferred_hospital')} placeholder="Springfield General" />
          </div>
          <Textarea label="Conditions" value={form.conditions} onChange={set('conditions')} placeholder="High blood pressure, mild mobility concerns…" />
          <Textarea label="Medications" value={form.medications} onChange={set('medications')} placeholder="Lisinopril 10mg (morning), Vitamin D…" />
          <Textarea label="Allergies" value={form.allergies} onChange={set('allergies')} placeholder="Penicillin, Sulfa drugs…" />
          <Textarea label="Mobility notes" value={form.mobility_notes} onChange={set('mobility_notes')} placeholder="Uses a cane. Avoid uneven surfaces." />
          <Textarea label="Care instructions" value={form.care_instructions} onChange={set('care_instructions')} rows={4} placeholder="Take medications with food. Follow up monthly." />
        </Section>

        <div className="flex gap-3 justify-end">
          <Button type="button" variant="secondary" onClick={() => navigate('/caretaker/patients')}>
            Cancel
          </Button>
          <Button type="submit" loading={loading}>
            Save Patient
          </Button>
        </div>
      </form>
    </div>
  )
}
