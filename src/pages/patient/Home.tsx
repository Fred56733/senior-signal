import React, { useState } from 'react'
import { CheckCircle2, AlertTriangle, Smile, Meh, Frown, Phone } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { formatDate } from '../../utils/helpers'
import type { CheckIn } from '../../types'

type Step = 'prompt' | 'wellness' | 'done'

export default function PatientHome() {
  const { user } = useAuth()
  const { getPatientsForUser, checkIns, getRemindersForPatient, getAppointmentsForPatient, addCheckIn } = useData()

  const myPatients = user ? getPatientsForUser(user.id, user.role) : []
  const patient = myPatients[0]

  const today = new Date().toISOString().slice(0, 10)
  const todayCI = patient ? checkIns.find(c => c.patient_id === patient.id && c.check_in_date === today && c.status !== 'pending') : undefined

  const [step, setStep] = useState<Step>(todayCI ? 'done' : 'prompt')
  const [needsHelp, setNeedsHelp] = useState(false)
  const [mood, setMood] = useState<'good' | 'okay' | 'not_great' | ''>('')
  const [tookMed, setTookMed] = useState<boolean | null>(null)
  const [needsContact, setNeedsContact] = useState<boolean | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const todayReminders = patient ? getRemindersForPatient(patient.id).filter(r => r.status === 'active').slice(0, 3) : []
  const upcomingAppt = patient ? getAppointmentsForPatient(patient.id)
    .filter(a => a.appointment_date >= today)
    .sort((a, b) => a.appointment_date.localeCompare(b.appointment_date))[0] : undefined

  const handleCheckIn = (help: boolean) => {
    setNeedsHelp(help)
    if (help) {
      submitCheckIn(help)
    } else {
      setStep('wellness')
    }
  }

  const submitCheckIn = async (help: boolean) => {
    if (!patient || !user) return
    setSubmitting(true)
    await new Promise(r => setTimeout(r, 500))
    addCheckIn({
      patient_id: patient.id,
      submitted_by: user.id,
      check_in_date: today,
      check_in_time: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
      status: help ? 'needs_help' : 'completed',
      mood: mood || undefined,
      took_medication: tookMed ?? undefined,
      needs_help: help,
      notes: needsContact ? 'Patient requested contact from caregiver.' : undefined,
    })
    setSubmitting(false)
    setStep('done')
  }

  if (!patient) {
    return (
      <div className="px-5 py-12 text-center">
        <p className="text-slate-500">No patient profile found. Please contact your caregiver.</p>
      </div>
    )
  }

  return (
    <div className="px-4 py-6 max-w-lg mx-auto space-y-5">
      {/* Greeting */}
      <div className="text-center pt-2">
        <h1 className="text-3xl font-bold text-navy">
          Hi, {patient.first_name}.
        </h1>
        <p className="text-lg text-slate-500 mt-1">How are you today?</p>
        <p className="text-sm text-slate-400 mt-0.5">
          {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
        </p>
      </div>

      {/* Check-in card */}
      {step === 'prompt' && (
        <div className="card-md text-center space-y-5">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-100 text-brand-600 mx-auto">
            <CheckCircle2 size={32} />
          </div>
          <div>
            <h2 className="text-xl font-bold text-navy">Daily Check-In</h2>
            <p className="text-slate-500 mt-1">Tap a button to let your caregiver know how you're doing.</p>
          </div>
          <div className="space-y-3">
            <button
              onClick={() => handleCheckIn(false)}
              disabled={submitting}
              className="w-full py-5 px-6 bg-green-600 hover:bg-green-700 text-white text-xl font-bold rounded-card transition-colors disabled:opacity-60 active:scale-95"
            >
              ✓ I'm okay
            </button>
            <button
              onClick={() => handleCheckIn(true)}
              disabled={submitting}
              className="w-full py-4 px-6 bg-red-500 hover:bg-red-600 text-white text-lg font-semibold rounded-card transition-colors disabled:opacity-60 active:scale-95"
            >
              I need help
            </button>
          </div>
        </div>
      )}

      {step === 'wellness' && (
        <div className="card-md space-y-5">
          <h2 className="text-xl font-bold text-navy text-center">A few quick questions</h2>

          {/* Mood */}
          <div>
            <p className="text-base font-medium text-navy mb-3">How are you feeling today?</p>
            <div className="flex gap-3">
              {([
                { val: 'good', icon: Smile, label: 'Good', color: 'text-green-600 bg-green-50 border-green-200' },
                { val: 'okay', icon: Meh, label: 'Okay', color: 'text-amber-600 bg-amber-50 border-amber-200' },
                { val: 'not_great', icon: Frown, label: 'Not great', color: 'text-red-500 bg-red-50 border-red-200' },
              ] as const).map(({ val, icon: Icon, label, color }) => (
                <button
                  key={val}
                  onClick={() => setMood(val)}
                  className={`flex-1 flex flex-col items-center gap-2 py-4 rounded-card border-2 transition-all ${
                    mood === val ? `border-current ring-2 ring-offset-1 ${color}` : `border-gray-200 text-slate-500 hover:bg-gray-50`
                  }`}
                >
                  <Icon size={28} />
                  <span className="text-sm font-medium">{label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Medication */}
          <div>
            <p className="text-base font-medium text-navy mb-3">Did you take your medication today?</p>
            <div className="flex gap-3">
              {[{ val: true, label: 'Yes' }, { val: false, label: 'No' }].map(({ val, label }) => (
                <button
                  key={String(val)}
                  onClick={() => setTookMed(val)}
                  className={`flex-1 py-3 rounded-card border-2 text-base font-semibold transition-all ${
                    tookMed === val
                      ? 'border-brand-500 bg-brand-50 text-brand-700'
                      : 'border-gray-200 text-slate-500 hover:bg-gray-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Contact */}
          <div>
            <p className="text-base font-medium text-navy mb-3">Would you like your caregiver to contact you?</p>
            <div className="flex gap-3">
              {[{ val: true, label: 'Yes please' }, { val: false, label: 'No thanks' }].map(({ val, label }) => (
                <button
                  key={String(val)}
                  onClick={() => setNeedsContact(val)}
                  className={`flex-1 py-3 rounded-card border-2 text-base font-semibold transition-all ${
                    needsContact === val
                      ? 'border-brand-500 bg-brand-50 text-brand-700'
                      : 'border-gray-200 text-slate-500 hover:bg-gray-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <button
            onClick={() => submitCheckIn(false)}
            disabled={submitting}
            className="w-full py-4 bg-brand-600 hover:bg-brand-700 text-white text-lg font-bold rounded-card transition-colors disabled:opacity-60"
          >
            {submitting ? 'Submitting…' : 'Submit Check-In'}
          </button>
          <button
            onClick={() => submitCheckIn(false)}
            className="w-full text-sm text-slate-400 hover:text-slate-600"
          >
            Skip and submit
          </button>
        </div>
      )}

      {step === 'done' && (
        <div className="card-md text-center space-y-4">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-green-100 text-green-600 mx-auto">
            <CheckCircle2 size={32} />
          </div>
          {needsHelp ? (
            <>
              <h2 className="text-xl font-bold text-navy">Help is on the way.</h2>
              <p className="text-slate-500">Your caregiver has been notified. Someone will be in touch with you shortly.</p>
            </>
          ) : (
            <>
              <h2 className="text-xl font-bold text-navy">Thanks for checking in!</h2>
              <p className="text-slate-500">Your caregiver has been updated. Have a great day.</p>
            </>
          )}
        </div>
      )}

      {/* Reminders */}
      {todayReminders.length > 0 && (
        <div className="card">
          <h3 className="font-semibold text-navy mb-3 text-lg">Today's Reminders</h3>
          <div className="space-y-2">
            {todayReminders.map(r => (
              <div key={r.id} className="flex items-center gap-3 p-3 bg-gray-50 rounded-btn">
                <div className="h-8 w-8 flex items-center justify-center rounded-full bg-amber-100 text-amber-600 flex-shrink-0">
                  <span className="text-base">💊</span>
                </div>
                <div>
                  <p className="font-medium text-navy">{r.title}</p>
                  <p className="text-sm text-slate-500">{r.time}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Upcoming appointment */}
      {upcomingAppt && (
        <div className="card border-l-4 border-l-brand-400">
          <h3 className="font-semibold text-navy mb-2 text-lg">Upcoming Appointment</h3>
          <p className="font-medium text-navy">{upcomingAppt.title}</p>
          {upcomingAppt.doctor_name && <p className="text-slate-500">{upcomingAppt.doctor_name}</p>}
          <p className="text-brand-600 font-semibold mt-1">
            {formatDate(upcomingAppt.appointment_date)} at {upcomingAppt.appointment_time}
          </p>
        </div>
      )}

      {/* Emergency contact */}
      {patient.emergency_contact_name && (
        <div className="card bg-red-50 border-red-200">
          <h3 className="font-semibold text-red-800 mb-2 flex items-center gap-2">
            <Phone size={16} /> Emergency Contact
          </h3>
          <p className="font-medium text-navy">{patient.emergency_contact_name}</p>
          <a href={`tel:${patient.emergency_contact_phone}`} className="text-red-600 font-semibold text-lg">
            {patient.emergency_contact_phone}
          </a>
        </div>
      )}
    </div>
  )
}
