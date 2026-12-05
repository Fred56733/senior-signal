import React from 'react'
import { SharingManager } from '../../components/SharingManager'

export default function PatientSharing() {
  return (
    <div className="px-4 py-6 max-w-lg mx-auto space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-navy">Who can see my information</h1>
        <p className="text-lg text-slate-600 mt-1">You choose. You can change this at any time.</p>
      </div>
      <SharingManager large />
    </div>
  )
}
