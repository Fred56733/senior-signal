import React, { useState } from 'react'
import { ChevronLeft, ChevronRight, CalendarDays, Clock, Calendar } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { localDate, addDays } from '../../lib/mappers'

const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const localYmd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

// The week is counted in facility days (YYYY-MM-DD), like check-ins and appointments.
// Each Date is local noon of that calendar day, used only for its labels.
function getWeekDays(offset: number): Date[] {
  const today = localDate()
  const [y, m, d] = today.split('-').map(Number)
  const dayOfWeek = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek
  return Array.from({ length: 7 }, (_, i) => new Date(addDays(today, mondayOffset + offset * 7 + i) + 'T12:00:00'))
}

export default function Schedule() {
  const { user } = useAuth()
  const { appointments, reminders, getPatientsForUser } = useData()
  const [weekOffset, setWeekOffset] = useState(0)

  const myPatients = user ? getPatientsForUser(user.id, user.role) : []
  const todayStr = localDate()
  const weekDays = getWeekDays(weekOffset)
  const weekDayStrs = weekDays.map(d => localYmd(d))

  const myAppointments = appointments.filter(a => myPatients.some(p => p.id === a.patient_id))
  const myActiveReminders = reminders.filter(r => myPatients.some(p => p.id === r.patient_id) && r.status === 'active')

  const weekStart = weekDays[0]
  const weekEnd   = weekDays[6]
  const weekLabel = `${weekStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${weekEnd.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`

  const apptsForDay = (dateStr: string) =>
    myAppointments.filter(a => a.appointment_date === dateStr)

  const remsForDay = (dateStr: string) =>
    myActiveReminders.filter(r => {
      if (r.repeat_frequency === 'once')    return r.date === dateStr
      if (r.repeat_frequency === 'daily')   return true
      if (r.repeat_frequency === 'weekly') {
        const refDay = new Date(r.date + 'T00:00:00').getDay()
        const curDay = new Date(dateStr + 'T00:00:00').getDay()
        return refDay === curDay
      }
      if (r.repeat_frequency === 'monthly') {
        const refDayOfMonth = new Date(r.date + 'T00:00:00').getDate()
        const curDayOfMonth = new Date(dateStr + 'T00:00:00').getDate()
        return refDayOfMonth === curDayOfMonth
      }
      return false
    })

  const hasAnythingThisWeek = weekDayStrs.some(d => apptsForDay(d).length > 0 || remsForDay(d).length > 0)

  return (
    <div className="px-5 py-6 max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-navy">Weekly Schedule</h1>
          <p className="text-sm text-slate-500 mt-0.5">{weekLabel}</p>
        </div>
        <div className="flex items-center gap-2">
          {weekOffset !== 0 && (
            <button
              onClick={() => setWeekOffset(0)}
              className="px-3 py-1.5 text-sm font-medium text-brand-600 bg-brand-50 border border-brand-200 rounded-btn hover:bg-brand-100 transition-colors"
            >
              Today
            </button>
          )}
          <div className="flex items-center border border-gray-200 rounded-btn overflow-hidden">
            <button
              onClick={() => setWeekOffset(o => o - 1)}
              aria-label="Previous week" className="flex items-center px-3 py-2 text-slate-600 hover:bg-gray-50 transition-colors"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              onClick={() => setWeekOffset(o => o + 1)}
              aria-label="Next week" className="flex items-center px-3 py-2 text-slate-600 hover:bg-gray-50 transition-colors border-l border-gray-200"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>

      {/* No patients */}
      {myPatients.length === 0 ? (
        <div className="card text-center py-10">
          <Calendar size={24} className="mx-auto mb-2 text-slate-300" />
          <p className="text-slate-400 text-sm">No patients assigned yet.</p>
        </div>
      ) : (
        <>
          {/* Week grid — horizontally scrollable on small screens */}
          <div className="overflow-x-auto rounded-card">
            <div className="grid grid-cols-7 gap-1 min-w-[560px]">
              {weekDays.map((day, i) => {
                const dateStr = weekDayStrs[i]
                const isToday = dateStr === todayStr
                const isPast  = dateStr < todayStr
                const appts = apptsForDay(dateStr)
                const rems  = remsForDay(dateStr)

                return (
                  <div
                    key={dateStr}
                    className={`flex flex-col min-h-[200px] transition-opacity ${isPast && !isToday ? 'bg-gray-50 rounded-card' : ''}`}
                  >
                    {/* Day header */}
                    <div className={`flex flex-col items-center py-2 px-1 rounded-t-lg ${isToday ? 'bg-brand-600' : 'bg-gray-100'}`}>
                      <span className={`text-[10px] font-bold uppercase tracking-widest ${isToday ? 'text-white' : 'text-slate-500'}`}>
                        {DAY_LABELS[i]}
                      </span>
                      <span className={`text-xl font-bold leading-tight ${isToday ? 'text-white' : 'text-navy'}`}>
                        {day.getDate()}
                      </span>
                    </div>

                    {/* Events */}
                    <div className={`flex-1 border border-t-0 rounded-b-lg p-1.5 space-y-1.5 ${
                      isToday ? 'border-brand-300 bg-brand-50/20' : 'border-gray-200 bg-white'
                    }`}>
                      {appts.length === 0 && rems.length === 0 && (
                        <div className="h-full min-h-[120px] flex items-center justify-center">
                          <span className="text-[10px] text-slate-200">—</span>
                        </div>
                      )}

                      {appts.map(a => {
                        const patient = myPatients.find(p => p.id === a.patient_id)
                        return (
                          <div key={a.id} className="px-1.5 py-1 bg-brand-100 rounded text-[10px] leading-snug">
                            <div className="flex items-center gap-1 mb-0.5">
                              <CalendarDays size={8} className="text-brand-600 flex-shrink-0" />
                              <span className="font-bold text-brand-800 truncate">{a.title}</span>
                            </div>
                            <p className="text-brand-600 truncate">{a.appointment_time}</p>
                            {patient && <p className="text-brand-500 truncate">{patient.first_name}</p>}
                          </div>
                        )
                      })}

                      {rems.map(r => {
                        const patient = myPatients.find(p => p.id === r.patient_id)
                        return (
                          <div key={r.id} className="px-1.5 py-1 bg-amber-100 rounded text-[10px] leading-snug">
                            <div className="flex items-center gap-1 mb-0.5">
                              <Clock size={8} className="text-amber-600 flex-shrink-0" />
                              <span className="font-bold text-amber-800 truncate">{r.title}</span>
                            </div>
                            <p className="text-amber-600 truncate">{r.time}</p>
                            {patient && <p className="text-amber-500 truncate">{patient.first_name}</p>}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Empty week message */}
          {!hasAnythingThisWeek && (
            <p className="text-center text-sm text-slate-400 py-2">Nothing scheduled this week.</p>
          )}

          {/* Legend */}
          <div className="flex items-center gap-5 text-xs text-slate-500">
            <span className="flex items-center gap-1.5">
              <CalendarDays size={12} className="text-brand-500" />
              Appointment
            </span>
            <span className="flex items-center gap-1.5">
              <Clock size={12} className="text-amber-500" />
              Reminder (daily/weekly shown on matching days)
            </span>
          </div>
        </>
      )}
    </div>
  )
}
