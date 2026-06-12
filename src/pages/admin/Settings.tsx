import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { LogOut, Shield, Users, Bell } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'

export default function AdminSettings() {
  const { user, logout, updateUser } = useAuth()
  const navigate = useNavigate()
  const [name, setName] = useState(user?.full_name ?? '')
  const [saved, setSaved] = useState(false)

  const handleSave = () => {
    updateUser({ full_name: name })
    setSaved(true)
    setTimeout(() => setSaved(false), 2500)
  }

  return (
    <div className="px-5 py-6 max-w-2xl mx-auto space-y-5">
      <div className="flex items-center gap-2">
        <Shield size={18} className="text-brand-600" />
        <h1 className="text-2xl font-bold text-navy">Admin Settings</h1>
      </div>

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
          <Button onClick={handleSave} size="sm">Save Changes</Button>
          {saved && <span className="text-sm text-green-600">Saved!</span>}
        </div>
      </div>

      <div className="card space-y-3">
        <h2 className="font-semibold text-navy">Organisation Settings</h2>
        {[
          { label: 'Organisation name', placeholder: 'Senior Signal Care Network', hint: 'Displayed to all users' },
          { label: 'Support contact', placeholder: 'support@seniorsignal.com', hint: 'For urgent escalations' },
        ].map(f => (
          <div key={f.label} className="space-y-1">
            <label className="text-sm font-medium text-slate-700">{f.label}</label>
            <input
              type="text"
              placeholder={f.placeholder}
              className="block w-full rounded-btn border border-gray-200 bg-white px-3 py-2.5 text-sm text-navy focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
            <p className="text-xs text-slate-400">{f.hint}</p>
          </div>
        ))}
      </div>

      <div className="card space-y-3">
        <div className="flex items-center gap-2">
          <Bell size={16} className="text-brand-600" />
          <h2 className="font-semibold text-navy">Admin Notifications</h2>
        </div>
        {[
          'Urgent patient alerts',
          'Daily system summary',
          'New caretaker registrations',
          'Weekly performance report',
        ].map(item => (
          <div key={item} className="flex items-center justify-between">
            <p className="text-sm text-navy">{item}</p>
            <span className="text-xs text-slate-400 bg-gray-100 px-2 py-0.5 rounded-full">Placeholder</span>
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
