import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { LogOut, User, Bell } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Toggle } from '../../components/ui/Toggle'
import { useNotifPrefs } from '../../hooks/useNotifPrefs'

const NOTIF_ITEMS = [
  { key: 'missed_checkin', label: 'Missed check-in alerts',  desc: 'Notify me when a check-in is missed' },
  { key: 'needs_help',     label: 'Help requests',           desc: 'Immediate alert when patient requests help' },
  { key: 'new_updates',    label: 'Caretaker updates',       desc: 'Notify me when new updates are shared' },
]

export default function FamilySettings() {
  const { user, logout, updateUser } = useAuth()
  const navigate = useNavigate()
  const [name, setName] = useState(user?.full_name ?? '')
  const [saved, setSaved] = useState(false)

  const { isOn, toggle } = useNotifPrefs(user?.id)

  const handleSave = () => {
    updateUser({ full_name: name })
    setSaved(true)
    setTimeout(() => setSaved(false), 2500)
  }

  const handleLogout = () => { logout(); navigate('/') }

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-navy">Settings</h1>

      <div className="card space-y-4">
        <div className="flex items-center gap-2">
          <User size={16} className="text-brand-600" />
          <h2 className="font-semibold text-navy">Your Profile</h2>
        </div>
        <div className="flex items-center gap-3 py-1">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-purple-100 text-purple-700 font-bold">
            {user?.full_name.charAt(0).toUpperCase()}
          </div>
          <div>
            <p className="font-semibold text-navy">{user?.full_name}</p>
            <p className="text-sm text-slate-500">{user?.email}</p>
            <span className="text-xs bg-purple-100 text-purple-700 px-2 py-0.5 rounded-full">Family Member</span>
          </div>
        </div>
        <Input label="Full name" value={name} onChange={e => setName(e.target.value)} />
        <div className="flex items-center gap-3">
          <Button onClick={handleSave} size="sm">Save Changes</Button>
          {saved && <span className="text-sm text-green-600">Saved!</span>}
        </div>
      </div>

      <div className="card space-y-4">
        <div className="flex items-center gap-2">
          <Bell size={16} className="text-brand-600" />
          <h2 className="font-semibold text-navy">Notifications</h2>
        </div>
        {NOTIF_ITEMS.map(item => (
          <div key={item.key} className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-navy">{item.label}</p>
              <p className="text-xs text-slate-500">{item.desc}</p>
            </div>
            <Toggle checked={isOn(item.key)} onChange={() => toggle(item.key)} label={item.label} />
          </div>
        ))}
      </div>

      <div className="card">
        <Button variant="danger" leftIcon={<LogOut size={16} />} onClick={handleLogout} fullWidth>
          Sign out
        </Button>
      </div>
    </div>
  )
}
