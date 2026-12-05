// Open self-signup was removed (item 3): it let anyone create an account with
// any role, including admin. Accounts are created by a facility administrator.
import React from 'react'
import { Link } from 'react-router-dom'
import { Signal, UserPlus } from 'lucide-react'

export default function Signup() {
  return (
    <div className="min-h-screen bg-appbg flex flex-col items-center justify-center px-4 py-12">
      <Link to="/" className="flex items-center gap-2 mb-8 text-slate-500 hover:text-slate-700 text-sm">
        <Signal size={16} className="text-brand-600" />
        <span className="font-semibold text-navy">Senior Signal</span>
      </Link>
      <div className="w-full max-w-sm card-md text-center space-y-3">
        <UserPlus size={28} className="mx-auto text-brand-600" />
        <h1 className="text-xl font-bold text-navy">Accounts are created for you</h1>
        <p className="text-sm text-slate-600">
          Staff, residents, and family members get their accounts from the facility administrator.
          Family access starts only after the resident (or their representative) approves it.
        </p>
        <Link to="/login" className="inline-block text-brand-600 font-medium hover:underline text-sm">Back to sign in</Link>
      </div>
    </div>
  )
}
