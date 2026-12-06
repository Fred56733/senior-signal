import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, Plus, UserPlus } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { EmptyState } from '../../components/ui/EmptyState'
import { timeAgo, formatDate } from '../../utils/helpers'
import type { PatientStatus } from '../../types'
import { localDate, checkedInAt, newestCheckInFirst } from '../../lib/mappers'

const FILTERS: { label: string; value: PatientStatus | 'all' }[] = [
  { label: 'All',        value: 'all' },
  { label: 'Checked In', value: 'checked_in' },
  { label: 'Pending',    value: 'pending' },
  { label: 'Missed',     value: 'missed' },
  { label: 'Needs Help', value: 'needs_help' },
  { label: 'Helped', value: 'helped' },
]

export default function Patients() {
  const { user } = useAuth()
  const { getPatientsForUser, checkIns, appointments } = useData()
  const navigate = useNavigate()

  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<PatientStatus | 'all'>('all')

  const allPatients = user ? getPatientsForUser(user.id, user.role) : []

  const filtered = allPatients.filter(p => {
    const matchSearch = p.full_name.toLowerCase().includes(search.toLowerCase()) ||
      p.conditions?.toLowerCase().includes(search.toLowerCase())
    const matchFilter = filter === 'all' || p.status === filter
    return matchSearch && matchFilter
  })

  const getLastCheckIn = (patientId: string) => {
    return checkIns
      .filter(c => c.patient_id === patientId && c.status === 'completed')
      .sort(newestCheckInFirst)[0]
  }

  const getNextAppointment = (patientId: string) => {
    const today = localDate()
    return appointments
      .filter(a => a.patient_id === patientId && a.appointment_date >= today)
      .sort((a, b) => a.appointment_date.localeCompare(b.appointment_date))[0]
  }

  return (
    <div className="px-5 py-6 max-w-7xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy">Patients</h1>
          <p className="text-sm text-slate-500">{allPatients.length} patient{allPatients.length !== 1 ? 's' : ''} assigned</p>
        </div>
        {user?.role === 'admin' && (
          <Button onClick={() => navigate('/caretaker/patients/add')} leftIcon={<Plus size={16} />}>
            Add Patient
          </Button>
        )}
      </div>

      {/* Search + filter */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex-1">
          <Input
            placeholder="Search by name or condition…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            leftIcon={<Search size={15} />}
          />
        </div>
        <div className="flex gap-2 flex-wrap">
          {FILTERS.map(f => (
            <button
              key={f.value}
              onClick={() => setFilter(f.value)}
              className={`px-3 py-1.5 rounded-btn text-sm font-medium transition-colors ${
                filter === f.value
                  ? 'bg-brand-600 text-white'
                  : 'bg-white border border-gray-200 text-slate-600 hover:bg-gray-50'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Patient list */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={<UserPlus size={24} />}
          title={search || filter !== 'all' ? 'No patients match your search.' : "You haven't added any patients yet."}
          description={search || filter !== 'all' ? 'Try adjusting your search or filter.' : undefined}
          action={!search && filter === 'all' && user?.role === 'admin' ? { label: 'Add Your First Patient', onClick: () => navigate('/caretaker/patients/add') } : undefined}
        />
      ) : (
        <div className="grid gap-3">
          {filtered.map(patient => {
            const lastCI = getLastCheckIn(patient.id)
            const nextAppt = getNextAppointment(patient.id)
            return (
              <div key={patient.id} className="card hover:shadow-card-md transition-shadow">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3 flex-1 min-w-0">
                    <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-brand-100 text-brand-700 font-semibold text-sm">
                      {patient.full_name.charAt(0)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-semibold text-navy">{patient.full_name}</h3>
                        <span className="text-sm text-slate-400">Age {patient.age}</span>
                        <Badge variant={patient.status} dot />
                      </div>
                      {patient.conditions && (
                        <p className="text-xs text-slate-500 mt-0.5 truncate">{patient.conditions}</p>
                      )}
                      <div className="flex items-center gap-4 mt-1.5 text-xs text-slate-400 flex-wrap">
                        <span>
                          Last check-in: {lastCI ? timeAgo(checkedInAt(lastCI)) : 'Never'}
                          {lastCI?.check_in_time ? ` at ${lastCI.check_in_time}` : ''}
                        </span>
                        {nextAppt && (
                          <span>Next appt: {formatDate(nextAppt.appointment_date)}</span>
                        )}
                      </div>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => navigate(`/caretaker/patients/${patient.id}`)}
                  >
                    View
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
