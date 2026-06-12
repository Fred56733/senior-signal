import React from 'react'
import { Clock } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { EmptyState } from '../../components/ui/EmptyState'
import { capitalize } from '../../utils/helpers'

const EMOJI: Record<string, string> = {
  medication: '💊', appointment: '📅', daily_task: '✅',
  hydration: '💧', meal: '🍽️', exercise: '🚶', custom: '📌',
}

export default function PatientReminders() {
  const { user } = useAuth()
  const { getPatientsForUser, getRemindersForPatient } = useData()

  const myPatients = user ? getPatientsForUser(user.id, user.role) : []
  const patient = myPatients[0]
  const reminders = patient ? getRemindersForPatient(patient.id).filter(r => r.status === 'active') : []

  return (
    <div className="px-4 py-6 max-w-lg mx-auto space-y-5">
      <h1 className="text-2xl font-bold text-navy">Your Reminders</h1>
      {reminders.length === 0 ? (
        <EmptyState icon={<Clock size={24} />} title="No reminders scheduled." description="Your caregiver will add reminders here." />
      ) : (
        <div className="space-y-3">
          {reminders.map(r => (
            <div key={r.id} className="card flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-2xl flex-shrink-0">
                {EMOJI[r.reminder_type] ?? '📌'}
              </div>
              <div>
                <p className="font-semibold text-navy text-lg">{r.title}</p>
                <p className="text-slate-500">{r.time}</p>
                <p className="text-sm text-slate-400">{capitalize(r.repeat_frequency)}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
