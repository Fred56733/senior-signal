import React from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { Home, Clock, CalendarDays, Phone, FileText, Signal, LogOut, Users } from 'lucide-react'
import clsx from 'clsx'
import { useAuth } from '../../context/AuthContext'

const NAV = [
  { to: '/patient',              icon: Home,        label: 'Home',         end: true },
  { to: '/patient/reminders',    icon: Clock,       label: 'Reminders' },
  { to: '/patient/appointments', icon: CalendarDays,label: 'Calendar' },
  { to: '/patient/notes',        icon: FileText,    label: 'Notes' },
  { to: '/patient/contact',      icon: Phone,       label: 'Contact' },
  { to: '/patient/sharing',      icon: Users,       label: 'Sharing' },
]

export function PatientLayout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  const handleLogout = () => { logout(); navigate('/') }

  return (
    <div className="flex flex-col min-h-screen bg-blue-50 text-lg">
      {/* Header */}
      <header className="bg-brand-700 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/20">
            <Signal size={16} className="text-white" />
          </div>
          <span className="font-bold text-white text-lg">Senior Signal</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-lg text-white hidden sm:block">{user?.full_name}</span>
          <button
            onClick={handleLogout}
            className="flex items-center justify-center gap-2 text-lg font-semibold text-white min-h-[60px] min-w-[60px] px-4 rounded-btn bg-white/15 hover:bg-white/25 transition-colors"
          >
            <LogOut size={20} aria-hidden />
            <span>Sign out</span>
          </button>
        </div>
      </header>

      {/* Page content */}
      <main className="flex-1 pb-40">
        <Outlet />
      </main>

      {/* Bottom navigation — elderly-optimised: large icons + labels */}
      {/* 3 × 2 grid so every item is at least 60 px and labels stay at 18 px on a 360 px phone */}
      <nav aria-label="Main" className="fixed bottom-0 left-0 right-0 bg-white border-t-2 border-gray-200 grid grid-cols-3 z-30 shadow-[0_-2px_10px_rgba(0,0,0,0.06)]">
        {NAV.map(({ to, icon: Icon, label, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) => clsx(
              'flex flex-col items-center justify-center min-h-[64px] py-1.5 gap-0.5 font-semibold transition-colors',
              isActive ? 'text-brand-700 bg-brand-50' : 'text-slate-700 hover:text-slate-900',
            )}
          >
            <Icon size={24} aria-hidden />
            <span className="text-lg leading-tight">{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
