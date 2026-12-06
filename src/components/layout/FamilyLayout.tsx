import React from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { LayoutDashboard, FileText, Bell, Settings, Signal, LogOut, ShieldCheck } from 'lucide-react'
import clsx from 'clsx'
import { useAuth } from '../../context/AuthContext'
import { useSharingOverview } from '../SharingManager'

const NAV = [
  { to: '/family',          icon: LayoutDashboard, label: 'Overview',  end: true },
  { to: '/family/updates',  icon: FileText,        label: 'Updates' },
  { to: '/family/alerts',   icon: Bell,            label: 'Alerts' },
  { to: '/family/settings', icon: Settings,        label: 'Settings' },
]

export function FamilyLayout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  // Representatives (e.g. a POA) also decide sharing for the resident they represent.
  const { data: decides } = useSharingOverview()
  const nav = decides && decides.length > 0
    ? [...NAV.slice(0, 3), { to: '/family/sharing', icon: ShieldCheck, label: 'Sharing' }, NAV[3]]
    : NAV

  const handleLogout = () => { logout(); navigate('/') }

  return (
    <div className="flex flex-col min-h-screen bg-appbg">
      {/* Header */}
      <header className="bg-white border-b border-gray-100 px-5 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600">
            <Signal size={16} className="text-white" />
          </div>
          <span className="font-bold text-navy text-base">Senior Signal</span>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-right hidden sm:block">
            <p className="text-sm font-medium text-navy">{user?.full_name}</p>
            <p className="text-xs text-slate-500">Family Member</p>
          </div>
          <button onClick={handleLogout} aria-label="Log out" className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-700 ml-1">
            <LogOut size={16} />
          </button>
        </div>
      </header>

      {/* Nav tabs */}
      <div className="bg-white border-b border-gray-100">
        <nav className="max-w-3xl mx-auto px-4 flex gap-0">
          {nav.map(({ to, icon: Icon, label, end }: typeof NAV[number]) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => clsx(
                'flex items-center gap-2 px-4 py-3.5 text-sm font-medium border-b-2 transition-colors',
                isActive
                  ? 'border-brand-600 text-brand-600'
                  : 'border-transparent text-slate-500 hover:text-slate-700',
              )}
            >
              <Icon size={16} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      </div>

      <main className="flex-1 max-w-3xl mx-auto w-full px-4 py-6">
        <Outlet />
      </main>
    </div>
  )
}
