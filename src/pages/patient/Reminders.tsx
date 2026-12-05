import React from 'react'
import { Clock, CheckCircle2 } from 'lucide-react'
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
  const { getPatientsForUser, getRemindersForPatient, updateReminder } = useData()

  const myPatients = user ? getPatientsForUser(user.id, user.role) : []
  const patient = myPatients[0]
  const allReminders = patient ? getRemindersForPatient(patient.id) : []
  const active = allReminders.filter(r => r.status === 'active')
  const done = allReminders.filter(r => r.status === 'completed')

  return (
    <div className="px-4 py-6 max-w-lg mx-auto space-y-6">
      <h1 className="text-2xl font-bold text-navy">Your Reminders</h1>

      {active.length === 0 && done.length === 0 ? (
        <EmptyState
          icon={<Clock size={24} />}
          title="No reminders scheduled."
          description="Your caregiver will add reminders here."
        />
      ) : (
        <>
          {active.length > 0 && (
            <div className="space-y-3">
              {active.map(r => (
                <div key={r.id} className="card flex items-center gap-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-2xl flex-shrink-0">
                    {EMOJI[r.reminder_type] ?? '📌'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-navy text-lg">{r.title}</p>
                    <p className="text-slate-600">{r.time}</p>
                    <p className="text-lg text-slate-600">{capitalize(r.repeat_frequency)}</p>
                  </div>
                  <button
                    onClick={() => updateReminder(r.id, { status: 'completed' })}
                    aria-label="Mark done"
                    className="flex-shrink-0 flex h-[60px] w-[60px] items-center justify-center rounded-full border-2 border-gray-300 text-slate-700 hover:border-green-600 hover:text-green-700 transition-colors"
                  >
                    <CheckCircle2 size={24} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {done.length > 0 && (
            <div className="space-y-2">
              <p className="text-lg font-semibold text-slate-600 uppercase tracking-wide">Completed today</p>
              {done.map(r => (
                <div key={r.id} className="flex items-center gap-4 px-4 py-3 bg-white rounded-card opacity-50">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-green-100 text-xl flex-shrink-0">
                    {EMOJI[r.reminder_type] ?? '📌'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-navy line-through">{r.title}</p>
                    <p className="text-lg text-slate-600">{r.time}</p>
                  </div>
                  <CheckCircle2 size={20} className="text-green-500 flex-shrink-0" />
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
