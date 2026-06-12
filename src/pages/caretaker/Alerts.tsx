import React, { useState } from 'react'
import { AlertTriangle, CheckCircle2, Clock, Bell, MessageSquare } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { useError } from '../../context/ErrorContext'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { timeAgo, capitalize } from '../../utils/helpers'
import type { AlertStatus } from '../../types'

const STATUS_FILTERS: { label: string; value: AlertStatus | 'all' }[] = [
  { label: 'All Active', value: 'all' },
  { label: 'New',        value: 'new' },
  { label: 'In Progress',value: 'in_progress' },
  { label: 'Resolved',   value: 'resolved' },
]

const SEVERITY_ICON: Record<string, string> = {
  urgent: 'text-red-600',
  high: 'text-red-500',
  medium: 'text-amber-500',
  low: 'text-blue-500',
}

export default function Alerts() {
  const { user } = useAuth()
  const { alerts, updateAlertStatus, getPatientsForUser } = useData()
  const { toast } = useError()
  const [filter, setFilter] = useState<AlertStatus | 'all'>('all')

  const myPatients = user ? getPatientsForUser(user.id, user.role) : []

  const filtered = alerts
    .filter(a => myPatients.some(p => p.id === a.patient_id))
    .filter(a => filter === 'all' ? a.status !== 'resolved' : a.status === filter)
    .sort((a, b) => {
      const sev = { urgent: 0, high: 1, medium: 2, low: 3 }
      if (a.status === 'resolved' && b.status !== 'resolved') return 1
      if (b.status === 'resolved' && a.status !== 'resolved') return -1
      return (sev[a.severity] ?? 4) - (sev[b.severity] ?? 4) || b.created_at.localeCompare(a.created_at)
    })

  return (
    <div className="px-5 py-6 max-w-4xl mx-auto space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-navy">Alerts</h1>
        <p className="text-sm text-slate-500">
          {alerts.filter(a => myPatients.some(p => p.id === a.patient_id) && a.status === 'new').length} new alert(s) need attention
        </p>
      </div>

      {/* Filters */}
      <div className="flex gap-2 flex-wrap">
        {STATUS_FILTERS.map(f => (
          <button
            key={f.value}
            onClick={() => setFilter(f.value)}
            className={`px-3 py-1.5 rounded-btn text-sm font-medium transition-colors ${
              filter === f.value
                ? 'bg-brand-600 text-white'
                : 'bg-white border border-gray-200 text-slate-600 hover:bg-gray-50'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Alert list */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={<Bell size={22} />}
          title={filter === 'all' ? 'No active alerts right now.' : `No ${filter.replace('_', ' ')} alerts.`}
          description="All clear — check back later."
        />
      ) : (
        <div className="space-y-3">
          {filtered.map(alert => {
            const patient = myPatients.find(p => p.id === alert.patient_id)
            return (
              <div key={alert.id} className={`card border-l-4 ${
                alert.alert_type === 'family_message' ? 'border-l-purple-400 bg-purple-50/30' :
                alert.severity === 'urgent' ? 'border-l-red-500' :
                alert.severity === 'high' ? 'border-l-red-400' :
                alert.severity === 'medium' ? 'border-l-amber-400' :
                'border-l-blue-400'
              }`}>
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3 flex-1 min-w-0">
                    {alert.alert_type === 'family_message'
                      ? <MessageSquare size={18} className="flex-shrink-0 mt-0.5 text-purple-500" />
                      : <AlertTriangle size={18} className={`flex-shrink-0 mt-0.5 ${SEVERITY_ICON[alert.severity]}`} />
                    }
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-medium text-navy text-sm">{alert.title}</p>
                        <Badge variant={alert.severity} />
                        <Badge variant={alert.status} />
                      </div>
                      {patient && <p className="text-xs text-slate-500 mt-0.5">{patient.full_name}</p>}
                      <p className="text-sm text-slate-600 mt-1">{alert.message}</p>
                      <p className="text-xs text-slate-400 mt-1.5">{timeAgo(alert.created_at)}</p>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex flex-col gap-1.5 flex-shrink-0">
                    {alert.status === 'new' && (
                      <Button size="sm" variant="secondary" onClick={() => { updateAlertStatus(alert.id, 'in_progress'); toast('Alert marked in progress', 'info') }}>
                        Mark in progress
                      </Button>
                    )}
                    {alert.status === 'in_progress' && (
                      <Button size="sm" variant="success" leftIcon={<CheckCircle2 size={14} />} onClick={() => { updateAlertStatus(alert.id, 'resolved'); toast('Alert resolved', 'success') }}>
                        Resolve
                      </Button>
                    )}
                    {alert.status === 'resolved' && (
                      <span className="text-xs text-green-600 font-medium flex items-center gap-1">
                        <CheckCircle2 size={13} /> Resolved
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
