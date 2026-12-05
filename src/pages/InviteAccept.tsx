// The old client-side invite tokens granted access without the resident's
// approval. Family access now requires approval by the resident or their
// representative (FR-06); the invite flow is rebuilt on that basis (item 6).
import React from 'react'
import { Link } from 'react-router-dom'
import { Signal, MailCheck } from 'lucide-react'

export default function InviteAccept() {
  return (
    <div className="min-h-screen bg-appbg flex flex-col items-center justify-center px-4 py-12">
      <Link to="/" className="flex items-center gap-2 mb-8 text-slate-500 hover:text-slate-700 text-sm">
        <Signal size={16} className="text-brand-600" />
        <span className="font-semibold text-navy">Senior Signal</span>
      </Link>
      <div className="w-full max-w-sm card-md text-center space-y-3">
        <MailCheck size={28} className="mx-auto text-brand-600" />
        <h1 className="text-xl font-bold text-navy">Invitation received</h1>
        <p className="text-sm text-slate-600">
          You will be able to see updates once the resident approves your request. Sign in with the
          account your facility created for you.
        </p>
        <Link to="/login" className="inline-block text-brand-600 font-medium hover:underline text-sm">Go to sign in</Link>
      </div>
    </div>
  )
}
