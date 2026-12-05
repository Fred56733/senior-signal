import React, { useState } from 'react'
import {
  AreaChart, Area, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts'
import { TrendingUp, CheckCircle2, AlertTriangle, Users, Activity, Download, X } from 'lucide-react'
import { useData } from '../../context/DataContext'
import { exportCsv } from '../../utils/exportCsv'
import { Button } from '../../components/ui/Button'
import { Badge } from '../../components/ui/Badge'

// ── helpers ───────────────────────────────────────────────────────────────────

function buildDays(n: number): string[] {
  return Array.from({ length: n }, (_, i) => {
    const d = new Date()
    d.setDate(d.getDate() - (n - 1 - i))
    return d.toISOString().slice(0, 10)
  })
}

function shortDate(iso: string) {
  const d = new Date(iso + 'T00:00:00')
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

const STATUS_COLORS: Record<string, string> = {
  checked_in: '#16a34a',
  pending:    '#f59e0b',
  missed:     '#ef4444',
  needs_help: '#dc2626',
  inactive:   '#94a3b8',
}

const MOOD_COLORS = { good: '#16a34a', okay: '#f59e0b', not_great: '#ef4444' }

// ── stat card ─────────────────────────────────────────────────────────────────

function StatCard({
  icon: Icon, label, value, sub, color,
}: {
  icon: React.ElementType; label: string; value: string | number; sub?: string; color: string
}) {
  return (
    <div className="card">
      <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${color} mb-3`}>
        <Icon size={18} className="text-white" />
      </div>
      <p className="text-3xl font-bold text-navy">{value}</p>
      <p className="text-sm text-slate-500 mt-0.5">{label}</p>
      {sub && <p className="text-xs text-slate-400 mt-0.5">{sub}</p>}
    </div>
  )
}

// ── drill-down modal ──────────────────────────────────────────────────────────

function DrillModal({
  title, patients: items, onClose,
}: {
  title: string
  patients: Array<{ id: string; full_name: string; status: string; age: number; conditions?: string; primary_doctor?: string }>
  onClose: () => void
}) {
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto">
      <div className="fixed inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="flex min-h-full items-center justify-center p-4">
        <div className="relative w-full max-w-lg bg-white rounded-card shadow-xl">
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
            <h2 className="text-base font-semibold text-navy">{title}</h2>
            <button onClick={onClose} className="rounded-full p-1.5 text-slate-400 hover:bg-gray-100">
              <X size={16} />
            </button>
          </div>
          <div className="p-4 max-h-[60vh] overflow-y-auto space-y-2">
            {items.length === 0 ? (
              <p className="text-sm text-slate-400 text-center py-6">No patients.</p>
            ) : items.map(p => (
              <div key={p.id} className="flex items-center gap-3 p-3 rounded-btn bg-gray-50 hover:bg-gray-100 transition-colors">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 text-brand-700 font-bold text-sm flex-shrink-0">
                  {p.full_name.charAt(0)}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-navy text-sm truncate">{p.full_name}</p>
                  <p className="text-xs text-slate-400 truncate">
                    Age {p.age}{p.primary_doctor ? ` · ${p.primary_doctor}` : ''}{p.conditions ? ` · ${p.conditions}` : ''}
                  </p>
                </div>
                <Badge variant={p.status as any} dot />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

// ── custom tooltip ────────────────────────────────────────────────────────────

function ChartTip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null
  return (
    <div className="bg-white border border-gray-200 rounded-btn shadow-card px-3 py-2 text-xs">
      <p className="font-semibold text-navy mb-1">{label}</p>
      {payload.map((p: any) => (
        <p key={p.name} style={{ color: p.color }}>{p.name}: {p.value}</p>
      ))}
    </div>
  )
}

// ── main ──────────────────────────────────────────────────────────────────────

export default function Analytics() {
  const { patients, checkIns, alerts, getAllCaretakers, getCaretakerPatients } = useData()
  const [drillTitle, setDrillTitle] = useState<string | null>(null)
  const [drillPatients, setDrillPatients] = useState<typeof patients>([])

  const handleExportCheckIns = () => {
    exportCsv(
      checkIns
        .filter(ci => days.includes(ci.check_in_date))
        .sort((a, b) => b.check_in_date.localeCompare(a.check_in_date))
        .map(ci => ({
          Patient: patients.find(p => p.id === ci.patient_id)?.full_name ?? 'Unknown',
          Date: ci.check_in_date,
          Time: ci.check_in_time ?? '',
          Status: ci.status,
          Mood: ci.mood?.replace('_', ' ') ?? '',
          'Took Medication': ci.took_medication === true ? 'Yes' : ci.took_medication === false ? 'No' : '',
          'Needs Help': ci.needs_help ? 'Yes' : 'No',
          Notes: ci.notes ?? '',
        })),
      `senior-signal-checkins-${range}d-${new Date().toISOString().slice(0, 10)}.csv`,
    )
  }
  const [range, setRange] = useState<7 | 14 | 30>(14)

  const days = buildDays(range)
  const caretakers = getAllCaretakers()

  // ── check-in trend ──────────────────────────────────────────────────────────
  const checkInTrend = days.map(date => {
    const dayCheckins = checkIns.filter(c => c.check_in_date === date)
    const completed = dayCheckins.filter(c => c.status === 'completed' || c.status === 'needs_help').length
    const missed = patients.length - dayCheckins.length
    const pct = patients.length > 0 ? Math.round((completed / patients.length) * 100) : 0
    return { date: shortDate(date), completed, missed: Math.max(0, missed), pct }
  })

  // ── alert trend ─────────────────────────────────────────────────────────────
  const alertTrend = days.map(date => {
    const dayAlerts = alerts.filter(a => a.created_at.slice(0, 10) === date)
    return {
      date: shortDate(date),
      urgent: dayAlerts.filter(a => a.severity === 'urgent').length,
      high:   dayAlerts.filter(a => a.severity === 'high').length,
      medium: dayAlerts.filter(a => a.severity === 'medium').length,
      low:    dayAlerts.filter(a => a.severity === 'low').length,
    }
  })

  // ── mood trend ──────────────────────────────────────────────────────────────
  const moodTrend = days.map(date => {
    const dayCheckins = checkIns.filter(c => c.check_in_date === date && c.mood)
    return {
      date: shortDate(date),
      Good:     dayCheckins.filter(c => c.mood === 'good').length,
      Okay:     dayCheckins.filter(c => c.mood === 'okay').length,
      'Not great': dayCheckins.filter(c => c.mood === 'not_great').length,
    }
  })

  // ── patient status donut ────────────────────────────────────────────────────
  const statusCounts = [
    { name: 'Checked In', value: patients.filter(p => p.status === 'checked_in').length, color: STATUS_COLORS.checked_in, key: 'checked_in' },
    { name: 'Pending',    value: patients.filter(p => p.status === 'pending').length,    color: STATUS_COLORS.pending,    key: 'pending' },
    { name: 'Missed',     value: patients.filter(p => p.status === 'missed').length,     color: STATUS_COLORS.missed,     key: 'missed' },
    { name: 'Needs Help', value: patients.filter(p => p.status === 'needs_help').length, color: STATUS_COLORS.needs_help, key: 'needs_help' },
  ].filter(s => s.value > 0)

  const handleStatusDrill = (_: any, index: number) => {
    const entry = statusCounts[index]
    if (!entry) return
    const matching = patients.filter(p => p.status === entry.key)
    setDrillTitle(`${entry.name} — ${matching.length} patient${matching.length !== 1 ? 's' : ''}`)
    setDrillPatients(matching)
  }

  // ── caretaker comparison ────────────────────────────────────────────────────
  const ctComparison = caretakers.map(ct => {
    const ctPatients = getCaretakerPatients(ct.id)
    const checkedIn = ctPatients.filter(p => p.status === 'checked_in').length
    const pct = ctPatients.length > 0 ? Math.round((checkedIn / ctPatients.length) * 100) : 0
    return {
      id: ct.id,
      name: ct.full_name.split(' ')[0],
      Patients: ctPatients.length,
      'Check-in %': pct,
    }
  })

  const handleCaretakerDrill = (data: any) => {
    if (!data?.activePayload?.[0]) return
    const entry = data.activePayload[0].payload
    const ct = caretakers.find(c => c.id === entry.id)
    if (!ct) return
    const ctPatients = getCaretakerPatients(ct.id)
    setDrillTitle(`${ct.full_name}'s Patients — ${ctPatients.length}`)
    setDrillPatients(ctPatients)
  }

  // ── summary stats ───────────────────────────────────────────────────────────
  const periodCheckins = checkIns.filter(c => days.includes(c.check_in_date))
  const periodAlerts   = alerts.filter(a => days.includes(a.created_at.slice(0, 10)))
  const avgCompletion  = days.length > 0
    ? Math.round(checkInTrend.reduce((s, d) => s + d.pct, 0) / days.length)
    : 0
  const topCT = caretakers.length > 0
    ? caretakers.reduce((best, ct) => {
        const ctP = getCaretakerPatients(ct.id)
        const bestP = getCaretakerPatients(best.id)
        const ctPct = ctP.length > 0 ? getCaretakerPatients(ct.id).filter(p => p.status === 'checked_in').length / ctP.length : 0
        const bestPct = bestP.length > 0 ? getCaretakerPatients(best.id).filter(p => p.status === 'checked_in').length / bestP.length : 0
        return ctPct >= bestPct ? ct : best
      })
    : null

  return (
    <div className="px-5 py-6 max-w-7xl mx-auto space-y-6">
      {drillTitle && (
        <DrillModal title={drillTitle} patients={drillPatients} onClose={() => setDrillTitle(null)} />
      )}
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Activity size={16} className="text-brand-600" />
            <span className="text-xs font-bold text-brand-600 uppercase tracking-widest">Analytics</span>
          </div>
          <h1 className="text-2xl font-bold text-navy">Care Performance Overview</h1>
          <p className="text-sm text-slate-500">
            {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
          </p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <Button variant="secondary" leftIcon={<Download size={14} />} onClick={handleExportCheckIns}>
            Export Check-Ins
          </Button>
          {/* Range selector */}
          <div className="flex items-center gap-1 bg-gray-100 rounded-btn p-1">
          {([7, 14, 30] as const).map(r => (
            <button
              key={r}
              onClick={() => setRange(r)}
              className={`px-3 py-1.5 rounded text-sm font-medium transition-colors ${
                range === r ? 'bg-white text-navy shadow-sm' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {r}d
            </button>
          ))}
          </div>
        </div>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          icon={CheckCircle2}
          label="Check-ins this period"
          value={periodCheckins.length}
          sub={`${avgCompletion}% avg daily completion`}
          color="bg-green-600"
        />
        <StatCard
          icon={Users}
          label="Total patients"
          value={patients.length}
          sub={`${patients.filter(p => p.status === 'checked_in').length} checked in today`}
          color="bg-brand-600"
        />
        <StatCard
          icon={AlertTriangle}
          label="Alerts this period"
          value={periodAlerts.length}
          sub={`${periodAlerts.filter(a => a.severity === 'urgent' || a.severity === 'high').length} high/urgent`}
          color={periodAlerts.length > 0 ? 'bg-amber-500' : 'bg-slate-400'}
        />
        <StatCard
          icon={TrendingUp}
          label="Top caretaker"
          value={topCT?.full_name.split(' ')[0] ?? '—'}
          sub={topCT ? `${getCaretakerPatients(topCT.id).length} patients assigned` : undefined}
          color="bg-purple-600"
        />
      </div>

      {/* Row 2: check-in trend + patient donut */}
      <div className="grid lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 card">
          <h2 className="font-semibold text-navy mb-1">Daily Check-In Completion</h2>
          <p className="text-xs text-slate-400 mb-4">Completed check-ins vs total patients</p>
          <ResponsiveContainer width="100%" height={220}>
            <AreaChart data={checkInTrend} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
              <defs>
                <linearGradient id="gradCompleted" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#2563eb" stopOpacity={0.2} />
                  <stop offset="95%" stopColor="#2563eb" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
              <Tooltip content={<ChartTip />} />
              <Area
                type="monotone"
                dataKey="completed"
                name="Completed"
                stroke="#2563eb"
                strokeWidth={2}
                fill="url(#gradCompleted)"
                dot={{ r: 3, fill: '#2563eb' }}
              />
              <Area
                type="monotone"
                dataKey="missed"
                name="No check-in"
                stroke="#f59e0b"
                strokeWidth={1.5}
                fill="none"
                strokeDasharray="4 2"
                dot={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        <div className="card flex flex-col">
          <h2 className="font-semibold text-navy mb-1">Patient Status Today</h2>
          <p className="text-xs text-slate-400 mb-4">Click a segment to see patients · {patients.length} total</p>
          {statusCounts.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-slate-400 text-sm">No data</div>
          ) : (
            <>
              <ResponsiveContainer width="100%" height={160}>
                <PieChart>
                  <Pie
                    data={statusCounts}
                    cx="50%"
                    cy="50%"
                    innerRadius={45}
                    outerRadius={70}
                    paddingAngle={3}
                    dataKey="value"
                    onClick={handleStatusDrill}
                    cursor="pointer"
                  >
                    {statusCounts.map((entry, i) => (
                      <Cell key={i} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip content={<ChartTip />} />
                </PieChart>
              </ResponsiveContainer>
              <div className="space-y-1.5 mt-2">
                {statusCounts.map((s, i) => (
                  <button
                    key={s.name}
                    onClick={() => handleStatusDrill(null, i)}
                    className="w-full flex items-center justify-between text-xs hover:bg-gray-50 rounded px-1 py-0.5 transition-colors"
                  >
                    <div className="flex items-center gap-1.5">
                      <div className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
                      <span className="text-slate-600">{s.name}</span>
                    </div>
                    <span className="font-semibold text-navy">{s.value}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Row 3: alert volume + mood trend */}
      <div className="grid lg:grid-cols-2 gap-5">
        <div className="card">
          <h2 className="font-semibold text-navy mb-1">Alert Volume</h2>
          <p className="text-xs text-slate-400 mb-4">Alerts generated per day by severity</p>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={alertTrend} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip content={<ChartTip />} />
              <Bar dataKey="urgent" name="Urgent" stackId="a" fill="#dc2626" radius={[0,0,0,0]} />
              <Bar dataKey="high"   name="High"   stackId="a" fill="#ef4444" />
              <Bar dataKey="medium" name="Medium" stackId="a" fill="#f59e0b" />
              <Bar dataKey="low"    name="Low"    stackId="a" fill="#93c5fd" radius={[3,3,0,0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="card">
          <h2 className="font-semibold text-navy mb-1">Patient Mood Trends</h2>
          <p className="text-xs text-slate-400 mb-4">Self-reported mood during check-ins</p>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={moodTrend} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip content={<ChartTip />} />
              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="Good"     stackId="m" fill={MOOD_COLORS.good}      radius={[0,0,0,0]} />
              <Bar dataKey="Okay"     stackId="m" fill={MOOD_COLORS.okay}      />
              <Bar dataKey="Not great" stackId="m" fill={MOOD_COLORS.not_great} radius={[3,3,0,0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Row 4: caretaker comparison */}
      {ctComparison.length > 0 && (
        <div className="card">
          <h2 className="font-semibold text-navy mb-1">Caretaker Comparison</h2>
          <p className="text-xs text-slate-400 mb-4">Click a bar to see that caretaker's patients</p>
          <ResponsiveContainer width="100%" height={180}>
            <BarChart
              data={ctComparison}
              margin={{ top: 4, right: 8, left: -20, bottom: 0 }}
              layout="vertical"
              onClick={handleCaretakerDrill}
              style={{ cursor: 'pointer' }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
              <XAxis type="number" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
              <YAxis type="category" dataKey="name" tick={{ fontSize: 12, fill: '#334155' }} axisLine={false} tickLine={false} width={70} />
              <Tooltip content={<ChartTip />} />
              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="Patients"    fill="#3b82f6" radius={[0,3,3,0]} barSize={14} />
              <Bar dataKey="Check-in %" fill="#16a34a" radius={[0,3,3,0]} barSize={14} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  )
}
