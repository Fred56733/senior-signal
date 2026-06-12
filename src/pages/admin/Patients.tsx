import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search } from 'lucide-react'
import { useData } from '../../context/DataContext'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { timeAgo } from '../../utils/helpers'

export default function AdminPatients() {
  const { patients, checkIns, getAllCaretakers, getCaretakerPatients } = useData()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')

  const caretakers = getAllCaretakers().filter(u => u.role === 'caretaker')

  const getCaretakerForPatient = (patientId: string) => {
    return caretakers.find(ct => getCaretakerPatients(ct.id).some(p => p.id === patientId))
  }

  const getLastCheckIn = (patientId: string) => {
    return checkIns
      .filter(c => c.patient_id === patientId && c.status === 'completed')
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
  }

  const filtered = patients.filter(p =>
    p.full_name.toLowerCase().includes(search.toLowerCase()) ||
    p.conditions?.toLowerCase().includes(search.toLowerCase()),
  )

  return (
    <div className="px-5 py-6 max-w-5xl mx-auto space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-navy">All Patients</h1>
          <p className="text-sm text-slate-500">{patients.length} patients in the system</p>
        </div>
        <Button onClick={() => navigate('/caretaker/patients/add')}>Add Patient</Button>
      </div>

      <Input
        placeholder="Search patients…"
        value={search}
        onChange={e => setSearch(e.target.value)}
        leftIcon={<Search size={15} />}
      />

      <div className="space-y-3">
        {filtered.map(patient => {
          const caretaker = getCaretakerForPatient(patient.id)
          const lastCI = getLastCheckIn(patient.id)
          return (
            <div key={patient.id} className="card hover:shadow-card-md transition-all">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="flex items-start gap-3 flex-1 min-w-0">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-100 text-brand-700 font-bold flex-shrink-0">
                    {patient.full_name.charAt(0)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-semibold text-navy">{patient.full_name}</p>
                      <span className="text-sm text-slate-400">Age {patient.age}</span>
                      <Badge variant={patient.status} dot />
                    </div>
                    {patient.conditions && (
                      <p className="text-xs text-slate-500 mt-0.5 truncate">{patient.conditions}</p>
                    )}
                    <div className="flex gap-3 mt-1 text-xs text-slate-400 flex-wrap">
                      {caretaker && <span>Caretaker: <span className="font-medium text-slate-600">{caretaker.full_name}</span></span>}
                      {lastCI && <span>Last check-in: {timeAgo(lastCI.created_at)}</span>}
                    </div>
                  </div>
                </div>
                <Button size="sm" onClick={() => navigate(`/caretaker/patients/${patient.id}`)}>
                  View
                </Button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
