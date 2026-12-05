import React from 'react'
import { SharingManager } from '../../components/SharingManager'

// Shown to a family member who is a resident's documented representative (FR-07).
export default function FamilySharing() {
  return (
    <div className="px-5 py-6 max-w-2xl mx-auto space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-navy">Sharing decisions</h1>
        <p className="text-sm text-slate-500 mt-0.5">Requests and access for the residents you represent.</p>
      </div>
      <SharingManager />
    </div>
  )
}
