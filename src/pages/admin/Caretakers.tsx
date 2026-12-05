import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckCircle2, UserPlus } from 'lucide-react'
import { useData } from '../../context/DataContext'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'

export default function AdminCaretakers() {
  const {
    getAllCaretakers, getCaretakerPatients,
    patients, assignCaretaker, endAssignment,
  } = useData()
  const navigate = useNavigate()
  const [selectedCaretaker, setSelectedCaretaker] = useState<string | null>(null)

  const caretakers = getAllCaretakers()

  const selectedCT = caretakers.find(c => c.id === selectedCaretaker)

  const isAssigned = (patientId: string) =>
    selectedCaretaker ? getCaretakerPatients(selectedCaretaker).some(p => p.id === patientId) : false

  const toggleAssignment = (patientId: string) => {
    if (!selectedCaretaker) return
    if (isAssigned(patientId)) endAssignment(patientId, selectedCaretaker)
    else assignCaretaker(patientId, selectedCaretaker)
  }

  return (
    <div className="px-5 py-6 max-w-5xl mx-auto space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-navy">Caretaker Management</h1>
        <p className="text-sm text-slate-500">{caretakers.length} active caretaker{caretakers.length !== 1 ? 's' : ''}</p>
      </div>

      <div className="space-y-4">
        {caretakers.map(ct => {
          const ctPatients = getCaretakerPatients(ct.id)
          const checkedIn = ctPatients.filter(p => (p.status === 'checked_in' || p.status === 'helped')).length
          const missed = ctPatients.filter(p => p.status === 'missed' || p.status === 'needs_help').length

          return (
            <div key={ct.id} className="card hover:shadow-card-md transition-all">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="flex items-start gap-4 flex-1 min-w-0">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-brand-700 font-bold text-lg flex-shrink-0">
                    {ct.full_name.charAt(0)}
                  </div>

                  <div className="min-w-0 flex-1">
                    <h3 className="font-bold text-navy text-lg">{ct.full_name}</h3>
                    <p className="text-sm text-slate-500">{ct.email}</p>
                    {ct.phone && <p className="text-sm text-slate-400">{ct.phone}</p>}

                  </div>
                </div>

                {/* Stats */}
                <div className="flex gap-4 flex-shrink-0">
                  <div className="text-center">
                    <p className="text-2xl font-bold text-navy">{ctPatients.length}</p>
                    <p className="text-xs text-slate-500">Patients</p>
                  </div>
                  <div className="text-center">
                    <p className="text-2xl font-bold text-green-600">{checkedIn}</p>
                    <p className="text-xs text-slate-500">Checked in</p>
                  </div>
                  {missed > 0 && (
                    <div className="text-center">
                      <p className="text-2xl font-bold text-red-500">{missed}</p>
                      <p className="text-xs text-slate-500">Alerts</p>
                    </div>
                  )}
                </div>

                <div className="flex gap-2 flex-shrink-0">
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<UserPlus size={13} />}
                    onClick={() => setSelectedCaretaker(ct.id)}
                  >
                    Assign
                  </Button>
                </div>
              </div>

              {/* Patient chips */}
              {ctPatients.length > 0 && (
                <div className="mt-4 pt-4 border-t border-gray-100">
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Assigned Patients</p>
                  <div className="flex flex-wrap gap-2">
                    {ctPatients.map(p => (
                      <button
                        key={p.id}
                        onClick={() => navigate(`/caretaker/patients/${p.id}`)}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-gray-100 hover:bg-brand-50 text-xs font-medium text-slate-700 transition-colors"
                      >
                        <div className={`h-1.5 w-1.5 rounded-full ${
                          p.status === 'checked_in' || p.status === 'helped' ? 'bg-green-500' :
                          p.status === 'needs_help' || p.status === 'missed' ? 'bg-red-500' :
                          'bg-amber-400'
                        }`} />
                        {p.full_name}, {p.age}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Detail modal */}
      <Modal
        open={!!selectedCaretaker && !!selectedCT}
        onClose={() => setSelectedCaretaker(null)}
        title={selectedCT?.full_name ?? ''}
        size="md"
      >
        {/* Patient assignments */}
        {(
          <div className="space-y-3">
            <p className="text-sm text-slate-500">
              Check patients to assign them to <span className="font-medium text-navy">{selectedCT?.full_name}</span>.
              Unchecking removes the assignment.
            </p>
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {patients.map(p => {
                const assigned = isAssigned(p.id)
                return (
                  <label
                    key={p.id}
                    className={`flex items-center gap-3 p-3 rounded-btn border cursor-pointer transition-colors ${
                      assigned
                        ? 'border-brand-300 bg-brand-50'
                        : 'border-gray-200 hover:border-gray-300 hover:bg-gray-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={assigned}
                      onChange={() => toggleAssignment(p.id)}
                      className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-navy">{p.full_name}</p>
                      <p className="text-xs text-slate-500">Age {p.age}{p.conditions ? ` · ${p.conditions.split(',')[0].trim()}` : ''}</p>
                    </div>
                    <div className={`h-2 w-2 rounded-full flex-shrink-0 ${
                      p.status === 'checked_in' || p.status === 'helped' ? 'bg-green-500' :
                      p.status === 'needs_help' || p.status === 'missed' ? 'bg-red-500 animate-pulse' :
                      'bg-amber-400'
                    }`} />
                    {assigned && (
                      <span className="text-xs text-brand-600 font-medium flex items-center gap-1 flex-shrink-0">
                        <CheckCircle2 size={12} /> Assigned
                      </span>
                    )}
                  </label>
                )
              })}
            </div>
            <p className="text-xs text-slate-400 pt-2 border-t border-gray-100">
              Changes are saved instantly. Family member access and patient portal assignments are managed separately.
            </p>
          </div>
        )}
      </Modal>
    </div>
  )
}
