import React from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Users, CheckCircle2, AlertTriangle, Bell, Clock, CalendarDays, ArrowRight,
  Activity, Sparkles, TrendingUp, TrendingDown, Minus, Trophy,
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useCaretakerStats } from '../../hooks/useCaretakerStats'
import { timeAgo, formatDate } from '../../utils/helpers'
import type { Patient } from '../../types'

// ── Stat card ─────────────────────────────────────────────────────────────────

function StatCard({
  icon: Icon, label, value, color, sub, trend,
}: {
  icon: React.ElementType; label: string; value: number | string
  color: string; sub?: string; trend?: 'up' | 'down' | 'flat'
}) {
  const TrendIcon = trend === 'up' ? TrendingUp : trend === 'down' ? TrendingDown : Minus
  const trendColor = trend === 'up' ? 'text-green-500' : trend === 'down' ? 'text-red-400' : 'text-slate-400'
  return (
    <div className="card hover:shadow-card-md transition-all duration-200 group">
      <div className="flex items-start justify-between">
        <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${color} group-hover:scale-105 transition-transform`}>
          <Icon size={18} className="text-white" />
        </div>
        {trend && <TrendIcon size={14} className={trendColor} />}
      </div>
      <div className="mt-3">
        <p className="text-3xl font-bold text-navy tracking-tight">{value}</p>
        <p className="text-sm text-slate-500 mt-0.5">{label}</p>
        {sub && <p className="text-xs text-slate-400 mt-0.5">{sub}</p>}
      </div>
    </div>
  )
}

// ── Check-in progress bar ──────────────────────────────────────────────────────

function CheckInProgress({ checked, total }: { checked: number; total: number }) {
  const pct = total === 0 ? 0 : Math.round((checked / total) * 100)
  return (
    <div className="card">
      <div className="flex items-center justify-between mb-2">
        <p className="text-sm font-semibold text-navy">Today's Check-In Progress</p>
        <span className="text-sm font-bold text-brand-600">{checked} / {total}</span>
      </div>
      <div className="h-2.5 bg-gray-100 rounded-full overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-700"
          style={{
            width: `${pct}%`,
            background: pct === 100
              ? 'linear-gradient(90deg, #16a34a, #22c55e)'
              : pct > 50
              ? 'linear-gradient(90deg, #2563eb, #3b82f6)'
              : 'linear-gradient(90deg, #f59e0b, #fbbf24)',
          }}
        />
      </div>
      <p className="text-xs text-slate-400 mt-1.5">
        {pct === 100 ? '✓ All patients checked in!' : `${total - checked} patient${total - checked !== 1 ? 's' : ''} still pending`}
      </p>
    </div>
  )
}

// ── Patient status card ────────────────────────────────────────────────────────

function PatientStatusCard({ patient, lastCheckIn }: { patient: Patient; lastCheckIn?: string }) {
  const navigate = useNavigate()
  const statusDot: Record<Patient['status'], string> = {
    checked_in: 'bg-green-400',
    pending:    'bg-amber-400 animate-pulse',
    missed:     'bg-red-500',
    needs_help: 'bg-red-500 animate-ping',
    inactive:   'bg-gray-300',
  }

  return (
    <div
      className="flex items-center gap-3 py-3 px-1 border-b border-gray-50 last:border-0 hover:bg-gray-50/50 rounded-lg transition-colors cursor-pointer group"
      onClick={() => navigate(`/caretaker/patients/${patient.id}`)}
    >
      {/* Avatar */}
      <div className="relative flex-shrink-0">
        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 text-brand-700 text-sm font-bold">
          {patient.full_name.charAt(0)}
        </div>
        <span className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white ${statusDot[patient.status]}`} />
      </div>

      {/* Info */}
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-navy truncate">{patient.full_name}</p>
        <p className="text-xs text-slate-400 truncate">
          Age {patient.age}
          {lastCheckIn ? ` · ${timeAgo(lastCheckIn)}` : ' · No check-in yet'}
        </p>
      </div>

      {/* Status */}
      <div className="flex items-center gap-2 flex-shrink-0">
        <Badge variant={patient.status} dot />
        <ArrowRight size={14} className="text-slate-300 group-hover:text-brand-500 transition-colors" />
      </div>
    </div>
  )
}

// ── AI Insights placeholder ────────────────────────────────────────────────────

function AIInsightsPanel({ patients }: { patients: Patient[] }) {
  const missedCount = patients.filter(p => p.status === 'missed').length
  const needsHelp = patients.find(p => p.status === 'needs_help')
  const allGood = patients.every(p => p.status === 'checked_in')

  return (
    <div className="card border-brand-200 bg-gradient-to-br from-brand-50 to-white">
      <div className="flex items-center gap-2 mb-3">
        <Sparkles size={16} className="text-brand-600" />
        <h3 className="font-semibold text-navy text-sm">AI Care Insights</h3>
        <span className="ml-auto text-xs bg-brand-100 text-brand-600 px-2 py-0.5 rounded-full">Preview</span>
      </div>
      <div className="space-y-2 text-sm text-slate-600">
        {allGood && (
          <p className="flex items-start gap-2">
            <CheckCircle2 size={14} className="text-green-500 mt-0.5 flex-shrink-0" />
            All patients have checked in today. No action needed.
          </p>
        )}
        {needsHelp && (
          <p className="flex items-start gap-2">
            <AlertTriangle size={14} className="text-red-500 mt-0.5 flex-shrink-0" />
            <strong>{needsHelp.first_name}</strong> requested help. Consider calling or visiting.
          </p>
        )}
        {missedCount > 0 && (
          <p className="flex items-start gap-2">
            <Clock size={14} className="text-amber-500 mt-0.5 flex-shrink-0" />
            {missedCount} patient{missedCount > 1 ? 's have' : ' has'} missed check-ins today. A follow-up call is recommended.
          </p>
        )}
        {!allGood && !needsHelp && missedCount === 0 && (
          <p className="flex items-start gap-2">
            <Activity size={14} className="text-brand-500 mt-0.5 flex-shrink-0" />
            Some check-ins are still pending. No urgent concerns detected.
          </p>
        )}
      </div>
      <p className="text-xs text-slate-400 mt-3 pt-3 border-t border-brand-100">
        AI summaries are informational only and not medical advice.
      </p>
    </div>
  )
}

// ── Main dashboard ─────────────────────────────────────────────────────────────

export default function CaretakerDashboard() {
  const { user } = useAuth()
  const { getPatientsForUser, checkIns, alerts, reminders, appointments } = useData()
  const stats = useCaretakerStats(user?.id ?? '')
  const navigate = useNavigate()

  const myPatients = user ? getPatientsForUser(user.id, user.role) : []
  const today = new Date().toISOString().slice(0, 10)

  const checkedInCount = myPatients.filter(p => p.status === 'checked_in').length
  const missedCount = myPatients.filter(p => p.status === 'missed').length
  const needsHelpCount = myPatients.filter(p => p.status === 'needs_help').length
  const activeAlerts = alerts.filter(a => myPatients.some(p => p.id === a.patient_id) && a.status !== 'resolved')
  const newAlerts = activeAlerts.filter(a => a.status === 'new')
  const urgentAlerts = newAlerts.filter(a => a.severity === 'urgent' || a.severity === 'high')

  const todayReminders = reminders.filter(r =>
    myPatients.some(p => p.id === r.patient_id) && r.status === 'active',
  ).slice(0, 5)

  const upcomingAppts = appointments
    .filter(a => myPatients.some(p => p.id === a.patient_id) && a.appointment_date >= today)
    .sort((a, b) => a.appointment_date.localeCompare(b.appointment_date))
    .slice(0, 3)

  const recentActivity = [
    ...checkIns
      .filter(c => myPatients.some(p => p.id === c.patient_id) && c.status !== 'pending')
      .map(c => ({ type: 'checkin' as const, time: c.created_at, patientId: c.patient_id, data: c })),
    ...alerts
      .filter(a => myPatients.some(p => p.id === a.patient_id))
      .map(a => ({ type: 'alert' as const, time: a.created_at, patientId: a.patient_id, data: a })),
  ].sort((a, b) => b.time.localeCompare(a.time)).slice(0, 6)

  const getLastCheckIn = (patientId: string) => {
    const ci = checkIns.filter(c => c.patient_id === patientId && c.status === 'completed')
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
    return ci?.created_at
  }

  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'

  return (
    <div className="px-5 py-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-navy">
            {greeting}{user?.full_name ? `, ${user.full_name.split(' ')[0]}` : ''}.
          </h1>
          <p className="text-slate-500 text-sm mt-0.5">
            {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
          </p>
        </div>
        <Button
          size="sm"
          leftIcon={<Users size={14} />}
          onClick={() => navigate('/caretaker/patients/add')}
          variant="secondary"
        >
          Add Patient
        </Button>
      </div>

      {/* Urgent alerts banner */}
      {urgentAlerts.length > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-card px-5 py-4 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-red-100 flex-shrink-0">
              <AlertTriangle size={16} className="text-red-600" />
            </div>
            <div>
              <p className="text-sm font-bold text-red-800">
                {urgentAlerts.length === 1 ? 'Urgent alert requires attention' : `${urgentAlerts.length} urgent alerts require attention`}
              </p>
              <p className="text-xs text-red-600 mt-0.5">{urgentAlerts[0].title}</p>
            </div>
          </div>
          <Button size="sm" variant="danger" onClick={() => navigate('/caretaker/alerts')}>
            View Now
          </Button>
        </div>
      )}

      {/* Stats row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          icon={Users}
          label="Total patients"
          value={myPatients.length}
          color="bg-brand-600"
          sub="under your care"
        />
        <StatCard
          icon={CheckCircle2}
          label="Checked in"
          value={checkedInCount}
          color="bg-green-600"
          sub="today"
          trend={checkedInCount === myPatients.length ? 'up' : 'flat'}
        />
        <StatCard
          icon={AlertTriangle}
          label="Missed / needs help"
          value={missedCount + needsHelpCount}
          color={missedCount + needsHelpCount > 0 ? 'bg-red-500' : 'bg-slate-400'}
          trend={missedCount + needsHelpCount > 0 ? 'down' : 'flat'}
        />
        <StatCard
          icon={Bell}
          label="Active alerts"
          value={newAlerts.length}
          color={newAlerts.length > 0 ? 'bg-amber-500' : 'bg-slate-400'}
          sub={urgentAlerts.length > 0 ? `${urgentAlerts.length} urgent` : 'none urgent'}
        />
      </div>

      {/* Progress bar */}
      <CheckInProgress checked={checkedInCount} total={myPatients.length} />

      {/* Main grid */}
      <div className="grid lg:grid-cols-3 gap-5">
        {/* Patient list */}
        <div className="lg:col-span-2 card">
          <div className="flex items-center justify-between mb-1">
            <h2 className="font-semibold text-navy">Patient Status</h2>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => navigate('/caretaker/patients')}
              rightIcon={<ArrowRight size={14} />}
            >
              All patients
            </Button>
          </div>
          <p className="text-xs text-slate-400 mb-3">Click any patient to view their full profile.</p>

          {myPatients.length === 0 ? (
            <div className="text-center py-8">
              <p className="text-slate-400 text-sm">No patients yet.</p>
              <Button
                size="sm"
                className="mt-3"
                onClick={() => navigate('/caretaker/patients/add')}
              >
                Add Your First Patient
              </Button>
            </div>
          ) : (
            <div>
              {/* Sort: needs_help first, then missed, then pending, then checked_in */}
              {[...myPatients]
                .sort((a, b) => {
                  const order = { needs_help: 0, missed: 1, pending: 2, checked_in: 3, inactive: 4 }
                  return (order[a.status] ?? 5) - (order[b.status] ?? 5)
                })
                .slice(0, 8)
                .map(patient => (
                  <PatientStatusCard
                    key={patient.id}
                    patient={patient}
                    lastCheckIn={getLastCheckIn(patient.id)}
                  />
                ))}
            </div>
          )}
        </div>

        {/* Right column */}
        <div className="space-y-5">
          {/* Achievements — only shown when at least one badge earned */}
          {stats.badges.length > 0 && (
            <div className="card bg-gradient-to-br from-amber-50 to-white border-amber-200 space-y-2.5">
              <div className="flex items-center gap-2">
                <Trophy size={14} className="text-amber-500" />
                <p className="text-sm font-semibold text-navy">Your Achievements</p>
                {stats.totalCaretakers > 1 && (
                  <span className="ml-auto text-[10px] font-semibold text-amber-600 bg-amber-100 px-2 py-0.5 rounded-full">
                    #{stats.rank} of {stats.totalCaretakers}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {stats.badges.map(b => (
                  <span key={b} className="text-[11px] font-semibold px-2 py-1 rounded-full bg-white border border-amber-200 text-amber-700">
                    {b}
                  </span>
                ))}
              </div>
              <p className="text-xs text-amber-700/70">
                {stats.badges.length === 1
                  ? 'You\'ve earned an achievement this period!'
                  : `You've earned ${stats.badges.length} achievements — great work!`}
              </p>
            </div>
          )}

          {/* AI Insights */}
          {myPatients.length > 0 && <AIInsightsPanel patients={myPatients} />}

          {/* Alerts */}
          <div className="card">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-navy">Alerts</h2>
              {newAlerts.length > 0 && (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 text-[11px] font-bold text-white">
                  {newAlerts.length}
                </span>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => navigate('/caretaker/alerts')}
                rightIcon={<ArrowRight size={14} />}
                className="ml-auto"
              >
                All
              </Button>
            </div>
            {newAlerts.length === 0 ? (
              <div className="flex flex-col items-center py-4 text-center">
                <CheckCircle2 size={20} className="text-green-400 mb-1" />
                <p className="text-sm text-slate-400">No active alerts.</p>
              </div>
            ) : (
              <div className="space-y-2">
                {newAlerts.slice(0, 4).map(alert => {
                  const patient = myPatients.find(p => p.id === alert.patient_id)
                  return (
                    <button
                      key={alert.id}
                      onClick={() => navigate('/caretaker/alerts')}
                      className="w-full flex items-start gap-2.5 p-2.5 rounded-btn bg-gray-50 hover:bg-red-50 text-left transition-colors"
                    >
                      <div className={`mt-1 h-2 w-2 rounded-full flex-shrink-0 ${
                        alert.severity === 'urgent' ? 'bg-red-500 animate-pulse' :
                        alert.severity === 'high' ? 'bg-red-400' :
                        alert.severity === 'medium' ? 'bg-amber-400' : 'bg-blue-400'
                      }`} />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-navy leading-snug line-clamp-2">{alert.title}</p>
                        <p className="text-xs text-slate-400 mt-0.5">{patient?.full_name} · {timeAgo(alert.created_at)}</p>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* Today's schedule */}
          <div className="card">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-navy">Today's Reminders</h2>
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
                    <div key={r.id} className="flex items-center gap-2.5 p-2.5 rounded-btn bg-amber-50">
                      <Clock size={14} className="text-amber-500 flex-shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-navy truncate">{r.title}</p>
                        <p className="text-xs text-slate-400">{patient?.first_name} · {r.time}</p>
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
                    <div key={a.id} className="flex items-center gap-2.5 p-2.5 rounded-btn bg-brand-50">
                      <CalendarDays size={14} className="text-brand-500 flex-shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-navy truncate">{a.title}</p>
                        <p className="text-xs text-slate-400">{patient?.first_name} · {formatDate(a.appointment_date)}</p>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Recent activity feed */}
      {recentActivity.length > 0 && (
        <div className="card">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-navy">Recent Activity</h2>
            <Activity size={16} className="text-slate-400" />
          </div>
          <div className="space-y-3">
            {recentActivity.map((item, idx) => {
              const patient = myPatients.find(p => p.id === item.patientId)
              if (item.type === 'checkin') {
                const ci = item.data as typeof checkIns[0]
                return (
                  <div key={idx} className="flex items-start gap-3">
                    <div className={`mt-1 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full ${
                      ci.needs_help ? 'bg-red-100 text-red-500' : 'bg-green-100 text-green-600'
                    }`}>
                      {ci.needs_help ? <AlertTriangle size={12} /> : <CheckCircle2 size={12} />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-navy">
                        <span className="font-medium">{patient?.full_name}</span>
                        {ci.needs_help ? ' requested help' : ' checked in'}
                        {ci.check_in_time && ` at ${ci.check_in_time}`}
                      </p>
                      <p className="text-xs text-slate-400">{timeAgo(item.time)}</p>
                    </div>
                  </div>
                )
              } else {
                const alert = item.data as typeof alerts[0]
                return (
                  <div key={idx} className="flex items-start gap-3">
                    <div className="mt-1 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-600">
                      <Bell size={12} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-navy line-clamp-1">
                        <span className="font-medium">{patient?.full_name}</span> — {alert.title}
                      </p>
                      <p className="text-xs text-slate-400">{timeAgo(item.time)}</p>
                    </div>
                    <Badge variant={alert.status} className="flex-shrink-0" />
                  </div>
                )
              }
            })}
          </div>
        </div>
      )}
    </div>
  )
}
