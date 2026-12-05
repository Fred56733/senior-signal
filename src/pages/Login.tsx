import React, { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { Signal, Mail, Lock, Eye, EyeOff } from 'lucide-react'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { useAuth } from '../context/AuthContext'

// Demo shortcuts for the SYNTHETIC seeded accounts (scripts/seed.mjs). Only in
// development builds (`import.meta.env.DEV`); Vite removes this from production
// bundles, so the demo password never ships in a deployed build.
const DEMO_ACCOUNTS = import.meta.env.DEV ? [
  { label: 'Admin', email: 'admin@example.com', who: 'Alex Morgan' },
  { label: 'Caretaker', email: 'caretaker@example.com', who: 'Maria Lopez' },
  { label: 'Nurse', email: 'nurse@example.com', who: 'Nina Patel' },
  { label: 'Patient', email: 'helen@example.com', who: 'Helen Brooks' },
  { label: 'Family', email: 'laura@example.com', who: "Laura Brooks (Helen's daughter)" },
  { label: 'Family', email: 'susan@example.com', who: "Susan Miller (Robert's daughter)" },
] : []
const DEMO_PASSWORD = import.meta.env.DEV ? 'SeniorSignal-demo-2026' : ''

const HOME_BY_ROLE: Record<string, string> = {
  admin: '/admin', caretaker: '/caretaker', nurse: '/caretaker', patient: '/patient', family: '/family',
}

export default function Login() {
  const navigate = useNavigate()
  const { login, signedOutReason } = useAuth()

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
    navigate(HOME_BY_ROLE[result.user?.role ?? ''] ?? '/')
  }

  const fillDemo = (demoEmail: string) => {
    setEmail(demoEmail)
    setPassword(DEMO_PASSWORD)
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
            Sign in to your account
          </p>

          {signedOutReason === 'idle' && !error && (
            <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-btn px-4 py-3 mb-4">
              You were signed out after 30 minutes without activity.
            </div>
          )}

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
              Need an account? Your facility administrator creates it for you.
            </p>
          </div>
        </div>

        {DEMO_ACCOUNTS.length > 0 && (
          <div className="mt-4 card">
            <p className="text-xs font-semibold text-slate-500 mb-1 uppercase tracking-wide">Demo accounts (development only)</p>
            <p className="text-xs text-slate-400 mb-2">Synthetic data only. Not shown in production builds.</p>
            <div className="flex flex-col gap-2">
              {DEMO_ACCOUNTS.map(d => (
                <button
                  key={d.email}
                  type="button"
                  onClick={() => fillDemo(d.email)}
                  className="text-left px-3 py-2 rounded-btn bg-gray-50 hover:bg-brand-50 text-sm transition-colors"
                >
                  <span className="font-medium text-navy">{d.label}</span>
                  <span className="text-slate-400 ml-2 text-xs">{d.who}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <Modal open={forgotModal} onClose={() => setForgotModal(false)} title="Reset Password" size="sm">
        <div className="space-y-3 text-center py-2">
          <p className="text-sm text-slate-600">
            Please ask your facility administrator to reset your password.
          </p>
          <Button onClick={() => setForgotModal(false)} fullWidth>Got it</Button>
        </div>
      </Modal>
    </div>
  )
}
