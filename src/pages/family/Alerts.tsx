import React from 'react'
import { Bell, AlertTriangle } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { Badge } from '../../components/ui/Badge'
import { EmptyState } from '../../components/ui/EmptyState'
import { timeAgo } from '../../utils/helpers'

export default function FamilyAlerts() {
  const { user } = useAuth()
  const { getPatientsForUser, alerts } = useData()

  const myPatients = user ? getPatientsForUser(user.id, user.role) : []
  const myAlerts = alerts
    .filter(a => myPatients.some(p => p.id === a.patient_id))
    .sort((a, b) => {
      if (a.status === 'resolved' && b.status !== 'resolved') return 1
      if (b.status === 'resolved' && a.status !== 'resolved') return -1
      return b.created_at.localeCompare(a.created_at)
    })

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-navy">Alerts</h1>

      {myAlerts.length === 0 ? (
        <EmptyState
          icon={<Bell size={22} />}
          title="No alerts right now."
          description="You'll see alerts here if something needs your attention."
        />
      ) : (
        <div className="space-y-3">
          {myAlerts.map(alert => {
            const patient = myPatients.find(p => p.id === alert.patient_id)
            return (
              <div key={alert.id} className={`card border-l-4 ${
                alert.severity === 'urgent' ? 'border-l-red-500' :
                alert.severity === 'high' ? 'border-l-red-400' :
                alert.severity === 'medium' ? 'border-l-amber-400' :
                'border-l-blue-400'
              } ${alert.status === 'resolved' ? 'opacity-60' : ''}`}>
                <div className="flex items-start gap-3">
                  <AlertTriangle size={16} className={`flex-shrink-0 mt-0.5 ${
                    alert.severity === 'urgent' || alert.severity === 'high' ? 'text-red-500' :
                    alert.severity === 'medium' ? 'text-amber-500' : 'text-blue-400'
                  }`} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-medium text-navy text-sm">{alert.title}</p>
                      <Badge variant={alert.status} />
                    </div>
                    {patient && <p className="text-xs text-slate-500 mt-0.5">{patient.full_name}</p>}
                    <p className="text-sm text-slate-600 mt-1">{alert.message}</p>
                    <p className="text-xs text-slate-400 mt-1.5">{timeAgo(alert.created_at)}</p>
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
