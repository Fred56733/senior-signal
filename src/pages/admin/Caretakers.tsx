import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Star, Users, CheckCircle2, AlertTriangle, ArrowRight, MessageSquare } from 'lucide-react'
import { useData } from '../../context/DataContext'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { formatDate } from '../../utils/helpers'

function Stars({ rating, size = 14 }: { rating: number; size?: number }) {
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map(s => (
        <Star
          key={s}
          size={size}
          className={s <= Math.round(rating) ? 'text-amber-400 fill-amber-400' : 'text-gray-200 fill-gray-200'}
        />
      ))}
    </div>
  )
}

export default function AdminCaretakers() {
  const { getAllCaretakers, getCaretakerPatients, getAvgRating, getRatingsForCaretaker, patients, checkIns } = useData()
  const navigate = useNavigate()
  const [selectedCaretaker, setSelectedCaretaker] = useState<string | null>(null)

  const caretakers = getAllCaretakers().filter(u => u.role === 'caretaker')

  const selectedCT = caretakers.find(c => c.id === selectedCaretaker)
  const selectedRatings = selectedCaretaker ? getRatingsForCaretaker(selectedCaretaker) : []
  const selectedPatients = selectedCaretaker ? getCaretakerPatients(selectedCaretaker) : []

  return (
    <div className="px-5 py-6 max-w-5xl mx-auto space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-navy">Caretaker Management</h1>
        <p className="text-sm text-slate-500">{caretakers.length} active caretaker{caretakers.length !== 1 ? 's' : ''}</p>
      </div>

      <div className="space-y-4">
        {caretakers.map(ct => {
          const ctPatients = getCaretakerPatients(ct.id)
          const avgRating = getAvgRating(ct.id)
          const ratings = getRatingsForCaretaker(ct.id)
          const checkedIn = ctPatients.filter(p => p.status === 'checked_in').length
          const missed = ctPatients.filter(p => p.status === 'missed' || p.status === 'needs_help').length

          return (
            <div key={ct.id} className="card hover:shadow-card-md transition-all">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="flex items-start gap-4 flex-1 min-w-0">
                  {/* Avatar */}
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-brand-700 font-bold text-lg flex-shrink-0">
                    {ct.full_name.charAt(0)}
                  </div>

                  <div className="min-w-0 flex-1">
                    <h3 className="font-bold text-navy text-lg">{ct.full_name}</h3>
                    <p className="text-sm text-slate-500">{ct.email}</p>
                    {ct.phone && <p className="text-sm text-slate-400">{ct.phone}</p>}

                    {/* Rating */}
                    <div className="flex items-center gap-2 mt-2">
                      {avgRating > 0 ? (
                        <>
                          <Stars rating={avgRating} />
                          <span className="text-sm font-semibold text-amber-600">{avgRating}</span>
                          <span className="text-xs text-slate-400">({ratings.length} patient review{ratings.length !== 1 ? 's' : ''})</span>
                        </>
                      ) : (
                        <span className="text-sm text-slate-400">No ratings yet</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Stats */}
                <div className="flex gap-4 flex-shrink-0">
                  <div className="text-center">
                    <p className="text-2xl font-bold text-navy">{ctPatients.length}</p>
                    <p className="text-xs text-slate-500">Patients</p>
                  </div>
                  <div className="text-center">
                    <p className="text-2xl font-bold text-green-600">{checkedIn}</p>
                    <p className="text-xs text-slate-500">Checked in</p>
                  </div>
                  {missed > 0 && (
                    <div className="text-center">
                      <p className="text-2xl font-bold text-red-500">{missed}</p>
                      <p className="text-xs text-slate-500">Alerts</p>
                    </div>
                  )}
                </div>

                <div className="flex gap-2 flex-shrink-0">
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<Star size={13} />}
                    onClick={() => setSelectedCaretaker(ct.id)}
                  >
                    Reviews
                  </Button>
                </div>
              </div>

              {/* Patient mini list */}
              {ctPatients.length > 0 && (
                <div className="mt-4 pt-4 border-t border-gray-100">
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Assigned Patients</p>
                  <div className="flex flex-wrap gap-2">
                    {ctPatients.map(p => (
                      <button
                        key={p.id}
                        onClick={() => navigate(`/caretaker/patients/${p.id}`)}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-gray-100 hover:bg-brand-50 text-xs font-medium text-slate-700 transition-colors"
                      >
                        <div className={`h-1.5 w-1.5 rounded-full ${
                          p.status === 'checked_in' ? 'bg-green-500' :
                          p.status === 'needs_help' || p.status === 'missed' ? 'bg-red-500' :
                          'bg-amber-400'
                        }`} />
                        {p.full_name}, {p.age}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Ratings modal */}
      <Modal
        open={!!selectedCaretaker && !!selectedCT}
        onClose={() => setSelectedCaretaker(null)}
        title={`Patient Reviews — ${selectedCT?.full_name}`}
        size="md"
      >
        <div className="space-y-4">
          {/* Summary */}
          {selectedRatings.length > 0 && (
            <div className="flex items-center gap-4 p-4 bg-amber-50 rounded-card">
              <div className="text-center">
                <p className="text-4xl font-bold text-amber-600">{getAvgRating(selectedCaretaker!)}</p>
                <Stars rating={getAvgRating(selectedCaretaker!)} size={16} />
                <p className="text-xs text-slate-500 mt-1">{selectedRatings.length} review{selectedRatings.length !== 1 ? 's' : ''}</p>
              </div>
              <div className="flex-1 space-y-1">
                {[5, 4, 3, 2, 1].map(star => {
                  const count = selectedRatings.filter(r => r.rating === star).length
                  const pct = selectedRatings.length === 0 ? 0 : Math.round((count / selectedRatings.length) * 100)
                  return (
                    <div key={star} className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="w-6 text-right">{star}★</span>
                      <div className="flex-1 h-1.5 bg-gray-200 rounded-full">
                        <div className="h-full bg-amber-400 rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="w-6">{count}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* Individual reviews */}
          {selectedRatings.length === 0 ? (
            <div className="text-center py-8 text-slate-400">
              <Star size={24} className="mx-auto mb-2 opacity-30" />
              <p>No patient reviews yet.</p>
            </div>
          ) : (
            <div className="space-y-3 max-h-64 overflow-y-auto">
              {selectedRatings.map(r => {
                const patient = selectedPatients.find(p => p.id === r.patient_id)
                return (
                  <div key={r.id} className="p-3 border border-gray-100 rounded-btn">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-medium text-navy">{patient?.full_name ?? 'Patient'}</p>
                        <Stars rating={r.rating} size={13} />
                      </div>
                      <span className="text-xs text-slate-400">{formatDate(r.created_at)}</span>
                    </div>
                    {r.comment && (
                      <p className="text-sm text-slate-600 mt-2 italic">"{r.comment}"</p>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          <p className="text-xs text-slate-400 text-center pt-2 border-t border-gray-100">
            Reviews are visible to administrators only and not shared with caretakers.
          </p>
        </div>
      </Modal>
    </div>
  )
}
