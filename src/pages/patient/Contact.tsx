import React from 'react'
import { Phone, User, AlertTriangle } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'

export default function PatientContact() {
  const { user } = useAuth()
  const { getPatientsForUser } = useData()

  const myPatients = user ? getPatientsForUser(user.id, user.role) : []
  const patient = myPatients[0]

  return (
    <div className="px-4 py-6 max-w-lg mx-auto space-y-5">
      <h1 className="text-2xl font-bold text-navy">Contact &amp; Help</h1>

      {/* Emergency */}
      {patient?.emergency_contact_name && (
        <div className="card bg-red-50 border-red-200 space-y-3">
          <div className="flex items-center gap-2">
            <AlertTriangle size={18} className="text-red-600" />
            <h2 className="font-bold text-red-800 text-lg">Emergency Contact</h2>
          </div>
          <div>
            <p className="font-semibold text-navy text-xl">{patient.emergency_contact_name}</p>
            <a
              href={`tel:${patient.emergency_contact_phone}`}
              className="flex items-center gap-2 mt-2 bg-red-500 hover:bg-red-600 text-white px-5 py-4 rounded-card text-lg font-bold transition-colors"
            >
              <Phone size={22} /> {patient.emergency_contact_phone}
            </a>
          </div>
        </div>
      )}

      {/* Primary doctor */}
      {patient?.primary_doctor && (
        <div className="card space-y-2">
          <div className="flex items-center gap-2 mb-1">
            <User size={16} className="text-brand-600" />
            <h2 className="font-semibold text-navy">Primary Doctor</h2>
          </div>
          <p className="text-xl font-semibold text-navy">{patient.primary_doctor}</p>
          {patient.preferred_hospital && (
            <p className="text-slate-500">{patient.preferred_hospital}</p>
          )}
        </div>
      )}

      {/* Contact caregiver */}
      <div className="card text-center space-y-3">
        <h2 className="font-semibold text-navy text-lg">Need to reach your caregiver?</h2>
        <p className="text-slate-500">Let them know if you need any help or have questions about your care.</p>
        <button className="w-full py-4 bg-brand-600 hover:bg-brand-700 text-white text-lg font-bold rounded-card transition-colors">
          Contact Caregiver
        </button>
        <p className="text-xs text-slate-400">This feature will be available soon.</p>
      </div>
    </div>
  )
}
