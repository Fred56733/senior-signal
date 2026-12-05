import React from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { Home, Clock, CalendarDays, Phone, FileText, Signal, LogOut, Users } from 'lucide-react'
import clsx from 'clsx'
import { useAuth } from '../../context/AuthContext'

const NAV = [
  { to: '/patient',              icon: Home,        label: 'Home',         end: true },
  { to: '/patient/reminders',    icon: Clock,       label: 'Reminders' },
  { to: '/patient/appointments', icon: CalendarDays,label: 'Appointments' },
  { to: '/patient/notes',        icon: FileText,    label: 'Notes' },
  { to: '/patient/contact',      icon: Phone,       label: 'Contact' },
  { to: '/patient/sharing',      icon: Users,       label: 'Sharing' },
]

export function PatientLayout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  const handleLogout = () => { logout(); navigate('/') }

  return (
    <div className="flex flex-col min-h-screen bg-blue-50">
      {/* Header */}
      <header className="bg-brand-600 px-4 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/20">
            <Signal size={16} className="text-white" />
          </div>
          <span className="font-bold text-white text-base">Senior Signal</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-brand-100 hidden sm:block">{user?.full_name}</span>
          <button
            onClick={handleLogout}
            className="flex items-center gap-1.5 text-sm text-brand-200 hover:text-white px-2.5 py-1.5 rounded-btn bg-white/10 hover:bg-white/20 transition-colors"
          >
            <LogOut size={16} />
            <span>Sign out</span>
          </button>
        </div>
      </header>

      {/* Page content */}
      <main className="flex-1 pb-24">
        <Outlet />
      </main>

      {/* Bottom navigation — elderly-optimised: large icons + labels */}
      <nav className="fixed bottom-0 left-0 right-0 bg-white border-t-2 border-gray-200 flex z-30 shadow-[0_-2px_10px_rgba(0,0,0,0.06)]">
        {NAV.map(({ to, icon: Icon, label, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) => clsx(
              'flex-1 flex flex-col items-center py-3 gap-1 font-semibold transition-colors',
              isActive ? 'text-brand-600 bg-brand-50' : 'text-slate-500 hover:text-slate-700',
            )}
          >
            <Icon size={24} />
            <span className="text-xs">{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
