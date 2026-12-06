import React, { useState } from 'react'
import { Phone, User, MessageCircle, CheckCircle2, AlertTriangle } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { readHelpContact } from '../../lib/helpContact'

export default function PatientContact() {
  const { user } = useAuth()
  const { getPatientsForUser, sendMessage, getCaretakersForPatient } = useData()
  const [contacted, setContacted] = useState(false)
  const [sending, setSending] = useState(false)
  const [failed, setFailed] = useState(false)

  const myPatients = user ? getPatientsForUser(user.id, user.role) : []
  const patient = myPatients[0]
  // The caretaker's number works with no network too (cached by the home screen).
  const caretaker = (patient ? getCaretakersForPatient(patient.id)[0] : undefined) ?? readHelpContact()

  // Never silent: the button waits until the record has loaded, says when it is
  // sending, and says so if the message did not go through (owner report 2026-12-06).
  const handleContactCaregiver = async () => {
    if (!patient || sending) return
    setSending(true); setFailed(false)
    const ok = await sendMessage(patient.id, `${patient.first_name ?? patient.full_name} would like their caregiver to come by or call.`)
    setSending(false)
    if (ok) setContacted(true); else setFailed(true)
  }

  return (
    <div className="px-4 py-6 max-w-lg mx-auto space-y-5">
      <h1 className="text-2xl font-bold text-navy">Contact &amp; Help</h1>

      {/* Contact person (stored as the emergency contact) */}
      {patient?.emergency_contact_name && (
        <div className="card bg-red-50 border-red-200 space-y-3">
          <div className="flex items-center gap-2">
            <AlertTriangle size={18} className="text-red-600" />
            <h2 className="font-bold text-red-800 text-lg">Your contact person</h2>
          </div>
          <div>
            <p className="font-semibold text-navy text-xl">{patient.emergency_contact_name}</p>
            <a
              href={`tel:${patient.emergency_contact_phone}`}
              className="flex items-center gap-2 mt-2 min-h-[60px] bg-red-700 hover:bg-red-800 text-white px-5 py-4 rounded-card text-lg font-bold transition-colors"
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
            <p className="text-slate-600">{patient.preferred_hospital}</p>
          )}
        </div>
      )}

      {/* Contact caregiver */}
      <div className="card text-center space-y-3">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 mx-auto">
          <MessageCircle size={22} className="text-brand-600" />
        </div>
        <h2 className="font-semibold text-navy text-lg">Need to reach your caregiver?</h2>
        <p className="text-slate-600">Tap the button below and your caregiver will be notified right away.</p>

        {contacted ? (
          <div className="flex items-center justify-center gap-2 py-4 text-green-800 bg-green-50 rounded-card" role="status">
            <CheckCircle2 size={22} />
            <span className="font-semibold text-lg">Your caregiver has been told. They will come by or call.</span>
          </div>
        ) : (
          <>
            <button
              onClick={handleContactCaregiver}
              disabled={!patient || sending}
              className="w-full min-h-[60px] py-4 bg-brand-600 hover:bg-brand-700 disabled:bg-slate-500 text-white text-lg font-bold rounded-card transition-colors"
            >
              {!patient ? 'Getting ready…' : sending ? 'Sending…' : 'Contact Caregiver'}
            </button>
            {failed && (
              <p className="text-lg text-red-800" role="alert">
                We could not send your message. Please call {caretaker?.full_name?.split(' ')[0] ?? 'your caregiver'} instead.
              </p>
            )}
          </>
        )}
      </div>

      {/* Always shown, also offline (design §6: the help screen always shows 911 guidance). */}
      <div className="card bg-red-50 border-red-200 space-y-3 text-center">
        <p className="text-lg font-semibold text-red-800">If you are badly hurt or very unwell, call 911.</p>
        <a href="tel:911" className="flex items-center justify-center gap-2 min-h-[60px] rounded-btn bg-red-700 text-white text-xl font-bold">
          <Phone size={22} /> Call 911
        </a>
        {caretaker?.phone && (
          <a href={`tel:${caretaker.phone}`} className="flex items-center justify-center gap-2 min-h-[60px] rounded-btn bg-white border-2 border-red-300 text-red-800 text-xl font-bold">
            <Phone size={22} /> Call {caretaker.full_name.split(' ')[0]}
          </a>
        )}
      </div>
    </div>
  )
}
