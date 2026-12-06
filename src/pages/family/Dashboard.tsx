import React, { useState } from 'react'
import { CheckCircle2, AlertTriangle, CalendarDays, Phone, TrendingUp, MessageSquare, Send } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { localDate, lastDays, checkedInAt, newestCheckInFirst } from '../../lib/mappers'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { formatDate, timeAgo } from '../../utils/helpers'

export default function FamilyDashboard() {
  const { user } = useAuth()
  const { getPatientsForUser, checkIns, alerts, getAppointmentsForPatient, getNotesForPatient, sendMessage: sendMessageRpc, rsvpAppointment } = useData()

  const myPatients = user ? getPatientsForUser(user.id, user.role) : []
  const today = localDate()

  const handleRsvp = (apptId: string, status: 'confirmed' | 'declined') => {
    rsvpAppointment(apptId, status)
  }

  const [msgPatient, setMsgPatient] = useState<string | null>(null)
  const [msgText, setMsgText] = useState('')
  const [msgSent, setMsgSent] = useState<string | null>(null)

  const sendMessage = async (patientId: string, _patientName: string) => {
    if (!msgText.trim() || !user) return
    if (!(await sendMessageRpc(patientId, msgText.trim()))) return
    setMsgText('')
    setMsgPatient(null)
    setMsgSent(patientId)
    setTimeout(() => setMsgSent(null), 3000)
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-navy">Overview</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
        </p>
      </div>

      {myPatients.length === 0 ? (
        <div className="card text-center py-10">
          <p className="text-slate-500">No patients connected to your account yet.</p>
          <p className="text-sm text-slate-400 mt-1">Ask your caregiver to invite you to a patient profile.</p>
        </div>
      ) : (
        myPatients.map(patient => {
          const patientCIs = checkIns.filter(c => c.patient_id === patient.id)
            .sort((a, b) => b.created_at.localeCompare(a.created_at))
          const todayCI = patientCIs.find(c => c.check_in_date === today)
          const lastCI = patientCIs.filter(c => c.status === 'completed').sort(newestCheckInFirst)[0]
          const patientAlerts = alerts.filter(a => a.patient_id === patient.id && a.status !== 'resolved')
          const upcomingAppt = getAppointmentsForPatient(patient.id)
            .filter(a => a.appointment_date >= today)
            .sort((a, b) => a.appointment_date.localeCompare(b.appointment_date))[0]
          const familyNotes = getNotesForPatient(patient.id, ['family_visible'])
          // Show only what is shared. The server already withholds the rest; hiding the
          // empty cards stops "no appointments" being read as a fact.
          const shares = (c: string) => !patient.shared_categories || patient.shared_categories.includes(c)
          const SHARE_LABEL: Record<string, string> = { check_in: 'daily check-in', care_status: 'meals and medicine', alerts: 'alerts', appointments: 'appointments', notes: 'shared notes', ai_updates: 'written updates' }

          return (
            <div key={patient.id} className="space-y-4">
              {/* Patient header card */}
              <div className="card">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-3">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-brand-700 font-bold text-lg">
                      {patient.full_name.charAt(0)}
                    </div>
                    <div>
                      <h2 className="text-xl font-bold text-navy">{patient.full_name}</h2>
                      {patient.age > 0 && <p className="text-sm text-slate-500">Age {patient.age}</p>}
                    </div>
                  </div>
                  <Badge variant={patient.status} dot />
                </div>
              </div>

              {/* Urgent alerts */}
              {patientAlerts.filter(a => a.severity === 'urgent' || a.severity === 'high').map(alert => (
                <div key={alert.id} className="card bg-red-50 border-red-200">
                  <div className="flex items-start gap-3">
                    <AlertTriangle size={18} className="text-red-600 flex-shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-red-800">{alert.title}</p>
                      <p className="text-sm text-red-700 mt-0.5">{alert.message}</p>
                      <p className="text-xs text-red-500 mt-1">{timeAgo(alert.created_at)}</p>
                    </div>
                  </div>
                </div>
              ))}

              <p className="text-xs text-slate-500 -mt-1">
                {patient.first_name} shares with you: {(patient.shared_categories ?? []).map(c => SHARE_LABEL[c] ?? c).join(', ') || 'nothing yet'}.
              </p>

              {/* Status grid */}
              <div className="grid sm:grid-cols-2 gap-4">
                {/* Check-in status */}
                {shares('check_in') && <div className="card">
                  <div className="flex items-center gap-2 mb-2">
                    <CheckCircle2 size={16} className="text-green-500" />
                    <h3 className="font-semibold text-navy">Today's Check-In</h3>
                  </div>
                  {todayCI ? (
                    <div>
                      <Badge variant={todayCI.status} />
                      {todayCI.check_in_time && (
                        <p className="text-sm text-slate-500 mt-1">at {todayCI.check_in_time}</p>
                      )}
                      {todayCI.mood && (
                        <p className="text-sm text-slate-500 mt-0.5 capitalize">
                          Feeling: {todayCI.mood.replace('_', ' ')}
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-sm text-slate-500">{patient.first_name} hasn't checked in yet today.</p>
                  )}
                  {lastCI && !todayCI && (
                    <p className="text-xs text-slate-400 mt-1">Last: {timeAgo(checkedInAt(lastCI))}</p>
                  )}
                </div>}

                {/* Upcoming appointment */}
                {shares('appointments') && <div className="card">
                  <div className="flex items-center gap-2 mb-2">
                    <CalendarDays size={16} className="text-brand-500" />
                    <h3 className="font-semibold text-navy">Next Appointment</h3>
                  </div>
                  {upcomingAppt ? (
                    <div>
                      <p className="font-medium text-navy">{upcomingAppt.title}</p>
                      {upcomingAppt.doctor_name && <p className="text-sm text-slate-500">{upcomingAppt.doctor_name}</p>}
                      <p className="text-sm text-brand-600 font-semibold mt-1">
                        {formatDate(upcomingAppt.appointment_date)} · {upcomingAppt.appointment_time}
                      </p>
                      <div className="mt-2">
                        {upcomingAppt.rsvp_status === 'confirmed' ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-600 bg-green-50 border border-green-200 px-2 py-0.5 rounded-full">
                            ✓ Confirmed
                          </span>
                        ) : upcomingAppt.rsvp_status === 'declined' ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-500 bg-red-50 border border-red-200 px-2 py-0.5 rounded-full">
                            ✕ Can't make it
                          </span>
                        ) : (
                          <div className="flex gap-2 mt-1">
                            <button
                              onClick={() => handleRsvp(upcomingAppt.id, 'confirmed')}
                              className="flex-1 py-1.5 text-xs font-semibold rounded-btn bg-green-50 border border-green-300 text-green-700 hover:bg-green-100 transition-colors"
                            >
                              ✓ Confirm
                            </button>
                            <button
                              onClick={() => handleRsvp(upcomingAppt.id, 'declined')}
                              className="flex-1 py-1.5 text-xs font-semibold rounded-btn bg-gray-50 border border-gray-200 text-slate-500 hover:bg-gray-100 transition-colors"
                            >
                              Can't make it
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-slate-500">No upcoming appointments.</p>
                  )}
                </div>}
              </div>

              {/* Emergency contact */}
              {patient.emergency_contact_name && (
                <div className="card">
                  <div className="flex items-center gap-2 mb-2">
                    <Phone size={16} className="text-red-500" />
                    <h3 className="font-semibold text-navy">Emergency Contact</h3>
                  </div>
                  <p className="font-medium text-navy">{patient.emergency_contact_name}</p>
                  <a href={`tel:${patient.emergency_contact_phone}`} className="text-red-600 font-semibold">
                    {patient.emergency_contact_phone}
                  </a>
                </div>
              )}

              {/* 7-day check-in strip */}
              {shares('check_in') && (() => {
                const last7 = lastDays(7)
                const ciByDate: Record<string, typeof patientCIs[0]> = {}
                patientCIs.forEach(ci => { ciByDate[ci.check_in_date] = ci })
                const checkedCount = last7.filter(d => {
                  const ci = ciByDate[d]
                  return ci && (ci.status === 'completed' || ci.status === 'needs_help')
                }).length
                return (
                  <div className="card">
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-2">
                        <TrendingUp size={15} className="text-brand-500" />
                        <h3 className="font-semibold text-navy">7-Day Check-In</h3>
                      </div>
                      <span className="text-sm font-bold text-brand-600">
                        {checkedCount}/7{ciByDate[today] && ['completed', 'needs_help'].includes(ciByDate[today].status) ? '' : ' so far'}
                      </span>
                    </div>
                    <div className="flex gap-1.5">
                      {last7.map(date => {
                        const ci = ciByDate[date]
                        const isToday = date === today
                        const bg = !ci ? 'bg-gray-200' :
                          ci.status === 'completed' ? 'bg-green-400' :
                          ci.status === 'needs_help' ? 'bg-red-500' : 'bg-amber-300'
                        const d = new Date(date + 'T00:00:00')
                        return (
                          <div key={date} className="flex-1 flex flex-col items-center gap-1">
                            <div className={`h-8 w-full rounded ${bg} ${isToday ? 'ring-2 ring-brand-400 ring-offset-1' : ''}`} />
                            <span className="text-[10px] text-slate-400">{d.toLocaleDateString('en-US', { weekday: 'narrow' })}</span>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })()}

              {/* Message caretaker */}
              <div className="card">
                <div className="flex items-center gap-2 mb-3">
                  <MessageSquare size={15} className="text-brand-500" />
                  <h3 className="font-semibold text-navy">Message Caretaker</h3>
                </div>
                {msgSent === patient.id ? (
                  <p className="text-sm text-green-600 flex items-center gap-2">
                    <CheckCircle2 size={14} /> Message sent to the care team.
                  </p>
                ) : msgPatient === patient.id ? (
                  <div className="space-y-3">
                    <textarea
                      value={msgText}
                      onChange={e => setMsgText(e.target.value)}
                      placeholder={`Leave a message for ${patient.first_name}'s caretaker…`}
                      rows={3}
                      className="w-full text-sm border border-gray-200 rounded-btn px-3 py-2 focus:outline-none focus:ring-2 focus:ring-brand-500 resize-none"
                    />
                    <div className="flex gap-2 justify-end">
                      <Button size="sm" variant="secondary" onClick={() => { setMsgPatient(null); setMsgText('') }}>Cancel</Button>
                      <Button size="sm" leftIcon={<Send size={13} />} onClick={() => sendMessage(patient.id, patient.first_name)} disabled={!msgText.trim()}>
                        Send
                      </Button>
                    </div>
                  </div>
                ) : (
                  <button
                    onClick={() => setMsgPatient(patient.id)}
                    className="w-full flex items-center gap-2 px-4 py-2.5 border border-dashed border-brand-300 rounded-btn text-sm text-brand-600 hover:bg-brand-50 transition-colors"
                  >
                    <MessageSquare size={14} /> Leave a message for the care team
                  </button>
                )}
              </div>

              {/* Caretaker updates */}
              {shares('notes') && familyNotes.length > 0 && (
                <div className="card space-y-3">
                  <h3 className="font-semibold text-navy">Caretaker Updates</h3>
                  {familyNotes.slice(0, 3).map(note => (
                    <div key={note.id} className="py-2 border-b border-gray-50 last:border-0">
                      <p className="text-sm text-slate-700">{note.note_text}</p>
                      <p className="text-xs text-slate-400 mt-1">{timeAgo(note.created_at)}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })
      )}
    </div>
  )
}
