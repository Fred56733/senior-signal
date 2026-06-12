import React from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { Home, Clock, CalendarDays, Phone, Signal, LogOut } from 'lucide-react'
import clsx from 'clsx'
import { useAuth } from '../../context/AuthContext'

const NAV = [
  { to: '/patient',              icon: Home,        label: 'Home',        end: true },
  { to: '/patient/reminders',    icon: Clock,       label: 'Reminders' },
  { to: '/patient/appointments', icon: CalendarDays,label: 'Appointments' },
  { to: '/patient/contact',      icon: Phone,       label: 'Contact' },
]

export function PatientLayout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  const handleLogout = () => { logout(); navigate('/') }

  return (
    <div className="flex flex-col min-h-screen bg-blue-50">
      {/* Header */}
      <header className="bg-white border-b border-gray-200 px-4 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600">
            <Signal size={16} className="text-white" />
          </div>
          <span className="font-bold text-navy text-base">Senior Signal</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-slate-500 hidden sm:block">{user?.full_name}</span>
          <button onClick={handleLogout} className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-700">
            <LogOut size={16} />
            <span className="hidden sm:block">Sign out</span>
          </button>
        </div>
      </header>

      {/* Page content */}
      <main className="flex-1 pb-24">
        <Outlet />
      </main>

      {/* Bottom navigation */}
      <nav className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 flex z-30">
        {NAV.map(({ to, icon: Icon, label, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) => clsx(
              'flex-1 flex flex-col items-center py-3 gap-1 text-xs font-medium transition-colors',
              isActive ? 'text-brand-600' : 'text-slate-500 hover:text-slate-700',
            )}
          >
            <Icon size={22} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
