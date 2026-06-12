import React, { useState, useEffect } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, Users, Bell, Settings, LogOut, Menu, X, Signal, Shield, BarChart2, Trophy, Search, ClipboardList, UserCog,
} from 'lucide-react'
import clsx from 'clsx'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { GlobalSearch } from '../ui/GlobalSearch'

const NAV = [
  { to: '/admin',            icon: LayoutDashboard, label: 'Overview',   end: true },
  { to: '/admin/caretakers', icon: Shield,          label: 'Caretakers' },
  { to: '/admin/patients',   icon: Users,           label: 'Patients' },
  { to: '/admin/analytics',   icon: BarChart2,    label: 'Analytics' },
  { to: '/admin/leaderboard', icon: Trophy,      label: 'Leaderboard' },
  { to: '/admin/audit',       icon: ClipboardList, label: 'Audit Log' },
  { to: '/admin/users',       icon: UserCog,       label: 'Users' },
  { to: '/admin/alerts',      icon: Bell,        label: 'Alerts' },
  { to: '/admin/settings',   icon: Settings,        label: 'Settings' },
]

export function AdminLayout() {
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
  const handleLogout = () => { logout(); navigate('/') }

  const SidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-2.5 px-5 py-5 border-b border-gray-100">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-navy">
          <Signal size={16} className="text-white" />
        </div>
        <div>
          <span className="text-base font-bold text-navy tracking-tight">Senior Signal</span>
          <div className="flex items-center gap-1 mt-0.5">
            <Shield size={10} className="text-brand-600" />
            <span className="text-[11px] font-semibold text-brand-600 uppercase tracking-wide">Admin</span>
          </div>
        </div>
      </div>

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
            className={({ isActive }) => clsx('sidebar-link', isActive && 'active')}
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

      <div className="border-t border-gray-100 px-3 py-4">
        <div className="flex items-center gap-3 px-2 py-2 rounded-btn hover:bg-gray-50">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-navy text-white text-sm font-semibold flex-shrink-0">
            {user?.full_name.charAt(0).toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-navy truncate">{user?.full_name}</p>
            <p className="text-xs text-brand-600 font-semibold">Administrator</p>
          </div>
          <button onClick={handleLogout} className="text-slate-400 hover:text-slate-600" title="Log out">
            <LogOut size={16} />
          </button>
        </div>
      </div>
    </div>
  )

  return (
    <div className="flex h-screen overflow-hidden bg-appbg">
      <GlobalSearch open={searchOpen} onClose={() => setSearchOpen(false)} />
      <aside className="hidden lg:flex flex-col w-60 flex-shrink-0 bg-white border-r border-gray-100">
        <SidebarContent />
      </aside>

      {sidebarOpen && (
        <div className="lg:hidden fixed inset-0 z-40">
          <div className="fixed inset-0 bg-black/40" onClick={() => setSidebarOpen(false)} />
          <aside className="relative flex flex-col w-64 h-full bg-white shadow-xl">
            <button onClick={() => setSidebarOpen(false)} className="absolute top-4 right-4 rounded-full p-1.5 text-slate-400 hover:bg-gray-100">
              <X size={18} />
            </button>
            <SidebarContent />
          </aside>
        </div>
      )}

      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        <header className="lg:hidden flex items-center justify-between px-4 py-3 bg-white border-b border-gray-100">
          <button onClick={() => setSidebarOpen(true)} className="p-1.5 rounded-btn text-slate-600 hover:bg-gray-100">
            <Menu size={22} />
          </button>
          <div className="flex items-center gap-2">
            <Signal size={16} className="text-navy" />
            <span className="font-bold text-navy text-sm">Admin</span>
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
