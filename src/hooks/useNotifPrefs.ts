import { useState } from 'react'

export function useNotifPrefs(userId: string | undefined) {
  const storageKey = `ss_notif_${userId ?? 'anon'}`

  const [prefs, setPrefs] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem(storageKey)
      return raw ? JSON.parse(raw) : {}
    } catch {
      return {}
    }
  })

  const isOn = (key: string): boolean => prefs[key] ?? true

  const toggle = (key: string) => {
    setPrefs(prev => {
      const next = { ...prev, [key]: !(prev[key] ?? true) }
      localStorage.setItem(storageKey, JSON.stringify(next))
      return next
    })
  }

  return { isOn, toggle }
}
