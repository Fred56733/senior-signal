import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import type { Session } from '@supabase/supabase-js'
import type { User } from '../types'
import { supabase } from '../lib/supabase'
import { toUser, type ProfileRow } from '../lib/mappers'
import { clearStorageOnSignOut } from '../lib/storageHygiene'

// Staff sessions end after 30 minutes without activity (item 3). Patients and
// family are not timed out: they use personal devices and the patient portal
// must stay one tap away from "I need help".
export const STAFF_IDLE_LIMIT_MS = 30 * 60 * 1000
const STAFF_ROLES: User['role'][] = ['admin', 'caretaker', 'nurse']
const ACTIVITY_KEY = 'ss_last_activity' // timestamp only; no personal data

type SignedOutReason = 'idle' | null

interface AuthContextValue {
  user: User | null
  orgId: string | null
  login: (email: string, password: string) => Promise<{ ok: boolean; error?: string; user?: User }>
  signup: (name: string, email: string, password: string, role: User['role']) => Promise<{ ok: boolean; error?: string; user?: User }>
  logout: () => Promise<void>
  updateUser: (updates: Partial<Pick<User, 'full_name' | 'phone'>>) => Promise<void>
  changePassword: (current: string, next: string) => Promise<{ ok: boolean; error?: string }>
  isLoading: boolean
  signedOutReason: SignedOutReason
}

const AuthContext = createContext<AuthContextValue | null>(null)

async function loadProfile(userId: string): Promise<ProfileRow | null> {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle()
  if (error) throw error
  return data as ProfileRow | null
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [sessionChecked, setSessionChecked] = useState(false)
  const [profile, setProfile] = useState<ProfileRow | null>(null)
  // The user id whose profile lookup has finished (found or not).
  const [profileFor, setProfileFor] = useState<string | null>(null)
  const [signedOutReason, setSignedOutReason] = useState<SignedOutReason>(null)
  const idleTimer = useRef<number | null>(null)

  // Session from Supabase Auth (persisted by supabase-js, not by this app).
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setSessionChecked(true)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  // Profile (role, org) comes from the database, never from client storage.
  const userId = session?.user.id ?? null
  useEffect(() => {
    if (!userId) { setProfile(null); setProfileFor(null); return }
    let cancelled = false
    loadProfile(userId)
      .then(p => {
        if (cancelled) return
        if (!p || !p.active) {
          // An auth account with no active profile has no access at all.
          supabase.auth.signOut()
          setProfile(null)
        } else {
          setProfile(p)
        }
      })
      .catch(() => { if (!cancelled) setProfile(null) })
      .finally(() => { if (!cancelled) setProfileFor(userId) })
    return () => { cancelled = true }
  }, [userId])

  const user = profile ? toUser(profile) : null
  const isStaff = !!user && STAFF_ROLES.includes(user.role)

  const logout = useCallback(async () => {
    clearStorageOnSignOut()   // includes ACTIVITY_KEY; keeps only notification preferences
    await supabase.auth.signOut()
    setProfile(null)
  }, [])

  // ── Staff idle timeout ────────────────────────────────────────────────────
  useEffect(() => {
    if (!isStaff) return
    const now = () => Date.now()
    const last = Number(localStorage.getItem(ACTIVITY_KEY) ?? 0)
    if (last && now() - last > STAFF_IDLE_LIMIT_MS) {
      // Came back to a stale tab or reopened the browser after the limit.
      setSignedOutReason('idle')
      logout()
      return
    }
    const touch = () => localStorage.setItem(ACTIVITY_KEY, String(now()))
    touch()
    const events = ['mousedown', 'keydown', 'touchstart', 'scroll'] as const
    events.forEach(e => window.addEventListener(e, touch, { passive: true }))
    idleTimer.current = window.setInterval(() => {
      const seen = Number(localStorage.getItem(ACTIVITY_KEY) ?? 0) // shared across tabs
      if (now() - seen > STAFF_IDLE_LIMIT_MS) {
        setSignedOutReason('idle')
        logout()
      }
    }, 30_000)
    return () => {
      events.forEach(e => window.removeEventListener(e, touch))
      if (idleTimer.current) window.clearInterval(idleTimer.current)
    }
  }, [isStaff, logout])

  const login = async (email: string, password: string) => {
    setSignedOutReason(null)
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password })
    if (error || !data.user) {
      // Record the failed attempt for the admin audit view (item 8/12). Wrong
      // credentials only, not network errors. The server returns nothing, so this
      // reveals nothing about whether the account exists. (supabase-js sends the
      // request only when awaited, so it must be awaited, not fired with `void`.)
      if (error && (error.code === 'invalid_credentials' || error.status === 400)) {
        await supabase.rpc('log_failed_login', { p_email: email.trim().toLowerCase() }).then(() => {}, () => {})
      }
      // Same message for unknown email and wrong password (no account enumeration).
      return { ok: false, error: 'Incorrect email or password.' }
    }
    const p = await loadProfile(data.user.id).catch(() => null)
    if (!p) {
      await supabase.auth.signOut()
      return { ok: false, error: 'This account is not set up yet. Please contact your administrator.' }
    }
    if (!p.active) {
      await supabase.auth.signOut()
      return { ok: false, error: 'This account has been deactivated. Please contact your administrator.' }
    }
    localStorage.setItem(ACTIVITY_KEY, String(Date.now()))
    setProfile(p)
    setProfileFor(p.id)
    return { ok: true, user: toUser(p) }
  }

  // Open self-signup is disabled: it let anyone choose any role, including admin.
  // Accounts are created by an administrator (synthetic demo accounts by the seed script).
  const signup = async () => ({
    ok: false,
    error: 'Accounts are created by your facility administrator. Please ask them for an invitation.',
  })

  const updateUser = async (updates: Partial<Pick<User, 'full_name' | 'phone'>>) => {
    if (!profile) return
    const { data, error } = await supabase.from('profiles')
      .update({ full_name: updates.full_name ?? profile.full_name, phone: updates.phone ?? profile.phone })
      .eq('id', profile.id).select('*').single()
    if (error) throw error
    setProfile(data as ProfileRow)
  }

  const changePassword = async (current: string, next: string) => {
    if (!profile) return { ok: false, error: 'Not logged in.' }
    if (next.length < 12) return { ok: false, error: 'New password must be at least 12 characters.' }
    // Re-check the current password before allowing a change.
    const check = await supabase.auth.signInWithPassword({ email: profile.email, password: current })
    if (check.error) return { ok: false, error: 'Current password is incorrect.' }
    const { error } = await supabase.auth.updateUser({ password: next })
    if (error) return { ok: false, error: error.message }
    return { ok: true }
  }

  const isLoading = !sessionChecked || (!!userId && profileFor !== userId)

  return (
    <AuthContext.Provider value={{
      user, orgId: profile?.org_id ?? null, login, signup, logout, updateUser, changePassword,
      isLoading, signedOutReason,
    }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
