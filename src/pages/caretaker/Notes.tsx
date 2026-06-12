import React, { useState } from 'react'
import { Plus, FileText, Trash2 } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { Textarea } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { EmptyState } from '../../components/ui/EmptyState'
import { timeAgo } from '../../utils/helpers'
import type { Note } from '../../types'

const VIS_LABELS: Record<Note['visibility'], string> = {
  private: 'Private',
  caretaker_only: 'Caretaker only',
  family_visible: 'Family visible',
  patient_visible: 'Patient visible',
}

const VIS_COLORS: Record<Note['visibility'], string> = {
  private: 'bg-gray-100 text-gray-500',
  caretaker_only: 'bg-blue-50 text-blue-600',
  family_visible: 'bg-green-50 text-green-600',
  patient_visible: 'bg-purple-50 text-purple-600',
}

export default function Notes() {
  const { user } = useAuth()
  const { addNote, deleteNote, getPatientsForUser, getNotesForPatient } = useData()
  const [modal, setModal] = useState(false)
  const [patientFilter, setPatientFilter] = useState('all')
  const [noteText, setNoteText] = useState('')
  const [notePatient, setNotePatient] = useState('')
  const [noteVis, setNoteVis] = useState<Note['visibility']>('caretaker_only')

  const myPatients = user ? getPatientsForUser(user.id, user.role) : []
  const myNotes = myPatients
    .flatMap(p => getNotesForPatient(p.id, undefined, user?.id))
    .filter(n => patientFilter === 'all' || n.patient_id === patientFilter)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))

  const handleAdd = () => {
    if (!noteText.trim() || !notePatient || !user) return
    addNote({ patient_id: notePatient, created_by: user.id, note_text: noteText.trim(), visibility: noteVis })
    setNoteText('')
    setNotePatient('')
    setNoteVis('caretaker_only')
    setModal(false)
  }

  return (
    <div className="px-5 py-6 max-w-4xl mx-auto space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-navy">Notes</h1>
          <p className="text-sm text-slate-500">{myNotes.length} note(s)</p>
        </div>
        <Button leftIcon={<Plus size={16} />} onClick={() => setModal(true)}>Add Note</Button>
      </div>

      {/* Patient filter */}
      <div className="flex gap-2 flex-wrap">
        <button
          onClick={() => setPatientFilter('all')}
          className={`px-3 py-1.5 rounded-btn text-sm font-medium transition-colors ${patientFilter === 'all' ? 'bg-brand-600 text-white' : 'bg-white border border-gray-200 text-slate-600 hover:bg-gray-50'}`}
        >
          All Patients
        </button>
        {myPatients.map(p => (
          <button
            key={p.id}
            onClick={() => setPatientFilter(p.id)}
            className={`px-3 py-1.5 rounded-btn text-sm font-medium transition-colors ${patientFilter === p.id ? 'bg-brand-600 text-white' : 'bg-white border border-gray-200 text-slate-600 hover:bg-gray-50'}`}
          >
            {p.first_name}
          </button>
        ))}
      </div>

      {myNotes.length === 0 ? (
        <EmptyState
          icon={<FileText size={22} />}
          title="No notes yet."
          description="Add notes about patients to keep track of observations."
          action={{ label: 'Add Note', onClick: () => setModal(true) }}
        />
      ) : (
        <div className="space-y-3">
          {myNotes.map(note => {
            const patient = myPatients.find(p => p.id === note.patient_id)
            return (
              <div key={note.id} className="card">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm text-slate-700 flex-1 leading-relaxed">{note.note_text}</p>
                  <button onClick={() => deleteNote(note.id)} className="text-slate-300 hover:text-red-400 flex-shrink-0">
                    <Trash2 size={14} />
                  </button>
                </div>
                <div className="flex items-center gap-3 mt-3 text-xs text-slate-400 flex-wrap">
                  {patient && (
                    <span className="font-medium text-slate-600">{patient.full_name}</span>
                  )}
                  <span>{timeAgo(note.created_at)}</span>
                  <span className={`px-2 py-0.5 rounded-full ${VIS_COLORS[note.visibility]}`}>
                    {VIS_LABELS[note.visibility]}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <Modal open={modal} onClose={() => setModal(false)} title="Add Note" size="sm">
        <div className="space-y-4">
          <Select
            label="Patient *"
            value={notePatient}
            onChange={e => setNotePatient(e.target.value)}
            options={myPatients.map(p => ({ value: p.id, label: p.full_name }))}
            placeholder="Select patient"
          />
          <Textarea
            label="Note *"
            value={noteText}
            onChange={e => setNoteText(e.target.value)}
            placeholder="Write your observation or update…"
            rows={4}
          />
          <Select
            label="Visibility"
            value={noteVis}
            onChange={e => setNoteVis(e.target.value as Note['visibility'])}
            options={[
              { value: 'caretaker_only', label: 'Caretaker only' },
              { value: 'family_visible', label: 'Visible to family' },
              { value: 'patient_visible', label: 'Visible to patient' },
              { value: 'private', label: 'Private' },
            ]}
          />
          <div className="flex gap-2 justify-end">
            <Button variant="secondary" onClick={() => setModal(false)}>Cancel</Button>
            <Button onClick={handleAdd} disabled={!noteText.trim() || !notePatient}>Save Note</Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
