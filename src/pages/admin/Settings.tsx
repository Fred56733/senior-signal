import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { LogOut, Shield, Bell } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Toggle } from '../../components/ui/Toggle'
import { useNotifPrefs } from '../../hooks/useNotifPrefs'

const ORG_KEY = 'ss_org_settings'

function loadOrg() {
  try {
    const raw = localStorage.getItem(ORG_KEY)
    return raw ? JSON.parse(raw) : { orgName: '', supportEmail: '' }
  } catch {
    return { orgName: '', supportEmail: '' }
  }
}

const NOTIF_ITEMS = [
  { key: 'urgent_alerts',        label: 'Urgent patient alerts' },
  { key: 'daily_summary',        label: 'Daily system summary' },
  { key: 'new_caretaker',        label: 'New caretaker registrations' },
  { key: 'weekly_report',        label: 'Weekly performance report' },
]

export default function AdminSettings() {
  const { user, logout, updateUser } = useAuth()
  const navigate = useNavigate()
  const [name, setName] = useState(user?.full_name ?? '')
  const [profileSaved, setProfileSaved] = useState(false)

  const org = loadOrg()
  const [orgName, setOrgName] = useState<string>(org.orgName)
  const [supportEmail, setSupportEmail] = useState<string>(org.supportEmail)
  const [orgSaved, setOrgSaved] = useState(false)

  const { isOn, toggle } = useNotifPrefs(user?.id)

  const handleSaveProfile = () => {
    updateUser({ full_name: name })
    setProfileSaved(true)
    setTimeout(() => setProfileSaved(false), 2500)
  }

  const handleSaveOrg = () => {
    localStorage.setItem(ORG_KEY, JSON.stringify({ orgName, supportEmail }))
    setOrgSaved(true)
    setTimeout(() => setOrgSaved(false), 2500)
  }

  return (
    <div className="px-5 py-6 max-w-2xl mx-auto space-y-5">
      <div className="flex items-center gap-2">
        <Shield size={18} className="text-brand-600" />
        <h1 className="text-2xl font-bold text-navy">Admin Settings</h1>
      </div>

      {/* Profile */}
      <div className="card space-y-4">
        <h2 className="font-semibold text-navy">Administrator Profile</h2>
        <div className="flex items-center gap-3 py-1">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-navy text-white font-bold text-lg">
            {user?.full_name.charAt(0).toUpperCase()}
          </div>
          <div>
            <p className="font-semibold text-navy">{user?.full_name}</p>
            <p className="text-sm text-slate-500">{user?.email}</p>
            <span className="text-xs bg-navy text-white px-2 py-0.5 rounded-full">Administrator</span>
          </div>
        </div>
        <Input label="Display name" value={name} onChange={e => setName(e.target.value)} />
        <div className="flex items-center gap-3">
          <Button onClick={handleSaveProfile} size="sm">Save Changes</Button>
          {profileSaved && <span className="text-sm text-green-600">Saved!</span>}
        </div>
      </div>

      {/* Org settings */}
      <div className="card space-y-4">
        <h2 className="font-semibold text-navy">Organisation Settings</h2>
        <div className="space-y-3">
          <div className="space-y-1">
            <label className="text-sm font-medium text-slate-700">Organisation name</label>
            <input
              type="text"
              placeholder="Senior Signal Care Network"
              value={orgName}
              onChange={e => setOrgName(e.target.value)}
              className="block w-full rounded-btn border border-gray-200 bg-white px-3 py-2.5 text-sm text-navy focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
            <p className="text-xs text-slate-400">Displayed to all users</p>
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium text-slate-700">Support contact</label>
            <input
              type="email"
              placeholder="support@seniorsignal.com"
              value={supportEmail}
              onChange={e => setSupportEmail(e.target.value)}
              className="block w-full rounded-btn border border-gray-200 bg-white px-3 py-2.5 text-sm text-navy focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
            <p className="text-xs text-slate-400">For urgent escalations</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <Button onClick={handleSaveOrg} size="sm">Save Organisation</Button>
          {orgSaved && <span className="text-sm text-green-600">Saved!</span>}
        </div>
      </div>

      {/* Notifications */}
      <div className="card space-y-4">
        <div className="flex items-center gap-2">
          <Bell size={16} className="text-brand-600" />
          <h2 className="font-semibold text-navy">Admin Notifications</h2>
        </div>
        {NOTIF_ITEMS.map(item => (
          <div key={item.key} className="flex items-center justify-between gap-3">
            <p className="text-sm text-navy">{item.label}</p>
            <Toggle checked={isOn(item.key)} onChange={() => toggle(item.key)} />
          </div>
        ))}
      </div>

      <div className="card">
        <Button variant="danger" leftIcon={<LogOut size={16} />} onClick={() => { logout(); navigate('/') }} fullWidth>
          Sign out of Admin
        </Button>
      </div>
    </div>
  )
}
