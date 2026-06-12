import React from 'react'
import { FileText } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { EmptyState } from '../../components/ui/EmptyState'
import { timeAgo } from '../../utils/helpers'

export default function FamilyUpdates() {
  const { user } = useAuth()
  const { getPatientsForUser, getNotesForPatient, checkIns } = useData()

  const myPatients = user ? getPatientsForUser(user.id, user.role) : []

  const allUpdates = myPatients.flatMap(patient => {
    const notes = getNotesForPatient(patient.id, ['family_visible'])
    return notes.map(n => ({ ...n, patientName: patient.full_name }))
  }).sort((a, b) => b.created_at.localeCompare(a.created_at))

  const recentCIs = checkIns
    .filter(c => myPatients.some(p => p.id === c.patient_id) && c.status === 'completed')
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 5)

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-navy">Updates</h1>

      {allUpdates.length === 0 && recentCIs.length === 0 ? (
        <EmptyState
          icon={<FileText size={22} />}
          title="No updates yet."
          description="Caretaker updates will appear here when they are shared with you."
        />
      ) : (
        <>
          {allUpdates.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wide">Caretaker Notes</h2>
              {allUpdates.map(note => (
                <div key={note.id} className="card">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm text-slate-700 flex-1 leading-relaxed">{note.note_text}</p>
                  </div>
                  <div className="flex items-center gap-3 mt-2 text-xs text-slate-400">
                    <span className="font-medium text-slate-500">{note.patientName}</span>
                    <span>{timeAgo(note.created_at)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {recentCIs.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wide">Recent Check-Ins</h2>
              {recentCIs.map(ci => {
                const patient = myPatients.find(p => p.id === ci.patient_id)
                return (
                  <div key={ci.id} className="card flex items-center justify-between gap-3">
                    <div>
                      <p className="font-medium text-navy">{patient?.full_name}</p>
                      <p className="text-sm text-slate-500">
                        Checked in {timeAgo(ci.created_at)}
                        {ci.check_in_time && ` at ${ci.check_in_time}`}
                      </p>
                      {ci.mood && (
                        <p className="text-xs text-slate-400 mt-0.5 capitalize">
                          Feeling: {ci.mood.replace('_', ' ')}
                        </p>
                      )}
                    </div>
                    <div className="h-3 w-3 rounded-full bg-green-500 flex-shrink-0" />
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}
    </div>
  )
}
