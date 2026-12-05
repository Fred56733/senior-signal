import React, { useState } from 'react'
import { Users, UserCheck, UserX, Shield } from 'lucide-react'
import { useError } from '../../context/ErrorContext'
import { Button } from '../../components/ui/Button'
import { useData } from '../../context/DataContext'
import { useAuth } from '../../context/AuthContext'

type RoleFilter = 'all' | 'caretaker' | 'nurse' | 'family' | 'patient'

// Deactivation runs on the server (set_user_active): the account loses all
// data access immediately and the change is written to the audit log.
export default function UserManagement() {
  const { toast } = useError()
  const { profiles, setUserActive } = useData()
  const { user: me } = useAuth()
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all')

  const managedUsers = profiles.filter(u => u.id !== me?.id && u.role !== 'admin')
  const filtered = roleFilter === 'all' ? managedUsers : managedUsers.filter(u => u.role === roleFilter)

  const isDeactivated = (id: string) => profiles.find(p => p.id === id)?.active === false

  const toggleUser = async (userId: string, name: string) => {
    const wasDeactivated = isDeactivated(userId)
    if (!(await setUserActive(userId, wasDeactivated))) return
    toast(
      wasDeactivated ? `${name}'s account has been reactivated.` : `${name}'s account has been deactivated.`,
      wasDeactivated ? 'success' : 'warning',
    )
  }

  const caretakerCount = managedUsers.filter(u => u.role === 'caretaker').length
  const familyCount    = managedUsers.filter(u => u.role === 'family').length
  const deactivatedCount = managedUsers.filter(u => isDeactivated(u.id)).length

  return (
    <div className="px-5 py-6 max-w-4xl mx-auto space-y-5">
      <div>
        <div className="flex items-center gap-2 mb-1">
          <Users size={18} className="text-brand-600" />
          <h1 className="text-2xl font-bold text-navy">User Management</h1>
        </div>
        <p className="text-sm text-slate-500">
          {managedUsers.length} users · {caretakerCount} caretaker{caretakerCount !== 1 ? 's' : ''} · {familyCount} family member{familyCount !== 1 ? 's' : ''}
          {deactivatedCount > 0 && ` · ${deactivatedCount} deactivated`}
        </p>
      </div>

      {/* Role filter */}
      <div className="flex gap-2 flex-wrap">
        {(['all', 'caretaker', 'nurse', 'patient', 'family'] as const).map(r => (
          <button
            key={r}
            onClick={() => setRoleFilter(r)}
            className={`px-3 py-1.5 rounded-btn text-sm font-medium transition-colors ${
              roleFilter === r ? 'bg-brand-600 text-white' : 'bg-white border border-gray-200 text-slate-600 hover:bg-gray-50'
            }`}
          >
            {{ all: 'All Users', caretaker: 'Caretakers', nurse: 'Nurses', patient: 'Residents', family: 'Family Members' }[r]}
          </button>
        ))}
      </div>

      {/* User list */}
      <div className="space-y-3">
        {filtered.length === 0 ? (
          <div className="card text-center py-10">
            <Users size={24} className="mx-auto mb-2 text-slate-300" />
            <p className="text-slate-400 text-sm">No users in this category yet.</p>
          </div>
        ) : (
          filtered.map(u => {
            const deact = isDeactivated(u.id)
            return (
              <div key={u.id} className={`card flex items-center justify-between gap-4 transition-opacity ${deact ? 'opacity-60' : ''}`}>
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  <div className={`flex h-10 w-10 items-center justify-center rounded-full font-bold text-sm flex-shrink-0 ${
                    u.role === 'caretaker' ? 'bg-brand-100 text-brand-700' : 'bg-purple-100 text-purple-700'
                  }`}>
                    {u.full_name.charAt(0)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-semibold text-navy text-sm">{u.full_name}</p>
                      <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full uppercase tracking-wide ${
                        u.role === 'caretaker' ? 'bg-brand-100 text-brand-700' : 'bg-purple-100 text-purple-700'
                      }`}>
                        {u.role}
                      </span>
                      {deact && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-red-100 text-red-600 uppercase tracking-wide">
                          Deactivated
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">{u.email}</p>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant={deact ? 'success' : 'danger'}
                  leftIcon={deact ? <UserCheck size={13} /> : <UserX size={13} />}
                  onClick={() => toggleUser(u.id, u.full_name)}
                >
                  {deact ? 'Reactivate' : 'Deactivate'}
                </Button>
              </div>
            )
          })
        )}
      </div>

      {/* Info callout */}
      <div className="card bg-amber-50 border border-amber-100">
        <div className="flex items-start gap-3">
          <Shield size={16} className="text-amber-600 flex-shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-amber-800">How deactivation works</p>
            <p className="text-xs text-amber-700 mt-1 leading-relaxed">
              Deactivation happens on the server: the account immediately loses access to all data, on every device,
              and cannot sign in. Records are preserved. Every change is recorded in the audit log.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
