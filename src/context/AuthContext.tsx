import React, { createContext, useContext, useState, useEffect } from 'react'
import type { User } from '../types'
import { MOCK_USERS, DEMO_ACCOUNTS } from '../data/mockData'

interface AuthContextValue {
  user: User | null
  login: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>
  signup: (name: string, email: string, password: string, role: User['role']) => Promise<{ ok: boolean; error?: string }>
  logout: () => void
  updateUser: (updates: Partial<User>) => void
  isLoading: boolean
}

const AuthContext = createContext<AuthContextValue | null>(null)

const STORAGE_KEY = 'ss_auth_user'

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
    const entry = DEMO_ACCOUNTS[email.toLowerCase().trim()]
    if (!entry) return { ok: false, error: 'No account found with that email.' }
    if (entry.password !== password) return { ok: false, error: 'Incorrect password.' }
    const found = MOCK_USERS.find(u => u.id === entry.userId)
    if (!found) return { ok: false, error: 'Account error. Please try again.' }
    setUser(found)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(found))
    return { ok: true }
  }

  const signup = async (name: string, email: string, _password: string, role: User['role']) => {
    await new Promise(r => setTimeout(r, 700))
    const existing = MOCK_USERS.find(u => u.email.toLowerCase() === email.toLowerCase())
    if (existing) return { ok: false, error: 'An account with that email already exists.' }
    const newUser: User = {
      id: `u_${Date.now()}`,
      full_name: name.trim(),
      email: email.toLowerCase().trim(),
      role,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }
    MOCK_USERS.push(newUser)
    DEMO_ACCOUNTS[newUser.email] = { userId: newUser.id, password: _password }
    setUser(newUser)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(newUser))
    return { ok: true }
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

  return (
    <AuthContext.Provider value={{ user, login, signup, logout, updateUser, isLoading }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
