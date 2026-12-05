import React from 'react'

function Shine({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse bg-gray-200 rounded ${className}`} />
}

function ShineCard({ children }: { children: React.ReactNode }) {
  return <div className="card space-y-3">{children}</div>
}

export function AnalyticsSkeleton() {
  return (
    <div className="px-5 py-6 max-w-7xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="space-y-2">
          <Shine className="h-3.5 w-20" />
          <Shine className="h-8 w-64" />
          <Shine className="h-3.5 w-44" />
        </div>
        <div className="flex gap-2">
          <Shine className="h-9 w-36 rounded-btn" />
          <Shine className="h-9 w-24 rounded-btn" />
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map(i => (
          <ShineCard key={i}>
            <Shine className="h-10 w-10 rounded-xl" />
            <Shine className="h-8 w-14" />
            <Shine className="h-3.5 w-28" />
          </ShineCard>
        ))}
      </div>

      <div className="grid lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 card space-y-3">
          <Shine className="h-5 w-48" />
          <Shine className="h-3 w-36" />
          <Shine className="h-[220px] w-full rounded-lg" />
        </div>
        <div className="card space-y-3">
          <Shine className="h-5 w-36" />
          <Shine className="h-3 w-28" />
          <Shine className="h-[160px] w-full rounded-lg" />
          <div className="space-y-2">
            {[0, 1, 2].map(i => <Shine key={i} className="h-3 w-full" />)}
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        {[0, 1].map(i => (
          <div key={i} className="card space-y-3">
            <Shine className="h-5 w-32" />
            <Shine className="h-3 w-44" />
            <Shine className="h-[200px] w-full rounded-lg" />
          </div>
        ))}
      </div>
    </div>
  )
}

export function LeaderboardSkeleton() {
  return (
    <div className="px-5 py-6 max-w-5xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="space-y-2">
          <Shine className="h-3.5 w-24" />
          <Shine className="h-8 w-56" />
          <Shine className="h-3.5 w-80" />
        </div>
        <div className="flex flex-wrap gap-1">
          {[0, 1, 2, 3].map(i => <Shine key={i} className="h-9 w-24 rounded-btn" />)}
        </div>
      </div>

      <div className="grid sm:grid-cols-3 gap-4">
        {[0, 1, 2].map(i => (
          <div key={i} className="card space-y-4 border-2 border-gray-100">
            <div className="flex items-center gap-3">
              <Shine className="h-11 w-11 rounded-full flex-shrink-0" />
              <div className="flex-1 space-y-2">
                <Shine className="h-4 w-28" />
                <Shine className="h-3 w-16" />
              </div>
            </div>
            <Shine className="h-px w-full" />
            {[0, 1, 2, 3].map(j => (
              <div key={j} className="flex items-center justify-between">
                <Shine className="h-3 w-24" />
                <Shine className="h-3 w-12" />
              </div>
            ))}
          </div>
        ))}
      </div>

      <div className="card p-0 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100">
          <Shine className="h-5 w-32" />
        </div>
        {[0, 1, 2, 3, 4].map(i => (
          <div key={i} className="px-5 py-4 flex items-center gap-4 border-b border-gray-50">
            <Shine className="h-6 w-6 rounded" />
            <Shine className="h-10 w-10 rounded-full flex-shrink-0" />
            <div className="flex-1 space-y-2">
              <Shine className="h-4 w-36" />
              <Shine className="h-3 w-24" />
            </div>
            <Shine className="h-6 w-12 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  )
}

export function AuditLogSkeleton() {
  return (
    <div className="px-5 py-6 max-w-4xl mx-auto space-y-5">
      <div className="space-y-2">
        <Shine className="h-8 w-40" />
        <Shine className="h-3.5 w-56" />
      </div>

      <div className="flex flex-wrap gap-2">
        {[0, 1, 2, 3, 4, 5, 6, 7].map(i => (
          <Shine key={i} className="h-8 w-20 rounded-btn" />
        ))}
      </div>

      <div className="card p-0 overflow-hidden divide-y divide-gray-50">
        {[0, 1, 2, 3, 4, 5, 6, 7].map(i => (
          <div key={i} className="px-5 py-3.5 flex items-start gap-3">
            <Shine className="h-8 w-8 rounded-lg flex-shrink-0 mt-0.5" />
            <div className="flex-1 space-y-1.5">
              <Shine className={`h-4 ${i % 3 === 0 ? 'w-64' : i % 3 === 1 ? 'w-48' : 'w-56'}`} />
              <Shine className="h-3 w-36" />
            </div>
            <Shine className="h-3 w-16 flex-shrink-0 mt-1" />
          </div>
        ))}
      </div>
    </div>
  )
}

export function UserManagementSkeleton() {
  return (
    <div className="px-5 py-6 max-w-4xl mx-auto space-y-5">
      <div className="space-y-2">
        <Shine className="h-8 w-52" />
        <Shine className="h-3.5 w-64" />
      </div>

      <div className="flex gap-2">
        {[0, 1, 2].map(i => <Shine key={i} className="h-8 w-28 rounded-btn" />)}
      </div>

      <div className="space-y-3">
        {[0, 1, 2, 3, 4].map(i => (
          <div key={i} className="card flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Shine className="h-10 w-10 rounded-full flex-shrink-0" />
              <div className="space-y-1.5">
                <Shine className="h-4 w-36" />
                <Shine className="h-3 w-48" />
              </div>
            </div>
            <Shine className="h-8 w-24 rounded-btn flex-shrink-0" />
          </div>
        ))}
      </div>
    </div>
  )
}
