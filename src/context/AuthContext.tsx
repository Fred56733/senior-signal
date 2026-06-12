import React, { createContext, useContext, useState, useEffect } from 'react'
import type { User } from '../types'
import { MOCK_USERS, DEMO_ACCOUNTS } from '../data/mockData'

interface AuthContextValue {
  user: User | null
  login: (email: string, password: string) => Promise<{ ok: boolean; error?: string; user?: User }>
  signup: (name: string, email: string, password: string, role: User['role']) => Promise<{ ok: boolean; error?: string; user?: User }>
  logout: () => void
  updateUser: (updates: Partial<User>) => void
  changePassword: (current: string, next: string) => { ok: boolean; error?: string }
  isLoading: boolean
}

const AuthContext = createContext<AuthContextValue | null>(null)

const STORAGE_KEY = 'ss_auth_user'
const PWD_KEY = 'ss_passwords'

function getStoredPassword(email: string): string | undefined {
  try {
    const raw = localStorage.getItem(PWD_KEY)
    const map: Record<string, string> = raw ? JSON.parse(raw) : {}
    if (map[email]) return map[email]
  } catch {}
  return DEMO_ACCOUNTS[email]?.password
}

function storePassword(email: string, password: string): void {
  try {
    const raw = localStorage.getItem(PWD_KEY)
    const map: Record<string, string> = raw ? JSON.parse(raw) : {}
    map[email] = password
    localStorage.setItem(PWD_KEY, JSON.stringify(map))
  } catch {}
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored) {
      try {
        setUser(JSON.parse(stored))
      } catch {
        localStorage.removeItem(STORAGE_KEY)
      }
    }
    setIsLoading(false)
  }, [])

  const login = async (email: string, password: string) => {
    await new Promise(r => setTimeout(r, 600))
    const normalised = email.toLowerCase().trim()
    const entry = DEMO_ACCOUNTS[normalised]
    if (!entry) return { ok: false, error: 'No account found with that email.' }
    const storedPwd = getStoredPassword(normalised)
    if (!storedPwd || storedPwd !== password) return { ok: false, error: 'Incorrect password.' }
    const found = MOCK_USERS.find(u => u.id === entry.userId)
    if (!found) return { ok: false, error: 'Account error. Please try again.' }
    setUser(found)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(found))
    return { ok: true, user: found }
  }

  const signup = async (name: string, email: string, password: string, role: User['role']) => {
    await new Promise(r => setTimeout(r, 700))
    const normalised = email.toLowerCase().trim()
    const existing = MOCK_USERS.find(u => u.email.toLowerCase() === normalised)
    if (existing) return { ok: false, error: 'An account with that email already exists.' }
    const newUser: User = {
      id: `u_${Date.now()}`,
      full_name: name.trim(),
      email: normalised,
      role,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }
    MOCK_USERS.push(newUser)
    DEMO_ACCOUNTS[normalised] = { userId: newUser.id, password }
    storePassword(normalised, password)
    setUser(newUser)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(newUser))
    return { ok: true, user: newUser }
  }

  const logout = () => {
    setUser(null)
    localStorage.removeItem(STORAGE_KEY)
  }

  const updateUser = (updates: Partial<User>) => {
    if (!user) return
    const updated = { ...user, ...updates, updated_at: new Date().toISOString() }
    setUser(updated)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated))
  }

  const changePassword = (current: string, next: string): { ok: boolean; error?: string } => {
    if (!user) return { ok: false, error: 'Not logged in.' }
    const stored = getStoredPassword(user.email)
    if (!stored || stored !== current) return { ok: false, error: 'Current password is incorrect.' }
    if (next.length < 8) return { ok: false, error: 'New password must be at least 8 characters.' }
    storePassword(user.email, next)
    DEMO_ACCOUNTS[user.email] = { ...DEMO_ACCOUNTS[user.email], password: next }
    return { ok: true }
  }

  return (
    <AuthContext.Provider value={{ user, login, signup, logout, updateUser, changePassword, isLoading }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
