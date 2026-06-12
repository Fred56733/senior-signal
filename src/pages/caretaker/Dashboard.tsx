import React from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Users, CheckCircle2, AlertTriangle, Bell, Clock, CalendarDays, ArrowRight, TrendingUp,
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { timeAgo, formatDate } from '../../utils/helpers'
import type { Patient } from '../../types'

function StatCard({ icon: Icon, label, value, color }: {
  icon: React.ElementType; label: string; value: number | string; color: string
}) {
  return (
    <div className="card flex items-center gap-4">
      <div className={`flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl ${color}`}>
        <Icon size={20} className="text-white" />
      </div>
      <div>
        <p className="text-2xl font-bold text-navy">{value}</p>
        <p className="text-sm text-slate-500">{label}</p>
      </div>
    </div>
  )
}

function PatientRow({ patient, lastCheckIn }: { patient: Patient; lastCheckIn?: string }) {
  const navigate = useNavigate()
  return (
    <div className="flex items-center justify-between py-3 border-b border-gray-50 last:border-0">
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 text-brand-700 text-sm font-semibold flex-shrink-0">
          {patient.full_name.charAt(0)}
        </div>
        <div>
          <p className="text-sm font-medium text-navy">{patient.full_name}</p>
          <p className="text-xs text-slate-400">
            {lastCheckIn ? `Checked in ${timeAgo(lastCheckIn)}` : 'No check-in yet'}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <Badge variant={patient.status} dot />
        <Button size="sm" variant="ghost" onClick={() => navigate(`/caretaker/patients/${patient.id}`)}>
          View
        </Button>
      </div>
    </div>
  )
}

export default function CaretakerDashboard() {
  const { user } = useAuth()
  const { getPatientsForUser, checkIns, alerts, reminders, appointments } = useData()
  const navigate = useNavigate()

  const myPatients = user ? getPatientsForUser(user.id, user.role) : []
  const today = new Date().toISOString().slice(0, 10)

  const checkedInCount = myPatients.filter(p => p.status === 'checked_in').length
  const missedCount = myPatients.filter(p => p.status === 'missed').length
  const needsHelpCount = myPatients.filter(p => p.status === 'needs_help').length
  const activeAlerts = alerts.filter(a => a.status !== 'resolved')
  const newAlerts = activeAlerts.filter(a => a.status === 'new')

  const todayReminders = reminders.filter(r =>
    myPatients.some(p => p.id === r.patient_id) && r.status === 'active',
  ).slice(0, 4)

  const upcomingAppts = appointments
    .filter(a => myPatients.some(p => p.id === a.patient_id) && a.appointment_date >= today)
    .sort((a, b) => a.appointment_date.localeCompare(b.appointment_date))
    .slice(0, 3)

  const recentCheckIns = checkIns
    .filter(c => myPatients.some(p => p.id === c.patient_id) && c.status === 'completed')
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 5)

  const getLastCheckIn = (patientId: string) => {
    const ci = checkIns.filter(c => c.patient_id === patientId && c.status === 'completed')
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
    return ci?.created_at
  }

  return (
    <div className="px-5 py-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-navy">
          Good morning{user?.full_name ? `, ${user.full_name.split(' ')[0]}` : ''}.
        </h1>
        <p className="text-slate-500 text-sm mt-0.5">
          {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
        </p>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard icon={Users}         label="Total patients"    value={myPatients.length}  color="bg-brand-600" />
        <StatCard icon={CheckCircle2}  label="Checked in today"  value={checkedInCount}     color="bg-green-600" />
        <StatCard icon={AlertTriangle} label="Missed check-ins"  value={missedCount + needsHelpCount} color="bg-red-500" />
        <StatCard icon={Bell}          label="Active alerts"     value={newAlerts.length}   color="bg-amber-500" />
      </div>

      {/* Urgent alerts banner */}
      {newAlerts.filter(a => a.severity === 'urgent' || a.severity === 'high').length > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-card px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <AlertTriangle size={20} className="text-red-600 flex-shrink-0" />
            <div>
              <p className="text-sm font-semibold text-red-800">
                {newAlerts.filter(a => a.severity === 'urgent' || a.severity === 'high').length} urgent alert(s) need your attention
              </p>
              <p className="text-xs text-red-600 mt-0.5">
                {newAlerts.find(a => a.severity === 'urgent' || a.severity === 'high')?.title}
              </p>
            </div>
          </div>
          <Button size="sm" variant="danger" onClick={() => navigate('/caretaker/alerts')}>
            View Alerts
          </Button>
        </div>
      )}

      <div className="grid lg:grid-cols-3 gap-5">
        {/* Patient overview */}
        <div className="lg:col-span-2 card">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-navy">Patient Status</h2>
            <Button size="sm" variant="ghost" onClick={() => navigate('/caretaker/patients')} rightIcon={<ArrowRight size={14} />}>
              All patients
            </Button>
          </div>
          {myPatients.length === 0 ? (
            <div className="text-center py-8 text-slate-400 text-sm">
              No patients yet.{' '}
              <button onClick={() => navigate('/caretaker/patients')} className="text-brand-600 hover:underline">Add your first patient</button>
            </div>
          ) : (
            <div>
              {myPatients.slice(0, 6).map(patient => (
                <PatientRow key={patient.id} patient={patient} lastCheckIn={getLastCheckIn(patient.id)} />
              ))}
            </div>
          )}
        </div>

        {/* Right column */}
        <div className="space-y-5">
          {/* Alerts */}
          <div className="card">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-navy">Alerts</h2>
              <Button size="sm" variant="ghost" onClick={() => navigate('/caretaker/alerts')} rightIcon={<ArrowRight size={14} />}>
                All
              </Button>
            </div>
            {newAlerts.length === 0 ? (
              <p className="text-sm text-slate-400 py-4 text-center">No active alerts right now.</p>
            ) : (
              <div className="space-y-2">
                {newAlerts.slice(0, 3).map(alert => {
                  const patient = myPatients.find(p => p.id === alert.patient_id)
                  return (
                    <div key={alert.id} className="flex items-start gap-2.5 p-2.5 rounded-btn bg-gray-50">
                      <div className={`mt-0.5 h-2 w-2 rounded-full flex-shrink-0 ${
                        alert.severity === 'urgent' ? 'bg-red-500' :
                        alert.severity === 'high' ? 'bg-red-400' :
                        alert.severity === 'medium' ? 'bg-amber-500' : 'bg-blue-400'
                      }`} />
                      <div>
                        <p className="text-xs font-medium text-navy leading-snug">{alert.title}</p>
                        {patient && <p className="text-xs text-slate-400 mt-0.5">{patient.full_name}</p>}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Today's schedule */}
          <div className="card">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-navy">Today&apos;s Reminders</h2>
              <Button size="sm" variant="ghost" onClick={() => navigate('/caretaker/reminders')} rightIcon={<ArrowRight size={14} />}>
                All
              </Button>
            </div>
            {todayReminders.length === 0 ? (
              <p className="text-sm text-slate-400 py-4 text-center">No reminders for today.</p>
            ) : (
              <div className="space-y-2">
                {todayReminders.map(r => {
                  const patient = myPatients.find(p => p.id === r.patient_id)
                  return (
                    <div key={r.id} className="flex items-center gap-2.5 p-2.5 rounded-btn bg-gray-50">
                      <Clock size={14} className="text-amber-500 flex-shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-navy truncate">{r.title}</p>
                        <p className="text-xs text-slate-400">{patient?.full_name} · {r.time}</p>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Upcoming appointments */}
          <div className="card">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-navy">Upcoming Appointments</h2>
              <Button size="sm" variant="ghost" onClick={() => navigate('/caretaker/appointments')} rightIcon={<ArrowRight size={14} />}>
                All
              </Button>
            </div>
            {upcomingAppts.length === 0 ? (
              <p className="text-sm text-slate-400 py-4 text-center">No upcoming appointments.</p>
            ) : (
              <div className="space-y-2">
                {upcomingAppts.map(a => {
                  const patient = myPatients.find(p => p.id === a.patient_id)
                  return (
                    <div key={a.id} className="flex items-center gap-2.5 p-2.5 rounded-btn bg-gray-50">
                      <CalendarDays size={14} className="text-brand-500 flex-shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-navy truncate">{a.title}</p>
                        <p className="text-xs text-slate-400">{patient?.full_name} · {formatDate(a.appointment_date)}</p>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
