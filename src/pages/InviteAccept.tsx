import React from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { Signal, Users, CheckCircle2 } from 'lucide-react'
import { Button } from '../components/ui/Button'

interface DecodedInvite {
  pid: string
  pname: string
  email: string
}

function decodeToken(token: string): DecodedInvite | null {
  try {
    return JSON.parse(atob(token)) as DecodedInvite
  } catch {
    return null
  }
}

export default function InviteAccept() {
  const { token } = useParams<{ token: string }>()
  const navigate = useNavigate()

  const invite = token ? decodeToken(token) : null

  if (!invite) {
    return (
      <div className="min-h-screen bg-appbg flex flex-col items-center justify-center px-4">
        <div className="card max-w-sm w-full text-center space-y-4">
          <p className="font-semibold text-navy">This invite link is invalid or has expired.</p>
          <Button onClick={() => navigate('/')}>Go to Home</Button>
        </div>
      </div>
    )
  }

  const handleSignup = () => {
    navigate(`/signup?token=${token}&email=${encodeURIComponent(invite.email)}`)
  }

  const handleLogin = () => {
    navigate(`/login?token=${token}`)
  }

  return (
    <div className="min-h-screen bg-appbg flex flex-col items-center justify-center px-4 py-12">
      <div className="flex items-center gap-2 mb-8">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600">
          <Signal size={16} className="text-white" />
        </div>
        <span className="font-bold text-navy text-base tracking-tight">Senior Signal</span>
      </div>

      <div className="card max-w-sm w-full space-y-5">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-100 mx-auto">
          <Users size={24} className="text-brand-600" />
        </div>

        <div className="text-center">
          <h1 className="text-xl font-bold text-navy mb-2">You've been invited</h1>
          <p className="text-slate-500 text-sm leading-relaxed">
            You've been given access to view{' '}
            <span className="font-semibold text-navy">{invite.pname}'s</span> care updates on
            Senior Signal.
          </p>
        </div>

        <div className="bg-brand-50 border border-brand-100 rounded-btn px-4 py-3 space-y-2">
          {[
            'View daily check-in status',
            'Receive caretaker updates',
            'Stay informed on appointments',
          ].map(item => (
            <div key={item} className="flex items-center gap-2 text-sm text-brand-700">
              <CheckCircle2 size={14} className="flex-shrink-0" />
              <span>{item}</span>
            </div>
          ))}
        </div>

        <div className="space-y-2">
          <Button fullWidth onClick={handleSignup}>
            Create an account
          </Button>
          <Button fullWidth variant="secondary" onClick={handleLogin}>
            I already have an account
          </Button>
        </div>

        <p className="text-center text-xs text-slate-400">
          Invited to: <span className="font-medium">{invite.email}</span>
        </p>
      </div>
    </div>
  )
}
