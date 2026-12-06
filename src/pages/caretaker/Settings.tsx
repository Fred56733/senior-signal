import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { LogOut, User, Bell, Shield, ChevronRight } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { Toggle } from '../../components/ui/Toggle'
import { useNotifPrefs } from '../../hooks/useNotifPrefs'

const NOTIF_ITEMS = [
  { key: 'missed_checkin', label: 'Missed check-in alerts',    desc: 'Get notified when a patient misses their check-in' },
  { key: 'needs_help',     label: 'Patient needs help',        desc: 'Immediate alerts when a patient requests assistance' },
  { key: 'daily_summary',  label: 'Daily summary',             desc: 'Morning summary of all patient statuses' },
  { key: 'appointments',   label: 'Upcoming appointments',     desc: '24-hour reminder before scheduled appointments' },
]

export default function Settings() {
  const { user, logout, updateUser, changePassword } = useAuth()
  const navigate = useNavigate()

  const [name, setName] = useState(user?.full_name ?? '')
  const [phone, setPhone] = useState(user?.phone ?? '')
  const [profileSaved, setProfileSaved] = useState(false)

  const [pwdModal, setPwdModal] = useState(false)
  const [currentPwd, setCurrentPwd] = useState('')
  const [newPwd, setNewPwd] = useState('')
  const [confirmPwd, setConfirmPwd] = useState('')
  const [pwdError, setPwdError] = useState('')
  const [pwdSaved, setPwdSaved] = useState(false)

  const { isOn, toggle } = useNotifPrefs(user?.id)

  const handleSaveProfile = () => {
    updateUser({ full_name: name, phone })
    setProfileSaved(true)
    setTimeout(() => setProfileSaved(false), 2500)
  }

  const handleLogout = () => { logout(); navigate('/') }

  const handleChangePassword = async () => {
    setPwdError('')
    if (!currentPwd) { setPwdError('Please enter your current password.'); return }
    if (newPwd.length < 8) { setPwdError('New password must be at least 8 characters.'); return }
    if (newPwd !== confirmPwd) { setPwdError('New passwords do not match.'); return }
    const result = await changePassword(currentPwd, newPwd)
    if (!result.ok) { setPwdError(result.error ?? 'Password change failed.'); return }
    setPwdSaved(true)
    setTimeout(() => {
      setPwdModal(false)
      setPwdSaved(false)
      setCurrentPwd('')
      setNewPwd('')
      setConfirmPwd('')
    }, 1500)
  }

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
          <Button onClick={handleSaveProfile} disabled={!name.trim()}>Save Changes</Button>
          {profileSaved && <span className="text-sm text-green-600">Saved!</span>}
        </div>
      </div>

      {/* Notifications */}
      <div className="card space-y-4">
        <div className="flex items-center gap-2 mb-1">
          <Bell size={16} className="text-brand-600" />
          <h2 className="font-semibold text-navy">Notification Preferences</h2>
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

      {/* Security */}
      <div className="card space-y-3">
        <div className="flex items-center gap-2 mb-1">
          <Shield size={16} className="text-brand-600" />
          <h2 className="font-semibold text-navy">Security</h2>
        </div>
        <button
          onClick={() => { setPwdModal(true); setPwdError(''); setPwdSaved(false) }}
          className="flex w-full items-center justify-between py-2 text-sm text-slate-600 hover:text-navy"
        >
          <span>Change password</span>
          <ChevronRight size={16} className="text-slate-400" />
        </button>
        {/* MFA is deliberately not built (brief item 3, cut order). Say so plainly. */}
        <div className="flex w-full items-center justify-between py-2 text-sm text-slate-600">
          <span>Two-factor authentication</span>
          <span className="text-xs text-slate-500 bg-gray-100 px-2 py-0.5 rounded-full">Not implemented in this prototype</span>
        </div>
      </div>

      {/* Logout */}
      <div className="card">
        <Button variant="danger" leftIcon={<LogOut size={16} />} onClick={handleLogout} fullWidth>
          Sign out of Senior Signal
        </Button>
      </div>

      {/* Change password modal */}
      <Modal open={pwdModal} onClose={() => setPwdModal(false)} title="Change Password" size="sm">
        {pwdSaved ? (
          <div className="text-center py-4">
            <p className="text-green-700 font-semibold text-lg">Password updated!</p>
          </div>
        ) : (
          <div className="space-y-4">
            {pwdError && (
              <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-btn px-4 py-3">
                {pwdError}
              </div>
            )}
            <Input
              label="Current password"
              type="password"
              value={currentPwd}
              onChange={e => setCurrentPwd(e.target.value)}
              placeholder="••••••••"
            />
            <Input
              label="New password"
              type="password"
              value={newPwd}
              onChange={e => setNewPwd(e.target.value)}
              placeholder="At least 8 characters"
            />
            <Input
              label="Confirm new password"
              type="password"
              value={confirmPwd}
              onChange={e => setConfirmPwd(e.target.value)}
              placeholder="Repeat new password"
            />
            <div className="flex gap-2 justify-end">
              <Button variant="secondary" onClick={() => setPwdModal(false)}>Cancel</Button>
              <Button onClick={handleChangePassword} disabled={!currentPwd || !newPwd || !confirmPwd}>
                Update Password
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
