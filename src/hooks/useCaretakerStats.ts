import { useData } from '../context/DataContext'

export interface CaretakerStats {
  avgRating: number
  recentAvg: number | null
  satisfactionPct: number | null
  checkInPct: number
  activeAlerts: number
  recentNotes: number
  totalRatings: number
  patientsCount: number
  score: number
  badges: string[]
  rank: number
  totalCaretakers: number
}

export function useCaretakerStats(caretakerId: string): CaretakerStats {
  const {
    getAllCaretakers, getCaretakerPatients, checkIns, alerts, notes,
    getRatingsForCaretaker, getAvgRating,
  } = useData()

  const caretakers = getAllCaretakers()

  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date()
    d.setDate(d.getDate() - i)
    return d.toISOString().slice(0, 10)
  })
  const last30Cutoff = new Date()
  last30Cutoff.setDate(last30Cutoff.getDate() - 30)

  function computeFor(ctId: string) {
    const ctPatients = getCaretakerPatients(ctId)
    const ctRatings  = getRatingsForCaretaker(ctId)
    const avgRating  = getAvgRating(ctId)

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
      n.created_by === ctId && new Date(n.created_at) >= last30Cutoff,
    ).length

    const score = Math.round(
      (avgRating / 5) * 40 + (checkInPct / 100) * 35 + ((satisfactionPct ?? 0) / 100) * 25,
    )

    return {
      avgRating, recentAvg, satisfactionPct, checkInPct, activeAlerts,
      recentNotes, totalRatings: ctRatings.length, patientsCount: ctPatients.length, score,
    }
  }

  const allStats = caretakers.map(ct => ({ id: ct.id, ...computeFor(ct.id) }))
  const myStats  = computeFor(caretakerId)

  const sorted = [...allStats].sort((a, b) => b.score - a.score)
  const rank   = (sorted.findIndex(s => s.id === caretakerId) + 1) || caretakers.length

  const maxRating = allStats.length ? Math.max(...allStats.map(s => s.avgRating)) : 0
  const maxNotes  = allStats.length ? Math.max(...allStats.map(s => s.recentNotes)) : 0

  const badges = [
    myStats.checkInPct === 100 && myStats.patientsCount > 0 && '🔥 Perfect Week',
    myStats.avgRating === maxRating && maxRating >= 4 && myStats.totalRatings > 0 && '⭐ Top Rated',
    myStats.activeAlerts === 0 && myStats.patientsCount > 0 && '🟢 Zero Alerts',
    myStats.recentNotes === maxNotes && maxNotes >= 3 && '✍️ Most Active',
    myStats.recentAvg !== null && myStats.avgRating > 0 && myStats.recentAvg > myStats.avgRating && '📈 Rising Star',
  ].filter(Boolean) as string[]

  return { ...myStats, badges, rank, totalCaretakers: caretakers.length }
}
