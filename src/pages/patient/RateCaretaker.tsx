import React, { useState } from 'react'
import { Star } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { MOCK_PATIENT_ACCESS } from '../../data/mockData'

export function RateCaretaker({ patientId }: { patientId: string }) {
  const { user } = useAuth()
  const { addRating, getRatingsForCaretaker } = useData()
  const [hover, setHover] = useState(0)
  const [selected, setSelected] = useState(0)
  const [comment, setComment] = useState('')
  const [submitted, setSubmitted] = useState(false)

  const caretakerId = MOCK_PATIENT_ACCESS.find(
    a => a.patient_id === patientId && a.access_role === 'caretaker',
  )?.user_id

  if (!caretakerId) return null

  const existing = getRatingsForCaretaker(caretakerId).find(r => r.patient_id === patientId)
  if (existing && !submitted) {
    return (
      <div className="card text-center py-4">
        <p className="text-sm text-slate-500">Your rating has been submitted. Thank you!</p>
        <div className="flex items-center justify-center gap-0.5 mt-2">
          {[1, 2, 3, 4, 5].map(s => (
            <Star key={s} size={18} className={s <= existing.rating ? 'text-amber-400 fill-amber-400' : 'text-gray-200 fill-gray-200'} />
          ))}
        </div>
      </div>
    )
  }

  if (submitted) {
    return (
      <div className="card text-center py-4 bg-green-50 border-green-200">
        <p className="text-lg font-bold text-green-800">Thank you for your feedback! ⭐</p>
        <p className="text-sm text-green-600 mt-1">Your caregiver appreciates it.</p>
      </div>
    )
  }

  return (
    <div className="card space-y-3">
      <h3 className="font-bold text-navy text-lg">How is your caregiver doing?</h3>
      <p className="text-slate-500">Your feedback helps us provide better care.</p>

      <div className="flex items-center gap-2 justify-center py-2">
        {[1, 2, 3, 4, 5].map(s => (
          <button
            key={s}
            onMouseEnter={() => setHover(s)}
            onMouseLeave={() => setHover(0)}
            onClick={() => setSelected(s)}
            className="transition-transform hover:scale-110 active:scale-95"
          >
            <Star
              size={36}
              className={s <= (hover || selected) ? 'text-amber-400 fill-amber-400' : 'text-gray-300 fill-gray-100'}
            />
          </button>
        ))}
      </div>

      {selected > 0 && (
        <>
          <textarea
            value={comment}
            onChange={e => setComment(e.target.value)}
            placeholder="Any comments? (optional)"
            className="block w-full rounded-btn border border-gray-200 bg-white px-3 py-2.5 text-sm text-navy focus:outline-none focus:ring-2 focus:ring-brand-500 resize-none"
            rows={2}
          />
          <button
            onClick={() => {
              if (!caretakerId || !user) return
              addRating({
                patient_id: patientId,
                caretaker_id: caretakerId,
                rating: selected as 1 | 2 | 3 | 4 | 5,
                comment: comment.trim() || undefined,
              })
              setSubmitted(true)
            }}
            className="w-full py-3 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-card transition-colors"
          >
            Submit Rating
          </button>
        </>
      )}
    </div>
  )
}
