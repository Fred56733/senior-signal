import React, { useState } from 'react'
import { Plus, FileText, Trash2, Users } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { useError } from '../../context/ErrorContext'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { Textarea } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { EmptyState } from '../../components/ui/EmptyState'
import { timeAgo } from '../../utils/helpers'
import type { Note, NoteType } from '../../types'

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

const TYPE_LABELS: Record<NoteType, string> = {
  general: 'General',
  handover: 'Handover',
  incident: 'Incident',
}

const TYPE_COLORS: Record<NoteType, string> = {
  general: 'bg-slate-100 text-slate-600',
  handover: 'bg-amber-50 text-amber-700',
  incident: 'bg-red-50 text-red-600',
}

export default function Notes() {
  const { user } = useAuth()
  const { addNote, deleteNote, getPatientsForUser, getNotesForPatient } = useData()
  const { toast } = useError()
  const [modal, setModal] = useState(false)
  const [bulkModal, setBulkModal] = useState(false)
  const [patientFilter, setPatientFilter] = useState('all')

  // Single note state
  const [noteText, setNoteText] = useState('')
  const [notePatient, setNotePatient] = useState('')
  const [noteVis, setNoteVis] = useState<Note['visibility']>('caretaker_only')
  const [noteType, setNoteType] = useState<NoteType>('general')

  // Bulk handover state
  const [bulkText, setBulkText] = useState('')
  const [bulkSelected, setBulkSelected] = useState<Set<string>>(new Set())

  const myPatients = user ? getPatientsForUser(user.id, user.role) : []
  const myNotes = myPatients
    .flatMap(p => getNotesForPatient(p.id, undefined, user?.id))
    .filter(n => patientFilter === 'all' || n.patient_id === patientFilter)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))

  const handleAdd = () => {
    if (!noteText.trim() || !notePatient || !user) return
    addNote({ patient_id: notePatient, created_by: user.id, note_text: noteText.trim(), visibility: noteVis, note_type: noteType })
    toast('Note saved.', 'success')
    setNoteText('')
    setNotePatient('')
    setNoteVis('caretaker_only')
    setNoteType('general')
    setModal(false)
  }

  const handleBulkAdd = () => {
    if (!bulkText.trim() || bulkSelected.size === 0 || !user) return
    bulkSelected.forEach(pid => {
      addNote({ patient_id: pid, created_by: user.id, note_text: bulkText.trim(), visibility: 'caretaker_only', note_type: 'handover' })
    })
    toast(`Handover note saved for ${bulkSelected.size} patient${bulkSelected.size !== 1 ? 's' : ''}.`, 'success')
    setBulkText('')
    setBulkSelected(new Set())
    setBulkModal(false)
  }

  const toggleBulkPatient = (pid: string) => {
    setBulkSelected(prev => {
      const next = new Set(prev)
      next.has(pid) ? next.delete(pid) : next.add(pid)
      return next
    })
  }

  const resetModal = () => {
    setNoteText('')
    setNotePatient('')
    setNoteVis('caretaker_only')
    setNoteType('general')
    setModal(false)
  }

  const resetBulkModal = () => {
    setBulkText('')
    setBulkSelected(new Set())
    setBulkModal(false)
  }

  return (
    <div className="px-5 py-6 max-w-4xl mx-auto space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy">Notes</h1>
          <p className="text-sm text-slate-500">{myNotes.length} note{myNotes.length !== 1 ? 's' : ''}</p>
        </div>
        <div className="flex gap-2">
          {myPatients.length > 1 && (
            <Button variant="secondary" leftIcon={<Users size={15} />} onClick={() => setBulkModal(true)}>
              Bulk Handover
            </Button>
          )}
          <Button leftIcon={<Plus size={16} />} onClick={() => setModal(true)}>Add Note</Button>
        </div>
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
            const nt = (note.note_type ?? 'general') as NoteType
            return (
              <div key={note.id} className="card">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm text-slate-700 flex-1 leading-relaxed">{note.note_text}</p>
                  <button
                    onClick={() => { deleteNote(note.id); toast('Note deleted.', 'info') }}
                    className="text-slate-300 hover:text-red-400 flex-shrink-0"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <div className="flex items-center gap-3 mt-3 text-xs text-slate-400 flex-wrap">
                  {patient && <span className="font-medium text-slate-600">{patient.full_name}</span>}
                  <span>{timeAgo(note.created_at)}</span>
                  <span className={`px-2 py-0.5 rounded-full ${VIS_COLORS[note.visibility]}`}>
                    {VIS_LABELS[note.visibility]}
                  </span>
                  <span className={`px-2 py-0.5 rounded-full ${TYPE_COLORS[nt]}`}>
                    {TYPE_LABELS[nt]}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Add Note modal */}
      <Modal open={modal} onClose={resetModal} title="Add Note" size="sm">
        <div className="space-y-4">
          <Select
            label="Patient *"
            value={notePatient}
            onChange={e => setNotePatient(e.target.value)}
            options={myPatients.map(p => ({ value: p.id, label: p.full_name }))}
            placeholder="Select patient"
          />
          <Select
            label="Type"
            value={noteType}
            onChange={e => setNoteType(e.target.value as NoteType)}
            options={[
              { value: 'general',  label: 'General' },
              { value: 'handover', label: 'Handover' },
              { value: 'incident', label: 'Incident' },
            ]}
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
              { value: 'private', label: 'Private (only you)' },
            ]}
          />
          <div className="flex gap-2 justify-end">
            <Button variant="secondary" onClick={resetModal}>Cancel</Button>
            <Button onClick={handleAdd} disabled={!noteText.trim() || !notePatient}>Save Note</Button>
          </div>
        </div>
      </Modal>

      {/* Bulk Handover modal */}
      <Modal open={bulkModal} onClose={resetBulkModal} title="Bulk Handover Note" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-slate-500">
            Write one handover note and apply it to multiple patients at once. Notes will be saved as
            <span className="font-medium text-amber-700"> Handover · Caretaker only</span>.
          </p>

          <div>
            <p className="text-sm font-medium text-navy mb-2">Select patients *</p>
            <div className="space-y-2 max-h-40 overflow-y-auto">
              {myPatients.map(p => (
                <label
                  key={p.id}
                  className="flex items-center gap-3 p-2.5 rounded-btn border border-gray-200 cursor-pointer hover:bg-gray-50 transition-colors"
                >
                  <input
                    type="checkbox"
                    checked={bulkSelected.has(p.id)}
                    onChange={() => toggleBulkPatient(p.id)}
                    className="accent-brand-600 h-4 w-4 flex-shrink-0"
                  />
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-100 text-brand-700 text-xs font-bold flex-shrink-0">
                    {p.first_name.charAt(0)}
                  </div>
                  <span className="text-sm font-medium text-navy">{p.full_name}</span>
                </label>
              ))}
            </div>
          </div>

          <Textarea
            label="Handover note *"
            value={bulkText}
            onChange={e => setBulkText(e.target.value)}
            placeholder="Summarise shift observations, concerns, or handover instructions…"
            rows={4}
          />

          <div className="flex gap-2 justify-end">
            <Button variant="secondary" onClick={resetBulkModal}>Cancel</Button>
            <Button
              onClick={handleBulkAdd}
              disabled={!bulkText.trim() || bulkSelected.size === 0}
            >
              Save for {bulkSelected.size > 0 ? bulkSelected.size : '…'} patient{bulkSelected.size !== 1 ? 's' : ''}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
