import React from 'react'
import { FileText } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { EmptyState } from '../../components/ui/EmptyState'
import { timeAgo } from '../../utils/helpers'

export default function PatientNotes() {
  const { user } = useAuth()
  const { getPatientsForUser, getNotesForPatient } = useData()

  const myPatients = user ? getPatientsForUser(user.id, user.role) : []
  const patient = myPatients[0]
  const notes = patient
    ? getNotesForPatient(patient.id, ['patient_visible']).sort(
        (a, b) => b.created_at.localeCompare(a.created_at),
      )
    : []

  return (
    <div className="px-4 py-6 max-w-lg mx-auto space-y-5">
      <h1 className="text-2xl font-bold text-navy">Notes from Your Caregiver</h1>

      {notes.length === 0 ? (
        <EmptyState
          icon={<FileText size={24} />}
          title="No notes yet."
          description="Notes from your caregiver will show here."
          large
        />
      ) : (
        <div className="space-y-4">
          {notes.map(note => (
            <div key={note.id} className="card space-y-2">
              <p className="text-lg text-navy leading-relaxed">{note.note_text}</p>
              <p className="text-lg text-slate-600">{timeAgo(note.created_at)}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
