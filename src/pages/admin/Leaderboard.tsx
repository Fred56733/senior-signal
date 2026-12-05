import React, { useState } from 'react'
import { Trophy, Star, Users, Bell, FileText, TrendingUp, CheckCircle2 } from 'lucide-react'
import { useData } from '../../context/DataContext'

const MEDALS = ['🥇', '🥈', '🥉']
const MEDAL_BORDER = [
  'border-amber-400 bg-gradient-to-br from-amber-50 to-white',
  'border-slate-300 bg-gradient-to-br from-slate-50 to-white',
  'border-orange-300 bg-gradient-to-br from-orange-50 to-white',
]
const MEDAL_RANK_COLOR = ['text-amber-600', 'text-slate-500', 'text-orange-500']

function Stars({ value }: { value: number }) {
  return (
    <span className="flex gap-0.5 items-center">
      {Array.from({ length: 5 }, (_, i) => (
        <Star
          key={i}
          size={11}
          className={i < Math.round(value) ? 'text-amber-400 fill-amber-400' : 'text-gray-200 fill-gray-200'}
        />
      ))}
    </span>
  )
}

function ScoreBadge({ score }: { score: number }) {
  const cls = score >= 75
    ? 'bg-green-100 text-green-700 border-green-200'
    : score >= 50
    ? 'bg-amber-100 text-amber-700 border-amber-200'
    : 'bg-gray-100 text-gray-500 border-gray-200'
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-sm font-bold border ${cls}`}>
      {score}
    </span>
  )
}

function Pct({ value, invert = false }: { value: number | null; invert?: boolean }) {
  if (value === null) return <span className="text-slate-400 font-medium">—</span>
  const good = invert ? value === 0 : value >= 75
  const mid  = invert ? value <= 2  : value >= 50
  const cls  = good ? 'text-green-600' : mid ? 'text-amber-600' : 'text-red-500'
  return <span className={`font-bold ${cls}`}>{invert ? value : `${value}%`}</span>
}

function AchievementBadges({ badges }: { badges: string[] }) {
  if (badges.length === 0) return null
  return (
    <div className="flex flex-wrap gap-1 mt-1.5">
      {badges.map(b => (
        <span key={b} className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-brand-50 text-brand-700 border border-brand-100 whitespace-nowrap">
          {b}
        </span>
      ))}
    </div>
  )
}

type SortKey = 'score' | 'rating' | 'checkin' | 'satisfaction'
const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: 'score',        label: 'Overall Score' },
  { key: 'rating',       label: 'Rating' },
  { key: 'checkin',      label: 'Check-in %' },
  { key: 'satisfaction', label: 'Satisfaction' },
]

export default function Leaderboard() {
  const { getAllCaretakers, getCaretakerPatients, checkIns, alerts, notes, getRatingsForCaretaker, getAvgRating } = useData()
  const [sortBy, setSortBy] = useState<SortKey>('score')

  const caretakers = getAllCaretakers()

  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date()
    d.setDate(d.getDate() - i)
    return d.toISOString().slice(0, 10)
  })
  const last30Cutoff = new Date()
  last30Cutoff.setDate(last30Cutoff.getDate() - 30)

  const stats = caretakers.map(ct => {
    const ctPatients = getCaretakerPatients(ct.id)
    const ctRatings = getRatingsForCaretaker(ct.id)
    const avgRating = getAvgRating(ct.id)

    const recentRatings = ctRatings.filter(r => new Date(r.created_at) >= last30Cutoff)
    const recentAvg = recentRatings.length > 0
      ? Math.round((recentRatings.reduce((s, r) => s + r.rating, 0) / recentRatings.length) * 10) / 10
      : null

    const satisfactionPct = ctRatings.length > 0
      ? Math.round((ctRatings.filter(r => r.rating >= 4).length / ctRatings.length) * 100)
      : null

    const completedCIs = checkIns.filter(ci =>
      ctPatients.some(p => p.id === ci.patient_id) &&
      last7Days.includes(ci.check_in_date) &&
      (ci.status === 'completed' || ci.status === 'needs_help'),
    ).length
    const totalExpected = ctPatients.length * 7
    const checkInPct = totalExpected > 0 ? Math.round((completedCIs / totalExpected) * 100) : 0

    const activeAlerts = alerts.filter(a =>
      ctPatients.some(p => p.id === a.patient_id) && a.status !== 'resolved',
    ).length

    const recentNotes = notes.filter(n =>
      n.created_by === ct.id && new Date(n.created_at) >= last30Cutoff,
    ).length

    const score = Math.round(
      (avgRating / 5) * 40 +
      (checkInPct / 100) * 35 +
      ((satisfactionPct ?? 0) / 100) * 25,
    )

    return {
      id: ct.id,
      name: ct.full_name,
      patientsCount: ctPatients.length,
      avgRating,
      recentAvg,
      satisfactionPct,
      checkInPct,
      activeAlerts,
      recentNotes,
      totalRatings: ctRatings.length,
      score,
    }
  })

  const maxRating = stats.length ? Math.max(...stats.map(s => s.avgRating)) : 0
  const maxNotes  = stats.length ? Math.max(...stats.map(s => s.recentNotes)) : 0
  const statsWithBadges = stats.map(s => ({
    ...s,
    badges: [
      s.checkInPct === 100 && s.patientsCount > 0 && '🔥 Perfect Week',
      s.avgRating === maxRating && maxRating >= 4 && s.totalRatings > 0 && '⭐ Top Rated',
      s.activeAlerts === 0 && s.patientsCount > 0 && '🟢 Zero Alerts',
      s.recentNotes === maxNotes && maxNotes >= 3 && '✍️ Most Active',
      s.recentAvg !== null && s.avgRating > 0 && s.recentAvg > s.avgRating && '📈 Rising Star',
    ].filter(Boolean) as string[],
  }))

  const sorted = [...statsWithBadges].sort((a, b) => {
    if (sortBy === 'rating')       return b.avgRating - a.avgRating
    if (sortBy === 'checkin')      return b.checkInPct - a.checkInPct
    if (sortBy === 'satisfaction') return (b.satisfactionPct ?? 0) - (a.satisfactionPct ?? 0)
    return b.score - a.score
  })

  return (
    <div className="px-5 py-6 max-w-5xl mx-auto space-y-6">

      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Trophy size={16} className="text-amber-500" />
            <span className="text-xs font-bold text-amber-500 uppercase tracking-widest">Leaderboard</span>
          </div>
          <h1 className="text-2xl font-bold text-navy">Caretaker Performance</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Score = 40% avg rating · 35% 7-day check-in · 25% patient satisfaction
          </p>
        </div>
        <div className="flex flex-wrap gap-1 bg-gray-100 rounded-btn p-1">
          {SORT_OPTIONS.map(opt => (
            <button
              key={opt.key}
              onClick={() => setSortBy(opt.key)}
              className={`px-3 py-1.5 rounded text-sm font-medium transition-colors whitespace-nowrap ${
                sortBy === opt.key ? 'bg-white text-navy shadow-sm' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Top 3 podium */}
      {sorted.length > 0 && (
        <div className="grid sm:grid-cols-3 gap-4">
          {sorted.slice(0, 3).map((ct, i) => (
            <div key={ct.id} className={`card border-2 ${MEDAL_BORDER[i]} relative`}>
              <span className="absolute top-3 right-3 text-2xl">{MEDALS[i]}</span>

              <div className="flex items-center gap-3 mb-4 pr-8">
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-100 text-brand-700 font-bold text-lg flex-shrink-0">
                  {ct.name.charAt(0)}
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-navy truncate">{ct.name}</p>
                  <p className={`text-xs font-semibold ${MEDAL_RANK_COLOR[i]}`}>
                    {i === 0 ? '1st Place' : i === 1 ? '2nd Place' : '3rd Place'}
                  </p>
                  <AchievementBadges badges={ct.badges} />
                </div>
              </div>

              <div className="flex items-center justify-between mb-4 pb-3 border-b border-gray-100">
                <span className="text-sm text-slate-500">Overall Score</span>
                <ScoreBadge score={ct.score} />
              </div>

              <div className="space-y-2.5 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 flex items-center gap-1.5">
                    <Star size={13} className="text-amber-400" /> Avg Rating
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Stars value={ct.avgRating} />
                    <span className="font-semibold text-navy text-xs">
                      {ct.avgRating > 0 ? ct.avgRating : '—'}
                    </span>
                  </div>
                </div>

                {ct.recentAvg !== null && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 flex items-center gap-1.5">
                      <TrendingUp size={13} className="text-brand-500" /> 30-day Rating
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Stars value={ct.recentAvg} />
                      <span className="font-semibold text-navy text-xs">{ct.recentAvg}</span>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between">
                  <span className="text-slate-500 flex items-center gap-1.5">
                    <CheckCircle2 size={13} className="text-green-500" /> 7d Check-ins
                  </span>
                  <Pct value={ct.checkInPct} />
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-slate-500 flex items-center gap-1.5">
                    <Star size={13} className="text-purple-400" /> Satisfaction
                  </span>
                  <Pct value={ct.satisfactionPct} />
                </div>

                <div className="pt-2 border-t border-gray-100 grid grid-cols-3 gap-2 text-center">
                  <div>
                    <p className="text-xs text-slate-400">Patients</p>
                    <p className="font-bold text-navy text-sm">{ct.patientsCount}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">Alerts</p>
                    <p className={`font-bold text-sm ${ct.activeAlerts > 0 ? 'text-red-500' : 'text-green-600'}`}>
                      {ct.activeAlerts}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">Notes</p>
                    <p className="font-bold text-navy text-sm">{ct.recentNotes}</p>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Full leaderboard */}
      <div className="card overflow-hidden p-0">
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
          <div>
            <h2 className="font-semibold text-navy">All Caretakers</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Sorted by {SORT_OPTIONS.find(o => o.key === sortBy)?.label.toLowerCase()}
            </p>
          </div>
          <div className="hidden md:flex gap-4 text-xs text-slate-400 text-center pr-14">
            <span className="w-20">Satisfaction</span>
            <span className="w-20">7d Check-in</span>
            <span className="w-16">Alerts</span>
            <span className="w-16">Patients</span>
          </div>
        </div>

        <div className="divide-y divide-gray-50">
          {sorted.map((ct, i) => (
            <div key={ct.id} className="px-5 py-4 flex items-center gap-4 hover:bg-gray-50/60 transition-colors">
              {/* Rank */}
              <div className="w-8 text-center flex-shrink-0">
                {i < 3
                  ? <span className="text-xl">{MEDALS[i]}</span>
                  : <span className="text-sm font-bold text-slate-300">#{i + 1}</span>
                }
              </div>

              {/* Avatar */}
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-100 text-brand-700 font-bold flex-shrink-0">
                {ct.name.charAt(0)}
              </div>

              {/* Name + stars */}
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-navy truncate">{ct.name}</p>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <Stars value={ct.avgRating} />
                  <span className="text-xs text-slate-400">
                    {ct.avgRating > 0 ? ct.avgRating : '—'}
                    {ct.totalRatings > 0 && ` (${ct.totalRatings})`}
                  </span>
                </div>
                <AchievementBadges badges={ct.badges} />
              </div>

              {/* Metric columns — hidden on mobile */}
              <div className="hidden md:flex gap-4 text-sm text-center">
                <div className="w-20">
                  <Pct value={ct.satisfactionPct} />
                </div>
                <div className="w-20">
                  <Pct value={ct.checkInPct} />
                </div>
                <div className="w-16">
                  <Pct value={ct.activeAlerts} invert />
                </div>
                <div className="w-16">
                  <span className="font-bold text-navy">{ct.patientsCount}</span>
                </div>
              </div>

              <ScoreBadge score={ct.score} />
            </div>
          ))}

          {sorted.length === 0 && (
            <div className="px-5 py-12 text-center text-slate-400 text-sm">
              No caretakers in the system yet.
            </div>
          )}
        </div>
      </div>

    </div>
  )
}
