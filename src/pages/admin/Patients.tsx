import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, UserCheck, Download, Scale } from 'lucide-react'
import { useData } from '../../context/DataContext'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { timeAgo } from '../../utils/helpers'
import { exportCsv } from '../../utils/exportCsv'
import { DecisionMakerModal } from '../../components/DecisionMakerModal'
import { localDate, checkedInAt, newestCheckInFirst } from '../../lib/mappers'

export default function AdminPatients() {
  const {
    patients, checkIns, getAllCaretakers, getCaretakerPatients,
    assignCaretaker, endAssignment,
  } = useData()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [assignPatient, setAssignPatient] = useState<string | null>(null)
  const [decider, setDecider] = useState<{ id: string; name: string } | null>(null)

  const caretakers = getAllCaretakers()

  const getCaretakerForPatient = (patientId: string) =>
    caretakers.find(ct => getCaretakerPatients(ct.id).some(p => p.id === patientId))

  const handleExport = () => {
    exportCsv(
      patients.map(p => ({
        Name: p.full_name,
        Age: p.age,
        Status: p.status,
        Caretaker: getCaretakerForPatient(p.id)?.full_name ?? 'Unassigned',
        Conditions: p.conditions ?? '',
        Medications: p.medications ?? '',
        Allergies: p.allergies ?? '',
        Phone: p.phone ?? '',
        Email: p.email ?? '',
        'Emergency Contact': p.emergency_contact_name,
        'Emergency Phone': p.emergency_contact_phone,
        'Primary Doctor': p.primary_doctor ?? '',
        'Preferred Hospital': p.preferred_hospital ?? '',
        'Date of Birth': p.date_of_birth,
        'Created At': p.created_at.slice(0, 10),
      })),
      `senior-signal-patients-${localDate()}.csv`,
    )
  }

  const getLastCheckIn = (patientId: string) =>
    checkIns
      .filter(c => c.patient_id === patientId && c.status === 'completed')
      .sort(newestCheckInFirst)[0]

  const filtered = patients.filter(p =>
    p.full_name.toLowerCase().includes(search.toLowerCase()) ||
    p.conditions?.toLowerCase().includes(search.toLowerCase()),
  )

  const assigningPatient = patients.find(p => p.id === assignPatient)
  const currentCaretaker = assignPatient ? getCaretakerForPatient(assignPatient) : undefined

  const handleAssign = async (caretakerId: string) => {
    if (!assignPatient) return
    // End any current assignment first, then assign the new caretaker.
    for (const ct of caretakers) {
      if (ct.id !== caretakerId && getCaretakerPatients(ct.id).some(p => p.id === assignPatient)) {
        await endAssignment(assignPatient, ct.id)
      }
    }
    if (!getCaretakerPatients(caretakerId).some(p => p.id === assignPatient)) {
      await assignCaretaker(assignPatient, caretakerId)
    }
    setAssignPatient(null)
  }

  const handleUnassign = async () => {
    if (!assignPatient) return
    for (const ct of caretakers) {
      if (getCaretakerPatients(ct.id).some(p => p.id === assignPatient)) {
        await endAssignment(assignPatient, ct.id)
      }
    }
    setAssignPatient(null)
  }

  return (
    <div className="px-5 py-6 max-w-5xl mx-auto space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-navy">All Patients</h1>
          <p className="text-sm text-slate-500">{patients.length} patients in the system</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" leftIcon={<Download size={14} />} onClick={handleExport}>Export CSV</Button>
          <Button onClick={() => navigate('/caretaker/patients/add')}>Add Patient</Button>
        </div>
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
                      {caretaker ? (
                        <span className="flex items-center gap-1">
                          <UserCheck size={11} className="text-brand-500" />
                          <span className="font-medium text-slate-600">{caretaker.full_name}</span>
                        </span>
                      ) : (
                        <span className="text-amber-500 font-medium">Unassigned</span>
                      )}
                      {lastCI && <span>Last check-in: {timeAgo(checkedInAt(lastCI))}</span>}
                    </div>
                  </div>
                </div>
                <div className="flex gap-2 flex-shrink-0">
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<UserCheck size={13} />}
                    onClick={() => setAssignPatient(patient.id)}
                  >
                    Assign
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<Scale size={13} />}
                    onClick={() => setDecider({ id: patient.id, name: patient.full_name })}
                  >
                    Decision-maker
                  </Button>
                  <Button size="sm" onClick={() => navigate(`/caretaker/patients/${patient.id}`)}>
                    View
                  </Button>
                </div>
              </div>
            </div>
          )
        })}
      </div>

      <DecisionMakerModal patientId={decider?.id ?? null} patientName={decider?.name ?? ''} onClose={() => setDecider(null)} />

      {/* Assign caretaker modal */}
      <Modal
        open={!!assignPatient}
        onClose={() => setAssignPatient(null)}
        title={`Assign Caretaker — ${assigningPatient?.full_name ?? ''}`}
        size="sm"
      >
        <div className="space-y-3">
          <p className="text-sm text-slate-500">
            Select a caretaker to assign to this patient. This replaces any existing assignment.
          </p>

          {currentCaretaker && (
            <div className="flex items-center justify-between p-3 bg-brand-50 border border-brand-200 rounded-btn">
              <div>
                <p className="text-xs text-brand-600 font-semibold uppercase tracking-wide mb-0.5">Currently assigned</p>
                <p className="text-sm font-medium text-navy">{currentCaretaker.full_name}</p>
              </div>
              <Button size="sm" variant="danger" onClick={handleUnassign}>
                Unassign
              </Button>
            </div>
          )}

          <div className="space-y-2">
            {caretakers.map(ct => {
              const isCurrent = currentCaretaker?.id === ct.id
              const ctPatientCount = getCaretakerPatients(ct.id).length
              return (
                <button
                  key={ct.id}
                  onClick={() => !isCurrent && handleAssign(ct.id)}
                  disabled={isCurrent}
                  className={`w-full flex items-center gap-3 p-3 rounded-btn border text-left transition-colors ${
                    isCurrent
                      ? 'border-brand-300 bg-brand-50 cursor-default'
                      : 'border-gray-200 hover:border-brand-300 hover:bg-brand-50'
                  }`}
                >
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 text-brand-700 font-bold text-sm flex-shrink-0">
                    {ct.full_name.charAt(0)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-navy">{ct.full_name}</p>
                    <p className="text-xs text-slate-400">{ctPatientCount} patient{ctPatientCount !== 1 ? 's' : ''} currently assigned</p>
                  </div>
                  {isCurrent && (
                    <span className="text-xs text-brand-600 font-semibold">Current</span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      </Modal>
    </div>
  )
}
