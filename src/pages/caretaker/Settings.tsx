import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { LogOut, User, Bell, Shield, ChevronRight } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'

export default function Settings() {
  const { user, logout, updateUser } = useAuth()
  const navigate = useNavigate()
  const [name, setName] = useState(user?.full_name ?? '')
  const [phone, setPhone] = useState(user?.phone ?? '')
  const [saved, setSaved] = useState(false)

  const handleSave = () => {
    updateUser({ full_name: name, phone })
    setSaved(true)
    setTimeout(() => setSaved(false), 2500)
  }

  const handleLogout = () => { logout(); navigate('/') }

  return (
    <div className="px-5 py-6 max-w-2xl mx-auto space-y-5">
      <h1 className="text-2xl font-bold text-navy">Settings</h1>

      {/* Profile */}
      <div className="card space-y-4">
        <div className="flex items-center gap-2 mb-1">
          <User size={16} className="text-brand-600" />
          <h2 className="font-semibold text-navy">Profile Information</h2>
        </div>
        <div className="flex items-center gap-4 py-2">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-100 text-brand-700 text-xl font-bold">
            {user?.full_name.charAt(0).toUpperCase()}
          </div>
          <div>
            <p className="font-semibold text-navy">{user?.full_name}</p>
            <p className="text-sm text-slate-500">{user?.email}</p>
            <span className="text-xs bg-brand-100 text-brand-700 px-2 py-0.5 rounded-full capitalize">{user?.role}</span>
          </div>
        </div>
        <Input label="Full name" value={name} onChange={e => setName(e.target.value)} />
        <Input label="Phone number" type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="(555) 000-0000" />
        <div className="flex items-center gap-3">
          <Button onClick={handleSave} disabled={!name.trim()}>Save Changes</Button>
          {saved && <span className="text-sm text-green-600">Saved!</span>}
        </div>
      </div>

      {/* Notifications */}
      <div className="card space-y-4">
        <div className="flex items-center gap-2 mb-1">
          <Bell size={16} className="text-brand-600" />
          <h2 className="font-semibold text-navy">Notification Preferences</h2>
        </div>
        {[
          { label: 'Missed check-in alerts', desc: 'Get notified when a patient misses their check-in' },
          { label: 'Patient needs help', desc: 'Immediate alerts when a patient requests assistance' },
          { label: 'Daily summary', desc: 'Morning summary of all patient statuses' },
          { label: 'Upcoming appointments', desc: '24-hour reminder before scheduled appointments' },
        ].map(item => (
          <div key={item.label} className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-navy">{item.label}</p>
              <p className="text-xs text-slate-500">{item.desc}</p>
            </div>
            <div className="flex-shrink-0 mt-0.5">
              <span className="text-xs text-slate-400 bg-gray-100 px-2 py-0.5 rounded-full">Placeholder</span>
            </div>
          </div>
        ))}
      </div>

      {/* Security */}
      <div className="card space-y-3">
        <div className="flex items-center gap-2 mb-1">
          <Shield size={16} className="text-brand-600" />
          <h2 className="font-semibold text-navy">Security</h2>
        </div>
        <button className="flex w-full items-center justify-between py-2 text-sm text-slate-600 hover:text-navy">
          <span>Change password</span>
          <ChevronRight size={16} className="text-slate-400" />
        </button>
        <button className="flex w-full items-center justify-between py-2 text-sm text-slate-600 hover:text-navy">
          <span>Two-factor authentication</span>
          <span className="text-xs text-slate-400 bg-gray-100 px-2 py-0.5 rounded-full">Coming soon</span>
        </button>
      </div>

      {/* Logout */}
      <div className="card">
        <Button variant="danger" leftIcon={<LogOut size={16} />} onClick={handleLogout} fullWidth>
          Sign out of Senior Signal
        </Button>
      </div>
    </div>
  )
}
