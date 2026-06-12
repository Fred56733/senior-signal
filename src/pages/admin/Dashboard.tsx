import React from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Users, CheckCircle2, AlertTriangle, Shield, Star, TrendingUp, ArrowRight, Activity,
} from 'lucide-react'
import { useData } from '../../context/DataContext'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { timeAgo } from '../../utils/helpers'

function StatCard({ icon: Icon, label, value, color, sub }: {
  icon: React.ElementType; label: string; value: number | string; color: string; sub?: string
}) {
  return (
    <div className="card hover:shadow-card-md transition-all group">
      <div className="flex items-start justify-between">
        <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${color} group-hover:scale-105 transition-transform`}>
          <Icon size={18} className="text-white" />
        </div>
      </div>
      <div className="mt-3">
        <p className="text-3xl font-bold text-navy">{value}</p>
        <p className="text-sm text-slate-500 mt-0.5">{label}</p>
        {sub && <p className="text-xs text-slate-400 mt-0.5">{sub}</p>}
      </div>
    </div>
  )
}

function StarRow({ rating }: { rating: number }) {
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map(s => (
        <Star
          key={s}
          size={13}
          className={s <= Math.round(rating) ? 'text-amber-400 fill-amber-400' : 'text-gray-200 fill-gray-200'}
        />
      ))}
    </div>
  )
}

export default function AdminDashboard() {
  const navigate = useNavigate()
  const { patients, alerts, getAllCaretakers, getCaretakerPatients, getAvgRating, getRatingsForCaretaker, checkIns } = useData()

  const caretakers = getAllCaretakers().filter(u => u.role === 'caretaker')
  const today = new Date().toISOString().slice(0, 10)

  const totalPatients = patients.length
  const checkedInToday = patients.filter(p => p.status === 'checked_in').length
  const activeAlerts = alerts.filter(a => a.status !== 'resolved').length
  const urgentAlerts = alerts.filter(a => a.status === 'new' && (a.severity === 'urgent' || a.severity === 'high')).length

  const allRatings = caretakers.flatMap(c => getRatingsForCaretaker(c.id))
  const overallAvg = allRatings.length > 0
    ? Math.round((allRatings.reduce((s, r) => s + r.rating, 0) / allRatings.length) * 10) / 10
    : 0

  const recentActivity = [
    ...checkIns
      .filter(c => c.status !== 'pending')
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 4)
      .map(c => ({ type: 'checkin' as const, data: c, time: c.created_at })),
    ...alerts
      .filter(a => a.status === 'new')
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 2)
      .map(a => ({ type: 'alert' as const, data: a, time: a.created_at })),
  ].sort((a, b) => b.time.localeCompare(a.time)).slice(0, 6)

  return (
    <div className="px-5 py-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <div className="flex items-center gap-2 mb-1">
          <Shield size={18} className="text-brand-600" />
          <span className="text-xs font-bold text-brand-600 uppercase tracking-widest">Admin Dashboard</span>
        </div>
        <h1 className="text-2xl font-bold text-navy">Organisation Overview</h1>
        <p className="text-slate-500 text-sm">
          {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
        </p>
      </div>

      {/* Urgent banner */}
      {urgentAlerts > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-card px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <AlertTriangle size={18} className="text-red-600 flex-shrink-0" />
            <p className="text-sm font-semibold text-red-800">
              {urgentAlerts} urgent alert{urgentAlerts > 1 ? 's' : ''} across your patients
            </p>
          </div>
          <Button size="sm" variant="danger" onClick={() => navigate('/admin/alerts')}>View</Button>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <StatCard icon={Shield}       label="Caretakers"       value={caretakers.length}     color="bg-navy"        sub="active staff" />
        <StatCard icon={Users}        label="Total patients"   value={totalPatients}          color="bg-brand-600"   sub="under care" />
        <StatCard icon={CheckCircle2} label="Checked in today" value={checkedInToday}         color="bg-green-600"   sub={`of ${totalPatients}`} />
        <StatCard icon={AlertTriangle}label="Active alerts"    value={activeAlerts}           color={activeAlerts > 0 ? 'bg-red-500' : 'bg-slate-400'} />
        <StatCard icon={Star}         label="Avg caretaker rating" value={overallAvg > 0 ? `${overallAvg} ★` : '—'} color="bg-amber-500" sub={`${allRatings.length} review${allRatings.length !== 1 ? 's' : ''}`} />
      </div>

      {/* Main grid */}
      <div className="grid lg:grid-cols-3 gap-5">
        {/* Caretaker overview */}
        <div className="lg:col-span-2 card">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-navy">Caretaker Performance</h2>
            <Button size="sm" variant="ghost" onClick={() => navigate('/admin/caretakers')} rightIcon={<ArrowRight size={14} />}>
              All caretakers
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100">
                  <th className="text-left py-2 pr-4 text-xs font-semibold text-slate-500 uppercase tracking-wide">Caretaker</th>
                  <th className="text-left py-2 pr-4 text-xs font-semibold text-slate-500 uppercase tracking-wide">Patients</th>
                  <th className="text-left py-2 pr-4 text-xs font-semibold text-slate-500 uppercase tracking-wide">Checked in</th>
                  <th className="text-left py-2 text-xs font-semibold text-slate-500 uppercase tracking-wide">Rating</th>
                </tr>
              </thead>
              <tbody>
                {caretakers.map(ct => {
                  const ctPatients = getCaretakerPatients(ct.id)
                  const ctChecked = ctPatients.filter(p => p.status === 'checked_in').length
                  const avgRating = getAvgRating(ct.id)
                  const ratingCount = getRatingsForCaretaker(ct.id).length
                  return (
                    <tr key={ct.id} className="border-b border-gray-50 hover:bg-gray-50/50 transition-colors">
                      <td className="py-3 pr-4">
                        <div className="flex items-center gap-2">
                          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-brand-700 text-xs font-bold flex-shrink-0">
                            {ct.full_name.charAt(0)}
                          </div>
                          <div>
                            <p className="font-medium text-navy">{ct.full_name}</p>
                            <p className="text-xs text-slate-400">{ct.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 pr-4 text-slate-600">{ctPatients.length}</td>
                      <td className="py-3 pr-4">
                        <span className={`font-medium ${ctChecked === ctPatients.length && ctPatients.length > 0 ? 'text-green-600' : 'text-slate-600'}`}>
                          {ctChecked}/{ctPatients.length}
                        </span>
                      </td>
                      <td className="py-3">
                        {avgRating > 0 ? (
                          <div className="flex items-center gap-1.5">
                            <StarRow rating={avgRating} />
                            <span className="text-xs text-slate-500">{avgRating} ({ratingCount})</span>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">No ratings yet</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right column */}
        <div className="space-y-5">
          {/* Patient status breakdown */}
          <div className="card">
            <h2 className="font-semibold text-navy mb-3">Patient Status Breakdown</h2>
            <div className="space-y-2">
              {[
                { label: 'Checked In', status: 'checked_in' as const, color: 'bg-green-500' },
                { label: 'Pending',    status: 'pending'    as const, color: 'bg-amber-400' },
                { label: 'Missed',     status: 'missed'     as const, color: 'bg-red-400' },
                { label: 'Needs Help', status: 'needs_help' as const, color: 'bg-red-600' },
              ].map(({ label, status, color }) => {
                const count = patients.filter(p => p.status === status).length
                const pct = totalPatients === 0 ? 0 : Math.round((count / totalPatients) * 100)
                return (
                  <div key={status}>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-slate-600">{label}</span>
                      <span className="font-medium text-navy">{count} ({pct}%)</span>
                    </div>
                    <div className="h-1.5 bg-gray-100 rounded-full">
                      <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Recent alerts */}
          <div className="card">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-navy">Recent Alerts</h2>
              <Button size="sm" variant="ghost" onClick={() => navigate('/admin/alerts')} rightIcon={<ArrowRight size={14} />}>
                All
              </Button>
            </div>
            {alerts.filter(a => a.status === 'new').length === 0 ? (
              <p className="text-sm text-slate-400 text-center py-3">No active alerts.</p>
            ) : (
              <div className="space-y-2">
                {alerts.filter(a => a.status === 'new').slice(0, 4).map(alert => {
                  const patient = patients.find(p => p.id === alert.patient_id)
                  return (
                    <div key={alert.id} className="flex items-start gap-2 p-2 rounded-btn bg-gray-50">
                      <div className={`mt-1 h-2 w-2 rounded-full flex-shrink-0 ${alert.severity === 'urgent' ? 'bg-red-500 animate-pulse' : 'bg-amber-400'}`} />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-navy line-clamp-1">{alert.title}</p>
                        <p className="text-xs text-slate-400">{patient?.full_name} · {timeAgo(alert.created_at)}</p>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Recent activity */}
      <div className="card">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-semibold text-navy">Recent System Activity</h2>
          <Activity size={16} className="text-slate-400" />
        </div>
        <div className="space-y-3">
          {recentActivity.map((item, i) => {
            const patient = patients.find(p => p.id === item.data.patient_id)
            if (item.type === 'checkin') {
              const ci = item.data as typeof checkIns[0]
              return (
                <div key={i} className="flex items-center gap-3">
                  <div className={`h-6 w-6 flex items-center justify-center rounded-full flex-shrink-0 ${ci.needs_help ? 'bg-red-100 text-red-500' : 'bg-green-100 text-green-600'}`}>
                    <CheckCircle2 size={12} />
                  </div>
                  <p className="text-sm text-navy flex-1">
                    <span className="font-medium">{patient?.full_name ?? 'Patient'}</span>
                    {ci.needs_help ? ' requested help' : ' checked in'}
                  </p>
                  <span className="text-xs text-slate-400 flex-shrink-0">{timeAgo(item.time)}</span>
                </div>
              )
            } else {
              const alert = item.data as typeof alerts[0]
              return (
                <div key={i} className="flex items-center gap-3">
                  <div className="h-6 w-6 flex items-center justify-center rounded-full bg-amber-100 text-amber-600 flex-shrink-0">
                    <AlertTriangle size={12} />
                  </div>
                  <p className="text-sm text-navy flex-1 line-clamp-1">
                    <span className="font-medium">{patient?.full_name ?? 'Patient'}</span> — {alert.title}
                  </p>
                  <span className="text-xs text-slate-400 flex-shrink-0">{timeAgo(item.time)}</span>
                </div>
              )
            }
          })}
        </div>
      </div>
    </div>
  )
}
