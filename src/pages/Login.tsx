import React, { useState } from 'react'
import { useNavigate, Link, useSearchParams } from 'react-router-dom'
import { Signal, Mail, Lock, Eye, EyeOff } from 'lucide-react'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { useAuth } from '../context/AuthContext'
import { useData } from '../context/DataContext'

export default function Login() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { login } = useAuth()
  const { addPatientAccess, getInviteByToken, updateInviteStatus } = useData()

  const inviteToken = searchParams.get('token')

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPass, setShowPass] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [forgotModal, setForgotModal] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (!email.trim() || !password) { setError('Please enter your email and password.'); return }
    setLoading(true)
    const result = await login(email.trim(), password)
    setLoading(false)
    if (!result.ok) { setError(result.error ?? 'Login failed.'); return }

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

    const role = result.user?.role
    if (role === 'admin') navigate('/admin')
    else if (role === 'caretaker') navigate('/caretaker')
    else if (role === 'patient') navigate('/patient')
    else if (role === 'family') navigate('/family')
    else navigate('/')
  }

  const fillDemo = (role: 'caretaker' | 'patient' | 'family' | 'admin') => {
    setEmail(`${role}@demo.com`)
    setPassword('demo1234')
    setError('')
  }

  return (
    <div className="min-h-screen bg-appbg flex flex-col items-center justify-center px-4 py-12">
      <Link to="/" className="flex items-center gap-2 mb-8 text-slate-500 hover:text-slate-700 text-sm">
        <Signal size={16} className="text-brand-600" />
        <span className="font-semibold text-navy">Senior Signal</span>
      </Link>

      <div className="w-full max-w-sm">
        <div className="card-md">
          <h1 className="text-2xl font-bold text-navy mb-1">Welcome back</h1>
          <p className="text-sm text-slate-500 mb-6">
            {inviteToken ? 'Sign in to accept your care invitation.' : 'Sign in to your account'}
          </p>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-btn px-4 py-3 mb-4">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label="Email"
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={e => setEmail(e.target.value)}
              leftIcon={<Mail size={15} />}
              autoComplete="email"
            />
            <div className="space-y-1">
              <div className="relative">
                <Input
                  label="Password"
                  type={showPass ? 'text' : 'password'}
                  placeholder="••••••••"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  leftIcon={<Lock size={15} />}
                  autoComplete="current-password"
                />
              </div>
              <div className="flex justify-end mt-1">
                <button
                  type="button"
                  onClick={() => setShowPass(v => !v)}
                  className="text-xs text-slate-400 hover:text-slate-600 flex items-center gap-1"
                >
                  {showPass ? <EyeOff size={12} /> : <Eye size={12} />}
                  {showPass ? 'Hide' : 'Show'} password
                </button>
              </div>
            </div>

            <Button type="submit" fullWidth loading={loading} size="lg" className="mt-2">
              Sign in
            </Button>
          </form>

          <div className="mt-4 text-center">
            <button
              type="button"
              onClick={() => setForgotModal(true)}
              className="text-xs text-slate-400 hover:text-brand-600"
            >
              Forgot your password?
            </button>
          </div>

          <div className="mt-3 pt-4 border-t border-gray-100 text-center">
            <p className="text-sm text-slate-500">
              Don&apos;t have an account?{' '}
              <Link
                to={inviteToken ? `/signup?token=${inviteToken}` : '/signup'}
                className="text-brand-600 font-medium hover:underline"
              >
                Create one
              </Link>
            </p>
          </div>
        </div>

        {!inviteToken && (
          <div className="mt-4 card">
            <p className="text-xs font-semibold text-slate-500 mb-2 uppercase tracking-wide">Quick demo access</p>
            <div className="flex flex-col gap-2">
              {(['admin', 'caretaker', 'patient', 'family'] as const).map(role => (
                <button
                  key={role}
                  onClick={() => fillDemo(role)}
                  className="text-left px-3 py-2 rounded-btn bg-gray-50 hover:bg-brand-50 text-sm transition-colors"
                >
                  <span className="font-medium text-navy capitalize">{role}</span>
                  <span className="text-slate-400 ml-2 text-xs">{role}@demo.com</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <Modal open={forgotModal} onClose={() => setForgotModal(false)} title="Reset Password" size="sm">
        <div className="space-y-3 text-center py-2">
          <p className="text-sm text-slate-600">
            Password reset by email isn't available yet — this app doesn't have a backend yet.
          </p>
          <p className="text-sm text-slate-500">
            Demo accounts all use password <span className="font-mono font-semibold text-navy">demo1234</span>
          </p>
          <p className="text-xs text-slate-400">
            If you signed up yourself and forgot your password, clear your browser's localStorage to reset.
          </p>
          <Button onClick={() => setForgotModal(false)} fullWidth>Got it</Button>
        </div>
      </Modal>
    </div>
  )
}
