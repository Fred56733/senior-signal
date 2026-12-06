import React, { useEffect, useState } from 'react'
import { FileText } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { EmptyState } from '../../components/ui/EmptyState'
import { timeAgo } from '../../utils/helpers'
import { checkedInAt, newestCheckInFirst } from '../../lib/mappers'

export default function FamilyUpdates() {
  const { user } = useAuth()
  const { getPatientsForUser, getNotesForPatient, checkIns } = useData()

  const myPatients = user ? getPatientsForUser(user.id, user.role) : []

  // Weekly updates a caretaker approved for this reader. The server returns only the
  // approved text and date (get_family_view), never drafts or the AI's original wording.
  const [aiUpdates, setAiUpdates] = useState<{ id: string; text: string; published_at: string; patientName: string }[]>([])
  const aiKey = myPatients.filter(p => p.shared_categories?.includes('ai_updates')).map(p => p.id).join(',')
  useEffect(() => {
    let live = true
    const ids = aiKey ? aiKey.split(',') : []
    Promise.all(ids.map(async id => {
      const { data } = await supabase.rpc('get_family_view', { p_patient_id: id, p_categories: ['ai_updates'] })
      const name = myPatients.find(p => p.id === id)?.full_name ?? ''
      return ((data?.ai_updates ?? []) as { id: string; text: string; published_at: string }[])
        .map(u => ({ ...u, patientName: name }))
    })).then(all => { if (live) setAiUpdates(all.flat().sort((a, b) => b.published_at.localeCompare(a.published_at))) })
    return () => { live = false }
  }, [aiKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const allUpdates = myPatients.flatMap(patient => {
    const notes = getNotesForPatient(patient.id, ['family_visible'])
    return notes.map(n => ({ ...n, patientName: patient.full_name }))
  }).sort((a, b) => b.created_at.localeCompare(a.created_at))

  const recentCIs = checkIns
    .filter(c => myPatients.some(p => p.id === c.patient_id) && c.status === 'completed')
    .sort(newestCheckInFirst)
    .slice(0, 5)

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-navy">Updates</h1>

      {allUpdates.length === 0 && recentCIs.length === 0 && aiUpdates.length === 0 ? (
        <EmptyState
          icon={<FileText size={22} />}
          title="No updates yet."
          description="Caretaker updates will appear here when they are shared with you."
        />
      ) : (
        <>
          {aiUpdates.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wide">Weekly Updates</h2>
              {aiUpdates.map(u => (
                <div key={u.id} className="card">
                  <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">{u.text}</p>
                  <div className="flex items-center gap-3 mt-2 text-xs text-slate-400">
                    <span className="font-medium text-slate-500">{u.patientName}</span>
                    <span>{timeAgo(u.published_at)}</span>
                    <span>Reviewed by care staff</span>
                  </div>
                </div>
              ))}
            </div>
          )}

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
                        Checked in {timeAgo(checkedInAt(ci))}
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
