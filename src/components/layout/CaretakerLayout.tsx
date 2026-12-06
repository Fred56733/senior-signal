import React, { useState, useEffect } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, Users, Bell, Clock, CalendarDays, FileText,
  Settings, LogOut, Menu, X, Signal, Search, CalendarRange, Sparkles,
} from 'lucide-react'
import clsx from 'clsx'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { GlobalSearch } from '../ui/GlobalSearch'

const NAV = [
  { to: '/caretaker',             icon: LayoutDashboard, label: 'Dashboard',    end: true },
  { to: '/caretaker/patients',    icon: Users,           label: 'Patients' },
  { to: '/caretaker/alerts',      icon: Bell,            label: 'Alerts' },
  { to: '/caretaker/reminders',   icon: Clock,           label: 'Reminders' },
  { to: '/caretaker/appointments',icon: CalendarDays,    label: 'Appointments' },
  { to: '/caretaker/schedule',    icon: CalendarRange,   label: 'Schedule' },
  { to: '/caretaker/notes',       icon: FileText,        label: 'Notes' },
  { to: '/caretaker/insights',    icon: Sparkles,        label: 'AI Briefing' },
  { to: '/caretaker/settings',    icon: Settings,        label: 'Settings' },
]

export function CaretakerLayout() {
  const { user, logout } = useAuth()
  const { getActiveAlerts } = useData()
  const navigate = useNavigate()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); setSearchOpen(true) }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  const alertCount = getActiveAlerts().filter(a => a.status === 'new').length

  const handleLogout = () => {
    logout()
    navigate('/')
  }

  const SidebarContent = () => (
    <div className="flex flex-col h-full">
      {/* Logo */}
      <div className="flex items-center gap-2.5 px-5 py-5 border-b border-gray-100">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600">
          <Signal size={16} className="text-white" />
        </div>
        <span className="text-base font-bold text-navy tracking-tight">Senior Signal</span>
      </div>

      {/* Nav */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-0.5">
        <button
          onClick={() => setSearchOpen(true)}
          className="sidebar-link w-full mb-1 text-slate-400 hover:text-slate-600"
        >
          <Search size={18} />
          <span className="flex-1 text-left">Search</span>
          <kbd className="text-[10px] font-mono bg-gray-100 border border-gray-200 px-1.5 py-0.5 rounded text-slate-400">⌘K</kbd>
        </button>
        {NAV.map(({ to, icon: Icon, label, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={() => setSidebarOpen(false)}
            className={({ isActive }) =>
              clsx('sidebar-link', isActive && 'active')
            }
          >
            <Icon size={18} />
            <span>{label}</span>
            {label === 'Alerts' && alertCount > 0 && (
              <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 text-[11px] font-semibold text-white">
                {alertCount}
              </span>
            )}
          </NavLink>
        ))}
      </nav>

      {/* User footer */}
      <div className="border-t border-gray-100 px-3 py-4">
        <div className="flex items-center gap-3 px-2 py-2 rounded-btn hover:bg-gray-50">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-brand-700 text-sm font-semibold flex-shrink-0">
            {user?.full_name.charAt(0).toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-navy truncate">{user?.full_name}</p>
            <p className="text-xs text-slate-500 truncate capitalize">{user?.role}</p>
          </div>
          <button onClick={handleLogout} className="text-slate-400 hover:text-slate-600 transition-colors" title="Log out" aria-label="Log out">
            <LogOut size={16} />
          </button>
        </div>
      </div>
    </div>
  )

  return (
    <div className="flex h-screen overflow-hidden bg-appbg">
      <GlobalSearch open={searchOpen} onClose={() => setSearchOpen(false)} />
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex flex-col w-60 flex-shrink-0 bg-white border-r border-gray-100">
        <SidebarContent />
      </aside>

      {/* Mobile sidebar overlay */}
      {sidebarOpen && (
        <div className="lg:hidden fixed inset-0 z-40">
          <div className="fixed inset-0 bg-black/40" onClick={() => setSidebarOpen(false)} />
          <aside className="relative flex flex-col w-64 h-full bg-white shadow-xl">
            <button
              onClick={() => setSidebarOpen(false)} aria-label="Close menu"
              className="absolute top-4 right-4 rounded-full p-1.5 text-slate-400 hover:bg-gray-100"
            >
              <X size={18} />
            </button>
            <SidebarContent />
          </aside>
        </div>
      )}

      {/* Main content */}
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        {/* Top bar (mobile) */}
        <header className="lg:hidden flex items-center justify-between px-4 py-3 bg-white border-b border-gray-100">
          <button onClick={() => setSidebarOpen(true)} aria-label="Open menu" className="p-1.5 rounded-btn text-slate-600 hover:bg-gray-100">
            <Menu size={22} />
          </button>
          <div className="flex items-center gap-2">
            <Signal size={16} className="text-brand-600" />
            <span className="font-bold text-navy text-sm">Senior Signal</span>
          </div>
          <div className="w-8" />
        </header>

        <main className="flex-1 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
