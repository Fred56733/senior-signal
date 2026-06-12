import React, { useState } from 'react'
import { AlertTriangle, CheckCircle2, Bell } from 'lucide-react'
import { useData } from '../../context/DataContext'
import { useError } from '../../context/ErrorContext'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { timeAgo } from '../../utils/helpers'
import type { AlertStatus } from '../../types'

export default function AdminAlerts() {
  const { alerts, patients, updateAlertStatus } = useData()
  const { toast } = useError()
  const [filter, setFilter] = useState<AlertStatus | 'all'>('all')

  const filtered = alerts
    .filter(a => filter === 'all' ? a.status !== 'resolved' : a.status === filter)
    .sort((a, b) => {
      const sev = { urgent: 0, high: 1, medium: 2, low: 3 }
      return (sev[a.severity] ?? 4) - (sev[b.severity] ?? 4) || b.created_at.localeCompare(a.created_at)
    })

  return (
    <div className="px-5 py-6 max-w-4xl mx-auto space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-navy">All Alerts</h1>
        <p className="text-sm text-slate-500">{alerts.filter(a => a.status === 'new').length} new alert(s) across all patients</p>
      </div>

      <div className="flex gap-2 flex-wrap">
        {(['all', 'new', 'in_progress', 'resolved'] as const).map(f => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-btn text-sm font-medium transition-colors ${
              filter === f ? 'bg-brand-600 text-white' : 'bg-white border border-gray-200 text-slate-600 hover:bg-gray-50'
            }`}
          >
            {f === 'all' ? 'Active' : f === 'in_progress' ? 'In Progress' : f.charAt(0).toUpperCase() + f.slice(1)}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={<Bell size={22} />} title="No alerts." description="All quiet across the system." />
      ) : (
        <div className="space-y-3">
          {filtered.map(alert => {
            const patient = patients.find(p => p.id === alert.patient_id)
            return (
              <div key={alert.id} className={`card border-l-4 ${
                alert.severity === 'urgent' ? 'border-l-red-500' :
                alert.severity === 'high' ? 'border-l-red-400' :
                alert.severity === 'medium' ? 'border-l-amber-400' : 'border-l-blue-400'
              }`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2 flex-1 min-w-0">
                    <AlertTriangle size={16} className={`flex-shrink-0 mt-0.5 ${
                      alert.severity === 'urgent' || alert.severity === 'high' ? 'text-red-500' : 'text-amber-500'
                    }`} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-medium text-navy text-sm">{alert.title}</p>
                        <Badge variant={alert.severity} />
                        <Badge variant={alert.status} />
                      </div>
                      {patient && <p className="text-xs text-slate-500 mt-0.5">{patient.full_name}</p>}
                      <p className="text-sm text-slate-600 mt-1">{alert.message}</p>
                      <p className="text-xs text-slate-400 mt-1">{timeAgo(alert.created_at)}</p>
                    </div>
                  </div>
                  <div className="flex gap-1.5 flex-shrink-0">
                    {alert.status === 'new' && (
                      <Button size="sm" variant="secondary" onClick={() => { updateAlertStatus(alert.id, 'in_progress'); toast('Alert marked in progress', 'info') }}>
                        Start
                      </Button>
                    )}
                    {alert.status !== 'resolved' && (
                      <Button size="sm" variant="success" leftIcon={<CheckCircle2 size={13} />} onClick={() => { updateAlertStatus(alert.id, 'resolved'); toast('Alert resolved', 'success') }}>
                        Resolve
                      </Button>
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
