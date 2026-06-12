import React, { useState } from 'react'
import { useNavigate, Link, useSearchParams } from 'react-router-dom'
import { Signal, User, Mail, Lock, Stethoscope, Heart, Users } from 'lucide-react'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { useAuth } from '../context/AuthContext'
import { useData } from '../context/DataContext'
import type { User as UserType } from '../types'

type RoleOption = { value: UserType['role']; label: string; desc: string; icon: React.ReactNode }

const ROLES: RoleOption[] = [
  { value: 'caretaker', label: 'I am a caregiver',     desc: 'Manage patients, set reminders, view alerts', icon: <Stethoscope size={18} /> },
  { value: 'patient',   label: 'I am a patient',       desc: 'Check in daily and view my care information', icon: <Heart size={18} /> },
  { value: 'family',    label: 'I am a family member', desc: 'Stay updated on my loved one\'s well-being',  icon: <Users size={18} /> },
  { value: 'admin',     label: 'I am an administrator',desc: 'Manage the whole organisation and team',       icon: <Users size={18} /> },
]

export default function Signup() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { signup } = useAuth()
  const { addPatientAccess, getInviteByToken, updateInviteStatus } = useData()

  const inviteToken = searchParams.get('token')
  const inviteEmail = searchParams.get('email') ?? ''

  const [name, setName] = useState('')
  const [email, setEmail] = useState(inviteEmail)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [role, setRole] = useState<UserType['role'] | ''>(inviteToken ? 'family' : '')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (!name.trim()) { setError('Please enter your full name.'); return }
    if (!email.trim()) { setError('Please enter your email address.'); return }
    if (!password || password.length < 8) { setError('Password must be at least 8 characters.'); return }
    if (password !== confirm) { setError('Passwords do not match.'); return }
    if (!role) { setError('Please select your role.'); return }

    setLoading(true)
    const result = await signup(name, email, password, role as UserType['role'])
    setLoading(false)

    if (!result.ok) { setError(result.error ?? 'Signup failed. Please try again.'); return }

    if (result.user && inviteToken) {
      try {
        const decoded = JSON.parse(atob(inviteToken)) as { pid: string; pname: string; email: string }
        addPatientAccess({
          patient_id: decoded.pid,
          user_id: result.user.id,
          access_role: 'family',
          permissions: ['view', 'alerts'],
        })
        const invite = getInviteByToken(inviteToken)
        if (invite) updateInviteStatus(invite.id, 'accepted')
      } catch {}
    }

    if (role === 'admin') navigate('/admin')
    else if (role === 'caretaker') navigate('/caretaker')
    else if (role === 'patient') navigate('/patient')
    else if (role === 'family') navigate('/family')
    else navigate('/')
  }

  return (
    <div className="min-h-screen bg-appbg flex flex-col items-center justify-center px-4 py-12">
      <Link to="/" className="flex items-center gap-2 mb-8 text-slate-500 hover:text-slate-700 text-sm">
        <Signal size={16} className="text-brand-600" />
        <span className="font-semibold text-navy">Senior Signal</span>
      </Link>

      <div className="w-full max-w-md">
        <div className="card-md">
          <h1 className="text-2xl font-bold text-navy mb-1">Create your account</h1>
          <p className="text-sm text-slate-500 mb-6">
            {inviteToken
              ? 'You\'ve been invited to join Senior Signal as a family member.'
              : 'Join Senior Signal to start coordinating care.'}
          </p>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-btn px-4 py-3 mb-4">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label="Full name"
              type="text"
              placeholder="Jane Smith"
              value={name}
              onChange={e => setName(e.target.value)}
              leftIcon={<User size={15} />}
              autoComplete="name"
            />
            <Input
              label="Email address"
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={e => setEmail(e.target.value)}
              leftIcon={<Mail size={15} />}
              autoComplete="email"
              readOnly={!!inviteEmail}
            />
            <Input
              label="Password"
              type="password"
              placeholder="At least 8 characters"
              value={password}
              onChange={e => setPassword(e.target.value)}
              leftIcon={<Lock size={15} />}
              autoComplete="new-password"
            />
            <Input
              label="Confirm password"
              type="password"
              placeholder="Repeat your password"
              value={confirm}
              onChange={e => setConfirm(e.target.value)}
              leftIcon={<Lock size={15} />}
              autoComplete="new-password"
            />

            {/* Role selection — hidden/locked when accepting invite */}
            {inviteToken ? (
              <div className="flex items-center gap-3 px-4 py-3 rounded-btn border border-brand-500 bg-brand-50 ring-1 ring-brand-500">
                <div className="text-brand-600"><Users size={18} /></div>
                <div>
                  <p className="font-medium text-sm text-brand-700">Family member</p>
                  <p className="text-xs text-slate-500 mt-0.5">Access granted via invite</p>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <label className="block text-sm font-medium text-slate-700">I am a…</label>
                <div className="space-y-2">
                  {ROLES.map(({ value, label, desc, icon }) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setRole(value)}
                      className={`w-full flex items-start gap-3 px-4 py-3 rounded-btn border text-left transition-colors ${
                        role === value
                          ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500'
                          : 'border-gray-200 hover:border-gray-300 hover:bg-gray-50'
                      }`}
                    >
                      <div className={`mt-0.5 ${role === value ? 'text-brand-600' : 'text-slate-400'}`}>
                        {icon}
                      </div>
                      <div>
                        <p className={`font-medium text-sm ${role === value ? 'text-brand-700' : 'text-navy'}`}>{label}</p>
                        <p className="text-xs text-slate-500 mt-0.5">{desc}</p>
                      </div>
                      {role === value && (
                        <div className="ml-auto flex h-5 w-5 items-center justify-center rounded-full bg-brand-600">
                          <svg viewBox="0 0 12 12" fill="none" className="w-3 h-3">
                            <path d="M2 6l3 3 5-5" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </div>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <Button type="submit" fullWidth loading={loading} size="lg" className="mt-2">
              Create account
            </Button>
          </form>

          <div className="mt-4 pt-4 border-t border-gray-100 text-center">
            <p className="text-sm text-slate-500">
              Already have an account?{' '}
              <Link
                to={inviteToken ? `/login?token=${inviteToken}` : '/login'}
                className="text-brand-600 font-medium hover:underline"
              >
                Sign in
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
