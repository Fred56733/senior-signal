import React, { useEffect, useState } from 'react'
import { CheckCircle2, AlertTriangle, Smile, Meh, Frown, Phone, Pill, Calendar, UserCheck } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { useError } from '../../context/ErrorContext'
import { formatDate } from '../../utils/helpers'
import { localDate, lastDays } from '../../lib/mappers'
import { saveHelpContact, readHelpContact } from '../../lib/helpContact'

type Step = 'prompt' | 'wellness' | 'done_ok' | 'done_help'

export default function PatientHome() {
  const { user } = useAuth()
  const { getPatientsForUser, checkIns, getRemindersForPatient, getAppointmentsForPatient, submitCheckIn: submitCheckInRpc, getCaretakersForPatient } = useData()
  const { toast, logError } = useError()

  const myPatients = user ? getPatientsForUser(user.id, user.role) : []
  const patient = myPatients[0]

  const today = localDate()
  const todayCI = patient
    ? checkIns.find(c => c.patient_id === patient.id && c.check_in_date === today && c.status !== 'pending')
    : undefined

  const [step, setStep] = useState<Step>(
    todayCI ? (todayCI.needs_help ? 'done_help' : 'done_ok') : 'prompt',
  )
  const [mood, setMood] = useState<'good' | 'okay' | 'not_great' | ''>('')
  const [tookMed, setTookMed] = useState<boolean | null>(null)
  const [needsContact, setNeedsContact] = useState<boolean | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [showCelebration, setShowCelebration] = useState(false)

  // Data arrives after the first render; show today's result once it does.
  useEffect(() => {
    if (todayCI && step === 'prompt') setStep(todayCI.needs_help ? 'done_help' : 'done_ok')
  }, [todayCI?.id])

  // Assigned caretaker. Name + phone are cached on this device so the help
  // screen can still offer a call button with no network (I-02).
  const liveCaretaker = patient ? getCaretakersForPatient(patient.id)[0] : undefined
  useEffect(() => {
    if (liveCaretaker) saveHelpContact({ name: liveCaretaker.full_name, phone: liveCaretaker.phone })
  }, [liveCaretaker?.id, liveCaretaker?.phone])
  const myCaretaker = liveCaretaker ?? readHelpContact()
  const [helpOffline, setHelpOffline] = useState(false)

  const todayReminders = patient ? getRemindersForPatient(patient.id).filter(r => r.status === 'active').slice(0, 4) : []
  const upcomingAppts = patient
    ? getAppointmentsForPatient(patient.id)
        .filter(a => a.appointment_date >= today)
        .sort((a, b) => a.appointment_date.localeCompare(b.appointment_date))
        .slice(0, 2)
    : []

  const submitCheckIn = async (help: boolean) => {
    if (!patient || !user) return
    setSubmitting(true)
    try {
      const result = await submitCheckInRpc(patient.id, help ? 'help' : 'ok', {
        mood: mood || undefined,
        took_medication: tookMed ?? undefined,
        notes: needsContact ? 'Patient requested contact from caregiver.' : undefined,
      })
      if (help) {
        // The help screen always shows, even if the request did not get through:
        // it never fails silently, and it offers 911 and the caretaker either way.
        setHelpOffline(!result)
        setStep('done_help')
        if (result) toast('Your caregiver has been alerted.', 'warning')
      } else if (result) {
        setStep('done_ok')
        setShowCelebration(true)
        setTimeout(() => setShowCelebration(false), 2000)
        toast('Check-in submitted successfully!', 'success')
      }
    } catch (err) {
      logError(err instanceof Error ? err : String(err), 'PatientHome.submitCheckIn')
      if (help) { setHelpOffline(true); setStep('done_help') }
      else toast('Failed to submit check-in. Please try again.', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  const handleIAmOkay = () => setStep('wellness')
  const handleNeedHelp = () => submitCheckIn(true)

  if (!patient) {
    return (
      <div className="px-5 py-12 text-center">
        <div className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-gray-100 text-slate-600 mb-4">
          <AlertTriangle size={24} />
        </div>
        <p className="text-slate-600">No patient profile found.</p>
        <p className="text-lg text-slate-600 mt-1">Please contact your caregiver to get set up.</p>
      </div>
    )
  }

  return (
    <div className="px-4 py-6 max-w-lg mx-auto space-y-4">
      {/* Celebration overlay */}
      {showCelebration && (
        <div aria-hidden="true" className="fixed inset-0 pointer-events-none z-50 flex items-center justify-center">
          <div className="text-center animate-bounce">
            <div className="text-6xl">🎉</div>
          </div>
        </div>
      )}

      {/* Greeting */}
      <div className="text-center pb-2">
        <h1 className="text-3xl font-bold text-navy leading-tight">
          Hi, {patient.first_name}! 👋
        </h1>
        <p className="text-slate-600 text-lg mt-1">How are you today?</p>
        <p className="text-lg text-slate-600 mt-1">
          {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
        </p>
      </div>

      {/* ── Step: Prompt ── */}
      {step === 'prompt' && (
        <div className="bg-white rounded-card shadow-card-md border border-gray-100 p-6 text-center space-y-5">
          <div>
            <div className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-brand-100 text-brand-600 mb-3">
              <CheckCircle2 size={32} />
            </div>
            <h2 className="text-xl font-bold text-navy">Daily Check-In</h2>
            <p className="text-slate-600 mt-1">Let your caregiver know how you're doing today.</p>
          </div>

          <div className="space-y-3">
            <button
              onClick={handleIAmOkay}
              disabled={submitting}
              className="w-full py-6 px-6 rounded-card text-white font-bold text-xl transition-all duration-150 disabled:opacity-50 active:scale-95 shadow-md hover:shadow-lg"
              style={{ background: 'linear-gradient(135deg, #166534, #15803d)' }}
            >
              ✓  I'm okay
            </button>
            <button
              onClick={handleNeedHelp}
              disabled={submitting}
              className="w-full py-4 px-6 rounded-card font-semibold text-lg transition-all duration-150 disabled:opacity-50 active:scale-95 border-2 border-red-200 text-red-600 hover:bg-red-50"
            >
              {submitting ? 'Sending…' : '🆘  I need help'}
            </button>
          </div>
        </div>
      )}

      {/* ── Step: Wellness ── */}
      {step === 'wellness' && (
        <div className="bg-white rounded-card shadow-card-md border border-gray-100 p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold text-navy">A few quick questions</h2>
            <span className="text-lg text-slate-600">Optional</span>
          </div>

          {/* Mood */}
          <div>
            <p className="font-semibold text-navy mb-3 text-lg">How are you feeling?</p>
            <div className="flex gap-3">
              {([
                { val: 'good',     icon: Smile,  label: 'Good',     bg: 'bg-green-50',  border: 'border-green-400', text: 'text-green-700' },
                { val: 'okay',     icon: Meh,    label: 'Okay',     bg: 'bg-amber-50',  border: 'border-amber-400', text: 'text-amber-700' },
                { val: 'not_great',icon: Frown,  label: 'Not great',bg: 'bg-red-50',    border: 'border-red-400',   text: 'text-red-700' },
              ] as const).map(({ val, icon: Icon, label, bg, border, text }) => (
                <button
                  key={val}
                  onClick={() => setMood(mood === val ? '' : val)}
                  className={`flex-1 flex flex-col items-center gap-2 py-4 rounded-card border-2 transition-all ${
                    mood === val ? `${bg} ${border} ${text} scale-105` : `border-gray-200 text-slate-600 hover:border-gray-300`
                  }`}
                >
                  <Icon size={30} />
                  <span className="text-lg font-semibold">{label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Medication */}
          <div>
            <p className="font-semibold text-navy mb-3 text-lg">Did you take your medication?</p>
            <div className="flex gap-3">
              {[{ val: true, label: 'Yes ✓', cls: 'bg-green-50 border-green-400 text-green-700' }, { val: false, label: 'Not yet', cls: 'bg-red-50 border-red-300 text-red-600' }].map(({ val, label, cls }) => (
                <button
                  key={String(val)}
                  onClick={() => setTookMed(tookMed === val ? null : val)}
                  className={`flex-1 py-4 rounded-card border-2 text-lg font-semibold transition-all ${
                    tookMed === val ? `${cls} scale-105` : 'border-gray-200 text-slate-600 hover:border-gray-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Contact */}
          <div>
            <p className="font-semibold text-navy mb-3 text-lg">Would you like your caregiver to call you?</p>
            <div className="flex gap-3">
              {[{ val: true, label: 'Yes please' }, { val: false, label: 'No thanks' }].map(({ val, label }) => (
                <button
                  key={String(val)}
                  onClick={() => setNeedsContact(needsContact === val ? null : val)}
                  className={`flex-1 py-4 rounded-card border-2 text-lg font-semibold transition-all ${
                    needsContact === val ? 'border-brand-500 bg-brand-50 text-brand-700 scale-105' : 'border-gray-200 text-slate-600 hover:border-gray-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Submit */}
          <button
            onClick={() => submitCheckIn(false)}
            disabled={submitting}
            className="w-full py-4 rounded-card text-white font-bold text-lg transition-all disabled:opacity-50 active:scale-95"
            style={{ background: submitting ? '#475569' : 'linear-gradient(135deg, #1d4ed8, #2563eb)' }}
          >
            {submitting ? 'Submitting…' : 'Submit Check-In →'}
          </button>

          <button
            onClick={() => submitCheckIn(false)}
            className="w-full min-h-[60px] text-lg font-semibold text-slate-700 hover:text-navy underline underline-offset-4"
          >
            Skip questions and submit
          </button>
        </div>
      )}

      {/* ── Done: Okay ── */}
      {step === 'done_ok' && (
        <div className="bg-white rounded-card shadow-card-md border border-gray-100 p-6 text-center space-y-3">
          <div className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-green-100 text-green-600 text-3xl">
            ✓
          </div>
          <h2 className="text-2xl font-bold text-navy">Thanks for checking in!</h2>
          <p className="text-slate-600 text-lg">Your caregiver has been updated. Have a wonderful day.</p>
          <div className="mt-2 pt-3 border-t border-gray-100">
            <p className="text-lg text-slate-600">
              Checked in at {new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
            </p>
          </div>
          {/* Help is always accepted, even after checking in (design I-01/I-02). */}
          <button
            onClick={handleNeedHelp}
            disabled={submitting}
            className="w-full min-h-[60px] rounded-btn bg-red-700 hover:bg-red-800 text-white text-xl font-bold mt-2"
          >
            {submitting ? 'Sending…' : 'I need help'}
          </button>
        </div>
      )}

      {/* ── Done: Needs help ── */}
      {step === 'done_help' && (
        <div className="bg-red-50 border border-red-200 rounded-card shadow-card-md p-6 text-center space-y-3">
          <div className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-red-100 text-3xl">
            🆘
          </div>
          {helpOffline ? (
            <>
              <h2 className="text-2xl font-bold text-navy">We could not send your request.</h2>
              <p className="text-red-700 text-lg">Please call for help using a button below.</p>
            </>
          ) : (
            <>
              <h2 className="text-2xl font-bold text-navy">Help is on the way.</h2>
              <p className="text-red-700 text-lg">Your caregiver has been notified and will be in touch shortly.</p>
            </>
          )}
          <p className="text-lg font-semibold text-red-700 mt-2">
            If you are badly hurt or very unwell, call 911.
          </p>
          <div className="flex flex-col gap-3 pt-2">
            <a href="tel:911" className="flex items-center justify-center min-h-[60px] rounded-btn bg-red-600 text-white text-xl font-bold">
              Call 911
            </a>
            {myCaretaker?.phone && (
              <a href={`tel:${myCaretaker.phone}`} className="flex items-center justify-center min-h-[60px] rounded-btn bg-white border-2 border-red-300 text-red-700 text-xl font-bold">
                Call {myCaretaker.full_name.split(' ')[0]}
              </a>
            )}
          </div>
        </div>
      )}

      {/* 7-day mood history */}
      {(() => {
        const last7 = lastDays(7)
        const ciByDate: Record<string, typeof checkIns[0]> = {}
        checkIns.filter(c => c.patient_id === patient.id).forEach(ci => { ciByDate[ci.check_in_date] = ci })
        const hasMoodData = last7.some(d => ciByDate[d]?.mood)
        if (!hasMoodData) return null
        return (
          <div className="bg-white rounded-card shadow-card border border-gray-100 p-5">
            <h3 className="font-bold text-navy text-lg mb-3">Your Week</h3>
            <div className="flex gap-2">
              {last7.map(date => {
                const ci = ciByDate[date]
                const isToday = date === today
                const moodEmoji = ci?.mood === 'good' ? '😊' : ci?.mood === 'okay' ? '😐' : ci?.mood === 'not_great' ? '😔' : null
                const moodBg = ci?.mood === 'good' ? 'bg-green-100 border-green-300' : ci?.mood === 'okay' ? 'bg-amber-100 border-amber-300' : ci?.mood === 'not_great' ? 'bg-red-100 border-red-300' : 'bg-gray-100 border-gray-200'
                const d = new Date(date + 'T00:00:00')
                return (
                  <div key={date} className="flex-1 flex flex-col items-center gap-1">
                    <div className={`h-10 w-full rounded-btn border-2 flex items-center justify-center text-lg ${moodBg} ${isToday ? 'ring-2 ring-brand-400 ring-offset-1' : ''}`}>
                      {moodEmoji ?? (ci?.status === 'completed' ? <span className="text-lg text-slate-600">✓</span> : null)}
                    </div>
                    <span className="text-lg text-slate-600">{d.toLocaleDateString('en-US', { weekday: 'narrow' })}</span>
                  </div>
                )
              })}
            </div>
            <div className="flex gap-3 mt-2.5">
              {(['😊 Good', '😐 Okay', '😔 Not great'] as const).map(label => (
                <span key={label} className="text-lg text-slate-600">{label}</span>
              ))}
            </div>
          </div>
        )
      })()}

      {/* Reminders */}
      {todayReminders.length > 0 && (
        <div className="bg-white rounded-card shadow-card border border-gray-100 p-5">
          <h3 className="font-bold text-navy text-lg mb-3 flex items-center gap-2">
            <Pill size={18} className="text-amber-500" /> Today's Reminders
          </h3>
          <div className="space-y-2">
            {todayReminders.map(r => (
              <div key={r.id} className="flex items-center gap-3 p-3 bg-amber-50 rounded-btn">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-white border border-amber-200 text-xl flex-shrink-0">
                  {r.reminder_type === 'medication' ? '💊' :
                   r.reminder_type === 'hydration' ? '💧' :
                   r.reminder_type === 'exercise' ? '🚶' :
                   r.reminder_type === 'meal' ? '🍽️' : '✅'}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-navy">{r.title}</p>
                  <p className="text-lg text-slate-600">{r.time}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Upcoming appointments */}
      {upcomingAppts.length > 0 && (
        <div className="bg-white rounded-card shadow-card border border-gray-100 p-5">
          <h3 className="font-bold text-navy text-lg mb-3 flex items-center gap-2">
            <Calendar size={18} className="text-brand-500" /> Upcoming
          </h3>
          {upcomingAppts.map(a => (
            <div key={a.id} className="p-3 bg-brand-50 rounded-btn border border-brand-100">
              <p className="font-bold text-navy text-lg">{a.title}</p>
              {a.doctor_name && <p className="text-slate-600">{a.doctor_name}</p>}
              <p className="text-brand-700 font-semibold mt-1">
                {formatDate(a.appointment_date)} · {a.appointment_time}
              </p>
              {a.transportation_needed && (
                <p className="text-amber-800 text-lg mt-1">🚗 Transportation arranged</p>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Emergency contact */}
      {patient.emergency_contact_name && (
        <div className="bg-white rounded-card shadow-card border border-red-100 p-5">
          <h3 className="font-bold text-red-700 text-lg mb-3 flex items-center gap-2">
            <Phone size={16} aria-hidden /> Your contact person
          </h3>
          <p className="font-bold text-navy text-xl">{patient.emergency_contact_name}</p>
          <a
            href={`tel:${patient.emergency_contact_phone}`}
            className="mt-2 flex items-center justify-center gap-2 w-full min-h-[60px] py-3.5 bg-red-700 hover:bg-red-800 text-white font-bold rounded-card text-lg transition-colors active:scale-95"
          >
            <Phone size={20} /> {patient.emergency_contact_phone}
          </a>
        </div>
      )}

      {/* Care Team */}
      {myCaretaker && (
        <div className="bg-white rounded-card shadow-card border border-brand-100 p-5">
          <h3 className="font-bold text-navy text-lg mb-3 flex items-center gap-2">
            <UserCheck size={16} className="text-brand-500" /> Your Care Team
          </h3>
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-brand-700 font-bold text-lg flex-shrink-0">
              {myCaretaker.full_name.charAt(0)}
            </div>
            <div>
              <p className="font-bold text-navy text-lg">{myCaretaker.full_name}</p>
              <p className="text-slate-600">{myCaretaker.email}</p>
              {myCaretaker.phone && (
                <a href={`tel:${myCaretaker.phone}`} className="mt-2 inline-flex items-center gap-2 min-h-[60px] min-w-[60px] px-4 rounded-btn border-2 border-brand-200 text-brand-700 font-semibold text-lg">
                  {myCaretaker.phone}
                </a>
              )}
            </div>
          </div>
        </div>
      )}


      {/* Bottom spacing for nav */}
      <div className="h-4" />
    </div>
  )
}
