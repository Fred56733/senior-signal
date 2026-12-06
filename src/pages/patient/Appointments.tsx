import React from 'react'
import { CalendarDays, MapPin } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { EmptyState } from '../../components/ui/EmptyState'
import { formatDate } from '../../utils/helpers'
import { localDate } from '../../lib/mappers'

export default function PatientAppointments() {
  const { user } = useAuth()
  const { getPatientsForUser, getAppointmentsForPatient } = useData()

  const myPatients = user ? getPatientsForUser(user.id, user.role) : []
  const patient = myPatients[0]
  const today = localDate()
  const appointments = patient
    ? getAppointmentsForPatient(patient.id).sort((a, b) => a.appointment_date.localeCompare(b.appointment_date))
    : []
  const upcoming = appointments.filter(a => a.appointment_date >= today)
  const past = appointments.filter(a => a.appointment_date < today)

  return (
    <div className="px-4 py-6 max-w-lg mx-auto space-y-5">
      <h1 className="text-2xl font-bold text-navy">Your Appointments</h1>
      {appointments.length === 0 ? (
        <EmptyState icon={<CalendarDays size={24} />} title="No visits on the calendar." description="Your caregiver will add them here." large />
      ) : (
        <>
          {upcoming.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-lg font-semibold text-slate-600 uppercase tracking-wide">Coming Up</h2>
              {upcoming.map(a => (
                <div key={a.id} className="card border-l-4 border-l-brand-400">
                  <p className="font-bold text-navy text-lg">{a.title}</p>
                  {a.doctor_name && <p className="text-slate-600 mt-0.5">{a.doctor_name}</p>}
                  {a.location && (
                    <p className="text-lg text-slate-600 flex items-center gap-1 mt-1">
                      <MapPin size={13} /> {a.location}
                    </p>
                  )}
                  <p className="text-brand-600 font-semibold text-lg mt-2">
                    {formatDate(a.appointment_date)}
                  </p>
                  <p className="text-slate-600">{a.appointment_time}</p>
                  {a.transportation_needed && (
                    <p className="text-amber-800 text-lg mt-1 font-medium">🚗 Transportation needed</p>
                  )}
                </div>
              ))}
            </div>
          )}
          {past.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-lg font-semibold text-slate-600 uppercase tracking-wide">Past Appointments</h2>
              {past.slice(0, 3).map(a => (
                <div key={a.id} className="card opacity-60">
                  <p className="font-semibold text-navy">{a.title}</p>
                  <p className="text-lg text-slate-600">{formatDate(a.appointment_date)} · {a.appointment_time}</p>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
